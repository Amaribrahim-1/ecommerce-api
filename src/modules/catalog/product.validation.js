import { z } from 'zod';
import { arrayOf } from '../../common/validators/arrayOf.js';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { optionalText } from '../../common/validators/optionalText.js';
import { requiredString } from '../../common/validators/requiredString.js';
import {
  PRODUCT_ATTRIBUTES_MAX,
  PRODUCT_ATTRIBUTE_NAME_MAX,
  PRODUCT_ATTRIBUTE_VALUE_MAX,
  PRODUCT_DESCRIPTION_MAX,
  PRODUCT_IMAGES_MAX,
  PRODUCT_IMAGE_URL_MAX,
  PRODUCT_SEARCH_MAX,
  PRODUCT_TITLE_MAX,
  PRODUCT_TITLE_MIN,
  PRODUCT_VARIANTS_MAX,
  PRODUCT_SORTS,
  DEFAULT_PRODUCT_SORT,
  DEFAULT_SEARCH_SORT,
} from './product.constants.js';
import { createVariantSchema } from './variant.validation.js';
import { slugSchema } from './slug.validation.js';
import { paginationSchema } from '../../common/validators/paginationSchema.js';
import { positiveIntFromQuery } from '../../common/validators/positiveIntFromQuery.js';

// Product and variant rules at the edge. The limits come from the constants
// files, which the Product and Variant schemas read too, so the two never
// drift apart.

// Trimmed first, so "   " fails the minimum. At least one letter or digit in
// any language, so the title can become a slug (same rule as category names).
const titleSchema = requiredString('Title')
  .trim()
  .min(PRODUCT_TITLE_MIN, {
    error: `Title must be at least ${PRODUCT_TITLE_MIN} characters long`,
  })
  .max(PRODUCT_TITLE_MAX, {
    error: `Title must be at most ${PRODUCT_TITLE_MAX} characters long`,
  })
  .regex(/[\p{L}\p{N}]/u, {
    error: 'Title must contain at least one letter or digit',
  });

// http or https with a real domain only. z.url() alone would also accept
// "mailto:..." or "javascript:...". Trimmed and length-checked first, then
// piped into the format check (same pattern as emailSchema).
const imageUrlSchema = requiredString('Image URL')
  .trim()
  .max(PRODUCT_IMAGE_URL_MAX, {
    error: `Image URL must be at most ${PRODUCT_IMAGE_URL_MAX} characters long`,
  })
  .pipe(z.httpUrl({ error: 'Image URL must be a valid http or https link' }));

// One line on the product page, for example { name: "Material", value: "Leather" }.
const attributeSchema = z.object(
  {
    name: requiredString('Attribute name')
      .trim()
      .min(1, { error: 'Attribute name cannot be empty' })
      .max(PRODUCT_ATTRIBUTE_NAME_MAX, {
        error: `Attribute name must be at most ${PRODUCT_ATTRIBUTE_NAME_MAX} characters long`,
      }),
    value: requiredString('Attribute value')
      .trim()
      .min(1, { error: 'Attribute value cannot be empty' })
      .max(PRODUCT_ATTRIBUTE_VALUE_MAX, {
        error: `Attribute value must be at most ${PRODUCT_ATTRIBUTE_VALUE_MAX} characters long`,
      }),
  },
  { error: 'Each attribute must be an object with a name and a value' },
);

// The same SKU or the same size+color twice in one request is an input
// mistake, so it is a 400 here, before any database work, with the path of
// the repeated variant (for example variants.1.sku). The unique indexes stay
// the real guard against SKUs that already exist in the database (409).
// .check() is the Zod 4 replacement for .superRefine(). Zod skips it when an
// item already failed (for example a null variant), so ctx.value holds
// parsed variants only.
const variantsSchema = arrayOf('Variants', createVariantSchema)
  .min(1, { error: 'A product needs at least one variant' })
  .max(PRODUCT_VARIANTS_MAX, {
    error: `A product can be created with at most ${PRODUCT_VARIANTS_MAX} variants`,
  })
  .check((ctx) => {
    const seenSkus = new Set();
    const seenSizeColors = new Set();

    ctx.value.forEach((variant, index) => {
      if (seenSkus.has(variant.sku)) {
        ctx.issues.push({
          code: 'custom',
          message: `SKU ${variant.sku} is repeated in this request`,
          input: variant.sku,
          path: [index, 'sku'],
        });
      }
      seenSkus.add(variant.sku);

      // JSON of the pair, so a "|" or any other character inside a size or
      // color can never make two different pairs look the same.
      const sizeColor = JSON.stringify([
        variant.size ?? null,
        variant.color ?? null,
      ]);
      if (seenSizeColors.has(sizeColor)) {
        ctx.issues.push({
          code: 'custom',
          message: 'Two variants have the same size and color',
          input: variant,
          path: [index],
        });
      }
      seenSizeColors.add(sizeColor);
    });
  });

// POST /admin/products. No slug (the server makes it from the title) and no
// isActive (a new product is active): both are stripped by z.object.
export const createProductSchema = z.object({
  title: titleSchema,
  description: optionalText('Description', PRODUCT_DESCRIPTION_MAX),
  categoryId: requiredString('Category id').pipe(objectIdSchema),
  images: arrayOf('Images', imageUrlSchema)
    .max(PRODUCT_IMAGES_MAX, {
      error: `A product can have at most ${PRODUCT_IMAGES_MAX} images`,
    })
    .optional(),
  attributes: arrayOf('Attributes', attributeSchema)
    .max(PRODUCT_ATTRIBUTES_MAX, {
      error: `A product can have at most ${PRODUCT_ATTRIBUTES_MAX} attributes`,
    })
    .optional(),
  variants: variantsSchema,
});

// PATCH /admin/products/:id. Every field of the create schema becomes
// optional (.partial() keeps its rules), plus these overrides:
// - description: a new value changes it, null removes it (JSON Merge Patch,
//   same rule as the category PATCH); "" is refused, so there is only one way
//   to remove it.
// - images, attributes: the array sent replaces the stored one as a whole
//   ([] empties it; null is refused by arrayOf). One meaning only, and the
//   count limits still apply (Zod here, the schema validators through $set).
// - isActive: hide (false) or show again (true). A real boolean only: "false"
//   as a string is refused, never coerced (it would become true).
// - variants: refused, not stripped, same reason as stock on create: the staff
//   member would get 200 and think the variants (or their prices) changed.
//   Variants have their own endpoints (P3-T04), where price changes are
//   audited.
// The slug is not accepted: it never changes after creation (stripped here,
// immutable in the model). createProductSchema has no refinement of its own,
// so .partial() is safe; the .refine below comes last.
export const updateProductSchema = z
  .object({
    ...createProductSchema.partial().shape,
    description: requiredString('Description')
      .trim()
      .min(1, { error: 'Description cannot be empty; send null to remove it' })
      .max(PRODUCT_DESCRIPTION_MAX, {
        error: `Description must be at most ${PRODUCT_DESCRIPTION_MAX} characters long`,
      })
      .nullable()
      .optional(),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
    variants: z
      .never({
        error: 'Variants cannot be changed here; use the variant endpoints',
      })
      .optional(),
  })
  // Checked after unknown keys are stripped, so { "slug": "x" } is empty too.
  // null counts as a change (remove the description).
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Provide at least one field to update',
  });

// GET /products (public). Every filter is optional. Express 5 uses the
// "simple" query parser by default (Node's querystring): every value is a
// string, a repeated key becomes an array (refused here, since a string is
// expected), and there is no nested syntax such as price[gte]. So the params
// are flat names; the parser is left as it is.
export const listProductsQuerySchema = z
  .object({
    ...paginationSchema.shape,
    // The search text (P3-T07). Empty or only spaces -> 400, like an empty
    // minPrice: to search for nothing, the client leaves the param out. The
    // characters are not restricted: $search reads the text as words, never as
    // a regex pattern.
    q: requiredString('q')
      .trim()
      .min(1, { error: 'q cannot be empty' })
      .max(PRODUCT_SEARCH_MAX, {
        error: `q must be at most ${PRODUCT_SEARCH_MAX} characters long`,
      })
      .optional(),
    // A category slug. Unknown or hidden -> an empty list, decided in the
    // service; only a malformed slug is refused here.
    category: slugSchema('Category').optional(),
    // Integer piasters. At least 1 (the lowest possible price), so "" and 0
    // are 400 instead of slipping through as 0 (Number("") is 0). To filter
    // nothing, the client leaves the param out.
    minPrice: positiveIntFromQuery('minPrice').optional(),
    maxPrice: positiveIntFromQuery('maxPrice').optional(),
    // "true" only. z.coerce.boolean() is not used: Boolean("false") is true
    // (Zod docs), so ?inStock=false would filter. "false" would only be a
    // second way to say "no filter", so it is refused, like isDefault: true
    // on addresses. Turned into a real boolean for the service.
    inStock: z
      .literal('true', { error: 'inStock can only be true' })
      .transform(() => true)
      .optional(),
    // Only the names in PRODUCT_SORTS; sort=password -> 400. No .default()
    // here: the default depends on q, and a field cannot see another field.
    // The .transform() at the end fills it in.
    sort: z
      .enum(Object.keys(PRODUCT_SORTS), {
        error: `sort must be one of: ${Object.keys(PRODUCT_SORTS).join(', ')}`,
      })
      .optional(),
  })
  // Runs only when every field is valid (Zod skips refinements after a type
  // error), and only when both prices are sent.
  .refine(
    ({ minPrice, maxPrice }) =>
      minPrice === undefined || maxPrice === undefined || minPrice <= maxPrice,
    {
      error: 'minPrice cannot be greater than maxPrice',
      path: ['minPrice'],
    },
  )
  // Without a search there is no score to sort by. Refused instead of being
  // ignored, so the client learns about the mistake.
  .refine(({ q, sort }) => sort !== 'relevance' || q !== undefined, {
    error: 'sort=relevance needs a search text (q)',
    path: ['sort'],
  })
  // The sort the client asked for always wins. Otherwise: best match first
  // when searching, newest first when browsing. The service always gets a sort.
  .transform((query) => ({
    ...query,
    sort:
      query.sort ??
      (query.q === undefined ? DEFAULT_PRODUCT_SORT : DEFAULT_SEARCH_SORT),
  }));

// GET /admin/products (staff). Every filter is optional; without isActive the
// list holds the active and the hidden products.
export const listStaffProductsQuerySchema = z.object({
  ...paginationSchema.shape,
  // Unlike inStock above, "false" has its own meaning here: hidden products
  // only. z.stringbool() turns the text into a real boolean; the two lists
  // leave out the other words it accepts by default ("yes", "1", "on", ...).
  isActive: z
    .stringbool({
      truthy: ['true'],
      falsy: ['false'],
      case: 'sensitive',
      error: 'isActive must be true or false',
    })
    .optional(),
  // Part of a title or of a SKU. Same limits as the public q, but a different
  // search: this one finds any part of the text, hidden products included.
  q: requiredString('q')
    .trim()
    .min(1, { error: 'q cannot be empty' })
    .max(PRODUCT_SEARCH_MAX, {
      error: `q must be at most ${PRODUCT_SEARCH_MAX} characters long`,
    })
    .optional(),
  // The id, not the slug: the same field name staff send when they create or
  // edit a product. An unknown id gives an empty list, not a 404 (P3-T06).
  categoryId: requiredString('Category id').pipe(objectIdSchema).optional(),
});

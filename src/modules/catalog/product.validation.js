import { z } from 'zod';
import {
  PRODUCT_ATTRIBUTES_MAX,
  PRODUCT_ATTRIBUTE_NAME_MAX,
  PRODUCT_ATTRIBUTE_VALUE_MAX,
  PRODUCT_DESCRIPTION_MAX,
  PRODUCT_IMAGES_MAX,
  PRODUCT_IMAGE_URL_MAX,
  PRODUCT_TITLE_MAX,
  PRODUCT_TITLE_MIN,
  PRODUCT_VARIANTS_MAX,
} from './product.constants.js';
import {
  SKU_MAX,
  SKU_REGEX,
  VARIANT_COLOR_MAX,
  VARIANT_SIZE_MAX,
} from './variant.constants.js';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { requiredString } from '../../common/validators/requiredString.js';

// Product and variant rules at the edge. The limits come from the constants
// files, which the Product and Variant schemas read too, so the two never
// drift apart.

// An array field with a clear message when it is missing or not an array
// (same idea as requiredString).
const arrayOf = (label, itemSchema) =>
  z.array(itemSchema, {
    error: (issue) =>
      issue.input === undefined
        ? `${label} is required`
        : `${label} must be an array`,
  });

// Optional free text: trimmed, then "" (or only spaces) becomes "not sent".
// Nothing empty is ever stored. This matters most for size and color: the
// unique { productId, size, color } index treats a missing value as null but
// "" as a real value, so "" and missing would count as two different sizes.
const optionalText = (label, max, { lowercase = false } = {}) => {
  let text = requiredString(label).trim();
  if (lowercase) text = text.toLowerCase();
  return text
    .max(max, { error: `${label} must be at most ${max} characters long` })
    .optional()
    .transform((value) => (value === '' ? undefined : value));
};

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

// One sellable size/color.
const variantSchema = z.object(
  {
    // Uppercased before the regex, because SKU_REGEX is written in uppercase
    // (the Variant schema does the same: its uppercase setter runs first).
    sku: requiredString('SKU')
      .trim()
      .toUpperCase()
      .max(SKU_MAX, { error: `SKU must be at most ${SKU_MAX} characters long` })
      .regex(SKU_REGEX, {
        error:
          'SKU must be letters and digits joined by hyphens, like SNK-42-BLK',
      }),
    // Lowercase, like the Variant schema, so "Black" and "black" are one color.
    size: optionalText('Size', VARIANT_SIZE_MAX, { lowercase: true }),
    color: optionalText('Color', VARIANT_COLOR_MAX, { lowercase: true }),
    // Integer piasters (EGP x 100). z.int() refuses 99.5 and "100" (no
    // coercion: JSON has a number type). Above zero, like the schema.
    price: z
      .int({
        error: (issue) =>
          issue.input === undefined
            ? 'Price is required'
            : 'Price must be a whole number of piasters',
      })
      .min(1, { error: 'Price must be greater than 0' }),
    // Refused, not stripped: z.object would silently drop an unknown key, and
    // the staff member would think the stock was set. The first stock comes only
    // from an inventory adjustment with reason initial_stock (P3-T05).
    // z.never() accepts no value at all; .optional() lets the key be absent.
    stock: z
      .never({
        error: 'Stock cannot be set here; use an inventory adjustment',
      })
      .optional(),
  },
  { error: 'Each variant must be an object' },
);

// The same SKU or the same size+color twice in one request is an input
// mistake, so it is a 400 here, before any database work, with the path of
// the repeated variant (for example variants.1.sku). The unique indexes stay
// the real guard against SKUs that already exist in the database (409).
// .check() is the Zod 4 replacement for .superRefine(). Zod skips it when an
// item already failed (for example a null variant), so ctx.value holds
// parsed variants only.
const variantsSchema = arrayOf('Variants', variantSchema)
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

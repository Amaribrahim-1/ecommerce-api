import { z } from 'zod';
import { clearableText } from '../../common/validators/clearableText.js';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { optionalText } from '../../common/validators/optionalText.js';
import { requiredString } from '../../common/validators/requiredString.js';
import {
  SKU_MAX,
  SKU_REGEX,
  VARIANT_COLOR_MAX,
  VARIANT_SIZE_MAX,
} from './variant.constants.js';

// One sellable size/color. Used alone by POST /admin/products/:id/variants
// and, as the item of the variants array, by POST /admin/products
// (product.validation.js imports it, never the other way round).
export const createVariantSchema = z.object(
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

// PATCH /admin/products/:id/variants/:variantId. Every field of the create
// schema becomes optional (.partial() keeps its rules: price, and stock still
// refused), plus these overrides:
// - size, color: a value changes it, null removes it, "" is refused (one way
//   to remove, same rule as description). Lowercase, as on create.
// - isActive: hide (false) or show again (true). A real boolean only.
// - sku: refused, not stripped. The SKU never changes after creation: it names
//   the item in audit entries, order snapshots, warehouse labels and reports,
//   so a new SKU would split one item's history in two. A wrong SKU -> create
//   a new variant and hide this one. The model marks it immutable as well.
// createVariantSchema has no refinement of its own, so .partial() is safe; the
// .refine below comes last.
export const updateVariantSchema = z
  .object({
    ...createVariantSchema.partial().shape,
    size: clearableText('Size', VARIANT_SIZE_MAX, { lowercase: true }),
    color: clearableText('Color', VARIANT_COLOR_MAX, { lowercase: true }),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
    sku: z
      .never({
        error:
          'SKU cannot be changed; create a new variant and hide this one instead',
      })
      .optional(),
  })
  // Checked after unknown keys are stripped, so { "foo": 1 } is empty too.
  // null counts as a change (remove size or color).
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Provide at least one field to update',
  });

// /admin/products/:id/variants/:variantId. The keys match the route params:
// id is the product, variantId the variant. Both are needed, so a variant is
// always looked up inside its product.
export const variantParamsSchema = z.object({
  id: objectIdSchema,
  variantId: objectIdSchema,
});

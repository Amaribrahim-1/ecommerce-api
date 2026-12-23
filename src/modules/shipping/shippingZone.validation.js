import { z } from 'zod';
import { GOVERNORATES } from '../../common/constants/governorates.js';
import { arrayOf } from '../../common/validators/arrayOf.js';
import { paginationSchema } from '../../common/validators/paginationSchema.js';
import { requiredString } from '../../common/validators/requiredString.js';
import {
  SHIPPING_ZONE_NAME_MAX,
  SHIPPING_ZONE_NAME_MIN,
} from './shippingZone.constants.js';

// Shipping zone rules at the edge. The limits come from
// shippingZone.constants.js, which the ShippingZone schema reads too.

// Trimmed first, so "   " fails the minimum. At least one letter or digit in
// any language (same rule as category names).
const zoneNameSchema = requiredString('Name')
  .trim()
  .min(SHIPPING_ZONE_NAME_MIN, {
    error: `Name must be at least ${SHIPPING_ZONE_NAME_MIN} characters long`,
  })
  .max(SHIPPING_ZONE_NAME_MAX, {
    error: `Name must be at most ${SHIPPING_ZONE_NAME_MAX} characters long`,
  })
  .regex(/[\p{L}\p{N}]/u, {
    error: 'Name must contain at least one letter or digit',
  });

// Each item is trimmed, then checked against the fixed list, like the
// governorate of an address. The same governorate twice is an input mistake
// the unique index cannot see (it compares different documents only), so it is
// refused here, with the path of the repeated item (governorates.1).
const governoratesSchema = arrayOf(
  'Governorates',
  requiredString('Governorate')
    .trim()
    .pipe(z.enum(GOVERNORATES, { error: 'Invalid governorate' })),
)
  .min(1, { error: 'A shipping zone needs at least one governorate' })
  .check((ctx) => {
    const seen = new Set();
    ctx.value.forEach((governorate, index) => {
      if (seen.has(governorate)) {
        ctx.issues.push({
          code: 'custom',
          message: `${governorate} is repeated in this request`,
          input: governorate,
          path: [index],
        });
      }
      seen.add(governorate);
    });
  });

// Integer piasters (EGP x 100). z.int() refuses 25.5 and "5000" (no coercion:
// JSON has a number type). 0 is allowed: free delivery.
const feeSchema = z
  .int({
    error: (issue) =>
      issue.input === undefined
        ? 'Fee is required'
        : 'Fee must be a whole number of piasters',
  })
  .min(0, { error: 'Fee cannot be negative' });

// POST /admin/shipping-zones. No isActive: a new zone is active (stripped by
// z.object, same as categories).
export const createShippingZoneSchema = z.object({
  name: zoneNameSchema,
  governorates: governoratesSchema,
  fee: feeSchema,
});

// PATCH /admin/shipping-zones/:id. Every field of the create schema becomes
// optional (.partial() keeps its rules), plus isActive. null is refused
// everywhere: a zone has no optional field to remove.
// - governorates: the array sent replaces the stored one as a whole (same rule
//   as product images). [] is refused: to stop delivery, send isActive: false.
// - isActive: stop (false) or start again (true). A real boolean only.
export const updateShippingZoneSchema = z
  .object({
    ...createShippingZoneSchema.partial().shape,
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  // Checked after unknown keys are stripped, so { "foo": 1 } is empty too.
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Provide at least one field to update',
  });

// GET /admin/shipping-zones. Pagination only (P2-T05 convention).
export const listShippingZonesQuerySchema = z.object({
  ...paginationSchema.shape,
});

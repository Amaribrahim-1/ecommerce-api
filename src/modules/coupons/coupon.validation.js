import { z } from 'zod';
import { isoDateTime } from '../../common/validators/isoDateTime.js';
import { paginationSchema } from '../../common/validators/paginationSchema.js';
import { requiredString } from '../../common/validators/requiredString.js';
import {
  COUPON_CODE_MAX,
  COUPON_CODE_MIN,
  COUPON_CODE_REGEX,
  COUPON_PERCENT_MAX,
  COUPON_STATUS_FILTERS,
  COUPON_TYPES,
} from './coupon.constants.js';

// Coupon rules at the edge. The limits come from coupon.constants.js, which
// the Coupon schema reads too.

// Uppercased before the regex, because COUPON_CODE_REGEX is in uppercase.
const codeSchema = requiredString('Code')
  .trim()
  .toUpperCase()
  .min(COUPON_CODE_MIN, {
    error: `Code must be at least ${COUPON_CODE_MIN} characters long`,
  })
  .max(COUPON_CODE_MAX, {
    error: `Code must be at most ${COUPON_CODE_MAX} characters long`,
  })
  .regex(COUPON_CODE_REGEX, {
    error: 'Code must be English letters and digits only, like SAVE10',
  });

// z.int() refuses 10.5 and "10" (no coercion: JSON has a number type).
const wholeNumberSchema = (label) =>
  z.int({
    error: (issue) =>
      issue.input === undefined
        ? `${label} is required`
        : `${label} must be a whole number`,
  });

const valueSchema = wholeNumberSchema('Value').min(1, {
  error: 'Value must be greater than 0',
});

const maxDiscountSchema = wholeNumberSchema('Max discount').min(1, {
  error: 'Max discount must be greater than 0',
});

const usageLimitSchema = wholeNumberSchema('Usage limit').min(1, {
  error: 'Usage limit must be at least 1',
});

// The fields with the same rules for both types. Money is in piasters.
const sharedFields = {
  code: codeSchema,
  minSubtotal: wholeNumberSchema('Min subtotal')
    .min(0, { error: 'Min subtotal cannot be negative' })
    .optional(),
  // Left out means unlimited.
  usageLimit: usageLimitSchema.optional(),
  startsAt: isoDateTime('startsAt'),
  expiresAt: isoDateTime('expiresAt'),
  // Refused, not stripped (same rule as stock on a variant): the admin would
  // get 201 and think the number was saved.
  usedCount: z
    .never({ error: 'usedCount is counted by the server; do not send it' })
    .optional(),
};

const percentCouponSchema = z.object({
  ...sharedFields,
  type: z.literal(COUPON_TYPES.PERCENT),
  value: valueSchema.max(COUPON_PERCENT_MAX, {
    error: `Value of a percent coupon must be at most ${COUPON_PERCENT_MAX}`,
  }),
  // Left out means no cap.
  maxDiscount: maxDiscountSchema.optional(),
});

const fixedCouponSchema = z.object({
  ...sharedFields,
  type: z.literal(COUPON_TYPES.FIXED),
  value: valueSchema,
  // Refused, not stripped: the admin would think the coupon has a cap.
  maxDiscount: z
    .never({ error: 'Max discount is allowed for percent coupons only' })
    .optional(),
});

// POST /admin/coupons. discriminatedUnion reads "type" first, then checks the
// body with the schema of that type only, so the messages are about the coupon
// the admin meant. A new coupon is active: isActive is stripped, like on zones.
export const createCouponSchema = z
  .discriminatedUnion('type', [percentCouponSchema, fixedCouponSchema], {
    error: `Type must be one of: ${Object.values(COUPON_TYPES).join(', ')}`,
  })
  .refine((coupon) => coupon.expiresAt > coupon.startsAt, {
    error: 'expiresAt must be after startsAt',
    path: ['expiresAt'],
  })
  // A coupon that is already over is a typing mistake (the wrong year). A
  // startsAt in the past is fine: it means "working from now".
  .refine((coupon) => coupon.expiresAt > new Date(), {
    error: 'expiresAt must be in the future',
    path: ['expiresAt'],
  });

// PATCH /admin/coupons/:id. Only the fields to change are sent, so this schema
// checks each value alone. It cannot see the stored coupon: value 500 passes
// here, and updateCoupon refuses it if the coupon is a percent one. Every rule
// that needs a second field (or usedCount) lives there.
// Written by hand: createCouponSchema is a union, which has no .partial().
// - usageLimit, maxDiscount: null removes the limit (JSON Merge Patch).
// - isActive: stop (false) or start again (true). A real boolean only.
// - code, type: refused, not stripped; they never change after creation.
// - usedCount: refused, like on create (it comes with sharedFields).
export const updateCouponSchema = z
  .object({
    ...sharedFields,
    code: z
      .never({
        error: 'Code cannot be changed; stop this coupon and create a new one',
      })
      .optional(),
    type: z
      .never({
        error: 'Type cannot be changed; stop this coupon and create a new one',
      })
      .optional(),
    value: valueSchema.optional(),
    maxDiscount: maxDiscountSchema.nullable().optional(),
    usageLimit: usageLimitSchema.nullable().optional(),
    startsAt: sharedFields.startsAt.optional(),
    expiresAt: sharedFields.expiresAt.optional(),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  // Checked after unknown keys are stripped, so { "foo": 1 } is empty too.
  // null counts as a change (remove a limit).
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Provide at least one field to update',
  });

// GET /admin/coupons. Without status the list holds every coupon, including
// the stopped ones and the ones that have not started yet.
export const listCouponsQuerySchema = z.object({
  ...paginationSchema.shape,
  status: z
    .enum(COUPON_STATUS_FILTERS, {
      error: `status must be one of: ${Object.values(COUPON_STATUS_FILTERS).join(', ')}`,
    })
    .optional(),
});

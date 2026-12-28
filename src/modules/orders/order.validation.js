import { z } from 'zod';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { optionalText } from '../../common/validators/optionalText.js';
import { paginationSchema } from '../../common/validators/paginationSchema.js';
import { COUPON_CODE_MAX } from '../coupons/coupon.constants.js';
import {
  ORDER_CANCEL_REASON_MAX,
  ORDER_STATUSES,
  PAYMENT_METHODS,
} from './order.constants.js';

// POST /orders. The customer chooses where it goes, the coupon and how to pay.
// Unknown keys (total, status, paymentStatus, userId, items, ...) are stripped
// by z.object: the amounts come from priceCart, the lines from the stored cart
// and the user from the token.
export const placeOrderSchema = z.object({
  addressId: objectIdSchema,
  // Same rule as in the quote: "" means no coupon.
  couponCode: optionalText('Coupon code', COUPON_CODE_MAX),
  // The total the customer saw in the quote, in piasters. Required, so no order
  // is placed at a price the customer never saw. Only compared with our own
  // total (placeOrder), never stored.
  expectedTotal: z.int({
    error: (issue) =>
      issue.input === undefined
        ? 'Expected total is required'
        : 'Expected total must be a whole number of piasters',
  }),
  paymentMethod: z.enum(PAYMENT_METHODS, {
    error: (issue) =>
      issue.input === undefined
        ? 'Payment method is required'
        : `Payment method must be one of: ${Object.values(PAYMENT_METHODS).join(', ')}`,
  }),
});

// GET /users/me/orders. Without status the list holds every order of the
// customer. A userId in the query is an unknown key, so it is stripped: whose
// orders these are comes from the token only.
export const listMyOrdersQuerySchema = z.object({
  ...paginationSchema.shape,
  status: z
    .enum(ORDER_STATUSES, {
      error: `status must be one of: ${Object.values(ORDER_STATUSES).join(', ')}`,
    })
    .optional(),
});

// POST /users/me/orders/:id/cancel. The reason is optional for a customer, so a
// request without a body is fine. Unknown keys (status, cancelledBy, ...) are
// stripped: the client asks to cancel, it never chooses the new state.
export const cancelMyOrderSchema = z.object({
  reason: optionalText('Reason', ORDER_CANCEL_REASON_MAX),
});

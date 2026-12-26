import { z } from 'zod';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { optionalText } from '../../common/validators/optionalText.js';
import { COUPON_CODE_MAX } from '../coupons/coupon.constants.js';
import { PAYMENT_METHODS } from './order.constants.js';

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

import { z } from 'zod';
import { isoDateTime } from '../../common/validators/isoDateTime.js';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { optionalText } from '../../common/validators/optionalText.js';
import { paginationSchema } from '../../common/validators/paginationSchema.js';
import { requiredString } from '../../common/validators/requiredString.js';
import { COUPON_CODE_MAX } from '../coupons/coupon.constants.js';
import { emailSchema } from '../users/user.validation.js';
import {
  DEFAULT_ORDER_QUEUE_SORT,
  ORDER_CANCEL_REASON_MAX,
  ORDER_CARRIER_MAX,
  ORDER_NUMBER_LENGTH,
  ORDER_QUEUE_SORTS,
  ORDER_STATUSES,
  ORDER_TRACKING_NOTE_MAX,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from './order.constants.js';

// One status in a query, for the customer's list and the staff queue.
const orderStatusSchema = z.enum(ORDER_STATUSES, {
  error: `status must be one of: ${Object.values(ORDER_STATUSES).join(', ')}`,
});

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
  status: orderStatusSchema.optional(),
});

// GET /admin/orders. Every filter is optional and they combine (AND).
export const listOrdersQuerySchema = z
  .object({
    ...paginationSchema.shape,
    // One status or several with commas: status=accepted,packing. The value is
    // always one text, so it is split first and then every piece is checked.
    // Repeating the key (status=a&status=b) gives an array, and is refused.
    status: requiredString('status')
      .transform((text) => text.split(',').map((status) => status.trim()))
      .pipe(z.array(orderStatusSchema))
      .optional(),
    paymentStatus: z
      .enum(PAYMENT_STATUSES, {
        error: `paymentStatus must be one of: ${Object.values(PAYMENT_STATUSES).join(', ')}`,
      })
      .optional(),
    // The whole number or a part of it: on the phone people read only the end.
    // Stored in capitals, so the text is turned into capitals here.
    orderNumber: requiredString('orderNumber')
      .trim()
      .toUpperCase()
      .min(1, { error: 'orderNumber cannot be empty' })
      .max(ORDER_NUMBER_LENGTH, {
        error: `orderNumber must be at most ${ORDER_NUMBER_LENGTH} characters long`,
      })
      .optional(),
    // The customer's whole email, not a part of it: see listOrders.
    email: emailSchema.optional(),
    customerId: objectIdSchema.optional(),
    from: isoDateTime('from').optional(),
    to: isoDateTime('to').optional(),
    sort: z
      .enum(Object.keys(ORDER_QUEUE_SORTS), {
        error: `sort must be one of: ${Object.keys(ORDER_QUEUE_SORTS).join(', ')}`,
      })
      .default(DEFAULT_ORDER_QUEUE_SORT),
  })
  // A range that ends before it starts is a client mistake, not an empty page.
  .refine(({ from, to }) => !from || !to || from <= to, {
    error: 'from must not be after to',
    path: ['from'],
  })
  // Both say which customer. With Mona's email and Ali's id, listOrders would use
  // one and ignore the other without telling anyone, so the two together are 400.
  // The condition reads "at least one of them is missing".
  .refine(({ email, customerId }) => !email || !customerId, {
    error: 'Send email or customerId, not both',
    path: ['customerId'],
  });

// POST /users/me/orders/:id/cancel. The reason is optional for a customer, so a
// request without a body is fine. Unknown keys (status, cancelledBy, ...) are
// stripped: the client asks to cancel, it never chooses the new state.
export const cancelMyOrderSchema = z.object({
  reason: optionalText('Reason', ORDER_CANCEL_REASON_MAX),
});

// POST /admin/orders/:id/cancel. Unlike the customer's, the reason is required:
// the customer reads it, and must be told why the store cancelled. trim() comes
// first, so only spaces counts as empty. No longer minimum: length does not make
// a reason clear.
export const cancelOrderSchema = z.object({
  reason: requiredString('Reason')
    .trim()
    .min(1, { error: 'Reason cannot be empty' })
    .max(ORDER_CANCEL_REASON_MAX, {
      error: `Reason must be at most ${ORDER_CANCEL_REASON_MAX} characters long`,
    }),
});

// POST /admin/orders/:id/ship. Both are optional, so a request without a body is
// fine. Unknown keys (status, shippedAt, ...) are stripped: the server sets the
// status and the time.
export const shipOrderSchema = z.object({
  carrier: optionalText('Carrier', ORDER_CARRIER_MAX),
  trackingNote: optionalText('Tracking note', ORDER_TRACKING_NOTE_MAX),
});

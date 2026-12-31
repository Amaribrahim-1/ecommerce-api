import { z } from 'zod';
import { arrayOf } from '../../common/validators/arrayOf.js';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { paginationSchema } from '../../common/validators/paginationSchema.js';
import { requiredString } from '../../common/validators/requiredString.js';
import {
  PREVIOUS_RETURN_STATUS,
  REFUND_STATUSES,
  RETURN_REASON_MAX,
  RETURN_REJECTION_REASON_MAX,
  RETURN_STATUSES,
} from './returnRequest.constants.js';

const returnItemSchema = z.object({
  variantId: objectIdSchema,
  // No maximum here: how many were bought is known only by the service.
  quantity: z
    .int({
      error: (issue) =>
        issue.input === undefined
          ? 'Quantity is required'
          : 'Quantity must be a whole number',
    })
    .min(1, { error: 'Quantity must be at least 1' }),
});

// POST /users/me/orders/:id/return-requests. Unknown keys (status, refundStatus,
// userId, ...) are stripped: a new request always starts the same way.
export const createReturnRequestSchema = z.object({
  items: arrayOf('Items', returnItemSchema)
    .min(1, { error: 'Choose at least one item' })
    // The service checks each line alone, so 2 + 2 units of a variant that was
    // bought 3 times would pass as two lines. Refused, not added up: a client
    // that sends this has a mistake. Lower case, because the same id can be
    // written with capital letters too.
    .refine(
      (items) =>
        new Set(items.map(({ variantId }) => variantId.toLowerCase())).size ===
        items.length,
      { error: 'Each item can be listed only once' },
    ),
  reason: requiredString('Reason')
    .trim()
    .min(1, { error: 'Reason cannot be empty' })
    .max(RETURN_REASON_MAX, {
      error: `Reason must be at most ${RETURN_REASON_MAX} characters long`,
    }),
});

// GET /users/me/return-requests. A userId in the query is an unknown key, so it
// is stripped: whose requests these are comes from the token only.
export const listMyReturnRequestsQuerySchema = z.object({
  ...paginationSchema.shape,
  orderId: objectIdSchema.optional(),
});

// GET /admin/return-requests.
export const listReturnRequestsQuerySchema = z.object({
  ...paginationSchema.shape,
  status: z
    .enum(RETURN_STATUSES, {
      error: `status must be one of: ${Object.values(RETURN_STATUSES).join(', ')}`,
    })
    .optional(),
});

// The statuses staff can move a request to.
const TARGET_STATUSES = Object.keys(PREVIOUS_RETURN_STATUS);

// PATCH /admin/return-requests/:id. One change at a time: either the goods moved
// (status) or the money did (refundStatus).
export const updateReturnRequestSchema = z
  .object({
    status: z
      .enum(TARGET_STATUSES, {
        error: `status must be one of: ${TARGET_STATUSES.join(', ')}`,
      })
      .optional(),
    rejectionReason: requiredString('Rejection reason')
      .trim()
      .min(1, { error: 'Rejection reason cannot be empty' })
      .max(RETURN_REJECTION_REASON_MAX, {
        error: `Rejection reason must be at most ${RETURN_REJECTION_REASON_MAX} characters long`,
      })
      .optional(),
    // Only with received: do the items go back on sale? Left out = true. false
    // for items that came back damaged.
    restock: z.boolean({ error: 'restock must be true or false' }).optional(),
    // pending is not a choice: it comes by itself when the items are received.
    refundStatus: z
      .literal(REFUND_STATUSES.REFUNDED_MANUALLY, {
        error: `refundStatus can only be ${REFUND_STATUSES.REFUNDED_MANUALLY}`,
      })
      .optional(),
  })
  // The condition reads "exactly one of them was sent".
  .refine(({ status, refundStatus }) => !status !== !refundStatus, {
    error: 'Send status or refundStatus, one of them',
    path: ['status'],
  })
  // The customer reads the reason, and must be told why the store said no: the
  // same rule as a cancellation by staff.
  .refine(
    ({ status, rejectionReason }) =>
      status !== RETURN_STATUSES.REJECTED || rejectionReason !== undefined,
    {
      error: 'Rejection reason is required to reject a request',
      path: ['rejectionReason'],
    },
  )
  // Refused, not ignored: staff would believe that the customer can read it.
  .refine(
    ({ status, rejectionReason }) =>
      status === RETURN_STATUSES.REJECTED || rejectionReason === undefined,
    {
      error: 'Rejection reason is only for a rejected request',
      path: ['rejectionReason'],
    },
  )
  .refine(
    ({ status, restock }) =>
      status === RETURN_STATUSES.RECEIVED || restock === undefined,
    { error: 'restock is only for received items', path: ['restock'] },
  );

import mongoose from 'mongoose';
import { ROLES } from '../../common/constants/roles.js';
import { wholeNumber } from '../../common/validators/wholeNumber.js';
import {
  OPEN_RETURN_STATUSES,
  REFUND_STATUSES,
  RETURN_REASON_MAX,
  RETURN_REJECTION_REASON_MAX,
  RETURN_STATUSES,
} from './returnRequest.constants.js';

// A customer asks to give back some units of a delivered order. Its own
// collection, not a part of the order: the order is a receipt and stays as it
// is, whatever happens here.

// What comes back. The texts are copied from the order line, so a request can be
// read without loading the order. No price: how much is given back is decided by
// staff, who can open the order.
const returnItemSchema = new mongoose.Schema(
  {
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Variant',
      required: true,
      immutable: true,
    },
    sku: { type: String, required: true, immutable: true },
    title: { type: String, required: true, immutable: true },
    size: { type: String, immutable: true },
    color: { type: String, immutable: true },
    quantity: {
      type: Number,
      required: true,
      immutable: true,
      min: [1, 'Quantity must be at least 1'],
      validate: wholeNumber('Quantity'),
    },
  },
  { _id: false },
);

// One step: which status, when, and who. Added and never changed, as on the order.
const statusHistoryEntrySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      required: true,
      immutable: true,
      enum: Object.values(RETURN_STATUSES),
    },
    // Not Date.now itself: see the same field on the order.
    at: {
      type: Date,
      required: true,
      immutable: true,
      default: () => new Date(),
    },
    by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    // A copy: the person's role can change later (same as the audit log).
    byRole: {
      type: String,
      required: true,
      immutable: true,
      enum: Object.values(ROLES),
    },
  },
  { _id: false },
);

const returnRequestSchema = new mongoose.Schema(
  {
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      required: true,
      immutable: true,
    },
    // A copy: an order number never changes.
    orderNumber: { type: String, required: true, immutable: true },
    // 1 for the first request of an order, 2 for the second, and so on. Never
    // shown. It exists for its unique index below.
    numberInOrder: {
      type: Number,
      required: true,
      immutable: true,
      min: 1,
      validate: wholeNumber('Number in order'),
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },
    items: {
      type: [returnItemSchema],
      immutable: true,
      // An empty array passes `required`, so the count is checked here.
      validate: {
        validator: (items) => items.length >= 1,
        message: 'A return request must have at least one item',
      },
    },
    // Written by the customer, so it never goes into an email (P7-T01).
    reason: {
      type: String,
      required: true,
      immutable: true,
      maxlength: RETURN_REASON_MAX,
    },

    // These change after the request is made.
    status: {
      type: String,
      required: true,
      enum: Object.values(RETURN_STATUSES),
      default: RETURN_STATUSES.REQUESTED,
    },
    // Written by staff for the customer. Absent unless the request is rejected.
    rejectionReason: { type: String, maxlength: RETURN_REJECTION_REASON_MAX },
    // What the store gives back for these items, in piasters: their price minus
    // their share of the coupon discount, without the delivery fee. Set when the
    // request is made; the prices of an order never change. Not required, so a
    // request made before this field existed can still be moved.
    refundAmount: {
      type: Number,
      immutable: true,
      min: 0,
      validate: wholeNumber('Refund amount'),
    },
    // Set when the items are received: did they go back into stock?
    restocked: { type: Boolean },
    refundStatus: {
      type: String,
      required: true,
      enum: Object.values(REFUND_STATUSES),
      default: REFUND_STATUSES.NOT_REQUIRED,
    },
    // Not filled by a default: only the service knows who made the request.
    statusHistory: {
      type: [statusHistoryEntrySchema],
      validate: {
        validator: (entries) => entries.length >= 1,
        message: 'A return request must have at least one history entry',
      },
    },
  },
  { timestamps: true },
);

// Guard 1: one open request for each order. unique applies only to the documents
// that match the filter (MongoDB Manual, "Partial Indexes"), so a rejected or a
// received request leaves the index, and the customer can ask again.
returnRequestSchema.index(
  { orderId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: OPEN_RETURN_STATUSES } },
  },
);

// Guard 2: two requests can never be built on the same reading of the past. See
// requestReturn. It also finds the requests of one order.
returnRequestSchema.index({ orderId: 1, numberInOrder: 1 }, { unique: true });

// The lists, newest first, each one with exactly its sort, as on the order:
// GET /users/me/return-requests, then GET /admin/return-requests with a status
// and without one.
returnRequestSchema.index({ userId: 1, createdAt: -1, _id: -1 });
returnRequestSchema.index({ status: 1, createdAt: -1, _id: -1 });
returnRequestSchema.index({ createdAt: -1, _id: -1 });

export const ReturnRequest = mongoose.model(
  'ReturnRequest',
  returnRequestSchema,
);

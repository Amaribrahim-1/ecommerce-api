import mongoose from 'mongoose';
import { GOVERNORATES } from '../../common/constants/governorates.js';
import { ROLES } from '../../common/constants/roles.js';
import { wholeNumber } from '../../common/validators/wholeNumber.js';
import { CART_ITEMS_MAX } from '../cart/cart.constants.js';
import { COUPON_TYPES } from '../coupons/coupon.constants.js';
import {
  ORDER_CURRENCY,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from './order.constants.js';

// An order works like a printed receipt: it keeps a copy (snapshot) of the
// prices, the address and the coupon at the moment of buying, so a later change
// in the catalog, the account or the coupon never changes it.
// The copied fields are immutable. immutable on a whole array or sub-object
// only refuses replacing it; items[0].unitPrice could still change, so the
// fields inside are immutable too.
// The ids next to the copies (productId, variantId, couponId) are not for
// display: a cancellation needs them to give back the stock and the coupon use
// (P5-T05).

// An amount in integer piasters (EGP x 100), copied once and never changed.
const amount = (label, min = 0) => ({
  type: Number,
  required: true,
  immutable: true,
  min: [min, `${label} must be at least ${min}`],
  validate: wholeNumber(label),
});

// One line of the order. No _id: an order has one line per variant, like the
// cart, so variantId identifies it.
const orderItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      immutable: true,
    },
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Variant',
      required: true,
      immutable: true,
    },
    sku: { type: String, required: true, immutable: true },
    title: { type: String, required: true, immutable: true },
    // null when the variant has none, as in a cart line.
    size: { type: String, immutable: true },
    color: { type: String, immutable: true },
    unitPrice: amount('Unit price', 1),
    quantity: {
      type: Number,
      required: true,
      immutable: true,
      min: [1, 'Quantity must be at least 1'],
      validate: wholeNumber('Quantity'),
    },
    lineTotal: amount('Line total', 1),
  },
  { _id: false },
);

// Where the parcel goes. Its own schema, not the addressSchema of users: a
// receipt must not follow later changes there, and label and isDefault mean
// nothing here. No length limits: the address was checked when it was saved.
const orderAddressSchema = new mongoose.Schema(
  {
    recipientName: { type: String, required: true, immutable: true },
    phone: { type: String, required: true, immutable: true },
    governorate: {
      type: String,
      required: true,
      immutable: true,
      enum: GOVERNORATES,
    },
    city: { type: String, required: true, immutable: true },
    street: { type: String, required: true, immutable: true },
    building: { type: String, required: true, immutable: true },
    apartment: { type: String, immutable: true },
    notes: { type: String, immutable: true },
  },
  { _id: false },
);

// The three below are real sub-schemas, not plain objects inside orderSchema.
// Mongoose treats a plain nested object as always present, so its required
// fields would refuse every order without a coupon (Mongoose docs,
// "Subdocuments versus Nested Paths").

const orderCouponSchema = new mongoose.Schema(
  {
    couponId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Coupon',
      required: true,
      immutable: true,
    },
    code: { type: String, required: true, immutable: true },
    type: {
      type: String,
      required: true,
      immutable: true,
      enum: Object.values(COUPON_TYPES),
    },
    // As on the coupon: a percentage, or an amount in piasters.
    value: amount('Coupon value', 1),
  },
  { _id: false },
);

// Absent until the order is shipped (P6-T02).
const shipmentSchema = new mongoose.Schema(
  {
    carrier: String,
    trackingNote: String,
    shippedAt: Date,
    deliveredAt: Date,
  },
  { _id: false },
);

// Absent unless the order is cancelled (P5-T05, P6-T04).
const cancellationSchema = new mongoose.Schema(
  {
    cancelledAt: { type: Date, required: true },
    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    cancelledByRole: {
      type: String,
      required: true,
      enum: Object.values(ROLES),
    },
    reason: String,
  },
  { _id: false },
);

// One step of the journey: which status, when, and who. Entries are added and
// never changed.
const statusHistoryEntrySchema = new mongoose.Schema(
  {
    status: {
      type: String,
      required: true,
      immutable: true,
      enum: Object.values(ORDER_STATUSES),
    },
    // A function that asks for the time, not Date.now itself: that would keep the
    // real clock even when the seed sets another time (scripts/seed/clock.js).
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
    note: { type: String, immutable: true },
  },
  { _id: false },
);

const orderSchema = new mongoose.Schema(
  {
    // What people read and say on the phone, instead of _id. Made by
    // createOrderNumber. The unique index is what guarantees no two orders
    // share a number.
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      immutable: true,
    },

    // The receipt: copied when the order is placed, never changed.
    items: {
      type: [orderItemSchema],
      immutable: true,
      // An empty array passes `required`, so the count is checked here.
      validate: {
        validator: (items) =>
          items.length >= 1 && items.length <= CART_ITEMS_MAX,
        message: `An order must have 1 to ${CART_ITEMS_MAX} different items`,
      },
    },
    shippingAddress: {
      type: orderAddressSchema,
      required: true,
      immutable: true,
    },
    // null = no coupon, the same as in the quote.
    coupon: { type: orderCouponSchema, default: null, immutable: true },
    // Every amount comes from priceCart, never from the client.
    // total = subtotal - discount + shippingFee.
    subtotal: amount('Subtotal', 1),
    discount: amount('Discount'),
    shippingFee: amount('Shipping fee'),
    total: amount('Total'),
    currency: {
      type: String,
      required: true,
      immutable: true,
      enum: [ORDER_CURRENCY],
      default: ORDER_CURRENCY,
    },
    paymentMethod: {
      type: String,
      required: true,
      immutable: true,
      enum: Object.values(PAYMENT_METHODS),
    },

    // The journey: these change after the order is placed.
    status: {
      type: String,
      required: true,
      enum: Object.values(ORDER_STATUSES),
      default: ORDER_STATUSES.PENDING,
    },
    paymentStatus: {
      type: String,
      required: true,
      enum: Object.values(PAYMENT_STATUSES),
      default: PAYMENT_STATUSES.PENDING,
    },
    // When the cash was confirmed, and which staff member confirmed it. Absent
    // until then (P6-T03). The history of the money is here and in the audit
    // log; statusHistory is for the journey only.
    paidAt: Date,
    paymentConfirmedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    // Not filled by a default: whoever creates the order adds the first entry
    // (pending), because only the service knows who placed it.
    statusHistory: {
      type: [statusHistoryEntrySchema],
      validate: {
        validator: (entries) => entries.length >= 1,
        message: 'An order must have at least one status history entry',
      },
    },
    shipment: shipmentSchema,
    cancellation: cancellationSchema,
  },
  {
    timestamps: true,
    // __v hidden from responses, like on the other models.
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
  },
);

// GET /users/me/orders: the orders of one customer, newest first. userId comes
// first because the query asks for one exact value of it; the rest is exactly
// the list's sort (-createdAt -_id), so MongoDB reads the orders already sorted
// (MongoDB Manual, "Use Indexes to Sort Query Results").
// status is not in it: one customer has few orders, so checking the status of
// each one is cheap.
orderSchema.index({ userId: 1, createdAt: -1, _id: -1 });

// GET /admin/orders: the staff queue. Same idea: the status asked for comes first,
// then exactly the list's sort. With a few statuses ($in), MongoDB reads each one
// in order and merges them, so it still does not sort in memory (MongoDB Manual,
// "The ESR (Equality, Sort, Range) Guideline"). Read from its end, the same index
// gives newest first.
orderSchema.index({ status: 1, createdAt: 1, _id: 1 });
// The same list without a status: all orders, or the ones in a date range.
orderSchema.index({ createdAt: 1, _id: 1 });

export const Order = mongoose.model('Order', orderSchema);

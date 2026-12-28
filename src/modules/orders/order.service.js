import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { CART_LINE_ISSUES } from '../cart/cart.constants.js';
import { clearCart } from '../cart/cart.service.js';
import { takeOrderedStock } from '../catalog/stockAdjustment.service.js';
import { priceCart } from '../checkout/pricing.service.js';
import { countCouponUse } from '../coupons/coupon.service.js';
import { findAddressOrThrow } from '../users/address.service.js';
import {
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  PAYMENT_STATUS_LABELS,
} from './order.constants.js';
import { Order } from './order.model.js';
import { createOrderNumber } from './orderNumber.service.js';

// One whole order as its customer sees it. Every customer endpoint that returns
// an order uses it, so the order always has one shape.
// The fields are written one by one (unlike toStaffProduct): the order also
// holds staff ids (statusHistory.by, cancellation.cancelledBy), and a field
// added to the model later stays hidden until someone adds it here.
// byRole and cancelledByRole are enough to say "you" or "the store" did it.
// Every price is the copy saved with the order; the catalog is not read.
const toCustomerOrder = (order) => ({
  _id: order._id,
  orderNumber: order.orderNumber,
  createdAt: order.createdAt,
  status: order.status,
  statusLabel: ORDER_STATUS_LABELS[order.status],
  statusHistory: order.statusHistory.map((entry) => ({
    status: entry.status,
    statusLabel: ORDER_STATUS_LABELS[entry.status],
    at: entry.at,
    byRole: entry.byRole,
  })),
  paymentMethod: order.paymentMethod,
  paymentStatus: order.paymentStatus,
  paymentStatusLabel: PAYMENT_STATUS_LABELS[order.paymentStatus],
  items: order.items,
  shippingAddress: order.shippingAddress,
  coupon: order.coupon,
  subtotal: order.subtotal,
  discount: order.discount,
  shippingFee: order.shippingFee,
  total: order.total,
  currency: order.currency,
  // These two are absent until they happen: JSON leaves out undefined.
  shipment: order.shipment,
  cancellation: order.cancellation && {
    cancelledAt: order.cancellation.cancelledAt,
    cancelledByRole: order.cancellation.cancelledByRole,
    reason: order.cancellation.reason,
  },
});

// POST /orders: turns the customer's cart into an order. Every amount comes from
// priceCart, the same function as the quote, so the two totals are always equal.
// It also refuses an empty cart, a line that cannot be bought, a bad coupon and
// a governorate without delivery, so nothing is checked again here.
//
// Everything runs in one transaction: the order, the stock of every line, the
// coupon use and the empty cart are saved together, or none of them is. Same
// rules as the other transactions: { session } on every operation, one after the
// other, no catch inside (the throw is what undoes everything).
//
// The cart is read inside it too, and that matters. When another order changes
// the same cart, variant or coupon after our read, our write to it gets a write
// conflict, and transaction() runs the callback again with fresh data (MongoDB
// Manual, "In-progress Transactions and Write Conflicts"). So a double click
// finds an empty cart the second time, and does not make a second order.
// Because it may run more than once, nothing that cannot be undone (an email,
// for example) belongs inside.
// user: req.currentUser, loaded with its addresses.
export const placeOrder = async (user, data) => {
  // In memory only (the addresses are inside the user), so it needs no session.
  const address = findAddressOrThrow(user, data.addressId);

  return mongoose.connection.transaction(async (session) => {
    const quote = await priceCart(user, data, { session });

    // A price, the shipping fee or the coupon changed after the customer saw the
    // quote. Nothing is saved: they get the new total and decide again.
    if (data.expectedTotal !== quote.total) {
      throw new AppError('The total of your order has changed', 409, [
        { total: quote.total },
      ]);
    }

    // First, because the stock entries below need its _id. The order of the
    // writes makes no difference to the result: all are saved or none is.
    // create() needs the array form to accept options.
    const [order] = await Order.create(
      [
        {
          orderNumber: createOrderNumber(),
          userId: user._id,
          shippingAddress: address,
          // items, subtotal, coupon, discount, shippingFee, total and currency:
          // the same names as in the model. Extra keys inside them (issue, for
          // example) are not in the schema, so Mongoose drops them.
          ...quote,
          paymentMethod: data.paymentMethod,
          statusHistory: [
            { status: ORDER_STATUSES.PENDING, by: user._id, byRole: user.role },
          ],
        },
      ],
      { session },
    );

    // One line after the other, not Promise.all: parallel operations are not
    // supported inside a transaction (Mongoose docs, "Note About Parallelism in
    // Transactions").
    for (const { variantId, title, quantity } of quote.items) {
      const { isTaken, availableQuantity } = await takeOrderedStock(
        user,
        { variantId, quantity, orderId: order._id },
        { session },
      );

      // Rare: priceCart has already refused a line that is short of stock. Same
      // shape as its answer, so the client handles both the same way.
      if (!isTaken) {
        throw new AppError(`Not enough stock left for ${title}`, 409, [
          {
            variantId,
            issue: CART_LINE_ISSUES.INSUFFICIENT_STOCK,
            availableQuantity,
          },
        ]);
      }
    }

    if (quote.coupon) await countCouponUse(quote.coupon.couponId, { session });

    await clearCart(user._id, { session });

    return toCustomerOrder(order);
  });
};

// One row of the orders list: enough to recognise the order and see where it is.
// The rest is for the order's own page.
// A new plain object, not a field added to the document: statusLabel is not in
// the schema, so Mongoose would leave it out of the JSON.
const toOrderSummary = (order) => ({
  _id: order._id,
  orderNumber: order.orderNumber,
  createdAt: order.createdAt,
  status: order.status,
  statusLabel: ORDER_STATUS_LABELS[order.status],
  // An order always has at least one item (order.model.js).
  firstItemTitle: order.items[0].title,
  // Different products, not units: 2 pairs of one shoe count as 1.
  itemCount: order.items.length,
  total: order.total,
});

// GET /users/me/orders: one page of the customer's own orders, newest first,
// plus the total for the same filter. userId is always in the filter, so nobody
// else's order can come back. Returns data only; the controller builds "meta".
export const listMyOrders = async (userId, { status, page, limit }) => {
  const skip = (page - 1) * limit;

  // status is added only when it was sent. { status: undefined } would reach
  // MongoDB as null, and no order has that, so the list would be empty.
  const filter = { userId };
  if (status !== undefined) filter.status = status;

  // _id breaks ties, so no order repeats or goes missing between pages.
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit),
    Order.countDocuments(filter),
  ]);

  return { orders: orders.map(toOrderSummary), total };
};

// GET /users/me/orders/:id. The order is asked for by its id and its owner
// together, so another customer's order is never loaded. "Not found" and "not
// yours" give the same 404, which never reveals that the id exists.
export const getMyOrder = async (userId, orderId) => {
  const order = await Order.findOne({ _id: orderId, userId });
  if (!order) throw new AppError('Order not found', 404);

  return toCustomerOrder(order);
};

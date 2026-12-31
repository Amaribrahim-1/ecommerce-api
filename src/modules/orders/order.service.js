import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { escapeRegex } from '../../common/utils/escapeRegex.js';
import { config } from '../../config/index.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
} from '../audit/auditLog.constants.js';
import { recordAudit } from '../audit/auditLog.service.js';
import { CART_LINE_ISSUES } from '../cart/cart.constants.js';
import { clearCart } from '../cart/cart.service.js';
import {
  returnOrderedStock,
  takeOrderedStock,
} from '../catalog/stockAdjustment.service.js';
import { priceCart } from '../checkout/pricing.service.js';
import { countCouponUse, releaseCouponUse } from '../coupons/coupon.service.js';
import { findAddressOrThrow } from '../users/address.service.js';
import { findUserIdByEmail } from '../users/user.service.js';
import {
  CANCELLABLE_STATUSES,
  CUSTOMER_CANCELLABLE_STATUSES,
  NEXT_ORDER_STATUS,
  ORDER_QUEUE_SORTS,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUSES,
} from './order.constants.js';
import { Order } from './order.model.js';
import { sendOrderEmail } from './orderEmail.service.js';
import { createOrderNumber } from './orderNumber.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// The last moment a return can be requested. It is here and not in the returns
// module, because the customer sees it on the order, and returns already imports
// orders: the other direction would be a circle. requestReturn reads it from the
// answer of getMyOrder, so the date on the screen is the date that is checked.
// undefined = not delivered yet, or moved to delivered by hand in the database.
// Whole days of 24 hours from the moment of delivery, so the API still has no
// opinion about when a day starts in Cairo.
const getReturnDeadline = ({ shipment }) =>
  shipment?.deliveredAt &&
  new Date(shipment.deliveredAt.getTime() + config.returns.windowDays * DAY_MS);

// One step of the journey, without the id of who did it.
const toHistoryEntry = (entry) => ({
  status: entry.status,
  statusLabel: ORDER_STATUS_LABELS[entry.status],
  at: entry.at,
  byRole: entry.byRole,
});

// One whole order as its customer sees it. Every customer endpoint that returns
// an order uses it, so the order always has one shape.
// The fields are written one by one (unlike toStaffProduct): the order also
// holds staff ids (statusHistory.by, cancellation.cancelledBy,
// paymentConfirmedBy), and a field added to the model later stays hidden until
// someone adds it here.
// byRole and cancelledByRole are enough to say "you" or "the store" did it.
// Every price is the copy saved with the order; the catalog is not read.
const toCustomerOrder = (order) => ({
  _id: order._id,
  orderNumber: order.orderNumber,
  createdAt: order.createdAt,
  status: order.status,
  statusLabel: ORDER_STATUS_LABELS[order.status],
  statusHistory: order.statusHistory.map(toHistoryEntry),
  paymentMethod: order.paymentMethod,
  paymentStatus: order.paymentStatus,
  paymentStatusLabel: PAYMENT_STATUS_LABELS[order.paymentStatus],
  // Absent until the cash is confirmed (markOrderPaid).
  paidAt: order.paidAt,
  items: order.items,
  shippingAddress: order.shippingAddress,
  coupon: order.coupon,
  subtotal: order.subtotal,
  discount: order.discount,
  shippingFee: order.shippingFee,
  total: order.total,
  currency: order.currency,
  // These three are absent until they happen: JSON leaves out undefined.
  shipment: order.shipment,
  returnableUntil: getReturnDeadline(order),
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
// Because it may run more than once, nothing that cannot be undone belongs
// inside. So the confirmation email is sent after it, and without await: see
// sendOrderEmail.
// user: req.currentUser, loaded with its addresses.
export const placeOrder = async (user, data) => {
  // In memory only (the addresses are inside the user), so it needs no session.
  const address = findAddressOrThrow(user, data.addressId);

  const placedOrder = await mongoose.connection.transaction(async (session) => {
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

  sendOrderEmail(ORDER_STATUSES.PENDING, placedOrder, user);

  return placedOrder;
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

// Called only after a conditional update (cancelOrder, moveOrder) matched nothing,
// to choose the answer. The update has already refused, so this read decides
// nothing. For a customer, orderFilter holds the owner too, so "not found" and
// "not yours" give the same 404, and they never learn the state of another order.
const explainRefusedChange = async (orderFilter, session) => {
  const order = await Order.findOne(orderFilter)
    .select('status')
    .session(session);
  if (!order) return new AppError('Order not found', 404);

  return new AppError(
    `This step is not allowed now; the order status is "${ORDER_STATUS_LABELS[order.status]}"`,
    409,
  );
};

// One order with its customer's contact data in userId, as toStaffOrder needs it.
// null when there is no such order.
// A function that changes an order calls this as the last step of its transaction,
// with the session (without it, the read would still see the old status). If it
// were after the transaction and failed, the change would stay, but the client
// would get an error and the customer would never get the email: a second try is
// refused, because the order has already moved. Inside, everything is undone and
// the second try works.
const findOrderWithCustomer = (orderId, { session = null } = {}) =>
  Order.findById(orderId)
    .populate({ path: 'userId', select: 'name email phone' })
    .session(session);

// Cancels one order, for whoever may do it. It knows nothing about roles: the
// caller says which order (orderFilter) and from which statuses
// (allowedStatuses). The callers are cancelMyOrder (the customer) and
// cancelOrderAsStaff.
// Everything is saved together or not at all; same rules as placeOrder.
// actor: who cancels, written on the order and in the audit log.
// Returns the order document after the change, with the customer in userId; the
// caller shapes the answer.
const cancelOrder = async (actor, orderFilter, { allowedStatuses, reason }) =>
  mongoose.connection.transaction(async (session) => {
    const now = new Date();

    // "Is it still allowed?" is a condition in the filter, checked by MongoDB in
    // the same step as the change. With a read and an if before it, two clicks
    // at the same moment would both see "pending" and both cancel.
    // returnDocument 'before': the audit log needs the old status, and more than
    // one is allowed. So this is the order BEFORE the change; never return it.
    const oldOrder = await Order.findOneAndUpdate(
      { ...orderFilter, status: { $in: allowedStatuses } },
      {
        $set: {
          status: ORDER_STATUSES.CANCELLED,
          // The order was never delivered, so no cash was collected.
          paymentStatus: PAYMENT_STATUSES.VOIDED,
          cancellation: {
            cancelledAt: now,
            cancelledBy: actor._id,
            cancelledByRole: actor.role,
            reason,
          },
        },
        // $push adds to the history; the old entries stay as they are.
        $push: {
          statusHistory: {
            status: ORDER_STATUSES.CANCELLED,
            at: now,
            by: actor._id,
            byRole: actor.role,
          },
        },
      },
      { returnDocument: 'before', runValidators: true, session },
    );

    // null = the filter matched nothing. That is not an error by itself, so we
    // throw: nothing below may run for an order that was not cancelled just now.
    // This is what gives the stock back only once: a second click stops here.
    if (!oldOrder) throw await explainRefusedChange(orderFilter, session);

    // Give back what placeOrder took. The items and the coupon never change, so
    // the old order is fine here. One line after the other, as in placeOrder.
    for (const { variantId, quantity } of oldOrder.items) {
      await returnOrderedStock(
        actor,
        { variantId, quantity, orderId: oldOrder._id },
        { session },
      );
    }
    if (oldOrder.coupon) {
      await releaseCouponUse(oldOrder.coupon.couponId, { session });
    }

    // Two entries: the journey and the money are two separate states.
    await recordAudit(
      {
        actor,
        action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
        entityType: AUDIT_ENTITY_TYPES.ORDER,
        entityId: oldOrder._id,
        before: { status: oldOrder.status },
        after: { status: ORDER_STATUSES.CANCELLED },
      },
      { session },
    );
    await recordAudit(
      {
        actor,
        action: AUDIT_ACTIONS.ORDER_PAYMENT_STATUS_CHANGED,
        entityType: AUDIT_ENTITY_TYPES.ORDER,
        entityId: oldOrder._id,
        before: { paymentStatus: oldOrder.paymentStatus },
        after: { paymentStatus: PAYMENT_STATUSES.VOIDED },
      },
      { session },
    );

    // Only for the answer: oldOrder still shows the old status. See
    // findOrderWithCustomer for why it is read in here.
    return findOrderWithCustomer(oldOrder._id, { session });
  });

// POST /users/me/orders/:id/cancel. The customer's rules: only their own order
// (userId in the filter, as in getMyOrder), and only before the store starts
// preparing it.
// user: req.currentUser. reason: undefined when the customer gave none.
export const cancelMyOrder = async (user, orderId, reason) => {
  const cancelledOrder = await cancelOrder(
    user,
    { _id: orderId, userId: user._id },
    { allowedStatuses: CUSTOMER_CANCELLABLE_STATUSES, reason },
  );
  const order = toCustomerOrder(cancelledOrder);

  // After the transaction and without await: see sendOrderEmail.
  sendOrderEmail(ORDER_STATUSES.CANCELLED, order, user);

  return order;
};

// One row of the staff queue: the customer's row, plus what staff need to choose
// the next order. The phone and the email are personal data, so they show only
// when one order is opened (toStaffOrder).
// order.userId must be populated with the name: it holds the customer here, not
// an id. null = the account no longer exists (Mongoose docs, "What If There's No
// Foreign Document?").
const toStaffOrderSummary = (order) => ({
  ...toOrderSummary(order),
  paymentStatus: order.paymentStatus,
  paymentStatusLabel: PAYMENT_STATUS_LABELS[order.paymentStatus],
  customer: order.userId && {
    _id: order.userId._id,
    name: order.userId.name,
  },
  governorate: order.shippingAddress.governorate,
});

// GET /admin/orders: one page of the orders of every customer, plus the total for
// the same filter. query is already checked and always holds a sort. Who may ask
// is decided by the route (authorize); nothing here limits it to one customer.
export const listOrders = async (query) => {
  const { status, paymentStatus, orderNumber, from, to } = query;
  const { email, customerId, sort, page, limit } = query;

  // Keys are added only when the filter is used.
  const filter = {};
  if (status) filter.status = { $in: status };
  if (paymentStatus) filter.paymentStatus = paymentStatus;
  // A part of the number, anywhere in it. This cannot use an index well (MongoDB
  // Manual, "$regex"); accepted, because staff search one order at a time.
  if (orderNumber) filter.orderNumber = { $regex: escapeRegex(orderNumber) };

  // Date range on createdAt, both ends inclusive, as in the audit log.
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = from;
    if (to) filter.createdAt.$lte = to;
  }

  // Which customer: by id or by email. Both write filter.userId, so the Zod schema
  // refuses them together.
  if (customerId) filter.userId = customerId;
  // An order holds the customer's id, not the email, so the email is turned into
  // an id first. The whole email, so it is one customer at most: a part such as
  // "gmail" would match thousands of accounts, and all their ids would go into
  // the filter. No such account = no orders, not an error.
  if (email) {
    const emailOwnerId = await findUserIdByEmail(email);
    if (!emailOwnerId) return { orders: [], total: 0 };
    filter.userId = emailOwnerId;
  }

  const skip = (page - 1) * limit;

  // populate reads the customers of the whole page in one more query, not one
  // query for each order.
  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort(ORDER_QUEUE_SORTS[sort])
      .skip(skip)
      .limit(limit)
      .populate({ path: 'userId', select: 'name' }),
    Order.countDocuments(filter),
  ]);

  return { orders: orders.map(toStaffOrderSummary), total };
};

// What staff can do with this order now, as the state it would move to: the next
// status, 'paid' or 'cancelled'. The client shows a button for each one, so the
// rules stay here and the client needs no copy of them.
// pending -> ['accepted', 'cancelled'], delivered and unpaid -> ['paid'],
// cancelled -> [].
// Only advice for the screen, never the guard: the order can change after it was
// read, so every action checks again inside its own update (P6-T02 to P6-T04).
const getAllowedActions = (order) => {
  const actions = [];

  const nextStatus = NEXT_ORDER_STATUS[order.status];
  if (nextStatus) actions.push(nextStatus);

  // Cash is confirmed only after the parcel was handed over.
  const isCashToConfirm =
    order.status === ORDER_STATUSES.DELIVERED &&
    order.paymentMethod === PAYMENT_METHODS.COD &&
    order.paymentStatus === PAYMENT_STATUSES.PENDING;
  if (isCashToConfirm) actions.push(PAYMENT_STATUSES.PAID);

  if (CANCELLABLE_STATUSES.includes(order.status)) {
    actions.push(ORDER_STATUSES.CANCELLED);
  }

  return actions;
};

// One whole order as staff see it: everything the customer sees, plus who the
// customer is, which staff member did each step, and what can be done now.
// Built on toCustomerOrder, so a field added there shows here too.
// order.userId must be populated, as in toStaffOrderSummary.
const toStaffOrder = (order) => ({
  ...toCustomerOrder(order),
  customer: order.userId && {
    _id: order.userId._id,
    name: order.userId.name,
    email: order.userId.email,
    phone: order.userId.phone,
  },
  // These two replace the customer's versions, which hide the staff ids.
  statusHistory: order.statusHistory.map((entry) => ({
    ...toHistoryEntry(entry),
    by: entry.by,
  })),
  cancellation: order.cancellation,
  // Not in the customer's version at all: the customer sees paidAt only.
  paymentConfirmedBy: order.paymentConfirmedBy,
  allowedActions: getAllowedActions(order),
});

// GET /admin/orders/:id. Any customer's order, so the id alone finds it.
export const getOrder = async (orderId) => {
  const order = await findOrderWithCustomer(orderId);
  if (!order) throw new AppError('Order not found', 404);

  return toStaffOrder(order);
};

// POST /admin/orders/:id/cancel. The staff's rules for cancelOrder: any
// customer's order (the id alone), and from packing too, until it is shipped.
// Every unit goes back to the stock, a damaged one included: it is taken out
// afterwards with a stock adjustment (reason: damaged).
// actor: the staff member. reason: always there (cancelOrderSchema).
export const cancelOrderAsStaff = async (actor, orderId, reason) => {
  const cancelledOrder = await cancelOrder(
    actor,
    { _id: orderId },
    { allowedStatuses: CANCELLABLE_STATUSES, reason },
  );
  const order = toStaffOrder(cancelledOrder);

  // The email goes to the customer, not to the staff member who cancelled.
  sendOrderEmail(ORDER_STATUSES.CANCELLED, order, order.customer);

  return order;
};

// Moves one order a single step forward. fromStatus is the status the order must
// be in now; where it goes comes from NEXT_ORDER_STATUS, the only list of moves.
// So an order can never skip a step or go back.
// The change and its audit entry are saved together or not at all; same rules as
// placeOrder.
// actor: the staff member, written in the history and in the audit log.
// extraFields: what else this step saves, in the same update as the status. This
// function does not know what they mean; the caller does.
// now: a step that saves its own time sends it, so that time and the one in the
// history are the same moment.
const moveOrder = async (
  actor,
  orderId,
  fromStatus,
  { extraFields = {}, now = new Date() } = {},
) => {
  const toStatus = NEXT_ORDER_STATUS[fromStatus];

  const movedOrder = await mongoose.connection.transaction(async (session) => {
    // As in cancelOrder, the check is inside the filter. When two staff members
    // press the same button together, the second one finds no order in
    // fromStatus any more.
    // No returnDocument: only one status is allowed here, so the old one is
    // already known (fromStatus). The result only says whether it matched.
    const matchedOrder = await Order.findOneAndUpdate(
      { _id: orderId, status: fromStatus },
      {
        // status is last, so extraFields can never replace it.
        $set: { ...extraFields, status: toStatus },
        $push: {
          statusHistory: {
            status: toStatus,
            at: now,
            by: actor._id,
            byRole: actor.role,
          },
        },
      },
      { runValidators: true, session },
    );

    // Before the audit entry: a move that did not happen must not be recorded.
    if (!matchedOrder) {
      throw await explainRefusedChange({ _id: orderId }, session);
    }

    await recordAudit(
      {
        actor,
        action: AUDIT_ACTIONS.ORDER_STATUS_CHANGED,
        entityType: AUDIT_ENTITY_TYPES.ORDER,
        entityId: orderId,
        before: { status: fromStatus },
        after: { status: toStatus },
      },
      { session },
    );

    return findOrderWithCustomer(orderId, { session });
  });
  const order = toStaffOrder(movedOrder);

  // Every move asks; only shipped and delivered have an email. After the
  // transaction and without await: see sendOrderEmail.
  sendOrderEmail(toStatus, order, order.customer);

  return order;
};

// The staff steps, one for each button. Each one only says where it starts.
export const acceptOrder = (actor, orderId) =>
  moveOrder(actor, orderId, ORDER_STATUSES.PENDING);

export const packOrder = (actor, orderId) =>
  moveOrder(actor, orderId, ORDER_STATUSES.ACCEPTED);

// The parcel left with the courier. shipment: { carrier, trackingNote }, both
// optional: Mongoose drops undefined from an update (Mongoose docs, "Undefined
// Values in Updates"), so what was not sent is not stored.
export const shipOrder = (actor, orderId, { carrier, trackingNote }) => {
  const now = new Date();

  return moveOrder(actor, orderId, ORDER_STATUSES.PACKING, {
    now,
    extraFields: {
      'shipment.carrier': carrier,
      'shipment.trackingNote': trackingNote,
      'shipment.shippedAt': now,
    },
  });
};

// The customer has the parcel. The payment stays pending: confirming the cash is
// its own action (markOrderPaid).
// The path 'shipment.deliveredAt', not a whole shipment object: $set with an
// object replaces all of it, and the carrier and shippedAt would be lost
// (MongoDB Manual, "$set").
export const deliverOrder = (actor, orderId) => {
  const now = new Date();

  return moveOrder(actor, orderId, ORDER_STATUSES.SHIPPED, {
    now,
    extraFields: { 'shipment.deliveredAt': now },
  });
};

// Called only after markOrderPaid matched nothing, to choose the answer. Its own
// function, because explainRefusedChange tells only the order status: for an
// order that is already paid it would say "Delivered", which is not the reason.
const explainRefusedPayment = async (orderId, session) => {
  const order = await Order.findById(orderId)
    .select('status paymentStatus')
    .session(session);
  if (!order) return new AppError('Order not found', 404);

  if (order.paymentStatus === PAYMENT_STATUSES.PAID) {
    return new AppError('The payment of this order is already confirmed', 409);
  }

  return new AppError(
    `Payment can be confirmed only after delivery; the order status is "${ORDER_STATUS_LABELS[order.status]}"`,
    409,
  );
};

// POST /admin/orders/:id/mark-paid. The courier handed over the cash of a
// delivered order. Not moveOrder: the order itself does not move, so status and
// statusHistory stay as they are.
// The change and its audit entry are saved together or not at all; same rules as
// placeOrder.
// actor: the staff member who confirms, kept on the order and in the audit log.
export const markOrderPaid = async (actor, orderId) => {
  const paidOrder = await mongoose.connection.transaction(async (session) => {
    // The same three conditions as in getAllowedActions, which is only advice for
    // the screen. Here they are the guard: of two clicks, the second one finds no
    // unpaid order any more, so the first paidAt is never replaced.
    const matchedOrder = await Order.findOneAndUpdate(
      {
        _id: orderId,
        status: ORDER_STATUSES.DELIVERED,
        paymentMethod: PAYMENT_METHODS.COD,
        paymentStatus: PAYMENT_STATUSES.PENDING,
      },
      {
        $set: {
          paymentStatus: PAYMENT_STATUSES.PAID,
          paidAt: new Date(),
          paymentConfirmedBy: actor._id,
        },
      },
      { runValidators: true, session },
    );

    // Before the audit entry: a payment that was not confirmed just now must not
    // be recorded.
    if (!matchedOrder) throw await explainRefusedPayment(orderId, session);

    await recordAudit(
      {
        actor,
        action: AUDIT_ACTIONS.ORDER_PAYMENT_STATUS_CHANGED,
        entityType: AUDIT_ENTITY_TYPES.ORDER,
        entityId: orderId,
        before: { paymentStatus: PAYMENT_STATUSES.PENDING },
        after: { paymentStatus: PAYMENT_STATUSES.PAID },
      },
      { session },
    );

    return findOrderWithCustomer(orderId, { session });
  });

  return toStaffOrder(paidOrder);
};

// Did the store record the money of this order? Asked by confirmRefund (returns).
// Use the answer in an if: exists() gives { _id } or null.
export const isOrderPaid = async (orderId, { session }) => {
  return await Order.exists({
    _id: orderId,
    paymentStatus: PAYMENT_STATUSES.PAID,
  }).session(session);
};

// The payment status of each of these orders, as a Map of orderId -> status. One
// query, for a whole page of return requests (returns).
export const findPaymentStatuses = async (orderIds) => {
  const orders = await Order.find({ _id: { $in: orderIds } })
    .select('paymentStatus')
    .lean();

  return new Map(
    orders.map(({ _id, paymentStatus }) => [String(_id), paymentStatus]),
  );
};

// Is one of these variants in an order that can still be cancelled? Asked by
// deleteProduct (catalog), so what "can still be cancelled" means stays here.
// Use the answer in an if: exists() gives { _id } or null.
// 'items.variantId' means "in any line of the order" (MongoDB Manual, "Query an
// Array of Embedded Documents"). No index on it: deleting a product is rare.
// session is required: the check and the delete are one transaction.
export const hasCancellableOrder = async (variantIds, { session }) => {
  return await Order.exists({
    status: { $in: CANCELLABLE_STATUSES },
    'items.variantId': { $in: variantIds },
  }).session(session);
};

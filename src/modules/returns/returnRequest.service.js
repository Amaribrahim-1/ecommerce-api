import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
} from '../audit/auditLog.constants.js';
import { recordAudit } from '../audit/auditLog.service.js';
import { STOCK_REASONS } from '../audit/auditLog.constants.js';
import { returnOrderedStock } from '../catalog/stockAdjustment.service.js';
import { ORDER_STATUSES } from '../orders/order.constants.js';
import {
  findPaymentStatuses,
  getMyOrder,
  isOrderPaid,
} from '../orders/order.service.js';
import {
  OPEN_RETURN_STATUSES,
  PREVIOUS_RETURN_STATUS,
  REFUND_STATUS_LABELS,
  REFUND_STATUSES,
  RETURN_STATUS_LABELS,
  RETURN_STATUSES,
} from './returnRequest.constants.js';
import { ReturnRequest } from './returnRequest.model.js';

// This module reads orders and never writes to them. The dependency goes one way:
// returns -> orders. So the last day of a return is calculated in orders
// (returnableUntil), and not here.

// One step, without the id of who did it.
const toHistoryEntry = (entry) => ({
  status: entry.status,
  statusLabel: RETURN_STATUS_LABELS[entry.status],
  at: entry.at,
  byRole: entry.byRole,
});

// One request as its customer sees it. Written field by field, as in
// toCustomerOrder: the history holds staff ids, and a field added to the model
// later stays hidden until someone adds it here.
const toCustomerReturnRequest = (returnRequest) => ({
  _id: returnRequest._id,
  orderId: returnRequest.orderId,
  orderNumber: returnRequest.orderNumber,
  items: returnRequest.items,
  reason: returnRequest.reason,
  status: returnRequest.status,
  statusLabel: RETURN_STATUS_LABELS[returnRequest.status],
  // Absent unless the request was rejected: JSON leaves out undefined.
  rejectionReason: returnRequest.rejectionReason,
  refundStatus: returnRequest.refundStatus,
  refundStatusLabel: REFUND_STATUS_LABELS[returnRequest.refundStatus],
  refundAmount: returnRequest.refundAmount,
  // Absent until the items are received.
  restocked: returnRequest.restocked,
  statusHistory: returnRequest.statusHistory.map(toHistoryEntry),
  createdAt: returnRequest.createdAt,
  updatedAt: returnRequest.updatedAt,
});

// What toStaffReturnRequest needs in userId.
const CUSTOMER_CONTACT = { path: 'userId', select: 'name email phone' };

// One request as staff see it: the same, plus who asked, which staff member did
// each step, and whether the order is paid (only a paid order can be refunded). The phone is here even in the list, unlike the orders queue:
// staff call the customer to collect the items, and a request has no page of its
// own. userId must be populated; null = the account no longer exists.
const toStaffReturnRequest = (returnRequest, paymentStatuses) => ({
  ...toCustomerReturnRequest(returnRequest),
  // null: the order no longer exists.
  orderPaymentStatus:
    paymentStatuses.get(String(returnRequest.orderId)) ?? null,
  customer: returnRequest.userId && {
    _id: returnRequest.userId._id,
    name: returnRequest.userId.name,
    email: returnRequest.userId.email,
    phone: returnRequest.userId.phone,
  },
  statusHistory: returnRequest.statusHistory.map((entry) => ({
    ...toHistoryEntry(entry),
    by: entry.by,
  })),
});

// Staff views of several requests, with one query for their orders.
const toStaffReturnRequests = async (returnRequests) => {
  const paymentStatuses = await findPaymentStatuses(
    returnRequests.map(({ orderId }) => orderId),
  );

  return returnRequests.map((returnRequest) =>
    toStaffReturnRequest(returnRequest, paymentStatuses),
  );
};

// 409 unless the order was delivered and its return window is still open.
const ensureReturnable = (order) => {
  if (order.status !== ORDER_STATUSES.DELIVERED) {
    throw new AppError('Only a delivered order can be returned', 409);
  }

  // Only an order that was moved to delivered by hand in the database. We cannot
  // know if it is too late, so a person decides.
  if (!order.returnableUntil) {
    throw new AppError(
      'We do not know when this order was delivered; please contact the store to return it',
      409,
    );
  }

  if (new Date() > order.returnableUntil) {
    throw new AppError('The return window of this order has closed', 409);
  }
};

// The line of the order for one variant, or undefined. An order has one line per
// variant (order.model.js), so the first match is the only one.
const findOrderLine = (order, variantId) =>
  order.items.find((line) => line.variantId.equals(variantId));

// 400 when an item is not in the order, or is more than what was bought. The same
// shape as an answer of the validation middleware, so the client reads both the
// same way.
const ensureBought = (order, items) => {
  const details = items.flatMap(({ variantId, quantity }, index) => {
    const bought = findOrderLine(order, variantId)?.quantity ?? 0;
    if (quantity <= bought) return [];

    return [
      {
        location: 'body',
        path: `items.${index}.quantity`,
        message:
          bought > 0
            ? `You bought only ${bought}`
            : 'This item is not in the order',
      },
    ];
  });

  if (details.length > 0) {
    throw new AppError('Invalid request data.', 400, details);
  }
};

// 409 when this request, together with the earlier ones, would give back more
// units than were bought. Every request counts except a rejected one: its items
// stayed with the customer.
// 409, not 400: the request itself is fine, and it would have passed before the
// earlier return.
const ensureUnitsLeft = (order, items, previousRequests) => {
  const returnedItems = previousRequests
    .filter(({ status }) => status !== RETURN_STATUSES.REJECTED)
    .flatMap((returnRequest) => returnRequest.items);

  for (const { variantId, quantity } of items) {
    const { title, quantity: bought } = findOrderLine(order, variantId);
    const returned = returnedItems
      .filter((item) => item.variantId.equals(variantId))
      .reduce((sum, item) => sum + item.quantity, 0);
    const returnableQuantity = bought - returned;

    if (quantity > returnableQuantity) {
      throw new AppError(
        returnableQuantity > 0
          ? `You can return only ${returnableQuantity} more of ${title}`
          : `You already returned all your units of ${title}`,
        409,
        [{ variantId, returnableQuantity }],
      );
    }
  }
};

const createOpenRequestError = () =>
  new AppError('This order already has an open return request', 409);

// The money these items cost the customer: their price minus their share of the
// discount. Rounded down, so several returns of one order never add up to more
// than was paid. The delivery fee is not given back.
const calculateRefundAmount = (order, items) => {
  const value = items.reduce(
    (sum, { variantId, quantity }) =>
      sum + findOrderLine(order, variantId).unitPrice * quantity,
    0,
  );

  return Math.floor(
    (value * (order.subtotal - order.discount)) / order.subtotal,
  );
};

// The number of the next request of an order. One more than the highest, not the
// count: if a request is ever deleted by hand in the database, the count would
// give a number that is taken, and this order could never be returned again.
const getNextNumber = (previousRequests) =>
  Math.max(0, ...previousRequests.map(({ numberInOrder }) => numberInOrder)) +
  1;

// POST /users/me/orders/:id/return-requests. Only records the wish: the order,
// its payment and the stock stay as they are.
// user: req.currentUser. getMyOrder answers 404 for another customer's order.
//
// The checks read the earlier requests, and the insert comes after them. In
// between, another request of the same order can be created, so two unique
// indexes guard the insert itself:
// - Still open? The index on open requests refuses ours.
// - Already closed again (created, approved and received in that moment)? The
//   first index does not see it, but it holds the number we are about to use, so
//   the second one refuses ours. Without it, more units than bought could come
//   back. A number is free only if nobody was added since our read, because
//   requests are never deleted.
// Nothing else can make the count too low: a request that already exists can only
// be rejected, which frees units.
// No transaction: one document is written. And a transaction would not help: the
// read would not notice a new document either.
export const requestReturn = async (user, orderId, { items, reason }) => {
  const order = await getMyOrder(user._id, orderId);
  ensureReturnable(order);
  ensureBought(order, items);

  const previousRequests = await ReturnRequest.find({ orderId: order._id });
  // Before the units check, which would say "already returned" about items that
  // are only waiting for an answer.
  if (
    previousRequests.some(({ status }) => OPEN_RETURN_STATUSES.includes(status))
  ) {
    throw createOpenRequestError();
  }
  ensureUnitsLeft(order, items, previousRequests);

  try {
    const returnRequest = await ReturnRequest.create({
      orderId: order._id,
      orderNumber: order.orderNumber,
      numberInOrder: getNextNumber(previousRequests),
      userId: user._id,
      // Only ids and quantities come from the client. The texts are the order's.
      items: items.map(({ variantId, quantity }) => {
        const { sku, title, size, color } = findOrderLine(order, variantId);
        return { variantId, sku, title, size, color, quantity };
      }),
      reason,
      refundAmount: calculateRefundAmount(order, items),
      statusHistory: [
        { status: RETURN_STATUSES.REQUESTED, by: user._id, byRole: user.role },
      ],
    });

    return toCustomerReturnRequest(returnRequest);
  } catch (err) {
    // 11000 = one of the two indexes refused: another request of this order was
    // made a moment ago. The global handler would say "A record with this orderId
    // already exists", which tells the customer nothing.
    if (err.code !== 11000) throw err;
    // The index on the number: the other request may be closed already, so we do
    // not say that one is open. Trying again gives the exact answer.
    if (err.keyPattern?.numberInOrder) {
      throw new AppError(
        'Another return request for this order was made a moment ago; please try again',
        409,
      );
    }
    throw createOpenRequestError();
  }
};

// One page of requests, newest first, plus the total for the same filter. _id
// breaks ties, so no request repeats or goes missing between pages.
const findPage = (filter, { page, limit }) =>
  Promise.all([
    ReturnRequest.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    ReturnRequest.countDocuments(filter),
  ]);

// GET /users/me/return-requests. userId is always in the filter, so the orderId
// of another customer gives an empty list: it does not say that the order exists.
export const listMyReturnRequests = async (
  userId,
  { orderId, page, limit },
) => {
  // Keys are added only when the filter is used.
  const filter = { userId };
  if (orderId) filter.orderId = orderId;

  const [returnRequests, total] = await findPage(filter, { page, limit });

  return { returnRequests: returnRequests.map(toCustomerReturnRequest), total };
};

// GET /admin/return-requests: the requests of every customer. Who may ask is
// decided by the route.
export const listReturnRequests = async ({ status, page, limit }) => {
  const filter = {};
  if (status) filter.status = status;

  const [returnRequests, total] = await findPage(filter, { page, limit });
  // The customers of the whole page in one more query, not one for each request.
  await ReturnRequest.populate(returnRequests, CUSTOMER_CONTACT);

  return {
    returnRequests: await toStaffReturnRequests(returnRequests),
    total,
  };
};

// Called only after a conditional update matched nothing, to choose the answer.
// The update has already refused, so this read decides nothing.
// getMessage: gets the request, and says why this change is not possible.
const explainRefusedChange = async (returnRequestId, getMessage, session) => {
  const returnRequest = await ReturnRequest.findById(returnRequestId)
    .select('status refundStatus')
    .session(session);
  if (!returnRequest) return new AppError('Return request not found', 404);

  return new AppError(getMessage(returnRequest), 409);
};

// Moves the goods one step: requested -> approved or rejected, and
// approved -> received. rejectionReason: only with rejected, restock: only with
// received (Zod checked both).
// The change and its audit entries are saved together or not at all; same rules
// as placeOrder.
const moveReturnRequest = async (
  actor,
  returnRequestId,
  { status: toStatus, rejectionReason, restock = true },
) => {
  const fromStatus = PREVIOUS_RETURN_STATUS[toStatus];
  // The items are back, so now the store owes the money. They go back on sale
  // too, unless the staff member says they cannot be sold (restock: false).
  const isReceived = toStatus === RETURN_STATUSES.RECEIVED;

  return mongoose.connection.transaction(async (session) => {
    // "Is this move allowed?" is a condition in the filter, checked by MongoDB in
    // the same step as the change. When one staff member approves and another one
    // rejects at the same moment, the second finds no request in fromStatus.
    const returnRequest = await ReturnRequest.findOneAndUpdate(
      { _id: returnRequestId, status: fromStatus },
      {
        $set: {
          status: toStatus,
          // Mongoose drops undefined from an update, so nothing empty is stored.
          rejectionReason,
          ...(isReceived && {
            refundStatus: REFUND_STATUSES.PENDING,
            restocked: restock,
          }),
        },
        $push: {
          statusHistory: {
            status: toStatus,
            at: new Date(),
            by: actor._id,
            byRole: actor.role,
          },
        },
      },
      { returnDocument: 'after', runValidators: true, session },
    ).populate(CUSTOMER_CONTACT);

    // Before the audit entries: a move that did not happen must not be recorded.
    if (!returnRequest) {
      throw await explainRefusedChange(
        returnRequestId,
        ({ status }) =>
          `This request cannot move to "${RETURN_STATUS_LABELS[toStatus]}"; it is "${RETURN_STATUS_LABELS[status]}"`,
        session,
      );
    }

    await recordAudit(
      {
        actor,
        action: AUDIT_ACTIONS.RETURN_REQUEST_STATUS_CHANGED,
        entityType: AUDIT_ENTITY_TYPES.RETURN_REQUEST,
        entityId: returnRequest._id,
        before: { status: fromStatus },
        after: { status: toStatus },
      },
      { session },
    );
    // Two entries, as when an order is cancelled: the goods and the money are two
    // separate states.
    if (isReceived) {
      await recordAudit(
        {
          actor,
          action: AUDIT_ACTIONS.RETURN_REQUEST_REFUND_STATUS_CHANGED,
          entityType: AUDIT_ENTITY_TYPES.RETURN_REQUEST,
          entityId: returnRequest._id,
          before: { refundStatus: REFUND_STATUSES.NOT_REQUIRED },
          after: { refundStatus: REFUND_STATUSES.PENDING },
        },
        { session },
      );
    }

    // One write after the other on one session, as in cancelOrder. The filter
    // above lets a request become received only once, so never twice back.
    if (isReceived && restock) {
      for (const { variantId, quantity } of returnRequest.items) {
        await returnOrderedStock(
          actor,
          {
            variantId,
            quantity,
            orderId: returnRequest.orderId,
            reason: STOCK_REASONS.RETURN_RECEIVED,
          },
          { session },
        );
      }
    }

    return returnRequest;
  });
};

// Staff gave the money back by hand and confirm it. The request does not move, so
// status and statusHistory stay as they are, as in markOrderPaid. Who and when is
// in the audit log. The order stays paid: it was paid, and that is its history.
const confirmRefund = async (actor, returnRequestId) =>
  mongoose.connection.transaction(async (session) => {
    // Only a pending refund, so a second click cannot confirm it again.
    const returnRequest = await ReturnRequest.findOneAndUpdate(
      { _id: returnRequestId, refundStatus: REFUND_STATUSES.PENDING },
      { $set: { refundStatus: REFUND_STATUSES.REFUNDED_MANUALLY } },
      { returnDocument: 'after', runValidators: true, session },
    ).populate(CUSTOMER_CONTACT);

    if (!returnRequest) {
      throw await explainRefusedChange(
        returnRequestId,
        ({ refundStatus }) =>
          `There is no refund to confirm; it is "${REFUND_STATUS_LABELS[refundStatus]}"`,
        session,
      );
    }

    // Nobody gives back money that the store has not recorded as received. Thrown
    // inside the transaction, so the change above is undone.
    if (!(await isOrderPaid(returnRequest.orderId, { session }))) {
      throw new AppError(
        'The payment of this order is not confirmed yet; mark the order as paid first',
        409,
      );
    }

    await recordAudit(
      {
        actor,
        action: AUDIT_ACTIONS.RETURN_REQUEST_REFUND_STATUS_CHANGED,
        entityType: AUDIT_ENTITY_TYPES.RETURN_REQUEST,
        entityId: returnRequest._id,
        before: { refundStatus: REFUND_STATUSES.PENDING },
        after: {
          refundStatus: REFUND_STATUSES.REFUNDED_MANUALLY,
          refundAmount: returnRequest.refundAmount,
        },
      },
      { session },
    );

    return returnRequest;
  });

// PATCH /admin/return-requests/:id. Zod let exactly one of the two in: a new
// status, or the confirmation of the refund.
// actor: the staff member, written in the history and in the audit log.
export const updateReturnRequest = async (actor, returnRequestId, changes) => {
  const returnRequest = changes.status
    ? await moveReturnRequest(actor, returnRequestId, changes)
    : await confirmRefund(actor, returnRequestId);

  const [staffReturnRequest] = await toStaffReturnRequests([returnRequest]);
  return staffReturnRequest;
};

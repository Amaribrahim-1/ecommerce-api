import { ORDER_STATUSES, PAYMENT_STATUSES } from '../orders/order.constants.js';
import { Order } from '../orders/order.model.js';

// Adds up one field of the groups below. No groups = 0.
const sumOf = (groups, field) =>
  groups.reduce((sum, group) => sum + group[field], 0);

// The sales of the orders placed from `from` to `to`, both ends included, as in
// the order queue. An order belongs to the moment it was placed (createdAt),
// whatever happened to it later. So the report of a past month can still grow,
// when an order of that month is delivered and paid.
// Every amount is in integer piasters.
export const getSalesReport = async ({ from, to }) => {
  // MongoDB reads and adds up the orders; only the sums come back, one group for
  // each pair of status and payment status, so a handful at most.
  // Mongoose does not cast the values of a pipeline as it does in find() (Mongoose
  // docs, "Aggregate"): from and to must already be Dates, and Zod made them so.
  // $match is first, so it reads the createdAt index instead of every order.
  const groups = await Order.aggregate([
    { $match: { createdAt: { $gte: from, $lte: to } } },
    {
      $group: {
        _id: { status: '$status', paymentStatus: '$paymentStatus' },
        orders: { $sum: 1 },
        total: { $sum: '$total' },
        discount: { $sum: '$discount' },
        // coupon is null on an order without one, and null counts as false.
        couponOrders: { $sum: { $cond: ['$coupon', 1, 0] } },
      },
    },
  ]);

  // Every status is in the answer, with 0 when no order has it, so the client
  // never has to guess whether a missing one means zero.
  const ordersByStatus = Object.fromEntries(
    Object.values(ORDER_STATUSES).map((status) => [
      status,
      sumOf(
        groups.filter(({ _id }) => _id.status === status),
        'orders',
      ),
    ]),
  );

  // Revenue is cash that staff confirmed, never money still expected. total is
  // what the customer handed over: after the discount, with the delivery fee.
  // The orders module already lets only a delivered order become paid. Both are
  // checked here anyway, so a wrong order fixed by hand in the database can never
  // turn a cancelled one into revenue.
  const paidGroups = groups.filter(
    ({ _id }) =>
      _id.status === ORDER_STATUSES.DELIVERED &&
      _id.paymentStatus === PAYMENT_STATUSES.PAID,
  );
  const revenue = sumOf(paidGroups, 'total');
  const paidOrders = sumOf(paidGroups, 'orders');

  // A cancelled order gave no discount: its coupon use was returned. Orders still
  // on their way are counted, so this is about more orders than the revenue: do
  // not divide one by the other.
  const keptGroups = groups.filter(
    ({ _id }) => _id.status !== ORDER_STATUSES.CANCELLED,
  );

  return {
    from,
    to,
    revenue,
    paidOrders,
    // Of the paid orders, so it always goes with revenue. Rounded, because half a
    // piaster does not exist. 0 without paid orders: 0 / 0 is NaN, and JSON would
    // turn it into null.
    averageOrderValue: paidOrders > 0 ? Math.round(revenue / paidOrders) : 0,
    ordersByStatus,
    couponOrders: sumOf(keptGroups, 'couponOrders'),
    totalDiscount: sumOf(keptGroups, 'discount'),
  };
};

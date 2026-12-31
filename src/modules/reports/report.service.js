import { Product } from '../catalog/product.model.js';
import { Variant } from '../catalog/variant.model.js';
import { ORDER_STATUSES, PAYMENT_STATUSES } from '../orders/order.constants.js';
import { Order } from '../orders/order.model.js';
import { REFUND_STATUSES } from '../returns/returnRequest.constants.js';
import { ReturnRequest } from '../returns/returnRequest.model.js';

// Adds up one field of the groups below. No groups = 0.
const sumOf = (groups, field) =>
  groups.reduce((sum, group) => sum + group[field], 0);

// The money given back for returns of the orders placed in the range. Only a
// confirmed refund: until then the money is still with the store.
const sumRefunds = async (from, to) => {
  const [result] = await ReturnRequest.aggregate([
    { $match: { refundStatus: REFUND_STATUSES.REFUNDED_MANUALLY } },
    {
      $lookup: {
        from: Order.collection.name,
        localField: 'orderId',
        foreignField: '_id',
        pipeline: [
          { $match: { createdAt: { $gte: from, $lte: to } } },
          { $project: { _id: 1 } },
        ],
        as: 'order',
      },
    },
    { $match: { order: { $ne: [] } } },
    // $sum ignores a request without the field (made before it existed).
    { $group: { _id: null, total: { $sum: '$refundAmount' } } },
  ]);

  return result?.total ?? 0;
};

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
  const refunded = await sumRefunds(from, to);
  // What was collected, less what was given back.
  const revenue = sumOf(paidGroups, 'total') - refunded;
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
    refunded,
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

// One row of the low-stock report. variant.productId must be populated with the
// title. A variant without a size or a color has no such key in the answer.
const toLowStockRow = ({ _id, productId, sku, size, color, stock }) => ({
  variantId: _id,
  productId: productId._id,
  title: productId.title,
  sku,
  size,
  color,
  stock,
});

// One page of the variants with `threshold` units or fewer, the lowest first:
// what to buy again. Only active variants of active products.
// The category is not checked: hiding one is often for a season, and its products
// are still managed, so their stock still matters to staff. This is not the
// "can be bought" rule of the store, which reads the category too.
export const listLowStockVariants = async ({ page, limit, threshold }) => {
  // Whether a product is hidden is written on the product, not on its variants.
  // So the hidden ones are read first (only their ids), and the filter
  // leaves their variants out. Joining every low variant to its product
  // ($lookup) gives the same rows, but reads all those products for every page.
  const hiddenProductIds = await Product.distinct('_id', { isActive: false });
  const filter = {
    isActive: true,
    stock: { $lte: threshold },
    productId: { $nin: hiddenProductIds },
  };

  const [variants, total] = await Promise.all([
    Variant.find(filter)
      // Many variants share one stock number, and MongoDB may return equal ones
      // in any order, so a row could show on two pages or on none. The SKU is
      // unique, so with it the order is always the same.
      .sort({ stock: 1, sku: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      // The titles of the whole page in one more query, not one for each row.
      .populate({ path: 'productId', select: 'title' }),
    Variant.countDocuments(filter),
  ]);

  return {
    // null = the product was deleted between the two reads (it takes its variants
    // with it), so its row is left out.
    variants: variants.filter(({ productId }) => productId).map(toLowStockRow),
    total,
  };
};

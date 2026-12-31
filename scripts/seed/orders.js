// The orders and the return requests, made as in real life: the customer fills the
// cart and orders, staff move the order step by step. So the stock, the coupon
// uses and the audit log are always right, without any code here that counts them.
import { Cart } from '../../src/modules/cart/cart.model.js';
import { addCartItem, clearCart } from '../../src/modules/cart/cart.service.js';
import { addCartItemSchema } from '../../src/modules/cart/cart.validation.js';
import { Variant } from '../../src/modules/catalog/variant.model.js';
import { priceCart } from '../../src/modules/checkout/pricing.service.js';
import {
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
} from '../../src/modules/orders/order.constants.js';
import { Order } from '../../src/modules/orders/order.model.js';
import {
  acceptOrder,
  cancelMyOrder,
  cancelOrderAsStaff,
  deliverOrder,
  markOrderPaid,
  packOrder,
  placeOrder,
  shipOrder,
} from '../../src/modules/orders/order.service.js';
import {
  cancelMyOrderSchema,
  cancelOrderSchema,
  placeOrderSchema,
  shipOrderSchema,
} from '../../src/modules/orders/order.validation.js';
import {
  REFUND_STATUSES,
  RETURN_STATUSES,
} from '../../src/modules/returns/returnRequest.constants.js';
import { ReturnRequest } from '../../src/modules/returns/returnRequest.model.js';
import {
  requestReturn,
  updateReturnRequest,
} from '../../src/modules/returns/returnRequest.service.js';
import {
  createReturnRequestSchema,
  updateReturnRequestSchema,
} from '../../src/modules/returns/returnRequest.validation.js';
import { User } from '../../src/modules/users/user.model.js';
import { HOUR_MS, runAt } from './clock.js';
import { CUSTOMERS, LEFT_CART, ORDERS } from './data.js';

// The data names customers by key and variants by SKU; the services want documents
// and ids.
// Each customer is read once and kept: the orders ask for the same few people about
// a hundred times, and on a remote database every read is a trip.
const customersByKey = new Map();
const loadCustomer = async (key) => {
  if (!customersByKey.has(key)) {
    const { email } = CUSTOMERS.find((data) => data.key === key);
    customersByKey.set(key, await User.findOne({ email }));
  }
  return customersByKey.get(key);
};

const toVariantItems = (items) =>
  Promise.all(
    items.map(async ({ sku, quantity }) => {
      const variant = await Variant.findOne({ sku });
      return { variantId: String(variant._id), quantity };
    }),
  );

const fillCart = async (customer, items) => {
  for (const item of await toVariantItems(items)) {
    await addCartItem(customer._id, addCartItemSchema.parse(item));
  }
};

// The cart is cleared first: a run that stopped after filling it left the items
// there, and adding them again would double them.
// The rate limit of POST /orders is in the route, so it does not count here.
const place = async (customer, { address: label, items, couponCode }) => {
  // Without a label: the first address.
  const address = label
    ? customer.addresses.find((saved) => saved.label === label)
    : customer.addresses[0];
  const addressId = String(address._id);

  await clearCart(customer._id);
  await fillCart(customer, items);

  const { total } = await priceCart(customer, { addressId, couponCode });
  await placeOrder(
    customer,
    placeOrderSchema.parse({
      addressId,
      couponCode,
      expectedTotal: total,
      paymentMethod: PAYMENT_METHODS.COD,
    }),
  );
};

const changeReturn = ({ operator, returnRequest }, changes) =>
  updateReturnRequest(
    operator,
    returnRequest._id,
    updateReturnRequestSchema.parse(changes),
  );

const isIn = (status) => (order) => order.status === status;
const isReturnIn = (status) => (order, returnRequest) =>
  returnRequest?.status === status;

// Every step name of the data file.
// isDue: is the order exactly where this step starts? A step that ran already is
// not due, and neither is one that somebody made impossible by working on the order
// between two runs. So a second run never repeats a step.
// run: who does it, and with which service. step: the line of the data file.
// usesReturn: the step looks at the return request, so it is read first.
const STEPS = {
  accept: {
    isDue: isIn(ORDER_STATUSES.PENDING),
    run: (step, { operator, order }) => acceptOrder(operator, order._id),
  },
  pack: {
    isDue: isIn(ORDER_STATUSES.ACCEPTED),
    run: (step, { operator, order }) => packOrder(operator, order._id),
  },
  ship: {
    isDue: isIn(ORDER_STATUSES.PACKING),
    run: (step, { operator, order }) =>
      shipOrder(operator, order._id, shipOrderSchema.parse(step)),
  },
  deliver: {
    isDue: isIn(ORDER_STATUSES.SHIPPED),
    run: (step, { operator, order }) => deliverOrder(operator, order._id),
  },
  markPaid: {
    isDue: (order) =>
      order.status === ORDER_STATUSES.DELIVERED &&
      order.paymentStatus === PAYMENT_STATUSES.PENDING,
    run: (step, { operator, order }) => markOrderPaid(operator, order._id),
  },
  cancelAsCustomer: {
    isDue: isIn(ORDER_STATUSES.PENDING),
    run: (step, { customer, order }) =>
      cancelMyOrder(
        customer,
        order._id,
        cancelMyOrderSchema.parse(step).reason,
      ),
  },
  cancelAsStaff: {
    isDue: isIn(ORDER_STATUSES.PACKING),
    run: (step, { operator, order }) =>
      cancelOrderAsStaff(
        operator,
        order._id,
        cancelOrderSchema.parse(step).reason,
      ),
  },
  requestReturn: {
    usesReturn: true,
    isDue: (order, returnRequest) =>
      order.status === ORDER_STATUSES.DELIVERED && !returnRequest,
    run: async ({ items, reason }, { customer, order }) =>
      requestReturn(
        customer,
        order._id,
        createReturnRequestSchema.parse({
          items: await toVariantItems(items),
          reason,
        }),
      ),
  },
  approveReturn: {
    usesReturn: true,
    isDue: isReturnIn(RETURN_STATUSES.REQUESTED),
    run: (step, context) =>
      changeReturn(context, { status: RETURN_STATUSES.APPROVED }),
  },
  rejectReturn: {
    usesReturn: true,
    isDue: isReturnIn(RETURN_STATUSES.REQUESTED),
    run: ({ rejectionReason }, context) =>
      changeReturn(context, {
        status: RETURN_STATUSES.REJECTED,
        rejectionReason,
      }),
  },
  receiveReturn: {
    usesReturn: true,
    isDue: isReturnIn(RETURN_STATUSES.APPROVED),
    run: (step, context) =>
      changeReturn(context, { status: RETURN_STATUSES.RECEIVED }),
  },
  confirmRefund: {
    usesReturn: true,
    isDue: (order, returnRequest) =>
      returnRequest?.refundStatus === REFUND_STATUSES.PENDING,
    run: (step, context) =>
      changeReturn(context, {
        refundStatus: REFUND_STATUSES.REFUNDED_MANUALLY,
      }),
  },
};

// An order has no field that says "made by the seed". Its customer and the exact
// moment it was placed say it: nobody else orders in the same millisecond.
const findOrder = (customer, placedAt) =>
  Order.findOne({ userId: customer._id, createdAt: placedAt });

const placeIfMissing = async (data, placedAt) => {
  const customer = await loadCustomer(data.customer);
  if (await findOrder(customer, placedAt)) return false;

  await place(customer, data);
  return true;
};

const runStepIfDue = async (step, data, placedAt, operator) => {
  const customer = await loadCustomer(data.customer);
  const order = await findOrder(customer, placedAt);
  const { isDue, run, usesReturn } = STEPS[step.step];
  // The first one: a customer may have asked again since then.
  const returnRequest = usesReturn
    ? await ReturnRequest.findOne({ orderId: order._id }).sort({
        numberInOrder: 1,
      })
    : null;

  if (!isDue(order, returnRequest)) return false;

  await run(step, { customer, operator, order, returnRequest });
  return true;
};

// Everything that happens to all the orders, oldest first: { data, at, run } each.
// Not one order after the other: they share the same shelves, and in the audit log
// every stock change must continue from the one before it, also by date.
const buildTimeline = (operator, timeAgo) =>
  ORDERS.flatMap((data) => {
    const placedAt = timeAgo(data.placedDaysAgo);
    return [
      { data, at: placedAt, run: () => placeIfMissing(data, placedAt) },
      ...data.steps.map((step) => ({
        data,
        at: new Date(placedAt.getTime() + step.afterHours * HOUR_MS),
        run: () => runStepIfDue(step, data, placedAt, operator),
      })),
    ];
  }).sort((a, b) => a.at - b.at);

export const addOrders = async (operator, timeAgo) => {
  const timeline = buildTimeline(operator, timeAgo);
  const changedOrders = new Set();
  for (const [index, { data, at, run }] of timeline.entries()) {
    // The longest part of the seed. Without these lines it looks stuck, and a run
    // that is stopped by hand leaves an open transaction behind.
    if (index % 20 === 0) {
      console.log(`  orders: step ${index + 1} of ${timeline.length}...`);
    }
    if (await runAt(at, run)) changedOrders.add(data);
  }
  return ORDERS.map((data) => changedOrders.has(data));
};

// After the orders, because every order empties the cart of its customer. Any
// change of the cart after this moment is the customer's own, so it stays.
export const addLeftCart = async (timeAgo) => {
  const at = timeAgo(LEFT_CART.daysAgo);
  const customer = await loadCustomer(LEFT_CART.customer);

  const cart = await Cart.findOne({ userId: customer._id });
  if (cart?.updatedAt >= at) return [false];

  await runAt(at, () => fillCart(customer, [LEFT_CART.item]));
  return [true];
};

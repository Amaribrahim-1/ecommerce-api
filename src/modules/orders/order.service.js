import { AppError } from '../../common/errors/AppError.js';
import { clearCart } from '../cart/cart.service.js';
import { priceCart } from '../checkout/pricing.service.js';
import { findAddressOrThrow } from '../users/address.service.js';
import { ORDER_STATUSES } from './order.constants.js';
import { Order } from './order.model.js';
import { createOrderNumber } from './orderNumber.service.js';

// POST /orders: turns the customer's cart into an order. Every amount comes from
// priceCart, the same function as the quote, so the two totals are always equal.
// It also refuses an empty cart, a line that cannot be bought, a bad coupon and
// a governorate without delivery, so nothing is checked again here.
// The order is saved before the cart is cleared: if the save fails, the customer
// still has the cart.
// Known until P5-T02, which puts all of this in one transaction: the stock and
// the coupon's usedCount do not change, and two requests at the same moment can
// make two orders from one cart.
// user: req.currentUser, loaded with its addresses.
export const placeOrder = async (user, data) => {
  const address = findAddressOrThrow(user, data.addressId);

  const quote = await priceCart(user, data);

  // A price, the shipping fee or the coupon changed after the customer saw the
  // quote. Nothing is saved: they get the new total and decide again.
  if (data.expectedTotal !== quote.total) {
    throw new AppError('The total of your order has changed', 409, [
      { total: quote.total },
    ]);
  }

  const orderNumber = createOrderNumber();

  const order = await Order.create({
    orderNumber,
    userId: user._id,
    shippingAddress: address,
    // items, subtotal, coupon, discount, shippingFee, total and currency: the
    // same names as in the model. Extra keys inside them (issue, for example)
    // are not in the schema, so Mongoose drops them.
    ...quote,
    paymentMethod: data.paymentMethod,
    statusHistory: [
      { status: ORDER_STATUSES.PENDING, by: user._id, byRole: user.role },
    ],
  });

  await clearCart(user._id);

  return order;
};

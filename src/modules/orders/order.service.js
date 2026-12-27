import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { CART_LINE_ISSUES } from '../cart/cart.constants.js';
import { clearCart } from '../cart/cart.service.js';
import { takeOrderedStock } from '../catalog/stockAdjustment.service.js';
import { priceCart } from '../checkout/pricing.service.js';
import { countCouponUse } from '../coupons/coupon.service.js';
import { findAddressOrThrow } from '../users/address.service.js';
import { ORDER_STATUSES } from './order.constants.js';
import { Order } from './order.model.js';
import { createOrderNumber } from './orderNumber.service.js';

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

    return order;
  });
};

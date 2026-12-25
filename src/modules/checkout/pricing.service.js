import { AppError } from '../../common/errors/AppError.js';
import { findAddressOrThrow } from '../users/address.service.js';
import { findShippingZoneOrThrow } from '../shipping/shippingZone.service.js';
import { getCart } from '../cart/cart.service.js';

// What the customer would pay now: the cart at current prices, plus delivery to
// the chosen address. The only place where an order amount is computed: the
// quote calls it, and placing an order will call it too (P5-T01), so the two
// can never disagree. It takes the user, not req, so any service can call it.
// user: req.currentUser, loaded with its addresses.
// Stores nothing. Refuses with 404 (address) or 409 (no delivery there, empty
// cart, a line that cannot be bought). Money is in integer piasters.
export const priceCart = async (user, { addressId }) => {
  const address = findAddressOrThrow(user, addressId);
  const shippingZone = await findShippingZoneOrThrow(address.governorate);

  const cart = await getCart(user._id);

  if (cart.items.length === 0) throw new AppError('Your cart is empty', 409);

  // getCart only reports a line that cannot be bought and leaves it out of the
  // subtotal. Here the customer is about to pay, so refuse, and name every such
  // line at once.
  const linesWithIssue = cart.items.filter((item) => item.issue);
  if (linesWithIssue.length > 0) {
    throw new AppError(
      'Some items in your cart cannot be bought right now',
      409,
      linesWithIssue.map(({ variantId, issue, availableQuantity }) => ({
        variantId,
        issue,
        availableQuantity,
      })),
    );
  }

  // Coupons come in P4-T06.
  const discount = 0;
  const total = cart.subtotal - discount + shippingZone.fee;

  return {
    items: cart.items,
    subtotal: cart.subtotal,
    discount,
    shippingFee: shippingZone.fee,
    total,
    currency: 'EGP',
  };
};

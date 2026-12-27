import { AppError } from '../../common/errors/AppError.js';
import { findAddressOrThrow } from '../users/address.service.js';
import { findShippingZoneOrThrow } from '../shipping/shippingZone.service.js';
import { getCart } from '../cart/cart.service.js';
import { COUPON_TYPES } from '../coupons/coupon.constants.js';
import {
  ensureCouponUsable,
  findCouponByCodeOrThrow,
} from '../coupons/coupon.service.js';

// How much the coupon takes off the subtotal, in piasters. Only a calculation:
// it reads no data and does not check that the coupon can be used now.
// coupon: a coupon, or null when the customer sent no code.
const calculateDiscount = (coupon, subtotal) => {
  if (!coupon) return 0;

  let discount = coupon.value;
  if (coupon.type === COUPON_TYPES.PERCENT) {
    // Multiply first, then divide: 100 * 0.29 is 28.999999999999996 in
    // JavaScript, 100 * 29 / 100 is 29. Rounded to the nearest piaster, and a
    // half goes up.
    discount = Math.round((subtotal * coupon.value) / 100);
    // An absent maxDiscount means no cap (Math.min with undefined is NaN).
    discount = Math.min(discount, coupon.maxDiscount ?? Infinity);
  }

  // Never more than the subtotal, so the total never goes below the shipping
  // fee.
  return Math.min(discount, subtotal);
};

// What the customer would pay now: the cart at current prices, plus delivery to
// the chosen address. The only place where an order amount is computed: the
// quote and placeOrder both call it, so the two can never disagree. It takes
// the user, not req, so any service can call it.
// user: req.currentUser, loaded with its addresses.
// couponCode is optional. A bad code fails the whole call: with only a warning,
// an order could be placed at a price the customer did not expect.
// Stores nothing. Refuses with 404 (address, coupon) or 409 (no delivery there,
// empty cart, a line that cannot be bought, a coupon that cannot be used now).
// Money is in integer piasters.
// session: given by placeOrder, so every read below is part of its transaction.
// The quote has no transaction and sends none.
export const priceCart = async (
  user,
  { addressId, couponCode },
  { session } = {},
) => {
  const address = findAddressOrThrow(user, addressId);
  const shippingZone = await findShippingZoneOrThrow(address.governorate, {
    session,
  });

  const cart = await getCart(user._id, { session });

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

  // No code sent -> no coupon, and no query.
  const coupon = couponCode
    ? await findCouponByCodeOrThrow(couponCode, { session })
    : null;
  if (coupon) ensureCouponUsable(coupon, cart.subtotal);

  const discount = calculateDiscount(coupon, cart.subtotal);
  const total = cart.subtotal - discount + shippingZone.fee;

  return {
    items: cart.items,
    subtotal: cart.subtotal,
    // Only what the customer may see: usageLimit and usedCount stay inside.
    // couponId is for the order, which needs it to give the use back when it is
    // cancelled (P5-T05).
    coupon: coupon && {
      couponId: coupon._id,
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
    },
    discount,
    shippingFee: shippingZone.fee,
    total,
    currency: 'EGP',
  };
};

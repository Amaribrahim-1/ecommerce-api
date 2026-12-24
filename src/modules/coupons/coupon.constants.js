// The two kinds of discount. The Coupon schema (enum), the Zod schemas and the
// pricing code (P4-T06) read the names from here.
export const COUPON_TYPES = Object.freeze({
  PERCENT: 'percent', // value is a percentage of the subtotal, 1 to 100
  FIXED: 'fixed', // value is an amount in piasters
});

// The values of ?status= in the staff list. Not stored anywhere: listCoupons
// works them out from isActive and the two dates at the moment of the request.
export const COUPON_STATUS_FILTERS = Object.freeze({
  ACTIVE: 'active', // working right now
  EXPIRED: 'expired', // its end date has passed
});

// Limits of Coupon fields, shared by the Coupon schema (last line of defence)
// and the Zod schemas at the edge, so the two can never drift apart.

// English letters and digits only: customers type the code by hand from an ad,
// and without hyphens "SAVE10" and "SAVE-10" can never both exist. Written in
// uppercase because the value is uppercased before it is checked.
export const COUPON_CODE_REGEX = /^[A-Z0-9]+$/;
export const COUPON_CODE_MIN = 3;
export const COUPON_CODE_MAX = 20; // practical limit, not a documented rule

export const COUPON_PERCENT_MAX = 100;

// The terms of the offer: they cannot change once the coupon has been used, or
// one code would mean two different offers (a new offer is a new coupon).
// usageLimit, expiresAt and isActive are not here: the admin may always extend
// a coupon or stop it. code and type never change at all (coupon.model.js).
export const COUPON_LOCKED_AFTER_USE = Object.freeze([
  'value',
  'maxDiscount',
  'minSubtotal',
  'startsAt',
]);

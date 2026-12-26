import { z } from 'zod';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';
import { optionalText } from '../../common/validators/optionalText.js';
import { COUPON_CODE_MAX } from '../coupons/coupon.constants.js';

// POST /checkout/quote. The address and the coupon code are the only things
// the client chooses. Unknown keys (total, discount, shippingFee, userId, ...)
// are stripped by z.object: every amount is computed on the server and the
// user comes from the token.
// Whether the address belongs to this customer, and whether the coupon exists,
// is checked in the services.
export const quoteSchema = z.object({
  addressId: objectIdSchema,
  // "" (an empty coupon box) becomes undefined: no coupon, not an error.
  // Not uppercased here: the Coupon model does it, in queries too.
  couponCode: optionalText('Coupon code', COUPON_CODE_MAX),
});

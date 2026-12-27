import mongoose from 'mongoose';
import { wholeNumber } from '../../common/validators/wholeNumber.js';
import {
  COUPON_CODE_MAX,
  COUPON_CODE_MIN,
  COUPON_CODE_REGEX,
  COUPON_TYPES,
} from './coupon.constants.js';

// A discount code ("SAVE10"). The discount applies to the subtotal only, never
// to shipping (P4-T06).
// The schema checks each field alone. Rules that compare two fields (percent
// at most 100, maxDiscount with percent only, expiresAt after startsAt) live in
// coupon.validation.js for a create and in updateCoupon for an edit: in an
// update query a validator does not see the whole document (Mongoose docs,
// "Update Validators and this"). So a script must not create coupons directly
// with Coupon.create(); it parses its data with createCouponSchema first.
const couponSchema = new mongoose.Schema(
  {
    // trim and uppercase run before saving, so "save10" and "SAVE10" collide
    // in the plain unique index (no collation needed, same as the SKU).
    // Immutable, like the SKU: a wrong code -> stop this coupon and create a new
    // one. The PATCH schema refuses it with a clear message first.
    code: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      trim: true,
      uppercase: true,
      minlength: COUPON_CODE_MIN,
      maxlength: COUPON_CODE_MAX,
      match: [COUPON_CODE_REGEX, 'Code must be English letters and digits'],
    },
    // Immutable: value means something else for each type (10 is 10%, or 10
    // piasters).
    type: {
      type: String,
      required: true,
      immutable: true,
      enum: Object.values(COUPON_TYPES),
    },
    // percent: 1 to 100. fixed: integer piasters (EGP x 100).
    value: {
      type: Number,
      required: true,
      min: [1, 'Value must be greater than 0'],
      validate: wholeNumber('Value'),
    },
    // The highest discount a percent coupon can give, in piasters. Absent
    // means no cap.
    maxDiscount: {
      type: Number,
      min: [1, 'Max discount must be greater than 0'],
      validate: wholeNumber('Max discount'),
    },
    // The coupon works only from this subtotal up, in piasters.
    minSubtotal: {
      type: Number,
      default: 0,
      min: [0, 'Min subtotal cannot be negative'],
      validate: wholeNumber('Min subtotal'),
    },
    startsAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    // How many times all customers together may use the coupon. Absent means
    // unlimited (not null: wholeNumber refuses null, and an absent field is
    // how every optional field is stored here).
    usageLimit: {
      type: Number,
      min: [1, 'Usage limit must be at least 1'],
      validate: wholeNumber('Usage limit'),
    },
    // Never sent by a client. Orders change it: +1 when one is placed
    // (countCouponUse), -1 when it is cancelled (P5-T05).
    usedCount: {
      type: Number,
      default: 0,
      min: [0, 'Used count cannot be negative'],
      validate: wholeNumber('Used count'),
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    // __v hidden from responses, like on the other models.
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
  },
);

export const Coupon = mongoose.model('Coupon', couponSchema);

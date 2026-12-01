import mongoose from 'mongoose';
import { ROLES } from '../../common/constants/roles.js';
import { EGYPT_PHONE_REGEX } from '../../common/validators/phone.js';
import { NAME_MAX, NAME_MIN } from './user.constants.js';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: NAME_MIN,
      maxlength: NAME_MAX,
    },
    email: {
      type: String,
      required: true,
      // A unique index, not a validator: MongoDB rejects the duplicate (code
      // 11000 -> 409 in the error handler). lowercase runs before saving, so
      // "A@x.com" and "a@x.com" collide. The format is checked by Zod.
      unique: true,
      trim: true,
      lowercase: true,
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      match: [EGYPT_PHONE_REGEX, 'Please fill a valid Egyptian phone number'],
    },
    // Always a bcrypt hash, never the plain password (hashed in the service).
    // select: false hides it from queries only; ask for it with +passwordHash.
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      required: true,
      enum: Object.values(ROLES),
      default: ROLES.CUSTOMER,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    // Empty until the first password change. Tokens issued before it are
    // rejected by the auth middleware (P2-T03).
    passwordChangedAt: {
      type: Date,
    },
    // Forgot password (P2-T07). Only the SHA-256 hash of the token is stored:
    // whoever reads the database (a leaked backup, for example) cannot use it,
    // because the email holds the plain token. Both are empty when no reset is
    // pending, and both are hidden from queries like passwordHash.
    // Indexed because the reset step (P2-T08) finds the user by this hash;
    // without an index every attempt, even with a wrong token, would scan the
    // whole collection. Sparse: only users with a pending reset have the
    // field, so only they are in the index (it stays tiny). That is also why
    // the field is cleared with $unset, never set to null: a sparse index
    // still holds documents where the field is null.
    resetTokenHash: { type: String, select: false, index: true, sparse: true },
    // The moment the token stops working (a point in time, not a duration).
    resetTokenExpiresAt: { type: Date, select: false },
  },
  {
    timestamps: true,
    // __v stays in the database (it protects array updates done with save()),
    // but it is removed from responses together with the hash. select: false
    // does not cover the document returned by create()/save(); this does,
    // because res.json() calls toJSON().
    toJSON: {
      transform: (doc, ret) => {
        delete ret.passwordHash;
        delete ret.__v;
        // Only present on a document that just set them (forgotPassword);
        // queries never load them (select: false). Removed anyway, so a reset
        // token hash can never reach a response by accident.
        delete ret.resetTokenHash;
        delete ret.resetTokenExpiresAt;
        return ret;
      },
    },
  },
);

export const User = mongoose.model('User', userSchema);

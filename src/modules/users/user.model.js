import mongoose from 'mongoose';
import { ROLES } from '../../common/constants/roles.js';
import { EGYPT_PHONE_REGEX } from '../../common/validators/phone.js';
import { GOVERNORATES } from '../../common/constants/governorates.js';
import {
  ADDRESSES_MAX,
  ADDRESS_APARTMENT_MAX,
  ADDRESS_BUILDING_MAX,
  ADDRESS_CITY_MAX,
  ADDRESS_LABEL_MAX,
  ADDRESS_NOTES_MAX,
  ADDRESS_STREET_MAX,
  NAME_MAX,
  NAME_MIN,
} from './user.constants.js';

// One delivery address (P2-T09). Not a model of its own: it lives inside the
// User document (embedded, decided in P1-T08), so there is no addresses
// collection. Mongoose gives every address its own _id, which is the
// :addressId in the URL. A change to an address is saved with user.save().
const addressSchema = new mongoose.Schema({
  // The user's own name for the address, to tell them apart in a list.
  label: {
    type: String,
    required: true,
    trim: true,
    maxlength: ADDRESS_LABEL_MAX,
  },
  // Who receives the parcel; may be someone other than the account owner.
  recipientName: {
    type: String,
    required: true,
    trim: true,
    minlength: NAME_MIN,
    maxlength: NAME_MAX,
  },
  // The number the courier calls; same rule as the user's own phone.
  phone: {
    type: String,
    required: true,
    trim: true,
    match: [EGYPT_PHONE_REGEX, 'Please fill a valid Egyptian phone number'],
  },
  // A code from the shared list. Shipping zones (P4-T01) find the fee by this
  // exact string, so a value outside the list is refused here as well.
  governorate: {
    type: String,
    required: true,
    enum: GOVERNORATES,
  },
  city: {
    type: String,
    required: true,
    trim: true,
    maxlength: ADDRESS_CITY_MAX,
  },
  street: {
    type: String,
    required: true,
    trim: true,
    maxlength: ADDRESS_STREET_MAX,
  },
  building: {
    type: String,
    required: true,
    trim: true,
    maxlength: ADDRESS_BUILDING_MAX,
  },
  // Optional: floor and apartment, free text (a villa has neither).
  apartment: {
    type: String,
    trim: true,
    maxlength: ADDRESS_APARTMENT_MAX,
  },
  // Optional: directions for the courier.
  notes: {
    type: String,
    trim: true,
    maxlength: ADDRESS_NOTES_MAX,
  },
  // The service keeps exactly one default while the user has addresses.
  isDefault: {
    type: Boolean,
    default: false,
  },
});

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
    // Delivery addresses (P2-T09). The service checks both rules first and
    // answers with a clear error; these validators are the last line of
    // defence for writes that skip the service (scripts, seeds).
    // A unique index cannot guard "one default": it only compares different
    // documents, never the items inside one document's array.
    addresses: {
      type: [addressSchema],
      validate: [
        {
          validator: (addresses) => addresses.length <= ADDRESSES_MAX,
          message: `A user can have at most ${ADDRESSES_MAX} addresses`,
        },
        {
          validator: (addresses) =>
            addresses.filter((address) => address.isDefault).length <= 1,
          message: 'Only one address can be the default',
        },
      ],
    },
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

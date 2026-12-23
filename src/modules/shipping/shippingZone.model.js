import mongoose from 'mongoose';
import { GOVERNORATES } from '../../common/constants/governorates.js';
import { wholeNumber } from '../../common/validators/wholeNumber.js';
import {
  SHIPPING_ZONE_NAME_COLLATION,
  SHIPPING_ZONE_NAME_MAX,
  SHIPPING_ZONE_NAME_MIN,
} from './shippingZone.constants.js';

// A group of governorates with one delivery fee ("Greater Cairo", 50 EGP). An
// address finds its zone by its governorate code (no reference between them).
// A governorate in no active zone means "no delivery there".
const shippingZoneSchema = new mongoose.Schema(
  {
    // Unique ignoring case: guarded by the collation index below, not here.
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: SHIPPING_ZONE_NAME_MIN,
      maxlength: SHIPPING_ZONE_NAME_MAX,
    },
    // Codes from the shared list. enum checks each item. "required" accepts an
    // empty array (Mongoose docs, "Required Properties"), so the length has
    // its own validator.
    governorates: {
      type: [{ type: String, enum: GOVERNORATES }],
      required: true,
      validate: {
        validator: (governorates) => governorates.length > 0,
        message: 'A shipping zone needs at least one governorate',
      },
    },
    // Integer piasters (EGP x 100), never a float. 0 is free delivery.
    fee: {
      type: Number,
      required: true,
      min: [0, 'Fee cannot be negative'],
      validate: wholeNumber('Fee'),
    },
    // An inactive zone delivers nowhere and does not hold its governorates:
    // another zone may take them.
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

// A governorate belongs to at most one active zone, or it would have two fees.
// MongoDB itself refuses the second zone (11000), so two requests at the same
// moment cannot both pass.
// - governorates is an array, so the index holds one entry per governorate;
// - unique: no two zones may have the same entry. It compares different
//   documents, never the items of one array, so ["giza", "giza"] in one zone
//   is refused by Zod instead;
// - partial: only zones with isActive true are in the index at all.
// A query uses this index only if it also says isActive: true (MongoDB Manual,
// "Partial Indexes", "Query Coverage").
// Mongoose never changes an existing index: after editing these options, drop
// the old index in Atlas so the new one is built.
shippingZoneSchema.index(
  { governorates: 1 },
  { unique: true, partialFilterExpression: { isActive: true } },
);

// Not partial: an inactive zone keeps its name, so turning it on again never
// gives two zones with one name.
shippingZoneSchema.index(
  { name: 1 },
  { unique: true, collation: SHIPPING_ZONE_NAME_COLLATION },
);

export const ShippingZone = mongoose.model('ShippingZone', shippingZoneSchema);

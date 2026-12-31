import mongoose from 'mongoose';
import { wholeNumber } from '../../common/validators/wholeNumber.js';
import {
  SKU_MAX,
  SKU_REGEX,
  VARIANT_COLOR_MAX,
  VARIANT_SIZE_MAX,
} from './variant.constants.js';

// One sellable size/color of a product, with its own SKU, price and stock
// (EC-02). Its own collection, not embedded in Product (decided in P1-T08):
// - a unique index compares different documents, never the items of one
//   document's array, so only separate documents let MongoDB itself refuse a
//   duplicate SKU or a duplicate size+color;
// - a stock change is one atomic conditional update on one small document;
// - cart lines, order items and audit entries point to one variantId.
const variantSchema = new mongoose.Schema(
  {
    // A variant never moves to another product.
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
      immutable: true,
    },
    // Unique across all products. trim and uppercase run before validation
    // and before saving, so "snk-42" and "SNK-42" collide in the plain unique
    // index (no collation needed, unlike category names).
    // Immutable (P3-T04): the SKU names the item in audit entries, order
    // snapshots and reports, so it never changes; Mongoose drops any update
    // to it. The PATCH schema refuses it with a clear message first.
    sku: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      trim: true,
      uppercase: true,
      maxlength: SKU_MAX,
      match: [SKU_REGEX, 'SKU must be letters and digits joined by hyphens'],
    },
    // Both optional (a product with a single variant may have neither).
    // Lowercase so "Black" and "black" are the same color.
    size: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: VARIANT_SIZE_MAX,
    },
    color: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: VARIANT_COLOR_MAX,
    },
    // Integer piasters (EGP x 100), never a float. Above zero: a sellable SKU
    // with price 0 is almost always a typing mistake.
    price: {
      type: Number,
      required: true,
      min: [1, 'Price must be greater than 0'],
      validate: wholeNumber('Price'),
    },
    // Set to 0 by this default on creation; it changes only through inventory
    // adjustments (P3-T05) and orders (Phase 5), never from a create or edit
    // body. min: 0 guards save() and create() only: update validators never
    // run on $inc, even with runValidators, so every stock update must keep
    // "stock >= n" in its filter (stockAdjustment.service.js).
    stock: {
      type: Number,
      default: 0,
      min: [0, 'Stock cannot be negative'],
      validate: wholeNumber('Stock'),
    },
    // true once the first stock (reason initial_stock) has been recorded. Set
    // by the same atomic update that adds that stock, so "only once" holds
    // even for two requests at the same moment (P3-T05). Never sent by a
    // client: the variant schemas strip it. Variants saved before P3-T05 do
    // not have it in the database (a default is not written into old
    // documents), so queries use { $ne: true }, which matches a missing field.
    initialStockSet: {
      type: Boolean,
      default: false,
    },
    // A hidden variant cannot be bought, even if its product is active.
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

// No two variants of one product with the same size and color. A missing size
// or color is stored in the index as null (MongoDB Manual, "Unique Indexes",
// "Missing Document Field"), so a product can have only one variant without a
// size: the rule we want. "" is not the same as missing, so the edge must
// never store "" (P3-T02, part 2).
// productId is the first key, so this index also serves "all variants of a
// product"; no separate productId index is needed.
variantSchema.index({ productId: 1, size: 1, color: 1 }, { unique: true });

// The low-stock report (P7-T03): active variants with stock up to a threshold,
// lowest first, then by SKU. The keys are in that order, so the index finds the
// variants and returns them already sorted: one page reads little more than its
// own rows. Its cost: one more index to update on every stock change. Accepted,
// because stock is written one variant at a time.
variantSchema.index({ isActive: 1, stock: 1, sku: 1 });

export const Variant = mongoose.model('Variant', variantSchema);

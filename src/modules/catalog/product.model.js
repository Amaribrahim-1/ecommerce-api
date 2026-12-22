import mongoose from 'mongoose';
import {
  PRODUCT_ATTRIBUTES_MAX,
  PRODUCT_ATTRIBUTE_NAME_MAX,
  PRODUCT_ATTRIBUTE_VALUE_MAX,
  PRODUCT_DESCRIPTION_MAX,
  PRODUCT_IMAGES_MAX,
  PRODUCT_IMAGE_URL_MAX,
  PRODUCT_SEARCH_INDEX,
  PRODUCT_TITLE_MAX,
  PRODUCT_TITLE_MIN,
} from './product.constants.js';
import { SLUG_MAX, SLUG_REGEX } from './slug.constants.js';

// One attribute shown on the product page ("Material": "Leather"). Part of the
// Product document, not a model of its own: a short list, always read with the
// product. An array (not a free object) so the shape is fixed and the order the
// staff wrote is the order shown. No _id: an attribute is never addressed alone.
const attributeSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: PRODUCT_ATTRIBUTE_NAME_MAX,
    },
    value: {
      type: String,
      required: true,
      trim: true,
      maxlength: PRODUCT_ATTRIBUTE_VALUE_MAX,
    },
  },
  { _id: false },
);

// What the shopper sees as one item ("Air Runner"). It does not hold its
// variants: each sellable size/color is its own Variant document that points
// here with productId (separate collection, decided in P1-T08).
const productSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: PRODUCT_TITLE_MIN,
      maxlength: PRODUCT_TITLE_MAX,
    },
    // Made by the service from the title (createSlug), never sent by the
    // client. The product's public address (/products/air-runner): it never
    // changes after creation, same rule as categories (stable URLs).
    // immutable: Mongoose ignores any later change to it.
    // A unique index, not a validator: a duplicate is rejected by MongoDB
    // (code 11000 -> 409 in the error handler).
    slug: {
      type: String,
      required: true,
      unique: true,
      maxlength: SLUG_MAX,
      match: [SLUG_REGEX, 'Slug must be lowercase words joined by hyphens'],
      immutable: true,
    },
    // Optional.
    description: {
      type: String,
      trim: true,
      maxlength: PRODUCT_DESCRIPTION_MAX,
    },
    // ref only tells populate() which model to read. MongoDB does not check
    // that the category exists or is active: the service does (P3-T02).
    // Indexed: products are filtered by category (P3-T06), and a category
    // that still has products cannot be deleted (P3-T02, part 3).
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true,
      index: true,
    },
    // URL strings (no file upload in the MVP). The URL format is checked by
    // Zod at the edge; here only the length and the count.
    images: {
      type: [{ type: String, trim: true, maxlength: PRODUCT_IMAGE_URL_MAX }],
      validate: {
        validator: (images) => images.length <= PRODUCT_IMAGES_MAX,
        message: `A product can have at most ${PRODUCT_IMAGES_MAX} images`,
      },
    },
    // Optional. The count limit is checked here as the last line of defence,
    // like the addresses limit on User.
    attributes: {
      type: [attributeSchema],
      validate: {
        validator: (attributes) => attributes.length <= PRODUCT_ATTRIBUTES_MAX,
        message: `A product can have at most ${PRODUCT_ATTRIBUTES_MAX} attributes`,
      },
    },
    // A hidden product stays in the database but never appears in public
    // reads. Hiding it does not touch its variants: "can be bought" reads the
    // variant, the product and the category flags together (P1-T08).
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    // Creates the search index below when the app connects. Off by default,
    // unlike autoIndex.
    autoSearchIndex: true,
    // __v stays in the database (it protects array updates done with save())
    // but is hidden from responses, like on User and Category.
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
  },
);

// The MongoDB Search index behind GET /products?q= (P3-T07). It needs a server
// with MongoDB Search: Atlas has it, a plain local MongoDB does not (it must be
// installed separately). The title alone is indexed, in two ways:
// - string + lucene.english: whole words, reduced to their root, so "shoes"
//   finds "Shoe" and the other way round;
// - autocomplete + edgeGram: the beginnings of each word, from 3 letters, so
//   "snea" finds "Sneakers".
// Built in the background after the app starts: until it is ready, a search
// returns nothing. Mongoose ignores a failed creation silently, and it never
// updates an existing index: after changing this definition, edit or delete
// the index in Atlas (Search indexes).
productSchema.searchIndex({
  name: PRODUCT_SEARCH_INDEX,
  definition: {
    mappings: {
      dynamic: false,
      fields: {
        title: [
          { type: 'string', analyzer: 'lucene.english' },
          { type: 'autocomplete', tokenization: 'edgeGram', minGrams: 3 },
        ],
      },
    },
  },
});

export const Product = mongoose.model('Product', productSchema);

import mongoose from 'mongoose';
import {
  CATEGORY_DESCRIPTION_MAX,
  CATEGORY_NAME_COLLATION,
  CATEGORY_NAME_MAX,
  CATEGORY_NAME_MIN,
} from './category.constants.js';
import { SLUG_REGEX } from './slug.constants.js';

// A section of the store ("Men Shoes"). Products point to their category
// (P3-T02); a category does not list its products. No subcategories in the MVP
// (a parentId would come with Phase 8).
const categorySchema = new mongoose.Schema(
  {
    // Unique ignoring case: guarded by the collation index below, not here.
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: CATEGORY_NAME_MIN,
      maxlength: CATEGORY_NAME_MAX,
    },
    // Made by the service from the name (createSlug), never sent by the client.
    // It is the category's public address (/categories/men-shoes), so it never
    // changes, even when the category is renamed (stable URLs: old links and
    // bookmarks keep working). immutable: Mongoose ignores any later change to
    // it, in save() and in update queries.
    // A unique index, not a validator: a duplicate is rejected by MongoDB
    // (code 11000 -> 409 in the error handler).
    slug: {
      type: String,
      required: true,
      unique: true,
      match: [SLUG_REGEX, 'Slug must be lowercase words joined by hyphens'],
      immutable: true,
    },
    // Optional.
    description: {
      type: String,
      trim: true,
      maxlength: CATEGORY_DESCRIPTION_MAX,
    },
    // Hidden categories stay in the database but never appear in public reads.
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    // __v stays in the database (Mongoose default) but is hidden from
    // responses, like on User. res.json() calls toJSON().
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
  },
);

// "Men Shoes" and "men shoes" are the same category: a unique index with a
// case-insensitive collation makes MongoDB itself reject the second one, so
// two requests at the same moment cannot both pass (no find-then-create).
// The duplicate key error names the real field (name), so the 409 message is
// clear. Queries by name must pass CATEGORY_NAME_COLLATION to use this index
// (MongoDB Manual, "Case-Insensitive Indexes"); today nothing queries by name.
// Note: Mongoose builds an index once; if these options change later, drop
// the old index in Atlas (or run syncIndexes) so the new one is built.
categorySchema.index(
  { name: 1 },
  { unique: true, collation: CATEGORY_NAME_COLLATION },
);

export const Category = mongoose.model('Category', categorySchema);

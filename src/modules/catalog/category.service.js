import { AppError } from '../../common/errors/AppError.js';
import { buildMergePatchUpdate } from '../../common/utils/buildMergePatchUpdate.js';
import { CATEGORY_NAME_COLLATION } from './category.constants.js';
import { Category } from './category.model.js';
import { Product } from './product.model.js';
import { createSlug } from './slug.service.js';

// Public reads see active categories only, and only the fields a shopper
// needs (an allow-list: a new internal field never reaches them by accident).
// One constant for both reads, so the list and the detail never differ.
const ACTIVE_FILTER = Object.freeze({ isActive: true });
const PUBLIC_FIELDS = 'name slug description';

// POST: the server makes the slug from the name; the client never sends it.
// No "does this name exist?" query first: the unique indexes on name
// (case-insensitive) and slug refuse a duplicate even when two requests come
// at the same moment (11000 -> 409 in the error handler).
export const createCategory = async ({ name, description }) => {
  const categorySlug = createSlug(name);
  // Zod already requires a letter or digit, but slugify only knows some
  // alphabets (Latin, Arabic, Greek, Cyrillic, ...): a name such as "鞋子" has
  // letters and still gives an empty slug. The admin never sends a slug, so
  // the message talks about the name they can fix.
  if (categorySlug === '') {
    throw new AppError(
      'Category name cannot be turned into a link; use Latin or Arabic letters or digits.',
      400,
    );
  }

  const category = { name, slug: categorySlug };
  // An empty description is not stored at all (same rule as addresses).
  if (description !== '') category.description = description;

  return await Category.create(category);
};

// PATCH: `changes` holds only the fields the admin sent (validated by
// updateCategorySchema). The slug never changes (decision: stable URLs), and
// the model marks it immutable as well.
export const updateCategory = async (id, changes) => {
  // A value sets the field, null removes it (description), in one update.
  // A duplicate name (any case) is refused by the unique collation index
  // (11000 -> 409 in the error handler).
  const category = await Category.findByIdAndUpdate(
    id,
    buildMergePatchUpdate(changes),
    { returnDocument: 'after', runValidators: true },
  );
  if (!category) throw new AppError('Category not found', 404);

  return category;
};

// DELETE removes the category for good (a category made by mistake). Hiding is
// PATCH { isActive: false }. A category that still has products -> 409, so no
// product is left pointing to a missing category. Product.exists stops at the
// first match and is served by the categoryId index.
export const deleteCategory = async (id) => {
  const hasProducts = await Product.exists({ categoryId: id });
  if (hasProducts) {
    throw new AppError(
      'Category still has products; hide it instead (isActive: false)',
      409,
    );
  }

  const category = await Category.findByIdAndDelete(id);
  if (!category) throw new AppError('Category not found', 404);
};

// One page of active categories for shoppers, plus the total for the same
// filter. Returns data only; the controller builds the "meta".
export const listActiveCategories = async ({ page, limit }) => {
  const skip = (page - 1) * limit;

  // Sorted by name A -> Z, as a shopper expects in a menu. The collation makes
  // the sort ignore case ("apple Watches" before "Zebra Bags"); without it,
  // MongoDB compares bytes and every capital letter comes first. Names are
  // unique under this same collation, so there are no ties and the order is
  // stable between pages (no tie-breaker needed).
  // Accepted: no index serves this filter + sort, so MongoDB sorts in memory.
  // Fine for a few dozen categories; revisit if the list grows large.
  const [categories, total] = await Promise.all([
    Category.find(ACTIVE_FILTER)
      .collation(CATEGORY_NAME_COLLATION)
      .sort({ name: 1 })
      .skip(skip)
      .limit(limit)
      .select(PUBLIC_FIELDS),
    Category.countDocuments(ACTIVE_FILTER),
  ]);

  return { categories, total };
};

// GET /admin/categories: one page of all categories, hidden ones included, each
// with the number of its products (hidden products count too: any product stops
// a category from being deleted). Sorted like the public list.
export const listStaffCategories = async ({ page, limit }) => {
  const skip = (page - 1) * limit;

  const [categories, total] = await Promise.all([
    Category.find()
      .collation(CATEGORY_NAME_COLLATION)
      .sort({ name: 1 })
      .skip(skip)
      .limit(limit),
    Category.countDocuments(),
  ]);

  // One query for the counts of the whole page, not one for each category.
  const counts = await Product.aggregate([
    { $match: { categoryId: { $in: categories.map(({ _id }) => _id) } } },
    { $group: { _id: '$categoryId', count: { $sum: 1 } } },
  ]);
  const countById = new Map(
    counts.map(({ _id, count }) => [String(_id), count]),
  );

  return {
    categories: categories.map((category) => ({
      ...category.toJSON(),
      productCount: countById.get(String(category._id)) ?? 0,
    })),
    total,
  };
};

// A hidden category and an unknown slug give the same 404 and message, so a
// shopper cannot tell them apart. Served by the unique slug index.
export const getActiveCategoryBySlug = async (slug) => {
  const category = await Category.findOne({ ...ACTIVE_FILTER, slug }).select(
    PUBLIC_FIELDS,
  );
  if (!category) throw new AppError('Category not found', 404);

  return category;
};

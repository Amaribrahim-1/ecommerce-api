import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { buildMergePatchUpdate } from '../../common/utils/buildMergePatchUpdate.js';
import { escapeRegex } from '../../common/utils/escapeRegex.js';
import { recordAudit } from '../audit/auditLog.service.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
} from '../audit/auditLog.constants.js';
import { hasCancellableOrder } from '../orders/order.service.js';
import { Category } from './category.model.js';
import { PRODUCT_SEARCH_INDEX, PRODUCT_SORTS } from './product.constants.js';
import { Product } from './product.model.js';
import { Variant } from './variant.model.js';
import { createSlug } from './slug.service.js';

// MongoDB does not check a ref, so the service checks the category before a
// product is made to point to it: on create, and on update when categoryId
// changes. Unknown -> 404; hidden -> 409 (it exists, but in the wrong state).
// Known and accepted: a read before the write (check-then-act), so a category
// deleted or hidden at the same moment can still end up with this product
// (staff only, rare).
const ensureActiveCategory = async (categoryId) => {
  const category = await Category.findById(categoryId);
  if (!category) throw new AppError('Category not found', 404);
  if (!category.isActive) {
    throw new AppError('Category is inactive; activate it first', 409);
  }
};

// POST /admin/products: one product with its first variants.
// Steps: category exists (404) and is active (409) -> slug from the title
// (400 if empty) -> one transaction: product, variants, audit entry.
// actor: req.currentUser, written to the audit log.
export const createProduct = async (actor, data) => {
  const { title, description, categoryId, images, attributes, variants } = data;

  // A read only, so it stays outside the transaction (keep it short).
  await ensureActiveCategory(categoryId);

  // Zod already requires a letter or digit, but slugify only knows some
  // alphabets, so a title can still give an empty slug (same as categories).
  const productSlug = createSlug(title);
  if (productSlug === '') {
    throw new AppError(
      'Product title cannot be turned into a link; use Latin or Arabic letters or digits.',
      400,
    );
  }

  try {
    // Product, variants and audit entry are saved together or not at all: if
    // any write throws (for example a duplicate SKU, 11000), the transaction
    // is aborted and nothing is left in the database. transaction() commits
    // when the callback finishes without an error, aborts when it throws, and
    // returns what the callback returns.
    // Rules inside the callback:
    // - every write gets { session }, or it is saved outside the transaction;
    // - one write after the other (await), never Promise.all: parallel
    //   operations on one session are not supported (Mongoose docs,
    //   "Transactions");
    // - no catch inside: the thrown error is what aborts the transaction;
    // - Mongoose may run the callback again on a retryable error, so it
    //   builds everything it needs itself and has no side effects (no email).
    return await mongoose.connection.transaction(async (session) => {
      // create() reads extra objects as more documents, so options need the
      // array form. One product in, an array of one product out.
      const [product] = await Product.create(
        [
          {
            title,
            slug: productSlug,
            description,
            categoryId,
            images,
            attributes,
          },
        ],
        { session },
      );

      // No stock: the schema default sets 0. The first stock comes only from
      // an inventory adjustment with reason initial_stock (P3-T05).
      const variantsToCreate = variants.map((variant) => ({
        ...variant,
        productId: product._id,
      }));

      // ordered: saved one after the other, not in parallel. Mongoose 9
      // requires it for create() with a session and several documents.
      const createdVariants = await Variant.create(variantsToCreate, {
        session,
        ordered: true,
      });

      // One entry for the whole creation, with the initial prices. No
      // "before": the product did not exist. A variant's price history stays
      // complete: its first variant.price_changed (P3-T04) holds this price
      // as "before".
      await recordAudit(
        {
          actor,
          action: AUDIT_ACTIONS.PRODUCT_CREATED,
          entityType: AUDIT_ENTITY_TYPES.PRODUCT,
          entityId: product._id,
          after: {
            title: product.title,
            categoryId: product.categoryId,
            variants: createdVariants.map((variant) => ({
              variantId: variant._id,
              sku: variant.sku,
              price: variant.price,
            })),
          },
        },
        { session },
      );

      return { product, variants: createdVariants };
    });
  } catch (err) {
    // Outside the transaction, so it is already aborted. The staff member
    // never sends a slug, so "A record with this slug already exists" would
    // confuse them: the message talks about the title they can change.
    // Every other error goes on unchanged (a duplicate SKU -> 409 in the
    // global error handler).
    if (err.code === 11000 && err.keyValue?.slug !== undefined) {
      throw new AppError(
        'A product with a similar title already exists; change the title',
        409,
      );
    }
    throw err;
  }
};

// PATCH /admin/products/:id: product-level fields only (title, description,
// categoryId, images, attributes, isActive); variants have their own
// endpoints (P3-T04). `changes` holds only the fields the staff member sent
// (validated by updateProductSchema).
// - The slug never changes, even when the title does (stable URLs, P3-T01);
//   the model marks it immutable as well.
// - isActive: false hides the product; its variants are not touched (the
//   "purchasable" check reads the variant, product and category flags).
// - Not audited, like category edits: the audit log is for money, stock,
//   roles, coupons and orders, and prices live on the variants.
export const updateProduct = async (id, changes) => {
  // Only when the staff member moves the product. A product whose current
  // category was hidden later can still be edited.
  if (changes.categoryId !== undefined) {
    await ensureActiveCategory(changes.categoryId);
  }

  // A value sets the field, null removes it (description), in one update.
  // [] is a value, so images: [] stores an empty list.
  // runValidators: update queries skip the schema validators by default
  // (Mongoose docs, "Update Validators"). With it, the count limits on images
  // and attributes still apply, because whole arrays are replaced with $set.
  const product = await Product.findByIdAndUpdate(
    id,
    buildMergePatchUpdate(changes),
    { returnDocument: 'after', runValidators: true },
  );

  if (!product) throw new AppError('Product not found', 404);
  return product;
};

// DELETE /admin/products/:id: removes a product made by mistake, together
// with its variants, for good. Hiding is PATCH { isActive: false }.
// Refused (409) while any variant still has stock, so units never vanish
// without an audit entry: bring the stock to 0 with an inventory adjustment
// (P3-T05) first, or hide the product instead.
// Refused (409) too while an order that can still be cancelled holds one of the
// variants: stock 0 may only mean the last unit is in that order, and a
// cancelled order puts its units back on the variant (P5-T05).
// Other orders do not stop it: their items keep snapshots of title, SKU and
// price.
// A cart line may still point to a deleted variant; the cart shows it as
// unavailable (P4-T03).
// actor: req.currentUser, written to the audit log.
export const deleteProduct = async (actor, id) => {
  // Everything (reads included) runs inside the transaction. If a stock
  // adjustment changes one of these variants after our read, deleting it
  // causes a write conflict, and Mongoose runs the callback again with fresh
  // data; if it comes after our delete, it waits until we commit and then
  // finds no variant (MongoDB Manual, "In-progress Transactions and Write
  // Conflicts"). So the stock check can never be based on an old value.
  // Same rules as createProduct: { session } on every operation, one after
  // the other, no catch inside (a throw aborts the transaction).
  await mongoose.connection.transaction(async (session) => {
    // By _id, never "id": id is a Mongoose virtual, not a stored field, so a
    // filter on it matches nothing.
    const product = await Product.findById(id).session(session);
    if (!product) throw new AppError('Product not found', 404);

    // One read serves three jobs: the two checks and the audit entry below.
    const variants = await Variant.find({ productId: product._id }).session(
      session,
    );
    if (variants.some((variant) => variant.stock > 0)) {
      throw new AppError(
        'Product still has stock; bring it to 0 with an inventory adjustment, or hide the product (isActive: false)',
        409,
      );
    }

    const isInCancellableOrder = await hasCancellableOrder(
      variants.map((variant) => variant._id),
      { session },
    );
    if (isInCancellableOrder) {
      throw new AppError(
        'Product is in an order that can still be cancelled; hide it instead (isActive: false)',
        409,
      );
    }

    await Variant.deleteMany({ productId: product._id }, { session });
    await Product.deleteOne({ _id: product._id }, { session });

    // After the delete this entry is the only trace of the product, so
    // "before" keeps what identifies it, in the same shape as
    // product.created. No "after": the product no longer exists.
    await recordAudit(
      {
        actor,
        action: AUDIT_ACTIONS.PRODUCT_DELETED,
        entityType: AUDIT_ENTITY_TYPES.PRODUCT,
        entityId: product._id,
        before: {
          title: product.title,
          slug: product.slug,
          categoryId: product.categoryId,
          variants: variants.map((variant) => ({
            variantId: variant._id,
            sku: variant.sku,
            price: variant.price,
          })),
        },
      },
      { session },
    );
  });
};

// The categories whose products may be listed. Hiding a category does not
// touch its products (purchasable rule), so the list checks the category too.
// - No ?category=: every active category. distinct() returns plain ObjectIds,
//   ready for $in: Mongoose does not cast values inside an aggregation.
// - ?category=<slug>: that category only, if it is active. Unknown or hidden
//   -> [] -> an empty list (P3-T06: a filter narrows the list, an empty
//   result is not an error, and a hidden category cannot be told apart from
//   an unknown one). Served by the unique slug index. exists() answers
//   { _id } or null without loading the whole category.
const findListedCategoryIds = async (categorySlug) => {
  if (categorySlug === undefined) {
    return await Category.distinct('_id', { isActive: true });
  }

  const category = await Category.exists({
    slug: categorySlug,
    isActive: true,
  });
  return category ? [category._id] : [];
};

// The conditions one active variant must meet, from the price and stock
// filters. They go in one $elemMatch, so the SAME variant must be in the price
// range and (with inStock) have stock: without $elemMatch, a product with
// variants at 1200 and 1500 would pass 1300-1400, one variant meeting each
// bound (MongoDB Manual, "Query an Array of Embedded Documents").
// Both price bounds share one object: a second "price" key would replace the
// first. The values are already numbers (Zod), which matters here because
// Mongoose does not cast an aggregation. Returns {} when no filter is sent.
const buildVariantConditions = ({ minPrice, maxPrice, inStock }) => {
  const conditions = {};

  const price = {};
  if (minPrice !== undefined) price.$gte = minPrice;
  if (maxPrice !== undefined) price.$lte = maxPrice;
  if (Object.keys(price).length > 0) conditions.price = price;

  if (inStock) conditions.stock = { $gt: 0 };

  return conditions;
};

// The stages for ?q=. A title matches if at least one of the two finds it:
// text (whole words, singular or plural) or autocomplete (the beginning of a
// word). Several words: any of them is enough ("air runner" also finds
// "Air Max").
// $search gives every product a score (how well it matches), kept beside the
// document, not in it. $meta copies it into a normal field, so sort=relevance
// is a $sort on a field like the others. Only in this function, because
// $meta: 'searchScore' fails in a query without $search (MongoDB Manual,
// "$meta").
const buildSearchStages = (q) => [
  {
    $search: {
      index: PRODUCT_SEARCH_INDEX,
      compound: {
        should: [
          { text: { query: q, path: 'title' } },
          { autocomplete: { query: q, path: 'title' } },
        ],
        minimumShouldMatch: 1,
      },
    },
  },
  { $addFields: { searchScore: { $meta: 'searchScore' } } },
];

// GET /products: one page of the products a shopper can buy.
// A product is listed only if it is active, its category is active, and it
// has at least one active variant. Price and stock live on the variants
// (separate collection, P1-T08), so they are computed here at read time
// instead of being copied onto the product (P3-T06: one source of truth, no
// sync code in every write path). Returns data only; the controller builds
// the "meta".
// Filters (all optional, validated by listProductsQuerySchema): q (search in
// the title), category (slug), minPrice/maxPrice (piasters), inStock; sort is
// one of PRODUCT_SORTS.
export const listActiveProducts = async ({
  page,
  limit,
  q,
  category,
  minPrice,
  maxPrice,
  inStock,
  sort,
}) => {
  const skip = (page - 1) * limit;

  const categoryIds = await findListedCategoryIds(category);
  // No category can be listed (unknown or hidden slug, or none active): no
  // product can match, so the aggregation is skipped.
  if (categoryIds.length === 0) return { products: [], total: 0 };

  // With price or stock filters: at least one active variant meets all of
  // them. Without: at least one active variant (nothing to buy otherwise).
  const variantConditions = buildVariantConditions({
    minPrice,
    maxPrice,
    inStock,
  });
  const variantFilter =
    Object.keys(variantConditions).length > 0
      ? { $elemMatch: variantConditions }
      : { $ne: [] };

  const [result] = await Product.aggregate([
    // Only when the shopper searches. $search must be the first stage of the
    // pipeline (MongoDB Search docs); every stage below then works on the
    // products it found.
    ...(q === undefined ? [] : buildSearchStages(q)),
    // As early as possible, to drop products before the costly lookup. With
    // no search it is the first stage, so it can use the categoryId index.
    // After a search it cannot; a filter inside $search would be faster
    // (MongoDB Manual, "$match"), but needs these fields in the search index.
    // Accepted for a small catalog: one rule, in one place, for both cases.
    { $match: { isActive: true, categoryId: { $in: categoryIds } } },
    // The product's active variants, with price and stock only. Served by the
    // { productId, size, color } index (productId is its first key).
    // The price and stock filters are NOT applied here: they would remove
    // variants from this array, and the card's minPrice/maxPrice would then
    // be computed from the matching variants only. They decide below whether
    // the product is listed, without changing what it shows.
    {
      $lookup: {
        from: Variant.collection.name,
        localField: '_id',
        foreignField: 'productId',
        pipeline: [
          { $match: { isActive: true } },
          { $project: { price: 1, stock: 1 } },
        ],
        as: 'variants',
      },
    },
    // No active variant (or none meeting the price/stock filters): the
    // product is dropped.
    { $match: { variants: variantFilter } },
    // '$variants.price' is the array of the prices; $min/$max with one array
    // operand walk through it. In stock = at least one active variant with
    // stock above 0, so the highest stock is above 0.
    {
      $addFields: {
        minPrice: { $min: '$variants.price' },
        maxPrice: { $max: '$variants.price' },
        inStock: { $gt: [{ $max: '$variants.stock' }, 0] },
      },
    },
    // After $addFields, so the price sorts can use minPrice (searchScore, for
    // relevance, was added at the top). No index can serve this sort (the
    // fields are built inside the pipeline): the cost accepted with computing
    // prices at read time.
    { $sort: PRODUCT_SORTS[sort] },
    // Both branches receive the same documents, so the total always matches
    // the page. countDocuments could not do this: part of the filter (active
    // variants) is computed inside the pipeline.
    {
      $facet: {
        products: [
          { $skip: skip },
          { $limit: limit },
          // An allow-list: aggregation results are plain objects, so the
          // model's toJSON (which hides __v) does not run. variants stays
          // out: public lists never show stock numbers.
          {
            $project: {
              title: 1,
              slug: 1,
              // null when the product has no images.
              image: { $first: '$images' },
              minPrice: 1,
              maxPrice: 1,
              inStock: 1,
            },
          },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ]);

  // $count returns nothing (not 0) when no product matches, so total is [].
  return { products: result.products, total: result.total[0]?.count ?? 0 };
};

// GET /products/:slug: the page of one product a shopper can buy, with its
// category and active variants. Same rule as the list: active product, active
// category, at least one active variant. Anything else gives the same 404 and
// message, so a shopper cannot tell a hidden product from an unknown slug.
export const getActiveProductBySlug = async ({ slug }) => {
  // populate replaces the id in categoryId with the category itself. match
  // does not filter the product: with a hidden category the product still
  // comes back, with categoryId null (Mongoose docs, "Populate").
  const product = await Product.findOne({ slug, isActive: true })
    .select('title slug description images attributes categoryId')
    .populate({
      path: 'categoryId',
      match: { isActive: true },
      select: 'name slug -_id',
    });
  if (!product?.categoryId) throw new AppError('Product not found', 404);

  // Oldest first. Without a sort MongoDB guarantees no order, so the sizes
  // could move around between two visits.
  const variants = await Variant.find({
    productId: product._id,
    isActive: true,
  })
    .select('size color price stock')
    .sort({ _id: 1 });
  // find() returns [] when nothing matches, never null.
  if (variants.length === 0) throw new AppError('Product not found', 404);

  // Written field by field (an allow-list), so a new internal field never
  // reaches shoppers by accident. The stock number stays here: shoppers only
  // see inStock. The variant _id is what the cart will send (P4-T02).
  return {
    _id: product._id,
    title: product.title,
    slug: product.slug,
    description: product.description,
    images: product.images,
    attributes: product.attributes,
    category: product.categoryId,
    variants: variants.map((variant) => ({
      _id: variant._id,
      size: variant.size,
      color: variant.color,
      price: variant.price,
      inStock: variant.stock > 0,
    })),
  };
};

// What staff see of a product's category. isActive is included because a
// hidden category explains why an active product is missing from the store.
const STAFF_CATEGORY_FIELDS = 'name slug isActive';

// The staff view of one product: the whole document, with its category and the
// variants given. Used by the list and the single product, so the two never
// differ. The fields are not listed one by one as in getActiveProductBySlug,
// because staff may see all of them.
// toJSON() gives a plain object without __v (spreading the document itself
// would copy Mongoose's internals, not the fields). The populated category
// sits in categoryId and is only renamed here.
const toStaffProduct = (product, variants) => {
  const { categoryId: category, ...productFields } = product.toJSON();
  return { ...productFields, category, variants };
};

// GET /admin/products/:id: one product as it is in the database, for staff.
// Nothing is filtered: a hidden product, category or variant is shown with
// isActive: false, and stock is the exact number. Only an unknown id is a 404.
export const getStaffProduct = async ({ id }) => {
  // No match, unlike the public page: a hidden category must show too.
  const product = await Product.findById(id).populate({
    path: 'categoryId',
    select: STAFF_CATEGORY_FIELDS,
  });
  if (!product) throw new AppError('Product not found', 404);

  const variants = await Variant.find({ productId: product._id }).sort({
    _id: 1,
  });

  return toStaffProduct(product, variants);
};

// The ?q= of the staff list: the text anywhere in the title, or in the SKU of
// one of the variants, ignoring case. A regex, not the MongoDB Search index of
// the store: staff type a piece of a SKU ("-BLK"), and a new product must show
// at once, while the search index is built in the background. No index serves
// it, which is fine for the staff list of a small catalog.
const buildStaffSearch = async (q) => {
  const pattern = { $regex: escapeRegex(q), $options: 'i' };
  const productIds = await Variant.distinct('productId', { sku: pattern });

  return [{ title: pattern }, { _id: { $in: productIds } }];
};

// GET /admin/products: one page of all products, hidden ones included, each
// with its category and all its variants.
// Filters (optional, validated by listStaffProductsQuerySchema): q, isActive
// and categoryId. Returns data only; the controller builds the "meta".
export const listStaffProducts = async (query) => {
  const { page, limit, q, isActive, categoryId } = query;

  const skip = (page - 1) * limit;

  // Compared with undefined, not if (isActive): false is a real filter here
  // (hidden products only), and if (false) would silently drop it.
  const filter = {};
  if (isActive !== undefined) filter.isActive = isActive;
  if (categoryId !== undefined) filter.categoryId = categoryId;
  if (q !== undefined) filter.$or = await buildStaffSearch(q);

  // Newest first; _id breaks ties, so no product repeats or goes missing
  // between pages. The two queries do not depend on each other, so they run in
  // parallel, with the same filter so the total matches the pages.
  const [products, total] = await Promise.all([
    Product.find(filter)
      .sort('-createdAt -_id')
      .skip(skip)
      .limit(limit)
      .populate({ path: 'categoryId', select: STAFF_CATEGORY_FIELDS }),
    Product.countDocuments(filter),
  ]);

  // One query for the variants of the whole page, not one per product (the
  // N+1 problem). They come back in one mixed array, sorted oldest first.
  const productIds = products.map((product) => product._id);
  const variants = await Variant.find({
    productId: { $in: productIds },
  }).sort({ _id: 1 });

  // Give each product its own variants. equals(), not ===: ids are objects,
  // and === is false for two objects even when they hold the same id.
  const productsWithVariants = products.map((product) => {
    const productVariants = variants.filter((variant) =>
      variant.productId.equals(product._id),
    );
    return toStaffProduct(product, productVariants);
  });

  return { products: productsWithVariants, total };
};

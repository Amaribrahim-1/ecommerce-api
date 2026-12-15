import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { buildMergePatchUpdate } from '../../common/utils/buildMergePatchUpdate.js';
import { recordAudit } from '../audit/auditLog.service.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
} from '../audit/auditLog.constants.js';
import { Category } from './category.model.js';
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
// Orders are not affected: their items keep snapshots of title, SKU and price.
// To revisit later (written in the decisions):
// - P4: a cart line may point to a deleted variant; the cart treats it as
//   unavailable.
// - P5: cancelling an order puts its stock back on the variant, so this guard
//   must also refuse while an order that can still be cancelled holds one of
//   these variants; otherwise the returned units have nowhere to go.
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

    // One read serves two jobs: the stock check and the audit entry below.
    const variants = await Variant.find({ productId: product._id }).session(
      session,
    );
    if (variants.some((variant) => variant.stock > 0)) {
      throw new AppError(
        'Product still has stock; bring it to 0 with an inventory adjustment, or hide the product (isActive: false)',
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

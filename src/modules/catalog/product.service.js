import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { recordAudit } from '../audit/auditLog.service.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
} from '../audit/auditLog.constants.js';
import { Category } from './category.model.js';
import { Product } from './product.model.js';
import { Variant } from './variant.model.js';
import { createSlug } from './slug.service.js';

// POST /admin/products: one product with its first variants.
// Steps: category exists (404) and is active (409) -> slug from the title
// (400 if empty) -> one transaction: product, variants, audit entry.
// actor: req.currentUser, written to the audit log.
export const createProduct = async (actor, data) => {
  const { title, description, categoryId, images, attributes, variants } = data;

  // Reads only, so they stay outside the transaction (keep it short).
  // MongoDB does not check a ref, so the service checks the category.
  // Known and accepted: a category deleted between this read and the
  // transaction would leave a product pointing to it (staff only, rare).
  const category = await Category.findById(categoryId);
  if (!category) throw new AppError('Category not found', 404);
  if (!category.isActive) {
    throw new AppError('Category is inactive; activate it first', 409);
  }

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

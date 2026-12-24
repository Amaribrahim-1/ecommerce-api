import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { buildMergePatchUpdate } from '../../common/utils/buildMergePatchUpdate.js';
import { recordAudit } from '../audit/auditLog.service.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
} from '../audit/auditLog.constants.js';
import { Product } from './product.model.js';
import { Variant } from './variant.model.js';

// Both duplicates are 11000. A duplicate SKU keeps the global message ("A
// record with this sku already exists."). A duplicate size+color comes from
// the { productId, size, color } index, whose keyValue lists all three keys (a
// missing size or color as null), so the global handler would say
// "productId": a message the staff member cannot act on. productId is in
// keyValue only for this index. Used by create and update, outside their
// transactions (already aborted there). Returns the error to throw.
const translateDuplicateSizeColor = (err) => {
  if (err.code === 11000 && err.keyValue?.productId !== undefined) {
    return new AppError(
      'This product already has a variant with the same size and color',
      409,
    );
  }
  return err;
};

// POST /admin/products/:id/variants: one new variant on an existing product.
// A hidden product (isActive: false) is accepted: staff can prepare its
// variants before showing it, and the purchasable rule keeps it unsold.
// actor: req.currentUser, written to the audit log.
export const createVariant = async (actor, productId, data) => {
  // A read only, so it stays outside the transaction. Reading it inside would
  // not help: a read in a transaction can see old data, and only writes to the
  // same document conflict (MongoDB Manual, "In-progress Transactions and
  // Stale Reads"). Known and accepted: a product deleted at this moment can be
  // left with this variant (written in the P3-T03 decisions).
  // exists() answers { _id } or null, without loading the whole product.
  const productExists = await Product.exists({ _id: productId });
  if (!productExists) throw new AppError('Product not found', 404);

  try {
    // The variant and its audit entry are saved together or not at all. Same
    // rules as createProduct: { session } on every write, one after the other,
    // no catch inside the callback.
    return await mongoose.connection.transaction(async (session) => {
      // productId comes from the path, after the spread, so the body can
      // never choose it. No stock: the schema default sets 0 (P3-T05).
      // create() needs the array form to accept options (Mongoose docs,
      // Model.create()).
      const [createdVariant] = await Variant.create([{ ...data, productId }], {
        session,
      });

      // The variant's first price, with who set it and when. Its later
      // variant.price_changed entries hold this price as "before".
      await recordAudit(
        {
          actor,
          action: AUDIT_ACTIONS.VARIANT_CREATED,
          entityType: AUDIT_ENTITY_TYPES.VARIANT,
          entityId: createdVariant._id,
          after: {
            productId: createdVariant.productId,
            sku: createdVariant.sku,
            price: createdVariant.price,
          },
        },
        { session },
      );

      return createdVariant;
    });
  } catch (err) {
    throw translateDuplicateSizeColor(err);
  }
};

// PATCH /admin/products/:id/variants/:variantId: price, size, color, isActive.
// `changes` holds only the fields the staff member sent (updateVariantSchema).
// - A price change writes one variant.price_changed entry (before/after,
//   actor). The same price again, or a change of other fields only, writes
//   none: the log holds changes that really happened.
// - size or color null removes it; the unique index still refuses a pair the
//   product already has (409).
// - isActive: false hides the variant; old orders keep their snapshots.
// - The SKU never changes (refused by the schema, immutable in the model).
// - A hidden product can still be edited, like adding a variant to it.
// actor: req.currentUser, written to the audit log.
export const updateVariant = async (actor, productId, variantId, changes) => {
  try {
    // The read, the update and the audit entry run in one transaction, so the
    // "before" in the log is always the price that was really replaced. If
    // another request changes this variant after our read, our update gets a
    // write conflict and transaction() runs the callback again with fresh
    // data (MongoDB Manual, "In-progress Transactions and Write Conflicts"),
    // the same protection as in deleteProduct. Same rules as createProduct:
    // { session } on every operation, one after the other, no catch inside.
    return await mongoose.connection.transaction(async (session) => {
      // Scoped by the parent: _id and productId together. A variant of another
      // product, an unknown variant and an unknown product all give the same
      // 404, so the answer tells nothing more. _id, never "id" (a virtual,
      // P3-T03).
      const variant = await Variant.findOne({
        _id: variantId,
        productId,
      }).session(session);
      if (!variant) throw new AppError('Variant not found', 404);

      // The same document we just read. returnDocument: 'after' (the default
      // returns the document before the update, Mongoose docs,
      // "How to Use findOneAndUpdate()"); runValidators: update queries skip
      // the schema validators by default (price > 0, whole number, lengths).
      const updatedVariant = await Variant.findOneAndUpdate(
        { _id: variant._id },
        buildMergePatchUpdate(changes),
        { returnDocument: 'after', runValidators: true, session },
      );

      if (changes.price !== undefined && changes.price !== variant.price) {
        await recordAudit(
          {
            actor,
            action: AUDIT_ACTIONS.VARIANT_PRICE_CHANGED,
            entityType: AUDIT_ENTITY_TYPES.VARIANT,
            entityId: variant._id,
            before: { price: variant.price },
            after: { price: updatedVariant.price },
          },
          { session },
        );
      }

      return updatedVariant;
    });
  } catch (err) {
    throw translateDuplicateSizeColor(err);
  }
};

// The purchasable rule (P1-T08) for one variant: the variant, its product and
// the product's category are all active. Returns the variant, or null when it
// cannot be bought (unknown or hidden, whichever of the three it is). It only
// answers the question; the caller decides what to do with null (the cart
// answers 404).
export const findPurchasableVariant = async (variantId) => {
  const variant = await Variant.findOne({ _id: variantId, isActive: true });
  if (!variant) return null;

  // match does not filter the product: with a hidden category the product
  // still comes back, with categoryId null, so both are checked below.
  const product = await Product.findOne({
    _id: variant.productId,
    isActive: true,
  }).populate({ path: 'categoryId', match: { isActive: true } });
  if (!product?.categoryId) return null;

  return variant;
};

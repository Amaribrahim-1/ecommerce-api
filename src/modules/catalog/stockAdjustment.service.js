import mongoose from 'mongoose';
import { AppError } from '../../common/errors/AppError.js';
import { recordAudit } from '../audit/auditLog.service.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  STOCK_REASONS,
} from '../audit/auditLog.constants.js';
import { Variant } from './variant.model.js';

// Writes the ledger entry of one stock change, for adjustStock,
// takeOrderedStock and returnOrderedStock. variant is the document after an
// atomic $inc, so nothing else changed the stock in between: before = after -
// change, exactly, without reading the variant first.
// orderId: only when an order made the change.
const recordStockChange = async (
  actor,
  variant,
  { change, reason, note, orderId },
  { session },
) => {
  await recordAudit(
    {
      actor,
      action: AUDIT_ACTIONS.VARIANT_STOCK_ADJUSTED,
      entityType: AUDIT_ENTITY_TYPES.VARIANT,
      entityId: variant._id,
      before: { stock: variant.stock - change },
      after: { stock: variant.stock },
      reason,
      note,
      meta: orderId ? { change, orderId } : { change },
    },
    { session },
  );
};

// The filter and update of one adjustment. Every rule that depends on the
// variant's current state is a condition in the filter, so MongoDB checks it
// at the moment of the write, never JavaScript before it:
// - initial_stock: only while the flag is not set yet, and the same update
//   sets it. Check and mark are one atomic step, so of two requests at the
//   same moment only one finds the flag unset; the other matches nothing.
//   { $ne: true } and not false: variants saved before P3-T05 have no
//   initialStockSet in the database, and $ne also matches a missing field
//   (MongoDB Manual, "$ne").
// - any other reason: only after the initial stock (decision 2 of P3-T05), so
//   every variant's stock history starts with its initial_stock entry.
// - stock going out (change < 0): only if at least that many units are there,
//   so stock never goes below 0. stock + change >= 0 is stock >= -change.
//   Coming in needs no stock condition.
const buildStockUpdate = (variantId, change, reason) => {
  const isInitialStock = reason === STOCK_REASONS.INITIAL_STOCK;

  const filter = {
    _id: variantId,
    initialStockSet: isInitialStock ? { $ne: true } : true,
  };
  if (change < 0) filter.stock = { $gte: -change };

  const update = { $inc: { stock: change } };
  if (isInitialStock) update.$set = { initialStockSet: true };

  return { filter, update };
};

// Called only after the conditional update matched nothing, to tell the staff
// member why. The write already failed, so this read decides nothing: it only
// picks the status and the message. One check per filter condition, in the
// filter's order, each looking at the field it is about (not at the reason
// alone), so the message stays right even for a caller that skipped the Zod
// schema (the seed, P7-T05). Known: in a rare race the variant can change
// between the refused write and this read (MongoDB Manual, "Transactions and
// Read Concern": "local" may, not must, read from the transaction's
// snapshot); the data stays right, only the message could be the less
// precise one.
const explainRefusedAdjustment = async (variantId, reason, session) => {
  const variant = await Variant.findById(variantId)
    .select('stock initialStockSet')
    .session(session);

  if (!variant) return new AppError('Variant not found', 404);

  // Loaded documents get the default (false) for a missing flag.
  const isInitialStock = reason === STOCK_REASONS.INITIAL_STOCK;
  if (isInitialStock && variant.initialStockSet) {
    return new AppError(
      'Initial stock is already set for this variant; use restock or correction',
      409,
    );
  }
  if (!isInitialStock && !variant.initialStockSet) {
    return new AppError(
      'Set the initial stock first (reason: initial_stock)',
      409,
    );
  }
  return new AppError('Not enough stock for this change', 409);
};

// POST /admin/variants/:variantId/stock-adjustments: the only way staff change
// stock. data = { change, reason, note } from createStockAdjustmentSchema.
// A hidden variant, or one of a hidden product, can be adjusted: staff may
// prepare stock before showing it (same rule as adding a variant).
// actor: req.currentUser, written to the audit log.
export const adjustStock = async (actor, variantId, data) => {
  const { change, reason, note } = data;
  const { filter, update } = buildStockUpdate(variantId, change, reason);

  // The stock change and its ledger entry are saved together or not at all,
  // so the log always explains the current stock. Same rules as the other
  // transactions: { session } on every operation, one after the other, no
  // catch inside (the throw is what aborts).
  return mongoose.connection.transaction(async (session) => {
    // One step on one document: MongoDB checks the filter and applies the
    // update together (MongoDB Manual, "Atomicity and Transactions"), so two
    // requests at the same moment can never both pass a condition that only
    // one of them should pass. We never read the stock in JavaScript and
    // decide there: that value could be old by the time we write
    // (read-modify-write race).
    // No runValidators: update validators ignore $inc even when turned on
    // (Mongoose docs, "Update Validators Only Run For Some Operations"), so
    // the schema's min: 0 cannot help here. The filter is the guard.
    const variant = await Variant.findOneAndUpdate(filter, update, {
      returnDocument: 'after',
      session,
    });

    // null = the filter matched nothing. findOneAndUpdate does not throw for
    // that; we must, or the transaction would commit as if all went well.
    if (!variant) {
      throw await explainRefusedAdjustment(variantId, reason, session);
    }

    await recordStockChange(
      actor,
      variant,
      { change, reason, note },
      { session },
    );

    return variant;
  });
};

// Takes the units of one order line out of the stock, and writes its ledger
// entry. "Is there enough?" is a condition in the filter, checked by MongoDB in
// the same step as the $inc, so the last unit is never sold twice (same guard as
// adjustStock).
// Always answers { isTaken, availableQuantity }: how many are left when there are
// not enough, otherwise null. It only answers; placeOrder decides what to tell
// the customer. It must throw when isTaken is false: that throw is what undoes
// the lines already taken.
// Whether the variant is on sale is not checked here: priceCart has just done it
// in the same transaction.
// actor: the customer who placed the order.
// session is required: the stock and the order are saved together or not at all.
export const takeOrderedStock = async (
  actor,
  { variantId, quantity, orderId },
  { session },
) => {
  const variant = await Variant.findOneAndUpdate(
    { _id: variantId, stock: { $gte: quantity } },
    { $inc: { stock: -quantity } },
    { returnDocument: 'after', session },
  );
  if (!variant) {
    // The write already failed, so this read decides nothing: it only gives the
    // customer a number. A deleted variant has none left.
    const current = await Variant.findById(variantId, 'stock', { session });
    return { isTaken: false, availableQuantity: current?.stock ?? 0 };
  }

  await recordStockChange(
    actor,
    variant,
    { change: -quantity, reason: STOCK_REASONS.ORDER_PLACED, orderId },
    { session },
  );

  return { isTaken: true, availableQuantity: null };
};

// Puts the units of one line of an order back (cancelled, or returned), and
// writes its ledger entry: the reverse of takeOrderedStock.
// $inc, so MongoDB does the adding: a sale at the same moment is never lost.
// Nothing here stops a second time. The callers do: an order can become
// cancelled only once, and a return received only once.
// A hidden variant gets its units back too: they are still on the shelf.
// actor: the staff member or customer who caused it.
// session is required: the stock and the order change together or not at all.
export const returnOrderedStock = async (
  actor,
  { variantId, quantity, orderId, reason = STOCK_REASONS.ORDER_CANCELLED },
  { session },
) => {
  const variant = await Variant.findOneAndUpdate(
    { _id: variantId },
    { $inc: { stock: quantity } },
    { returnDocument: 'after', session },
  );
  // The variant was deleted, so there is no stock to add to and nothing to
  // record. Not an error: the customer must still be able to cancel.
  if (!variant) return;

  await recordStockChange(
    actor,
    variant,
    { change: quantity, reason, orderId },
    { session },
  );
};

import { AppError } from '../../common/errors/AppError.js';
import { findPurchasableVariant } from '../catalog/variant.service.js';
import { CART_ITEMS_MAX, CART_ITEM_QUANTITY_MAX } from './cart.constants.js';
import { Cart } from './cart.model.js';

// POST /cart/items: puts a variant in the customer's cart, or adds to the
// quantity already there. Returns the whole cart after the change.
// Steps: can it be bought (404) -> maximum, stock and cart size (409) -> save.
// Known and accepted: the checks read before the save, so two requests of one
// customer at the same moment can both pass and end above a limit. It harms
// nobody else, and stock is guarded when the order is placed.
export const addCartItem = async (userId, { variantId, quantity }) => {
  const variant = await findPurchasableVariant(variantId);
  if (!variant) throw new AppError('Variant not found', 404);

  // The customer's cart is one document, or null before the first add. Its line
  // for this variant is one object of the items array, or undefined. equals(),
  // not ===: variantId in the document is an ObjectId, here it is a string.
  const cart = await Cart.findOne({ userId });
  const line = cart?.items.find((item) => item.variantId.equals(variantId));

  // What the line will hold after this add. No cart or no line counts as 0.
  const newQuantity = (line?.quantity ?? 0) + quantity;

  // Before the stock check, so the message below only ever shows a stock
  // number under the maximum (shoppers never see how much we really have).
  if (newQuantity > CART_ITEM_QUANTITY_MAX) {
    throw new AppError(
      `You can have at most ${CART_ITEM_QUANTITY_MAX} of this item in your cart`,
      409,
    );
  }

  // A friendly check only: nothing is reserved here. The guarantee is the
  // atomic stock deduction when the order is placed (P5-T02).
  if (newQuantity > variant.stock) {
    throw new AppError(
      variant.stock === 0
        ? 'This item is out of stock'
        : `Only ${variant.stock} left in stock`,
      409,
    );
  }

  // Only a new line makes the cart longer; adding to an existing one is
  // allowed even in a full cart.
  if (!line && cart?.items.length >= CART_ITEMS_MAX) {
    throw new AppError(
      `Your cart can have at most ${CART_ITEMS_MAX} different items`,
      409,
    );
  }

  // First add ever: create an empty cart. If two requests get here together,
  // the unique userId index lets only one create it, and the other finds it
  // ready. That holds because the filter is userId alone; any other condition
  // in it could give a duplicate key error instead (MongoDB Manual, "Upsert
  // with Unique Index").
  if (!cart) {
    await Cart.updateOne(
      { userId },
      { $setOnInsert: { items: [] } },
      { upsert: true },
    );
  }

  // The save is one of two updates, each with its condition in the filter, so
  // MongoDB checks and writes in one step. Not cart.save() on the copy read
  // above: that copy may already be old, and would overwrite another request.

  // 1. The variant is in the cart: increase its line. $ is the position of the
  // line the filter matched. $inc adds to the number stored now, so two
  // requests at the same moment are both counted.
  const increasedCart = await Cart.findOneAndUpdate(
    { userId, 'items.variantId': variantId },
    { $inc: { 'items.$.quantity': quantity } },
    { returnDocument: 'after' },
  );
  if (increasedCart) return await getCart(userId);

  // 2. It is not: add a new line. $ne on an array means "no line has this
  // variant", so a variant never gets two lines.
  const extendedCart = await Cart.findOneAndUpdate(
    { userId, 'items.variantId': { $ne: variantId } },
    { $push: { items: { variantId, quantity } } },
    { returnDocument: 'after', runValidators: true },
  );
  // Neither matched: another request added this variant between the two.
  if (!extendedCart) {
    throw new AppError('Your cart was just changed; please try again', 409);
  }
  return await getCart(userId);
};

// GET /cart, and the answer of POST /cart/items: the cart as the customer sees
// it. The database holds only variantId and quantity; everything else is read
// from the catalog now, so a new price shows at once. A customer who never
// added anything gets an empty cart.
// Not handled yet (P4-T03): a hidden variant, product or category still shows
// and counts in the subtotal, and so does a line above the current stock.
export const getCart = async (userId) => {
  const cart = await Cart.findOne({ userId }).populate({
    path: 'items.variantId',
    select: 'sku size color price productId',
    populate: { path: 'productId', select: 'title' },
  });
  if (!cart) return { items: [], subtotal: 0 };

  // populate puts null in place of a document that no longer exists. Deleting a
  // product deletes its variants too, but not the cart lines that point to them,
  // so those lines are left out before anything is read from them. The product
  // is checked as well: it is read after the variants, and may be deleted in
  // between.
  const items = cart.items
    .filter((item) => item.variantId?.productId)
    .map((item) => {
      // After populate, these two "ids" hold whole documents.
      const variant = item.variantId;
      const product = variant.productId;

      return {
        variantId: variant._id,
        title: product.title,
        sku: variant.sku,
        size: variant.size,
        color: variant.color,
        unitPrice: variant.price,
        quantity: item.quantity,
        lineTotal: variant.price * item.quantity,
      };
    });

  const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);

  return { items, subtotal };
};

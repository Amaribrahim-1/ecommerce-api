import { AppError } from '../../common/errors/AppError.js';
import { findPurchasableVariant } from '../catalog/variant.service.js';
import {
  CART_ITEMS_MAX,
  CART_ITEM_QUANTITY_MAX,
  CART_LINE_ISSUES,
} from './cart.constants.js';
import { Cart } from './cart.model.js';

// Refuses a line quantity above the current stock. Used by add and update.
// A friendly check only: nothing is reserved here. The guarantee is the atomic
// stock deduction when the order is placed (takeOrderedStock).
const ensureEnoughStock = (variant, quantity) => {
  if (quantity > variant.stock) {
    throw new AppError(
      variant.stock === 0
        ? 'This item is out of stock'
        : `Only ${variant.stock} left in stock`,
      409,
    );
  }
};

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

  ensureEnoughStock(variant, newQuantity);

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

// What is wrong with one cart line now. Always the same shape:
// - issue: a CART_LINE_ISSUES code, or null when it can be bought as it is.
// - availableQuantity: how many are left, only when there are too few of them.
//   Otherwise null: shoppers never see the stock without a reason.
// `variant` is the populated one: it needs isActive and stock, its product's
// isActive, and that product's category's isActive. A field missing from the
// populate select would make every line unavailable, without any error.
// The same purchasable rule as findPurchasableVariant, but on data already
// loaded: calling that function here would query the database for every line.
const getLineIssue = (variant, quantity) => {
  const product = variant?.productId;
  const category = product?.categoryId;

  // First, because the stock of an item that is not sold does not matter. ?.
  // covers a deleted variant, product or category: no isActive means not sold.
  if (!variant?.isActive || !product?.isActive || !category?.isActive) {
    return { issue: CART_LINE_ISSUES.UNAVAILABLE, availableQuantity: null };
  }

  if (quantity > variant.stock) {
    return {
      issue: CART_LINE_ISSUES.INSUFFICIENT_STOCK,
      availableQuantity: variant.stock,
    };
  }

  return { issue: null, availableQuantity: null };
};

// GET /cart, and the answer of every other cart endpoint: the cart as the
// customer sees it. The database holds only variantId and quantity; everything
// else is read from the catalog now, so a new price shows at once. A customer
// who never added anything gets an empty cart.
// The catalog may have changed since a line was added. Such a line is shown with
// its issue, never hidden or corrected here: the customer decides what to do.
// Checkout (priceCart) reads the cart through this function too, and refuses
// any line with an issue.
// session: given by placeOrder, so the read is part of its transaction. populate
// takes it from the query, so it is not repeated below.
export const getCart = async (userId, { session } = {}) => {
  const cart = await Cart.findOne({ userId }, null, { session }).populate({
    path: 'items.variantId',
    select: 'sku size color price productId isActive stock',
    // A deleted variant would become null, and its id would be lost. Keep the
    // id, so the customer can still remove the line (Mongoose docs, "Transform
    // populated documents").
    transform: (doc, id) => doc ?? id,
    populate: {
      path: 'productId',
      select: 'title slug images categoryId isActive',
      populate: {
        path: 'categoryId',
        select: 'isActive',
      },
    },
  });
  if (!cart) return { items: [], subtotal: 0 };

  const items = cart.items.map((item) => {
    // After populate, these two "ids" hold whole documents. For a deleted
    // variant this is still the id: _id works on it, the rest is undefined.
    const variant = item.variantId;
    const product = variant.productId;

    const { issue, availableQuantity } = getLineIssue(variant, item.quantity);

    // null, not undefined, for what no longer exists: JSON drops undefined, and
    // every line must have the same fields.
    return {
      variantId: variant._id,
      productId: product?._id ?? null,
      title: product?.title ?? null,
      // To link back to the product page, and its picture: the first image,
      // as on the product list. image is left out when there is none.
      slug: product?.slug ?? null,
      image: product?.images?.[0],
      sku: variant.sku ?? null,
      size: variant.size ?? null,
      color: variant.color ?? null,
      unitPrice: variant.price ?? null,
      quantity: item.quantity,
      lineTotal: variant.price ? variant.price * item.quantity : null,
      issue,
      availableQuantity,
    };
  });

  // Only the lines that can be bought as they are.
  const subtotal = items.reduce((sum, item) => {
    return item.issue ? sum : sum + item.lineTotal;
  }, 0);

  return { items, subtotal };
};

// DELETE /cart/items/:variantId: takes the whole line out, whatever its
// quantity. No purchasable check, unlike addCartItem: a customer must be able
// to remove an item that was hidden or deleted after they added it.
export const removeCartItem = async (userId, variantId) => {
  // The filter asks for this customer's cart only if it has this variant.
  // $pull alone reports nothing when no line matches, so this condition is what
  // makes the 404 possible. $pull then removes the matching line.
  const cart = await Cart.findOneAndUpdate(
    { userId, 'items.variantId': variantId },
    { $pull: { items: { variantId } } },
  );
  if (!cart) throw new AppError('Item not found in your cart', 404);

  return await getCart(userId);
};

// DELETE /cart: empties the lines and keeps the cart document, since every
// customer has one cart. No error when there is nothing to clear, or no cart
// at all: the customer wanted an empty cart and has one.
// session: given by placeOrder, so an order that fails leaves the cart full.
export const clearCart = async (userId, { session } = {}) => {
  await Cart.updateOne({ userId }, { $set: { items: [] } }, { session });
  return await getCart(userId, { session });
};

// PATCH /cart/items/:variantId: replaces the quantity of a line. `quantity` is
// the final number, not an amount to add, so the maximum is already checked by
// Zod and sending the same request twice changes nothing more.
// Steps: is it in the cart (404) -> can it be bought, is there stock (409) ->
// save.
export const updateCartItem = async (userId, variantId, quantity) => {
  // This customer's cart, only if it has this variant.
  const lineFilter = { userId, 'items.variantId': variantId };

  // First, so a variant that is not in the cart always gives the same 404,
  // whether it is on sale, hidden or unknown.
  const isInCart = await Cart.exists(lineFilter);
  if (!isInCart) throw new AppError('Item not found in your cart', 404);

  // 409, not the 404 of addCartItem: the line is in the cart, it just cannot
  // be bought now. The message does not say why.
  const variant = await findPurchasableVariant(variantId);
  if (!variant) throw new AppError('This item is no longer available', 409);

  // Lowering the quantity can be refused too: 3 to 2 when only 1 is left.
  ensureEnoughStock(variant, quantity);

  // $ is the position of the line the filter matched.
  const updatedCart = await Cart.findOneAndUpdate(
    lineFilter,
    { $set: { 'items.$.quantity': quantity } },
    { runValidators: true },
  );
  // The line was removed (from another tab, for example) after the first check.
  if (!updatedCart) throw new AppError('Item not found in your cart', 404);

  return await getCart(userId);
};

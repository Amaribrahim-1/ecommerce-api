import { sendSuccess } from '../../common/http/sendSuccess.js';
import {
  addCartItem,
  clearCart,
  getCart,
  removeCartItem,
  updateCartItem,
} from './cart.service.js';

// HTTP in and out only: read the validated request, call the service, send
// the response. The rules live in cart.service.js.

// GET /cart. A customer who never added anything gets an empty cart, not a
// 404: "nothing in it yet" is a normal state.
export const getCartController = async (req, res) => {
  const cart = await getCart(req.currentUser._id);
  sendSuccess(res, 200, { cart });
};

// POST /cart/items. The user comes from the verified token, never from the
// request, so nobody can reach another customer's cart. 200, not 201: the
// request may only increase a line that already exists. The whole cart is
// returned, so the client does not need a GET after every add.
export const addCartItemController = async (req, res) => {
  const cart = await addCartItem(req.currentUser._id, req.validated.body);
  sendSuccess(res, 200, { cart });
};

// PATCH /cart/items/:variantId. The line comes from the path, its new quantity
// from the body.
export const updateCartItemController = async (req, res) => {
  const cart = await updateCartItem(
    req.currentUser._id,
    req.validated.params.variantId,
    req.validated.body.quantity,
  );
  sendSuccess(res, 200, { cart });
};

// DELETE /cart/items/:variantId. 200 with the whole cart, not 204: the
// subtotal has changed, and the client needs to show it.
export const removeCartItemController = async (req, res) => {
  const cart = await removeCartItem(
    req.currentUser._id,
    req.validated.params.variantId,
  );
  sendSuccess(res, 200, { cart });
};

// DELETE /cart. Same answer as the others: the cart, now empty. Clearing a
// cart that is already empty is a 200 too, because the result is what the
// customer asked for.
export const clearCartController = async (req, res) => {
  const cart = await clearCart(req.currentUser._id);
  sendSuccess(res, 200, { cart });
};

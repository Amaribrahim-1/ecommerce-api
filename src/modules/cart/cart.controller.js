import { sendSuccess } from '../../common/http/sendSuccess.js';
import { addCartItem, getCart } from './cart.service.js';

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

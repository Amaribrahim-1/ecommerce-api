import { sendSuccess } from '../../common/http/sendSuccess.js';
import { placeOrder } from './order.service.js';

// HTTP in and out only. The rules live in order.service.js.

// POST /orders. The whole user is passed, not only its id: the service needs
// the addresses too, and authenticate has already loaded them.
export const placeOrderController = async (req, res) => {
  const order = await placeOrder(req.currentUser, req.validated.body);
  sendSuccess(res, 201, { order });
};

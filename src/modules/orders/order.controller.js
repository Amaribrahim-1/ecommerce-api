import { buildPaginationMeta } from '../../common/http/buildPaginationMeta.js';
import { sendSuccess } from '../../common/http/sendSuccess.js';
import {
  acceptOrder,
  cancelMyOrder,
  cancelOrderAsStaff,
  deliverOrder,
  getMyOrder,
  getOrder,
  listMyOrders,
  listOrders,
  markOrderPaid,
  packOrder,
  placeOrder,
  shipOrder,
} from './order.service.js';

// HTTP in and out only. The rules live in order.service.js.

// POST /orders. The whole user is passed, not only its id: the service needs
// the addresses too, and authenticate has already loaded them.
export const placeOrderController = async (req, res) => {
  const order = await placeOrder(req.currentUser, req.validated.body);
  sendSuccess(res, 201, { order });
};

// GET /users/me/orders. The id comes from the verified token, never from the
// request, so a customer can only ask for their own orders.
export const listMyOrdersController = async (req, res) => {
  const { orders, total } = await listMyOrders(
    req.currentUser._id,
    req.validated.query,
  );
  const meta = buildPaginationMeta({ ...req.validated.query, total });

  sendSuccess(res, 200, { orders }, meta);
};

// GET /users/me/orders/:id. Both ids go to the service: whose order (token) and
// which one (path). It answers 404 when the two do not match.
export const getMyOrderController = async (req, res) => {
  const order = await getMyOrder(req.currentUser._id, req.validated.params.id);
  sendSuccess(res, 200, { order });
};

// POST /users/me/orders/:id/cancel. The whole user is passed, not only its id:
// the order and the audit log also store the role of who cancelled. 200, not
// 201: nothing new is created.
export const cancelMyOrderController = async (req, res) => {
  const order = await cancelMyOrder(
    req.currentUser,
    req.validated.params.id,
    req.validated.body.reason,
  );
  sendSuccess(res, 200, { order });
};

// GET /admin/orders. Staff only (order.admin.routes.js); every filter comes from
// the query.
export const listOrdersController = async (req, res) => {
  const { orders, total } = await listOrders(req.validated.query);
  const meta = buildPaginationMeta({ ...req.validated.query, total });

  sendSuccess(res, 200, { orders }, meta);
};

// GET /admin/orders/:id
export const getOrderController = async (req, res) => {
  const order = await getOrder(req.validated.params.id);
  sendSuccess(res, 200, { order });
};

// POST /admin/orders/:id/accept: pending -> accepted. The whole user is passed,
// as in cancelMyOrderController: the history and the audit log store who did it
// and their role. The client sends no status; the service decides the move.
export const acceptOrderController = async (req, res) => {
  const order = await acceptOrder(req.currentUser, req.validated.params.id);
  sendSuccess(res, 200, { order });
};

// POST /admin/orders/:id/pack: accepted -> packing.
export const packOrderController = async (req, res) => {
  const order = await packOrder(req.currentUser, req.validated.params.id);
  sendSuccess(res, 200, { order });
};

// POST /admin/orders/:id/ship: packing -> shipped. The body holds what staff know
// about the parcel: { carrier, trackingNote }, both optional.
export const shipOrderController = async (req, res) => {
  const order = await shipOrder(
    req.currentUser,
    req.validated.params.id,
    req.validated.body,
  );
  sendSuccess(res, 200, { order });
};

// POST /admin/orders/:id/deliver: shipped -> delivered. The payment is a separate
// action (markOrderPaidController).
export const deliverOrderController = async (req, res) => {
  const order = await deliverOrder(req.currentUser, req.validated.params.id);
  sendSuccess(res, 200, { order });
};

// POST /admin/orders/:id/mark-paid: the cash of a delivered order arrived. No
// body: who confirmed it comes from the token, and the time from the server.
export const markOrderPaidController = async (req, res) => {
  const order = await markOrderPaid(req.currentUser, req.validated.params.id);
  sendSuccess(res, 200, { order });
};

// POST /admin/orders/:id/cancel: pending, accepted or packing -> cancelled. The
// body holds only the reason; who cancelled comes from the token.
export const cancelOrderController = async (req, res) => {
  const order = await cancelOrderAsStaff(
    req.currentUser,
    req.validated.params.id,
    req.validated.body.reason,
  );
  sendSuccess(res, 200, { order });
};

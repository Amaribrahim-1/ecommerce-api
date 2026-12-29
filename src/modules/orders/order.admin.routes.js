import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  acceptOrderController,
  cancelOrderController,
  deliverOrderController,
  getOrderController,
  listOrdersController,
  markOrderPaidController,
  packOrderController,
  shipOrderController,
} from './order.controller.js';
import {
  cancelOrderSchema,
  listOrdersQuerySchema,
  shipOrderSchema,
} from './order.validation.js';

// The orders of every customer, mounted at /api/v1/admin/orders. There is no
// ownership check here, unlike in order.me.routes.js: the role is the only thing
// that protects this data, so the guard is set once for the whole router and no
// route can be added without it. The catalog manager has no order rights.
export const orderAdminRouter = Router();

orderAdminRouter.use(
  authenticate,
  authorize(ROLES.ADMIN, ROLES.ORDER_OPERATOR),
);

orderAdminRouter.get(
  '/',
  validation({ query: listOrdersQuerySchema }),
  listOrdersController,
);

orderAdminRouter.get(
  '/:id',
  validation({ params: idParamsSchema }),
  getOrderController,
);

// Moving an order one step forward: one action for each step, not PATCH
// { status }. The client asks for a step, and the server decides the status.
// Only ship takes a body. Order of checks: 401 -> 403 -> 400 (a bad id or body)
// -> 404 (not found) -> 409 (the order is not in the status before this step).
orderAdminRouter.post(
  '/:id/accept',
  validation({ params: idParamsSchema }),
  acceptOrderController,
);

orderAdminRouter.post(
  '/:id/pack',
  validation({ params: idParamsSchema }),
  packOrderController,
);

orderAdminRouter.post(
  '/:id/ship',
  validation({ params: idParamsSchema, body: shipOrderSchema }),
  shipOrderController,
);

orderAdminRouter.post(
  '/:id/deliver',
  validation({ params: idParamsSchema }),
  deliverOrderController,
);

// Not a step of the journey: it changes the payment status only. Same order of
// checks; 409 = not delivered yet, cancelled, or already paid.
orderAdminRouter.post(
  '/:id/mark-paid',
  validation({ params: idParamsSchema }),
  markOrderPaidController,
);

// The way out of the journey, until the order is shipped. Same order of checks;
// 400 also = no reason, 409 = already shipped, delivered or cancelled.
orderAdminRouter.post(
  '/:id/cancel',
  validation({ params: idParamsSchema, body: cancelOrderSchema }),
  cancelOrderController,
);

import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  cancelMyOrderController,
  getMyOrderController,
  listMyOrdersController,
} from './order.controller.js';
import {
  cancelMyOrderSchema,
  listMyOrdersQuerySchema,
} from './order.validation.js';

// A customer's own orders, mounted at /api/v1/users/me/orders. The path starts
// with /users, but the work belongs to orders, so the file lives here (same
// idea as *.admin.routes.js: one file for each prefix).
// Customers only; the guard is set once for the whole router. Staff read orders
// from the admin queue (P6-T01).
export const myOrderRouter = Router();

myOrderRouter.use(authenticate, authorize(ROLES.CUSTOMER));

myOrderRouter.get(
  '/',
  validation({ query: listMyOrdersQuerySchema }),
  listMyOrdersController,
);

// The order id comes from the client, so ownership is checked in the service.
// Order of checks: 401 -> 403 -> 400 (not a valid id) -> 404 (not found, or
// not this customer's).
myOrderRouter.get(
  '/:id',
  validation({ params: idParamsSchema }),
  getMyOrderController,
);

// An action, not PATCH { status }: the client asks to cancel, and the server
// decides what that changes. Same order of checks as above, then 409 when the
// order can no longer be cancelled.
myOrderRouter.post(
  '/:id/cancel',
  validation({ params: idParamsSchema, body: cancelMyOrderSchema }),
  cancelMyOrderController,
);

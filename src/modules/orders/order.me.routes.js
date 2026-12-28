import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import { listMyOrdersController } from './order.controller.js';
import { listMyOrdersQuerySchema } from './order.validation.js';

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

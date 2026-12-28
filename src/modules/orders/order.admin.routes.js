import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  getOrderController,
  listOrdersController,
} from './order.controller.js';
import { listOrdersQuerySchema } from './order.validation.js';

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

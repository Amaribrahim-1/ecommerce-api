import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import { placeOrderController } from './order.controller.js';
import { placeOrderSchema } from './order.validation.js';

// Mounted at /api/v1/orders. Customers only; the guard is set once for the
// whole router, like the cart and checkout.
export const orderRouter = Router();

orderRouter.use(authenticate, authorize(ROLES.CUSTOMER));

orderRouter.post(
  '/',
  validation({ body: placeOrderSchema }),
  placeOrderController,
);

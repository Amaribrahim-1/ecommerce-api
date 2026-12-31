import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { createRateLimiter } from '../../common/middlewares/rateLimit.js';
import { validation } from '../../common/middlewares/validation.js';
import { config } from '../../config/index.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import { placeOrderController } from './order.controller.js';
import { placeOrderSchema } from './order.validation.js';

// Mounted at /api/v1/orders. Customers only; the guard is set once for the
// whole router, like the cart and checkout.
export const orderRouter = Router();

orderRouter.use(authenticate, authorize(ROLES.CUSTOMER));

// Counted by account, not by IP: many customers can share one IP, and this route
// always knows who is asking. After the guard, which is what sets currentUser.
const limitPlacingOrders = createRateLimiter({
  ...config.rateLimit.placeOrder,
  keyGenerator: (req) => req.currentUser._id.toString(),
});

orderRouter.post(
  '/',
  limitPlacingOrders,
  validation({ body: placeOrderSchema }),
  placeOrderController,
);

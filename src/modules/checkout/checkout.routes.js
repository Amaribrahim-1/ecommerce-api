import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import { quoteController } from './checkout.controller.js';
import { quoteSchema } from './checkout.validation.js';

// Mounted at /api/v1/checkout. Customers only; the guard is set once for the
// whole router, like the cart.
export const checkoutRouter = Router();

checkoutRouter.use(authenticate, authorize(ROLES.CUSTOMER));

// POST although nothing is stored: the request carries a body.
checkoutRouter.post(
  '/quote',
  validation({ body: quoteSchema }),
  quoteController,
);

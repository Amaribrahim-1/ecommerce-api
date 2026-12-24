import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import { addCartItemController, getCartController } from './cart.controller.js';
import { addCartItemSchema } from './cart.validation.js';

// The customer's own cart, mounted at /api/v1/cart. No cart id in any path:
// the cart is found from the token. The guard is set once for the whole
// router, so a new route cannot be added unprotected by mistake.
export const cartRouter = Router();

cartRouter.use(authenticate, authorize(ROLES.CUSTOMER));

// No validation: the request carries nothing but the token.
cartRouter.get('/', getCartController);

cartRouter.post(
  '/items',
  validation({ body: addCartItemSchema }),
  addCartItemController,
);

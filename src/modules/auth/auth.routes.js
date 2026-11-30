import { Router } from 'express';
import { validation } from '../../common/middlewares/validation.js';
import {
  forgotPasswordController,
  loginController,
  registerController,
  updateMyPasswordController,
} from './auth.controller.js';
import { authenticate } from './auth.middleware.js';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  updateMyPasswordSchema,
} from './auth.validation.js';

export const authRouter = Router();

authRouter
  .route('/register')
  .post(validation({ body: registerSchema }), registerController);

authRouter
  .route('/login')
  .post(validation({ body: loginSchema }), loginController);

// Any logged-in user. Here and not under /users/me: it signs a new token, and
// token work belongs to auth (users never imports from auth).
authRouter
  .route('/password')
  .patch(
    authenticate,
    validation({ body: updateMyPasswordSchema }),
    updateMyPasswordController,
  );

// Public: the user cannot log in, that is why they are here.
authRouter
  .route('/forgot-password')
  .post(validation({ body: forgotPasswordSchema }), forgotPasswordController);

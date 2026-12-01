import { Router } from 'express';
import { createRateLimiter } from '../../common/middlewares/rateLimit.js';
import { validation } from '../../common/middlewares/validation.js';
import { config } from '../../config/index.js';
import {
  forgotPasswordController,
  loginController,
  registerController,
  resetPasswordController,
  updateMyPasswordController,
} from './auth.controller.js';
import { authenticate } from './auth.middleware.js';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updateMyPasswordSchema,
} from './auth.validation.js';

export const authRouter = Router();

// Every auth route accepts something that can be guessed or abused (passwords,
// emails, reset tokens, sending emails), so each one is rate-limited by IP.
// Each route gets its own limiter (its own counter): guessing passwords on
// login must not lock the real user out of forgot-password. The limiter runs
// first, before authentication and validation, so rejected and malformed
// requests are counted too, and a blocked request costs no database or bcrypt
// work. See docs/02-decisions.md (P2-T08).
const limitAuthRoute = () => createRateLimiter(config.rateLimit.auth);

authRouter
  .route('/register')
  .post(
    limitAuthRoute(),
    validation({ body: registerSchema }),
    registerController,
  );

authRouter
  .route('/login')
  .post(limitAuthRoute(), validation({ body: loginSchema }), loginController);

// Any logged-in user. Here and not under /users/me: it signs a new token, and
// token work belongs to auth (users never imports from auth).
authRouter
  .route('/password')
  .patch(
    limitAuthRoute(),
    authenticate,
    validation({ body: updateMyPasswordSchema }),
    updateMyPasswordController,
  );

// Public: the user cannot log in, that is why they are here.
authRouter
  .route('/forgot-password')
  .post(
    limitAuthRoute(),
    validation({ body: forgotPasswordSchema }),
    forgotPasswordController,
  );

authRouter
  .route('/reset-password')
  .post(
    limitAuthRoute(),
    validation({ body: resetPasswordSchema }),
    resetPasswordController,
  );

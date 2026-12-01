import {
  forgotPassword,
  login,
  register,
  resetPassword,
  updateMyPassword,
} from './auth.service.js';
import { sendSuccess } from '../../common/http/sendSuccess.js';

// HTTP in, HTTP out. Reads the validated body, calls the service, and chooses
// the status code. No business rules here.
export const registerController = async (req, res) => {
  // The service picks the fields it needs (an allow-list), so the validated
  // body is passed as it is; there is no second list of fields to keep in sync.
  const { user, token } = await register(req.validated.body);

  // The token goes in the body; the client sends it back in the
  // "Authorization: Bearer <token>" header (see docs/02-decisions.md, P2-T02).
  sendSuccess(res, 201, { user, token });
};

// 200, not 201: login creates no resource, it returns a token for an existing
// account. Failures (401, 403) are thrown by the service as AppError and sent
// by the global error handler.
export const loginController = async (req, res) => {
  const { user, token } = await login(req.validated.body);
  sendSuccess(res, 200, { user, token });
};

// PATCH /auth/password. The user comes from the verified token. The new token
// is sent back so this client stays logged in; every older token stops working.
export const updateMyPasswordController = async (req, res) => {
  const { user, token } = await updateMyPassword(
    req.currentUser.id,
    req.validated.body,
  );

  sendSuccess(res, 200, { user, token });
};

// POST /auth/forgot-password. Always the same 200 and the same message,
// whether or not the email has an account, so the response tells nothing.
export const forgotPasswordController = async (req, res) => {
  await forgotPassword(req.validated.body);

  sendSuccess(res, 200, {
    message:
      'If an account with this email exists, a password reset link has been sent to it.',
  });
};

// POST /auth/reset-password. No token in the response: the user logs in again
// with the new password. Every token issued before the reset stops working.
export const resetPasswordController = async (req, res) => {
  await resetPassword(req.validated.body);

  sendSuccess(res, 200, {
    message: 'Your password has been reset. Please log in again.',
  });
};

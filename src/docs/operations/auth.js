import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  updateMyPasswordSchema,
} from '../../modules/auth/auth.validation.js';
import { token, user } from '../examples.js';
import { ANY_ACCOUNT, PUBLIC, operation } from '../operation.js';

const RATE_LIMITED = 'Too many attempts from this address (see Retry-After)';

export const authOperations = [
  operation('get', '/health', {
    tag: 'Health',
    summary: 'Check that the API is up',
    roles: PUBLIC,
    data: null,
  }),
  operation('post', '/auth/register', {
    tag: 'Auth',
    summary: 'Create a customer account',
    description: 'The two passwords must match. The role is always customer.',
    roles: PUBLIC,
    body: registerSchema,
    bodyExample: {
      name: 'Sara Ali',
      email: 'sara@example.com',
      phone: '01012345678',
      password: 'a-long-password',
      passwordConfirmation: 'a-long-password',
    },
    status: 201,
    data: { user, token },
    errors: {
      409: 'A record with this email already exists',
      429: RATE_LIMITED,
    },
  }),
  operation('post', '/auth/login', {
    tag: 'Auth',
    summary: 'Log in and get an access token',
    description:
      'Copy the token from the answer into the Authorize button of this page.',
    roles: PUBLIC,
    body: loginSchema,
    bodyExample: { email: 'sara@example.com', password: 'a-long-password' },
    data: { user, token },
    errors: {
      401: 'Invalid email or password',
      403: 'The account has been deactivated',
      429: RATE_LIMITED,
    },
  }),
  operation('post', '/auth/forgot-password', {
    tag: 'Auth',
    summary: 'Email a password reset link',
    description:
      'The answer is the same whether an account has this email or not.',
    roles: PUBLIC,
    body: forgotPasswordSchema,
    bodyExample: { email: 'sara@example.com' },
    data: {
      message:
        'If an account with this email exists, a password reset link has been sent to it.',
    },
    errors: { 429: RATE_LIMITED },
  }),
  operation('post', '/auth/reset-password', {
    tag: 'Auth',
    summary: 'Set a new password with the token from the email',
    description: 'The two new passwords must match. The token works once.',
    roles: PUBLIC,
    body: resetPasswordSchema,
    bodyExample: {
      resetToken: '0'.repeat(64),
      newPassword: 'a-new-long-password',
      newPasswordConfirmation: 'a-new-long-password',
    },
    data: { message: 'Your password has been reset. Please log in again.' },
    errors: { 400: 'Invalid or expired reset token', 429: RATE_LIMITED },
  }),
  operation('patch', '/auth/password', {
    tag: 'Auth',
    summary: 'Change my password',
    description:
      'The two new passwords must match and differ from the current one. Older tokens stop working; use the new one.',
    roles: ANY_ACCOUNT,
    body: updateMyPasswordSchema,
    bodyExample: {
      currentPassword: 'a-long-password',
      newPassword: 'a-new-long-password',
      newPasswordConfirmation: 'a-new-long-password',
    },
    data: { user, token },
    errors: { 400: 'Current password is incorrect', 429: RATE_LIMITED },
  }),
];

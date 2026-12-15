import { z } from 'zod';
import { requiredString } from '../../common/validators/requiredString.js';
import {
  emailSchema,
  nameSchema,
  passwordSchema,
  phoneSchema,
} from '../users/user.validation.js';
// Unknown keys (for example "role") are stripped by z.object, so the handler
// never sees them. The service still sets the role itself.
export const registerSchema = z
  .object({
    name: nameSchema,
    email: emailSchema,
    phone: phoneSchema,
    password: passwordSchema,
    passwordConfirmation: requiredString('Password confirmation'),
  })
  .refine((data) => data.password === data.passwordConfirmation, {
    error: 'Passwords do not match',
    path: ['passwordConfirmation'],
  });

// Login checks only the shape of the input, not the password policy. The policy
// applies when a password is created or changed; if it gets stricter later,
// users with an older, shorter password must still be able to log in, and a
// wrong password must give 401, not a 400 that describes the policy.
// The email goes through the same normalization as on register (trim and
// lowercase), so "A@x.com " finds the account saved as "a@x.com".
// No maximum on the password: bcrypt reads only the first 72 bytes, so a long
// value does not cost more to check, and express.json() limits the body size.
export const loginSchema = z.object({
  email: emailSchema,
  // An empty string is a missing password: a 400 with a clear message instead
  // of a bcrypt compare that can only fail.
  password: requiredString('Password').min(1, {
    error: 'Password cannot be empty',
  }),
});

// PATCH /auth/password. The current password is checked like on login (shape
// only, no policy), so an older, shorter password can still be changed. The
// policy applies to the new password only. An empty confirmation needs no
// rule of its own: it fails the "do not match" check.
export const updateMyPasswordSchema = z
  .object({
    currentPassword: requiredString('Current password').min(1, {
      error: 'Current password cannot be empty',
    }),
    newPassword: passwordSchema,
    newPasswordConfirmation: requiredString('Password confirmation'),
  })
  .refine((data) => data.newPassword === data.newPasswordConfirmation, {
    error: 'Passwords do not match',
    path: ['newPasswordConfirmation'],
  })
  // The same password again would end every other session for nothing, and
  // is almost always a mistake. Compared as plain text here, before any
  // bcrypt work.
  .refine((data) => data.newPassword !== data.currentPassword, {
    error: 'New password must be different from the current password',
    path: ['newPassword'],
  });

// POST /auth/forgot-password. Same email rules as register (trim, lowercase),
// so the lookup matches the stored value.
export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

// POST /auth/reset-password. The token is checked for its exact shape (32
// random bytes as lowercase hex = 64 characters, see forgotPassword), so a
// malformed value gets a 400 here without any database work. A well-formed
// but wrong token is refused by the service with its own generic message.
// The new password follows the same policy as register and password change.
export const resetPasswordSchema = z
  .object({
    resetToken: requiredString('Reset token').regex(/^[0-9a-f]{64}$/, {
      error: 'Reset token is malformed',
    }),
    newPassword: passwordSchema,
    newPasswordConfirmation: requiredString('Password confirmation'),
  })
  .refine((data) => data.newPassword === data.newPasswordConfirmation, {
    error: 'Passwords do not match',
    path: ['newPasswordConfirmation'],
  });

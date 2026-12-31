// Business rules of authentication. Knows nothing about HTTP: no req, no res,
// no status codes chosen here except through AppError. The controller turns
// HTTP into plain arguments, calls these functions, and turns the result back
// into a response. Scripts (for example the admin seed) can call them too.
import jwt from 'jsonwebtoken';
import { ROLES } from '../../common/constants/roles.js';
import { AppError } from '../../common/errors/AppError.js';
import { config } from '../../config/index.js';
import {
  hashPassword,
  simulatePasswordCheck,
  verifyPassword,
} from '../users/password.service.js';
import { User } from '../users/user.model.js';
import { sendEmail } from '../../common/email/sendEmail.js';
import crypto from 'node:crypto';

// One constant for both failure paths of login, so the two messages cannot
// drift apart by accident (a different message would reveal which one failed).
const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';

// Same idea for the reset token: one message for every way it can fail.
const INVALID_RESET_TOKEN_MESSAGE = 'Invalid or expired reset token';

// Signs an access token for a user. The payload holds only the user id, in the
// standard "sub" (subject) claim. "iat" (issued at) is added by jsonwebtoken
// and "exp" comes from expiresIn.
// Not in the payload on purpose:
// - the role: it can change (P2-T05), and a token keeps the old value until it
//   expires. The auth middleware (P2-T03) loads the user from the database on
//   every request anyway, so the current role is always read from there.
// - anything private: a JWT is signed, not encrypted; anyone can read it.
export const signAccessToken = (userId) =>
  jwt.sign({ sub: String(userId) }, config.jwt.secret, {
    algorithm: config.jwt.algorithm,
    expiresIn: config.jwt.expiresIn,
  });

// Creates a customer account and returns the new user with an access token.
// `input` is the validated body: unknown keys (such as "role") were already
// stripped by Zod, and passwordConfirmation was only needed for validation.
export const register = async ({ name, email, phone, password }) => {
  const passwordHash = await hashPassword(password);

  // The role is set here, explicitly, instead of relying on the schema default.
  // The rule "register always creates a customer" belongs to this function; if
  // the schema default ever changes, public sign-up must not change with it.
  //
  // No "does this email exist?" query first: two requests at the same moment
  // could both pass that check. The unique index is the real guard; its
  // duplicate key error (11000) becomes 409 in the global error handler.
  const user = await User.create({
    name,
    email,
    phone,
    passwordHash,
    role: ROLES.CUSTOMER,
  });

  const token = signAccessToken(user.id);

  // The document's toJSON removes passwordHash and __v when it is sent, so the
  // caller can return it as it is.
  return { user, token };
};

// Checks an email and password and returns the user with a new access token.
// `email` is already trimmed and lowercased by Zod, like on register, so it
// matches the stored value.
//
// Unknown email and wrong password look exactly the same from outside: same
// status (401), same message, and about the same response time. Otherwise the
// login endpoint would tell anyone which emails have an account
// (user enumeration).
export const login = async ({ email, password }) => {
  // passwordHash has select: false in the schema, so it is asked for here, the
  // only place that needs it. It never reaches the client: the document's
  // toJSON removes it.
  const user = await User.findOne({ email }).select('+passwordHash');

  if (!user) {
    // No hash to compare with, but the slow bcrypt work still runs, so this
    // path is not measurably faster than the wrong-password path below.
    await simulatePasswordCheck(password);
    throw new AppError(INVALID_CREDENTIALS_MESSAGE, 401);
  }

  const isValidPassword = await verifyPassword(password, user.passwordHash);
  if (!isValidPassword) {
    throw new AppError(INVALID_CREDENTIALS_MESSAGE, 401);
  }

  // Checked only after the password is proven correct, so only the account
  // owner can learn that the account is deactivated; someone guessing emails
  // learns nothing new. 403, not 401: the credentials are valid, and the server
  // refuses this account (see docs/02-decisions.md, "Login (P2-T03)").
  if (!user.isActive) {
    throw new AppError('Your account has been deactivated', 403);
  }

  const token = signAccessToken(user.id);

  return { user, token };
};

// Changes the password of the logged-in user and returns a new access token.
// Lives in auth, not users: it needs signAccessToken, and users must never
// import from auth (see docs/02-decisions.md, "Own profile and password
// change (P2-T06)").
//
// The current password is required although the request has a valid token
// (re-authentication): a stolen token or an unlocked device must not be
// enough to take the account over for good and lock the owner out.
export const updateMyPassword = async (
  userId,
  { currentPassword, newPassword },
) => {
  const user = await User.findById(userId).select('+passwordHash');
  // Only if the account was deleted after the auth middleware loaded it.
  if (!user) {
    throw new AppError('User not found', 404);
  }

  const isValidPassword = await verifyPassword(
    currentPassword,
    user.passwordHash,
  );
  // 400, not 401: the token is valid, and a 401 tells the client to drop its
  // session (the auth middleware contract). The field name is in the details,
  // like a validation error, so the client can show it next to the input.
  if (!isValidPassword) {
    throw new AppError('Current password is incorrect', 400, [
      {
        location: 'body',
        path: 'currentPassword',
        message: 'Current password is incorrect',
      },
    ]);
  }

  user.passwordHash = await hashPassword(newPassword);
  // Every token issued before this moment is rejected by the auth middleware,
  // so every other device is signed out.
  user.passwordChangedAt = new Date();
  // save() on the loaded document sends only the changed paths and returns
  // the document; its toJSON removes passwordHash from the response.
  await user.save();

  // Signed after passwordChangedAt is saved, so its iat is never earlier than
  // the change. A token from the same second still passes: the middleware
  // compares with <, not <=.
  const token = signAccessToken(user.id);

  return { user, token };
};

// SHA-256, not bcrypt: the token is 32 random bytes, so there is nothing to
// guess and a slow hash adds no safety. A plain hash is also always the same
// for the same token, so the reset step (P2-T08) can find the user by it;
// bcrypt adds a random salt and could not be searched.
const hashResetToken = (token) =>
  crypto.createHash('sha256').update(token).digest('hex');

// Starts a password reset: stores the hash of a new random token and emails
// the plain token as a link. Returns nothing, so the caller sends the same
// response whether or not the email has an account (no user enumeration).
//
// Known limitation (accepted for the MVP, see docs/02-decisions.md): a known
// email waits for Resend and an unknown one does not, so response time can
// still hint which emails exist. Rate limiting (P2-T08) makes it slow to use.
export const forgotPassword = async ({ email }) => {
  // A deactivated account is treated like an unknown one: login would refuse
  // it after the reset anyway (403), so the email would be useless.
  const user = await User.findOne({ email, isActive: true });
  if (!user) {
    return;
  }

  // A new request replaces any earlier token, so only the latest link works.
  const resetToken = crypto.randomBytes(32).toString('hex');
  const resetTokenHash = hashResetToken(resetToken);
  const { expiresInMinutes } = config.passwordReset;
  user.resetTokenHash = resetTokenHash;
  user.resetTokenExpiresAt = new Date(
    Date.now() + expiresInMinutes * 60 * 1000,
  );

  // Saved before sending: if the save failed after the email went out, the
  // user would hold a link that matches nothing in the database.
  await user.save();

  // URL handles the encoding and any query string already in the setting.
  const resetLink = new URL(config.passwordReset.url);
  resetLink.searchParams.set('token', resetToken);

  const text = [
    'We received a request to reset your password.',
    `Open this link within ${expiresInMinutes} minutes to choose a new one:`,
    resetLink.toString(),
    '',
    'If you did not ask for this, ignore this email. Your password stays the same.',
  ].join('\n');

  // A button, because a mail app does not turn every address in plain text into a
  // link (http://localhost is one). Nothing typed by a user goes into this HTML.
  const href = resetLink.toString().replaceAll('&', '&amp;');
  const html = [
    '<p>We received a request to reset your password.</p>',
    `<p><a href="${href}" style="display:inline-block;padding:12px 20px;background:#14532d;color:#ffffff;text-decoration:none;border-radius:6px">Choose a new password</a></p>`,
    `<p>The button works for ${expiresInMinutes} minutes.</p>`,
    '<p>If you did not ask for this, ignore this email. Your password stays the same.</p>',
  ].join('');

  try {
    await sendEmail(user.email, 'Reset your password', text, html);
  } catch (error) {
    // No email went out, so the stored token can never be used: remove it.
    // Conditional and atomic: only if the stored hash is still this request's.
    // A second request for the same user may have saved a newer token in the
    // meantime (and sent its email); a plain save() here would wipe it.
    await User.updateOne(
      { _id: user._id, resetTokenHash },
      { $unset: { resetTokenHash: 1, resetTokenExpiresAt: 1 } },
    );

    // Not an AppError: this is our failure, not the client's. The error
    // handler logs it (with Resend's error as its cause) and sends a generic
    // 500, so no Resend details reach the client.
    throw error;
  }
};

// Finishes a password reset: sets the new password if the token is valid,
// then removes the token so it works only once. Returns nothing: the user logs
// in again with the new password (no token is signed here).
//
// Wrong, expired and already used tokens get the same 400 and message, so the
// response does not tell which one it was. 400, not 401: there is no session
// to drop, the token is just part of the input (see docs/02-decisions.md).
export const resetPassword = async ({ resetToken, newPassword }) => {
  const resetTokenHash = hashResetToken(resetToken);
  // One filter for both queries below, so they can never disagree. A
  // deactivated account is treated like an unknown one, as in forgotPassword.
  const filter = {
    resetTokenHash,
    isActive: true,
    resetTokenExpiresAt: { $gte: Date.now() },
  };

  // A cheap check first, so a wrong token is refused without the slow bcrypt
  // work below. It only saves work; the conditional update is the real guard.
  const user = await User.findOne(filter);

  if (!user) {
    throw new AppError(INVALID_RESET_TOKEN_MESSAGE, 400);
  }

  const newPasswordHash = await hashPassword(newPassword);

  // Single use: the filter and the change run as one atomic write on one
  // document. If two requests with the same token both passed the findOne
  // above, only the first one still matches here; the token is gone for the
  // second, so it gets null and the same error (not a false 200).
  const updatedUser = await User.findOneAndUpdate(filter, {
    $set: {
      passwordHash: newPasswordHash,
      passwordChangedAt: new Date(),
    },
    $unset: {
      resetTokenHash: 1,
      resetTokenExpiresAt: 1,
    },
  });

  if (!updatedUser) {
    throw new AppError(INVALID_RESET_TOKEN_MESSAGE, 400);
  }
};

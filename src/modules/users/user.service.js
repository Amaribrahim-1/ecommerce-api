// Business rules of user management (P2-T05). Knows nothing about HTTP: the
// controller passes plain values (the actor id comes from req.currentUser,
// never from the client) and turns the result into a response.
import { ROLES, STAFF_ROLES } from '../../common/constants/roles.js';
import { AppError } from '../../common/errors/AppError.js';
import { escapeRegex } from '../../common/utils/escapeRegex.js';
import { recordAudit } from '../audit/auditLog.service.js';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
} from '../audit/auditLog.constants.js';
import { hashPassword } from './password.service.js';
import { User } from './user.model.js';

// Creates a staff account with a password chosen by the admin.
// Not reused from auth's register on purpose: register means "public sign-up
// is always a customer" and returns a token for the new user, which the admin
// must not get. What they share is small: hashPassword and the unique index.
export const createStaffUser = async (staffData) => {
  const { name, email, phone, password, role } = staffData;

  // Zod already allows staff roles only. This guard keeps the rule true for
  // any other caller (a script, a later endpoint). Checked before the slow
  // bcrypt work. 400: a wrong role in the input is a client mistake.
  if (!STAFF_ROLES.includes(role)) {
    throw new AppError('Invalid role', 400);
  }

  const passwordHash = await hashPassword(password);

  // No "does this email exist?" query first: the unique index is the real
  // guard against two requests at the same moment, and its duplicate key
  // error (11000) becomes 409 in the global error handler.
  return User.create({ name, email, phone, passwordHash, role });
};

// One page of users plus the total that matches the same filter.
// Returns data only; the controller builds the HTTP "meta" from it.
export const listUsers = async (query) => {
  const { role, staff, email, page, limit } = query;

  // Keys are added only when the filter is used, so a missing filter never
  // becomes { role: undefined }.
  const filter = {};
  if (role) {
    filter.role = role;
  }
  if (staff) {
    // A copy: STAFF_ROLES is frozen, and Mongoose casts the array in place.
    filter.role = { $in: [...STAFF_ROLES] };
  }
  if (email) {
    // Partial match anywhere in the email. An unanchored regex cannot use the
    // email index well; fine for an admin list, not for a big catalog search.
    filter.email = { $regex: escapeRegex(email) };
  }

  // Offset pagination: skip the documents of the earlier pages. A large skip
  // still walks over the skipped documents, so it gets slower on deep pages.
  const skip = (page - 1) * limit;

  // The two queries do not depend on each other, so they run in parallel.
  // Both use the same filter, or total would not match the data.
  // _id breaks ties between equal createdAt values, so the order is stable
  // and no user appears on two pages or on none.
  // Addresses (P2-T09) are left out: staff management does not need them,
  // so the list stays small and shares less personal data.
  const [users, total] = await Promise.all([
    User.find(filter)
      .select('-addresses')
      .sort('-createdAt -_id')
      .skip(skip)
      .limit(limit),
    User.countDocuments(filter),
  ]);

  return { users, total };
};

// The id of the account with exactly this email, or null. Asked by the staff
// order search (orders), which knows customers by id only. email is already
// trimmed and lowercased (emailSchema), like the stored one.
export const findUserIdByEmail = async (email) => {
  const user = await User.findOne({ email }).select('_id');
  return user ? user._id : null;
};

// Both ids are strings (req.currentUser.id and the :id param), so === works.
// Prevents an admin from locking themselves out by mistake.
const assertNotSelf = (actorId, targetId) => {
  if (actorId === targetId) {
    throw new AppError('You cannot change your own account', 409);
  }
};

const findUserOrThrow = async (userId) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new AppError('User not found', 404);
  }
  return user;
};

// The invariant "at least one active admin always exists", written out
// explicitly. Through the API it cannot fail today: the actor is an active
// admin and cannot change themselves (assertNotSelf), so a second active admin
// always exists. It stays so the rule does not depend on that coincidence
// (another caller, or a change to assertNotSelf).
// Known limitation: two admins changing each other at the same moment both
// count 2 and both pass (check-then-act). Not solved by this count, and not by
// a plain transaction either (write skew). Accepted for the MVP.
const assertAnotherActiveAdminExists = async () => {
  const activeAdminCount = await User.countDocuments({
    role: ROLES.ADMIN,
    isActive: true,
  });

  // The count includes the target (an active admin), so 1 means "only them".
  if (activeAdminCount <= 1) {
    throw new AppError('At least one active admin must remain', 409);
  }
};

// returnDocument 'after' returns the updated user (the default is the one
// before). runValidators applies the schema validators (enum and so on),
// which updates skip by default.
const updateUserById = (userId, update) =>
  User.findByIdAndUpdate(userId, update, {
    returnDocument: 'after',
    runValidators: true,
  });

// Changes one field of another user, but only if it still has the value read
// before (the expected value is part of the filter). So the "before" written
// to the audit log is exactly what was replaced: if another request changed
// the user in between, nothing matches, nothing is written and nothing is
// logged. null here means "changed (or deleted) since we read it" -> 409.
const updateUserIfUnchanged = async (targetId, field, expected, value) => {
  const updatedUser = await User.findOneAndUpdate(
    { _id: targetId, [field]: expected },
    { [field]: value },
    { returnDocument: 'after', runValidators: true },
  );

  if (!updatedUser) {
    throw new AppError(
      'The user was changed by another request. Reload and try again',
      409,
    );
  }
  return updatedUser;
};

// actor is req.currentUser (the admin, loaded from the database): its id is
// compared with the target, and its id and role are written to the audit log.
// Steps: not self -> exists (404) -> real change (409) -> would it remove an
// active admin? -> update -> audit entry.
export const changeUserRole = async (actor, targetId, role) => {
  assertNotSelf(actor.id, targetId);
  const targetUser = await findUserOrThrow(targetId);

  // A request that changes nothing is a conflict, not a silent success, so
  // the audit log (P2-T10) never records a change that did not happen.
  if (targetUser.role === role) {
    throw new AppError(`User already has the role ${role}`, 409);
  }

  // The new role is different (checked above), so if the target is an admin
  // now, this request takes the admin role away. An inactive admin does not
  // count as an active admin, so changing them removes nothing.
  const removesActiveAdmin =
    targetUser.role === ROLES.ADMIN && targetUser.isActive;
  if (removesActiveAdmin) {
    await assertAnotherActiveAdminExists();
  }

  const updatedUser = await updateUserIfUnchanged(
    targetId,
    'role',
    targetUser.role,
    role,
  );

  // Written after the change, and its failure is not caught: the admin gets
  // a 500 instead of a success that left no trace (P2-T10 decision 1).
  await recordAudit({
    actor,
    action: AUDIT_ACTIONS.USER_ROLE_CHANGED,
    entityType: AUDIT_ENTITY_TYPES.USER,
    entityId: updatedUser._id,
    before: { role: targetUser.role },
    after: { role: updatedUser.role },
  });

  return updatedUser;
};

// Same steps as changeUserRole. A deactivated user's current token stops
// working on the next request: the auth middleware loads the user every time
// and answers 401 for an inactive account.
export const changeUserStatus = async (actor, targetId, isActive) => {
  assertNotSelf(actor.id, targetId);
  const targetUser = await findUserOrThrow(targetId);

  if (targetUser.isActive === isActive) {
    throw new AppError(
      `User is already ${isActive ? 'active' : 'deactivated'}`,
      409,
    );
  }

  // The status is different (checked above), so deactivating an admin here
  // means the admin is active now.
  const removesActiveAdmin = targetUser.role === ROLES.ADMIN && !isActive;
  if (removesActiveAdmin) {
    await assertAnotherActiveAdminExists();
  }

  const updatedUser = await updateUserIfUnchanged(
    targetId,
    'isActive',
    targetUser.isActive,
    isActive,
  );

  await recordAudit({
    actor,
    action: AUDIT_ACTIONS.USER_STATUS_CHANGED,
    entityType: AUDIT_ENTITY_TYPES.USER,
    entityId: updatedUser._id,
    before: { isActive: targetUser.isActive },
    after: { isActive: updatedUser.isActive },
  });

  return updatedUser;
};

// The user updates their own profile; userId comes from the verified token.
// Only name and phone are copied into the update (allow-list), whatever else
// the caller passes. Zod already guarantees that at least one is present.
export const updateMyProfile = async (userId, { name, phone }) => {
  const update = {};
  if (name !== undefined) update.name = name;
  if (phone !== undefined) update.phone = phone;

  // One query instead of "find, then update": findByIdAndUpdate returns null
  // when no document matched (for example, the account was deleted after the
  // auth middleware loaded it).
  const updatedUser = await updateUserById(userId, update);
  if (!updatedUser) {
    throw new AppError('User not found', 404);
  }

  return updatedUser;
};

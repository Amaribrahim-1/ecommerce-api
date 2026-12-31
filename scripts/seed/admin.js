// The first admin, shared by seed-admin.js and seed.js, so there is one rule for
// creating an admin outside the API.
import { z } from 'zod';
import { ROLES } from '../../src/common/constants/roles.js';
import { getSeedAdminConfig } from '../../src/config/index.js';
import {
  emailSchema,
  nameSchema,
  passwordSchema,
  phoneSchema,
} from '../../src/modules/users/user.validation.js';
import { hashPassword } from '../../src/modules/users/password.service.js';
import { User } from '../../src/modules/users/user.model.js';

// The same field rules as register, so the admin cannot get a weaker password
// or a phone the User schema would reject.
const adminSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
});

// The SEED_ADMIN_* settings, checked. Call it before connecting: a bad .env then
// fails fast, without touching the database.
export const readAdminInput = () => {
  const parsed = adminSchema.safeParse(getSeedAdminConfig());
  if (!parsed.success) {
    // Name the env key and the rule, never the value (it may be the password).
    const problems = parsed.error.issues
      .map(
        (issue) =>
          `  - SEED_ADMIN_${String(issue.path[0]).toUpperCase()}: ${issue.message}`,
      )
      .join('\n');
    throw new Error(`Invalid seed admin settings:\n${problems}`);
  }
  return parsed.data;
};

// An admin that is already there, or null: the one with this email first, then an
// active one, then the oldest.
const findAdmin = async (email) =>
  (await User.findOne({ role: ROLES.ADMIN, email })) ??
  (await User.findOne({ role: ROLES.ADMIN }).sort({
    isActive: -1,
    createdAt: 1,
    _id: 1,
  }));

// Creates the first admin, or changes nothing when there is one already.
// input: from readAdminInput. Returns { admin, isCreated }.
export const ensureAdmin = async (input) => {
  // Waits until the unique email index exists. On a new database Mongoose
  // builds it in the background, and without this wait two parallel runs
  // could both insert (Mongoose docs, "The unique Option is Not a Validator").
  await User.init();

  // The rule is "the first admin", not "this email": once any admin exists,
  // more admins come from the API, never from a script.
  const existingAdmin = await findAdmin(input.email);
  if (existingAdmin) return { admin: existingAdmin, isCreated: false };

  // Never promote an existing account: whoever registered this email owns
  // its password, so making it admin would hand them the whole store.
  if (await User.exists({ email: input.email })) {
    throw new Error(
      'SEED_ADMIN_EMAIL already belongs to a non-admin user. Use another email.',
    );
  }

  const passwordHash = await hashPassword(input.password);

  try {
    const admin = await User.create({
      name: input.name,
      email: input.email,
      phone: input.phone,
      passwordHash,
      role: ROLES.ADMIN,
    });
    return { admin, isCreated: true };
  } catch (err) {
    // Both checks above passed, but someone took the email in between (most
    // likely a second run at the same moment). The unique index is what
    // really prevents the duplicate; the checks only give clear messages.
    if (err.code === 11000) {
      throw new Error(
        'The email was taken while seeding (another run?). Run it again to see the current state.',
        { cause: err },
      );
    }
    throw err;
  }
};

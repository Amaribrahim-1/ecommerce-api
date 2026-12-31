import { z } from 'zod';
import { EGYPT_PHONE_REGEX } from '../../common/validators/phone.js';
import { NAME_MAX, NAME_MIN } from './user.constants.js';
import { ROLES, STAFF_ROLES } from '../../common/constants/roles.js';
import { paginationSchema } from '../../common/validators/paginationSchema.js';
import { requiredString } from '../../common/validators/requiredString.js';

// The rules for User fields live in the users module, which owns the User
// entity. auth (register, login) and scripts/seed-admin.js import them from
// here, so dependencies go one way: auth -> users, never users -> auth.

// Limits in one place, so a policy change is a one-line edit. The name limits
// come from the users module because the User schema enforces them too.
// Practical maximum length of an email address (RFC 5321 path limit).
const EMAIL_MAX = 254;
// NIST SP 800-63B and OWASP: at least 8 characters, allow at least 64,
// and no composition rules (no "must contain a digit and a symbol").
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 64;
// bcrypt hashes only the first 72 bytes and silently ignores the rest.
// Counted in bytes, not characters: an Arabic letter is 2 bytes in UTF-8.
const BCRYPT_MAX_BYTES = 72;

// The field schemas are exported for scripts/seed-admin.js, so the first admin
// follows the same rules as a registered user.
export const nameSchema = requiredString('Name')
  .trim()
  .min(NAME_MIN, { error: `Name must be at least ${NAME_MIN} characters long` })
  .max(NAME_MAX, { error: `Name must be at most ${NAME_MAX} characters long` });

// Normalize first (trim, lowercase), then check the format. z.email() checks
// its format before any method chained after it, so the cleaned string is
// piped into it instead.
export const emailSchema = requiredString('Email')
  .trim()
  .toLowerCase()
  .max(EMAIL_MAX, { error: 'Email is too long' })
  .pipe(z.email({ error: 'Invalid email address' }));

export const phoneSchema = requiredString('Phone')
  .trim()
  .regex(EGYPT_PHONE_REGEX, {
    error: 'Phone must be an Egyptian mobile number like 01012345678',
  });

// Not trimmed: spaces are valid password characters, and changing what the
// user typed would make the same password fail at login.
export const passwordSchema = requiredString('Password')
  .min(PASSWORD_MIN, {
    error: `Password must be at least ${PASSWORD_MIN} characters long`,
  })
  .max(PASSWORD_MAX, {
    error: `Password must be at most ${PASSWORD_MAX} characters long`,
  })
  .refine((value) => Buffer.byteLength(value, 'utf8') <= BCRYPT_MAX_BYTES, {
    error: 'Password is too long',
  });

// POST /admin/users. The admin sets the first password and hands it over
// outside the system; the staff member logs in normally and changes it.
// Only staff roles: customers come from register. The service checks the
// role again, because the rule belongs to it, not only to this endpoint.
export const createStaffUserSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  phone: phoneSchema,
  password: passwordSchema,
  role: z.enum(STAFF_ROLES, { error: 'Invalid role' }),
});

// GET /admin/users. Query values always arrive as strings; the pagination
// fields are spread in from the shared schema (spread syntax is what the Zod
// docs recommend over .extend()).
// - role: any role, customers included. This is a search, not a creation.
// - staff: "true" only, every staff role in one list (like inStock on the
//   product list, "false" would only be a second way to say "no filter"). Not
//   together with role: the two would contradict or repeat each other.
// - email: a partial, case-insensitive search text, not a full address, so
//   it is not emailSchema. Emails are stored lowercase, so the text is
//   lowercased here instead of using a case-insensitive regex.
export const listUsersQuerySchema = z
  .object({
    ...paginationSchema.shape,
    role: z.enum(ROLES, { error: 'Invalid role' }).optional(),
    staff: z
      .literal('true', { error: 'staff can only be true' })
      .transform(() => true)
      .optional(),
    email: requiredString('Email')
      .trim()
      .toLowerCase()
      .min(1, { error: 'Email search cannot be empty' })
      .max(EMAIL_MAX, { error: 'Email is too long' })
      .optional(),
  })
  .refine(({ role, staff }) => !(role && staff), {
    error: 'Send role or staff, not both',
    path: ['staff'],
  });

// PATCH /admin/users/:id/role. Any role: the admin may also move a staff
// member back to customer, or promote someone to admin.
export const changeUserRoleSchema = z.object({
  role: z.enum(ROLES, { error: 'Invalid role' }),
});

// PATCH /admin/users/:id/status. A real boolean only: "yes", "false" or 1 are
// rejected, because JSON has a boolean type and coercing would hide mistakes.
export const changeUserStatusSchema = z.object({
  isActive: z.boolean({ error: 'isActive must be true or false' }),
});

// PATCH /users/me. Both fields are optional, but an update with neither is a
// client mistake, so it is rejected here (400) before any database work.
// Unknown keys (role, email, isActive, ...) are stripped by z.object.
export const updateMyProfileSchema = z
  .object({
    name: nameSchema.optional(),
    phone: phoneSchema.optional(),
  })
  .refine((data) => data.name !== undefined || data.phone !== undefined, {
    error: 'Provide at least one field to update: name or phone',
  });

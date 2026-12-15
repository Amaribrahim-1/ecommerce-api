import { z } from 'zod';
import { GOVERNORATES } from '../../common/constants/governorates.js';
import {
  ADDRESS_APARTMENT_MAX,
  ADDRESS_BUILDING_MAX,
  ADDRESS_CITY_MAX,
  ADDRESS_LABEL_MAX,
  ADDRESS_NOTES_MAX,
  ADDRESS_STREET_MAX,
  NAME_MAX,
  NAME_MIN,
} from './user.constants.js';
import { phoneSchema } from './user.validation.js';
import { requiredString } from '../../common/validators/requiredString.js';
import { objectIdSchema } from '../../common/validators/objectIdSchema.js';

// Delivery addresses (P2-T09). The limits come from user.constants.js, which
// the address sub-schema in user.model.js reads too, so the two never drift.

// A required text field: trimmed, so "   " becomes "" and fails min(1).
// requiredString only checks "present and a string"; "" is still a string.
const requiredText = (label, max) =>
  requiredString(label)
    .trim()
    .min(1, { error: `${label} cannot be empty` })
    .max(max, { error: `${label} must be at most ${max} characters long` });

// An optional text field. An empty value ("" or only spaces) is turned into
// undefined, so the address has no field at all instead of storing "".
const optionalText = (label, max) =>
  requiredString(label)
    .trim()
    .max(max, { error: `${label} must be at most ${max} characters long` })
    .transform((value) => (value === '' ? undefined : value))
    .optional();

// POST /users/me/addresses. No isDefault: the first address becomes the
// default in the service, and changing the default is done with PATCH
// (part 3), so the "only one default" rule lives in one place. Unknown keys
// (isDefault, _id, ...) are stripped by z.object.
export const createAddressSchema = z.object({
  label: requiredText('Label', ADDRESS_LABEL_MAX),
  recipientName: requiredString('Recipient name')
    .trim()
    .min(NAME_MIN, {
      error: `Recipient name must be at least ${NAME_MIN} characters long`,
    })
    .max(NAME_MAX, {
      error: `Recipient name must be at most ${NAME_MAX} characters long`,
    }),
  phone: phoneSchema,
  // Trimmed first, then checked against the fixed list (z.enum is a schema of
  // its own, not a string method, so the trimmed string is piped into it).
  governorate: requiredString('Governorate')
    .trim()
    .pipe(z.enum(GOVERNORATES, { error: 'Invalid governorate' })),
  city: requiredText('City', ADDRESS_CITY_MAX),
  street: requiredText('Street', ADDRESS_STREET_MAX),
  building: requiredText('Building', ADDRESS_BUILDING_MAX),
  apartment: optionalText('Apartment', ADDRESS_APARTMENT_MAX),
  notes: optionalText('Notes', ADDRESS_NOTES_MAX),
});

// An optional text field in PATCH: a new value changes it, null removes it
// (JSON Merge Patch, RFC 7396: null means "remove this field"), and leaving
// the key out keeps it. "" is refused, so there is only one way to remove.
const clearableText = (label, max) =>
  requiredString(label)
    .trim()
    .min(1, { error: `${label} cannot be empty; send null to remove it` })
    .max(max, { error: `${label} must be at most ${max} characters long` })
    .nullable()
    .optional();

// PATCH /users/me/addresses/:addressId. Every field is optional (.partial()
// reuses the create rules), with two changes:
// - apartment and notes accept null to remove them (see clearableText).
// - isDefault: only true. The default moves by choosing another address;
//   there is no "not default" button, so a user with addresses always has
//   exactly one default.
// Spread of .shape instead of .extend(), as in listUsersQuerySchema.
export const updateAddressSchema = z
  .object({
    ...createAddressSchema.partial().shape,
    apartment: clearableText('Apartment', ADDRESS_APARTMENT_MAX),
    notes: clearableText('Notes', ADDRESS_NOTES_MAX),
    isDefault: z
      .literal(true, {
        error: 'isDefault can only be true; set another address as default',
      })
      .optional(),
  })
  // Checked after unknown keys are stripped, so { "foo": 1 } is empty too.
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Provide at least one field to update',
  });

// /users/me/addresses/:addressId. The key must match the param name in the
// route; the ObjectId rule comes from the shared objectIdSchema.
export const addressIdParamsSchema = z.object({ addressId: objectIdSchema });

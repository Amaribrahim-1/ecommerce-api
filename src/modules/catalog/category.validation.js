import { z } from 'zod';
import {
  CATEGORY_DESCRIPTION_MAX,
  CATEGORY_NAME_MAX,
  CATEGORY_NAME_MIN,
} from './category.constants.js';
import { SLUG_MAX, SLUG_REGEX } from './slug.constants.js';
import { paginationSchema } from '../../common/validators/paginationSchema.js';
import { requiredString } from '../../common/validators/requiredString.js';

// Category rules at the edge. The limits come from category.constants.js, which
// the Category schema reads too, so the two never drift apart.

// Trimmed first, so "   " fails the minimum. A name needs at least one letter
// or digit in any language (\p{L}, \p{N}): "!!" is not a name, and it is
// refused on create and on rename alike.
const categoryNameSchema = requiredString('Name')
  .trim()
  .min(CATEGORY_NAME_MIN, {
    error: `Name must be at least ${CATEGORY_NAME_MIN} characters long`,
  })
  .max(CATEGORY_NAME_MAX, {
    error: `Name must be at most ${CATEGORY_NAME_MAX} characters long`,
  })
  .regex(/[\p{L}\p{N}]/u, {
    error: 'Name must contain at least one letter or digit',
  });

const descriptionMaxMessage = `Description must be at most ${CATEGORY_DESCRIPTION_MAX} characters long`;

// POST /admin/categories. No slug (the server makes it from the name) and no
// isActive (a new category is active): both are stripped by z.object.
// An empty description ("" or only spaces) is allowed here and not stored.
export const createCategorySchema = z.object({
  name: categoryNameSchema,
  description: requiredString('Description')
    .trim()
    .max(CATEGORY_DESCRIPTION_MAX, { error: descriptionMaxMessage })
    .optional(),
});

// PATCH /admin/categories/:id. Every field of the create schema becomes
// optional (.partial() keeps its rules), plus:
// - description: a new value changes it, null removes it (JSON Merge Patch,
//   same rule as the address PATCH in P2-T09); "" is refused, so there is only
//   one way to remove it.
// - isActive: hide (false) or show again (true). A real boolean only: "false"
//   as a string is refused, never coerced (it would become true).
// The slug is not accepted: it never changes after creation (stripped here,
// immutable in the model).
export const updateCategorySchema = z
  .object({
    ...createCategorySchema.partial().shape,
    description: requiredString('Description')
      .trim()
      .min(1, { error: 'Description cannot be empty; send null to remove it' })
      .max(CATEGORY_DESCRIPTION_MAX, { error: descriptionMaxMessage })
      .nullable()
      .optional(),
    isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
  })
  // Checked after unknown keys are stripped, so { "slug": "x" } is empty too.
  // null counts as a change (remove the description).
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    error: 'Provide at least one field to update',
  });

// GET /categories. Pagination only for now (P2-T05 convention); a filter such
// as a search text would be added here.
export const listCategoriesQuerySchema = z.object({
  ...paginationSchema.shape,
});

// GET /categories/:slug. The key must match the param name in the route.
// A malformed slug is a 400 before any database work, like a malformed :id.
// No trim or min: the regex already refuses spaces and an empty value. The
// length is checked first, so a very long value gets a clear message.
export const slugParamsSchema = z.object({
  slug: requiredString('Slug')
    .max(SLUG_MAX, { error: `Slug must be at most ${SLUG_MAX} characters` })
    .regex(SLUG_REGEX, {
      error: 'Slug must be lowercase letters and digits joined by hyphens',
    }),
});

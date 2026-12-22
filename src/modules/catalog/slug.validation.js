import { z } from 'zod';
import { requiredString } from '../../common/validators/requiredString.js';
import { SLUG_MAX, SLUG_REGEX } from './slug.constants.js';

// A slug sent by a client (a URL param or a query filter). A malformed slug is
// a 400 before any database work, like a malformed :id. No trim or min: the
// regex already refuses spaces and an empty value. The length is checked
// first, so a very long value gets a clear message.
// Shared by categories (GET /categories/:slug) and products (?category= in
// P3-T06, GET /products/:slug in P3-T08), so products never import category
// files for a rule that is about slugs.
export const slugSchema = (label) =>
  requiredString(label)
    .max(SLUG_MAX, { error: `${label} must be at most ${SLUG_MAX} characters` })
    .regex(SLUG_REGEX, {
      error: `${label} must be lowercase letters and digits joined by hyphens`,
    });

// Ready-made params schema for the public routes ending in /:slug (categories
// and products), like idParamsSchema for /:id. The key must match the param
// name in the route.
export const slugParamsSchema = z.object({
  slug: slugSchema('Slug'),
});

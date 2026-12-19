import { z } from 'zod';
import { positiveIntFromQuery } from './positiveIntFromQuery.js';

// The pagination convention for every list endpoint (docs/02-decisions.md,
// "Staff management and pagination (P2-T05)"). Fixed API rules, not env
// settings: they do not change between environments.
const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

// Spread into each list's own query schema: z.object({ ...paginationSchema.shape, ... }).
export const paginationSchema = z.object({
  // No maximum: a page after the last one is not an error, it returns [].
  page: positiveIntFromQuery('Page').default(DEFAULT_PAGE),
  // A limit above the maximum is capped, not rejected (the client still gets
  // a valid page). .overwrite() changes the value and keeps it a number; it
  // runs after the checks, so only a valid positive integer reaches it.
  // .default() returns its value as is when the key is missing (Zod 4).
  limit: positiveIntFromQuery('Limit')
    .overwrite((limit) => Math.min(limit, MAX_LIMIT))
    .default(DEFAULT_LIMIT),
});

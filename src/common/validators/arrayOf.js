import { z } from 'zod';

// An array field with a clear message when it is missing or not an array (same
// idea as requiredString). itemSchema checks each item; count limits are added
// after it with .min() and .max(). In common because product and shipping zone
// schemas both use it.
export const arrayOf = (label, itemSchema) =>
  z.array(itemSchema, {
    error: (issue) =>
      issue.input === undefined
        ? `${label} is required`
        : `${label} must be an array`,
  });

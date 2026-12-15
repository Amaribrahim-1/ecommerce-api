import { z } from 'zod';

// A string field with a clear message when it is missing or not a string,
// instead of Zod's default "Invalid input: expected string, received undefined".
// It only checks "present and a string": "" is still a string, so text fields
// add trim() and min() after it. In common because every module's schemas use
// it (users, auth, catalog), and no module should import another module's
// validation file just for this helper.
export const requiredString = (label) =>
  z.string({
    error: (issue) =>
      issue.input === undefined
        ? `${label} is required`
        : `${label} must be a string`,
  });

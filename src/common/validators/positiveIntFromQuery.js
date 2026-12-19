import { z } from 'zod';

// A whole number of at least 1 sent in the query string. Query values are
// strings ("2"), so they are coerced with Number(input). Then: "abc" -> NaN ->
// "must be a number"; "2.5" -> "whole number"; "0", "-1" and "" (Number("")
// is 0) -> "at least 1". All are 400, so an empty value never slips through
// as 0. Used by the pagination convention and by list filters (P3-T06 prices).
export const positiveIntFromQuery = (label) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .int({ error: `${label} must be a whole number` })
    .min(1, { error: `${label} must be at least 1` });

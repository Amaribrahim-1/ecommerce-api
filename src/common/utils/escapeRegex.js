// Puts a backslash before every character that has a meaning in a regex, so
// the search text is matched literally. Without it, "." would match any
// character, ".*" would match everything (regex injection), and a pattern such
// as "(a+)+$" could make the database work for a very long time (ReDoS).
// In common because the user search (by email) and the order search (by number)
// both use it.
export const escapeRegex = (value) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

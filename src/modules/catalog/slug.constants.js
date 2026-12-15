// The shape rules of every slug in the catalog (categories, products), next to
// slug.service.js, which makes them. Both rules live in one place, so products
// never import category files for something that is not about categories.

// The shape of a slug: lowercase letters and digits, words joined by single
// hyphens, no hyphen at either end ("men-shoes", "size-42"). The server makes
// slugs itself; the schemas use this as the last line of defence, and the
// public "get by slug" routes reuse it to reject a malformed slug early.
export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Longest slug accepted in a URL. Twice the longest title or name, because
// slugify can turn one character into several ("&" -> "and", "ض" -> "dh").
// A practical limit, not a documented rule: it only stops useless long values
// before they reach the database.
export const SLUG_MAX = 200;

// Limits of Category fields, shared by the Category schema (last line of
// defence for writes that skip Zod, such as scripts and seeds) and the Zod
// schemas at the edge, so the two can never drift apart.
export const CATEGORY_NAME_MIN = 2;
export const CATEGORY_NAME_MAX = 50; // "Men Shoes", "Women Bags"
export const CATEGORY_DESCRIPTION_MAX = 500; // optional

// How category names are compared for uniqueness: "Men Shoes" and "men shoes"
// are the same name. strength 2 ignores case only; strength 1 would also treat
// "é" and "e" as equal (MongoDB Manual, "Case-Insensitive Indexes").
// Any query that wants to use the name index must pass this same collation,
// so it is defined once here.
export const CATEGORY_NAME_COLLATION = Object.freeze({
  locale: 'en',
  strength: 2,
});

// The shape of a slug: lowercase letters and digits, words joined by single
// hyphens, no hyphen at either end ("men-shoes", "size-42"). The server makes
// slugs itself; the schema uses this as the last line of defence, and the
// public "get by slug" route can reuse it to reject a malformed slug early.
export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Longest slug accepted in a URL. Higher than CATEGORY_NAME_MAX because
// slugify can turn one character into several ("&" -> "and", "ض" -> "dh").
// A practical limit, not a documented rule: it only stops useless long values
// before they reach the database.
export const SLUG_MAX = 100;

import slugify from 'slugify';

// The only file that imports slugify, so the slug rules live in one place.
// Used for categories now and for products in P3-T02.
// - lower: "Men Shoes" -> "men-shoes".
// - strict: keeps only [A-Za-z0-9] and spaces, so characters such as ' ( ) .
//   never reach a URL ("Men's Shoes" -> "mens-shoes"). Letters from other
//   alphabets are transliterated first (Arabic "ض" -> "dh"); anything slugify
//   does not know is dropped, so the result can be "" (the caller decides
//   what that means).
export const createSlug = (text) =>
  slugify(text, { lower: true, strict: true });

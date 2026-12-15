// Limits of Product fields, shared by the Product schema (last line of defence
// for writes that skip Zod, such as scripts and seeds) and the Zod schemas at
// the edge, so the two can never drift apart. Practical limits, not
// documented rules.
export const PRODUCT_TITLE_MIN = 2;
// The slug is made from the title, so SLUG_MAX (slug.constants.js) is kept at
// twice this value: slugify can turn one character into several.
export const PRODUCT_TITLE_MAX = 100; // "Air Runner Leather Sneakers"
export const PRODUCT_DESCRIPTION_MAX = 2000; // optional

// Images are URL strings until file upload is learned (decision, Understand
// step). Bounded, so they are embedded in the product.
export const PRODUCT_IMAGES_MAX = 10;
export const PRODUCT_IMAGE_URL_MAX = 2048;

// Attributes shared by every variant of the product ("Material": "Leather").
// Size and color are not here: they belong to each variant.
export const PRODUCT_ATTRIBUTES_MAX = 20;
export const PRODUCT_ATTRIBUTE_NAME_MAX = 50;
export const PRODUCT_ATTRIBUTE_VALUE_MAX = 100;

// Variants sent in one create request. Keeps the body (and the transaction)
// bounded; more variants can be added later one by one (P3-T04).
export const PRODUCT_VARIANTS_MAX = 50;

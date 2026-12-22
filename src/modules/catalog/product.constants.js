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

// Longest search text accepted in ?q= (P3-T07). The search looks in the title
// only, so a text longer than the longest title is never useful.
export const PRODUCT_SEARCH_MAX = PRODUCT_TITLE_MAX;
// The name of the MongoDB Search index. The model creates the index with it
// and the service searches with it. One constant, because a wrong name is not
// an error: $search just returns nothing (MongoDB Search docs, "$search").
export const PRODUCT_SEARCH_INDEX = 'product_title_search';

// The sort allow-list of the public product list (P3-T06): each name a client
// may send in ?sort= and the $sort stage it means. One object serves both the
// Zod enum (only these names pass, anything else is 400) and the service, so
// the two can never drift apart. _id is the last key of each, as a
// tie-breaker, so the order stays the same between pages.
// Both price sorts use minPrice, the "from" price shown on the card, so the
// order follows the number the shopper sees.
// relevance (P3-T07): best match first. searchScore exists only when the
// shopper searches (?q=), so the Zod schema refuses relevance without q.
export const PRODUCT_SORTS = Object.freeze({
  newest: { createdAt: -1, _id: -1 },
  price: { minPrice: 1, _id: 1 },
  '-price': { minPrice: -1, _id: -1 },
  relevance: { searchScore: -1, _id: -1 },
});
// Used when the client sends no ?sort=: without and with a search text.
export const DEFAULT_PRODUCT_SORT = 'newest';
export const DEFAULT_SEARCH_SORT = 'relevance';

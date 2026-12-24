// Limits of the cart, shared by the Cart schema (last line of defence), the
// Zod schema at the edge and the service, so they can never drift apart.
// Practical limits for a store that sells to individuals, not documented
// rules.

// Units of one variant in one cart.
export const CART_ITEM_QUANTITY_MAX = 10;

// Different variants (lines) in one cart. It keeps the embedded array bounded,
// which is what makes embedding the right choice.
export const CART_ITEMS_MAX = 50;

// What can be wrong with a cart line when it is shown. Codes for the client,
// not messages: it chooses the text and the language. A line without a problem
// has issue: null. "unavailable" covers hidden and deleted alike, so a customer
// is never told which.
export const CART_LINE_ISSUES = Object.freeze({
  UNAVAILABLE: 'unavailable',
  INSUFFICIENT_STOCK: 'insufficient_stock',
});

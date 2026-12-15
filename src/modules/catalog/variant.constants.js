// Limits of Variant fields, shared by the Variant schema (last line of defence)
// and the Zod schemas at the edge, so the two can never drift apart.

// The shape of a SKU: uppercase English letters and digits, words joined by
// single hyphens ("SNK-42-BLK"). One shape means "SNK 42", "SNK_42" and
// "SNK-42" can never be three different SKUs for the same item. Written in
// uppercase because the value is uppercased before it is checked (the schema
// runs its uppercase setter before validation; Zod must do the same).
export const SKU_REGEX = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
export const SKU_MAX = 40; // practical limit, not a documented rule

// Free text, stored in lowercase ("42", "xl", "black"), so "Black" and
// "black" are the same color for the size+color uniqueness rule.
export const VARIANT_SIZE_MAX = 20;
export const VARIANT_COLOR_MAX = 30;

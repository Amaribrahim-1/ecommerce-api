// Limits of ShippingZone fields, shared by the ShippingZone schema (last line
// of defence for writes that skip Zod, such as scripts and seeds) and the Zod
// schemas at the edge, so the two can never drift apart.
export const SHIPPING_ZONE_NAME_MIN = 2;
export const SHIPPING_ZONE_NAME_MAX = 50; // "Greater Cairo", "Upper Egypt"

// How zone names are compared for uniqueness: "Greater Cairo" and "greater
// cairo" are the same name (strength 2 ignores case only). Same rule as
// category names, but its own constant: shipping does not import catalog.
export const SHIPPING_ZONE_NAME_COLLATION = Object.freeze({
  locale: 'en',
  strength: 2,
});

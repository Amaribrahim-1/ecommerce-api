// Limits of User fields, shared by the User schema (last line of defence for
// writes that skip Zod, such as scripts and seeds) and the Zod schemas at the
// edge, so the two can never drift apart. Other modules import them from here;
// the users module owns the rules of its own entity.
export const NAME_MIN = 2;
export const NAME_MAX = 50;

// Delivery addresses (P2-T09), embedded in the User document.
// Maximum number of saved addresses per user (decided in P1-T08). It keeps the
// embedded array bounded, which is what makes embedding the right choice.
export const ADDRESSES_MAX = 10;

// Maximum lengths of the address text fields. The recipient name is a
// person's name, so it reuses NAME_MIN / NAME_MAX above. Required fields also
// need a minimum (at least one non-space character); that comes from
// `required` + `trim` in the schema and from Zod.
export const ADDRESS_LABEL_MAX = 30; // "Home", "Work", "Mum's house"
export const ADDRESS_CITY_MAX = 50; // city or area, for example "Nasr City"
export const ADDRESS_STREET_MAX = 100;
export const ADDRESS_BUILDING_MAX = 20; // building number or name
export const ADDRESS_APARTMENT_MAX = 50; // optional: floor and apartment
export const ADDRESS_NOTES_MAX = 200; // optional: directions for the courier

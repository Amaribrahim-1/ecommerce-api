// Turns the fields of a PATCH body into one MongoDB update, following JSON
// Merge Patch: a value sets the field ($set), null removes it ($unset).
// Used by every PATCH that can remove an optional field (categories,
// products, and later variants).
// - A field is never in both operators: MongoDB refuses an update where $set
//   and $unset touch the same path.
// - null is never sent to $set, or MongoDB would store null instead of
//   removing the field.
// - Keys with undefined are skipped: Mongoose drops undefined from updates
//   anyway, so the field would stay as it is.
// - Arrays are values: [] goes to $set and stores an empty list.
// - An empty $set or $unset is a no-op since MongoDB 5.0, not an error.
// A new object is built, so the caller's object (req.validated.body) is
// never changed.
export const buildMergePatchUpdate = (changes) => {
  const $set = {};
  const $unset = {};
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (value === null) $unset[field] = '';
    else $set[field] = value;
  }

  return { $set, $unset };
};

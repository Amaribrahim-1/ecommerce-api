import { requiredString } from './requiredString.js';

// An optional text field: trimmed, then "" (or only spaces) becomes "not
// sent", so nothing empty is ever stored. This matters wherever a field sits in
// a unique index: MongoDB indexes a missing field as null but "" as a real
// value, so "" and missing would count as two different values (variant size
// and color). lowercase: true for values that must not differ by case only.
// In common because product and variant schemas both use it, and they import
// each other in one direction only (product -> variant).
export const optionalText = (label, max, { lowercase = false } = {}) => {
  let text = requiredString(label).trim();
  if (lowercase) text = text.toLowerCase();
  return text
    .max(max, { error: `${label} must be at most ${max} characters long` })
    .optional()
    .transform((value) => (value === '' ? undefined : value));
};

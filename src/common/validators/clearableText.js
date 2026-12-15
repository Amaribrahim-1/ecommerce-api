import { requiredString } from './requiredString.js';

// An optional text field in a PATCH body (JSON Merge Patch, RFC 7396): a new
// value changes it, null removes it ($unset through buildMergePatchUpdate),
// and leaving the key out keeps it. "" (or only spaces) is refused, so there
// is only one way to remove a field. optionalText cannot be reused here: it
// turns "" into "not sent", so the client would get 200 and nothing removed.
// lowercase: true for values that must not differ by case only (variant size
// and color). In common because addresses and variants both use it.
export const clearableText = (label, max, { lowercase = false } = {}) => {
  let text = requiredString(label).trim();
  if (lowercase) text = text.toLowerCase();
  return text
    .min(1, { error: `${label} cannot be empty; send null to remove it` })
    .max(max, { error: `${label} must be at most ${max} characters long` })
    .nullable()
    .optional();
};

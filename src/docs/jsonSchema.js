import { z } from 'zod';

// Request schemas are converted from the Zod schemas the routes validate with,
// so the documentation cannot drift from the validation. Refinements (rules
// between two fields, for example) have no JSON Schema form; the operations
// describe them in words.

const dropNoise = (node) => {
  if (Array.isArray(node)) return node.map(dropNoise);
  if (node === null || typeof node !== 'object') return node;

  const clean = {};
  for (const [key, value] of Object.entries(node)) {
    if (key === '$schema') continue;
    // z.int() adds the safe integer limit; it only clutters the page.
    if (key === 'maximum' && value === Number.MAX_SAFE_INTEGER) continue;
    // JSON Schema patterns have no unicode flag, so \p{...} would mean
    // something else there.
    if (key === 'pattern' && value.includes?.('\\p{')) continue;
    // The long pattern Zod adds next to format: date-time.
    if (key === 'pattern' && node.format === 'date-time') continue;

    if (key === 'properties') {
      // z.never() fields are refused by the API; do not offer them.
      clean[key] = Object.fromEntries(
        Object.entries(value)
          .filter(([, property]) => !('not' in property))
          .map(([name, property]) => [name, dropNoise(property)]),
      );
      continue;
    }

    clean[key] = dropNoise(value);
  }
  return clean;
};

// io: 'input' = what the client sends, before trim, transforms and defaults.
export const requestSchema = (zodSchema) =>
  dropNoise(
    z.toJSONSchema(zodSchema, { io: 'input', unrepresentable: 'any' }),
  );

// Fields that are sometimes null in a response.
const NULLABLE_FIELDS = new Set([
  'actorName',
  'availableQuantity',
  'coupon',
  'customer',
  'entityName',
  'issue',
  'orderPaymentStatus',
]);

// A response schema read from its example, so each shape is written once.
export const responseSchema = (example, fieldName) => {
  let schema;

  if (example === null) schema = { type: 'null' };
  else if (Array.isArray(example)) {
    schema = {
      type: 'array',
      items: example.length > 0 ? responseSchema(example[0]) : {},
    };
  } else if (typeof example === 'object') {
    schema = {
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(example).map(([name, value]) => [
          name,
          responseSchema(value, name),
        ]),
      ),
    };
  } else if (typeof example === 'number') {
    schema = { type: Number.isInteger(example) ? 'integer' : 'number' };
  } else schema = { type: typeof example };

  if (!NULLABLE_FIELDS.has(fieldName)) return schema;
  if (schema.type === 'null') return { type: ['string', 'null'] };
  return { ...schema, type: [schema.type, 'null'] };
};

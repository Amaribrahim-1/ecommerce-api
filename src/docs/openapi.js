import { requestSchema, responseSchema } from './jsonSchema.js';
import { ANY_ACCOUNT, PUBLIC } from './operation.js';
import { authOperations } from './operations/auth.js';
import { catalogOperations } from './operations/catalog.js';
import { managementOperations } from './operations/management.js';
import { orderOperations } from './operations/orders.js';
import { shoppingOperations } from './operations/shopping.js';
import { userOperations } from './operations/users.js';

export const operations = [
  ...authOperations,
  ...userOperations,
  ...catalogOperations,
  ...shoppingOperations,
  ...orderOperations,
  ...managementOperations,
];

const TAGS = [
  'Health',
  'Auth',
  'My profile',
  'My addresses',
  'Shop',
  'Cart',
  'Checkout',
  'My orders',
  'My returns',
  'Admin: orders',
  'Admin: returns',
  'Admin: catalog',
  'Admin: shipping',
  'Admin: coupons',
  'Admin: accounts',
  'Admin: audit and reports',
];

const DESCRIPTION = `REST API of a single-merchant store, with cash on delivery.

- Log in with **POST /auth/login**, then paste the token into **Authorize**.
- "Try it out" sends real requests and changes real data.
- Money is an integer in piasters (EGP x 100). Dates are ISO 8601 in UTC.
- Success: \`{ status: "success", data, meta? }\`. A list has \`meta\` with page, limit, total and totalPages.
- Failure: \`{ status: "fail" | "error", message, details? }\`; in development a \`stack\` is added.`;

const ERROR_SCHEMA = {
  type: 'object',
  required: ['status', 'message'],
  properties: {
    status: { type: 'string', enum: ['fail', 'error'] },
    message: { type: 'string' },
    details: { type: 'array', items: { type: 'object' } },
  },
};

const getErrors = ({ roles, params, query, body, errors = {} }) => {
  const all = {};
  if (roles !== PUBLIC) {
    all[401] = 'Missing, invalid or expired token';
    // Nobody is refused by role where every role is allowed.
    if (roles.length < ANY_ACCOUNT.length) all[403] = 'Your role may not do this';
  }
  if (params || query || body) all[400] = 'Invalid request data';
  if (body) all[413] = 'The body is too large';

  for (const [code, message] of Object.entries(errors)) {
    // An operation can add a second reason to 400, or replace 401 and 403.
    all[code] = code === '400' && all[400] ? `${all[400]}. ${message}` : message;
  }

  all[500] = 'Something went wrong';
  return all;
};

// What a refused input looks like. The other errors have the same shape without
// details.
const VALIDATION_EXAMPLE = {
  status: 'fail',
  message: 'Invalid request data.',
  details: [
    { location: 'body', path: 'email', message: 'Invalid email address' },
  ],
};

const errorResponse = (code, description) => ({
  description,
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/Error' },
      ...(code === 400 && { example: VALIDATION_EXAMPLE }),
    },
  },
});

const successResponse = ({ status = 200, data, meta }) => {
  const example = { status: 'success', data, ...(meta && { meta }) };
  return {
    description: status === 201 ? 'Created' : 'OK',
    content: {
      'application/json': { schema: responseSchema(example), example },
    },
  };
};

const toParameters = (zodSchema, location) => {
  if (!zodSchema) return [];
  const { properties, required = [] } = requestSchema(zodSchema);
  return Object.entries(properties).map(([name, schema]) => ({
    name,
    in: location,
    required: location === 'path' || required.includes(name),
    schema,
  }));
};

const toOperationId = ({ method, path }) =>
  `${method}${path.replace(/[^a-zA-Z0-9]+/g, '_')}`;

const toOpenApiOperation = (item) => {
  const { tag, summary, description, roles, params, query, body } = item;
  const who =
    roles === PUBLIC
      ? 'Public, no token needed.'
      : `Who may call it: ${roles.join(', ')}.`;

  const responses = {
    [item.status ?? 200]: successResponse(item),
  };
  for (const [code, message] of Object.entries(getErrors(item))) {
    responses[code] = errorResponse(Number(code), message);
  }

  return {
    operationId: toOperationId(item),
    tags: [tag],
    summary,
    description: description ? `${who}\n\n${description}` : who,
    security: roles === PUBLIC ? [] : [{ bearerAuth: [] }],
    parameters: [
      ...toParameters(params, 'path'),
      ...toParameters(query, 'query'),
    ],
    ...(body && {
      requestBody: {
        required: true,
        content: {
          'application/json': {
            schema: requestSchema(body),
            example: item.bodyExample,
          },
        },
      },
    }),
    responses,
  };
};

const buildPaths = () => {
  const paths = {};
  for (const item of operations) {
    const path = item.path.replace(/:(\w+)/g, '{$1}');
    paths[path] ??= {};
    paths[path][item.method] = toOpenApiOperation(item);
  }
  return paths;
};

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'E-commerce API',
    version: '1.0.0',
    description: DESCRIPTION,
  },
  servers: [{ url: '/api/v1' }],
  tags: TAGS.map((name) => ({ name })),
  paths: buildPaths(),
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: { Error: ERROR_SCHEMA },
  },
};

// Checks the API documentation against the code: npm run check:docs
//  1. the documented endpoints are the ones in the permissions matrix,
//  2. and the ones the routers really serve, one to one,
//  3. every request body example passes its Zod schema.
import { readFile } from 'node:fs/promises';
import { operations } from '../src/docs/openapi.js';
import { apiRouter } from '../src/routes.js';

const problems = [];
const key = ({ method, path }) => `${method.toUpperCase()} ${path}`;

const documented = operations.map(key);
documented
  .filter((name, index) => documented.indexOf(name) !== index)
  .forEach((name) => problems.push(`Documented twice: ${name}`));

const matrix = await readFile(
  new URL('../docs/design/permissions-matrix.md', import.meta.url),
  'utf8',
);
const rows = [
  ...matrix.matchAll(/^\| `(GET|POST|PATCH|DELETE) (\S+)` \|/gm),
].map(([, method, path]) => `${method} ${path}`);

rows
  .filter((row) => !documented.includes(row))
  .forEach((row) => problems.push(`In the matrix, not documented: ${row}`));
documented
  .filter((name) => !rows.includes(name))
  .forEach((name) => problems.push(`Documented, not in the matrix: ${name}`));

// Follows a request through the routers the way Express does, without sending
// it, and returns the route that would answer.
const findRoute = (router, method, path) => {
  for (const layer of router.stack) {
    const match = layer.match(path);
    if (!match) continue;
    if (layer.route) {
      if (layer.route.methods[method]) return layer.route;
    } else if (layer.handle.stack) {
      const rest = path.slice(match.path.length) || '/';
      const route = findRoute(layer.handle, method, rest);
      if (route) return route;
    }
  }
  return undefined;
};

const served = [];
const collect = (router) => {
  for (const layer of router.stack) {
    if (layer.route) {
      Object.keys(layer.route.methods).forEach((method) =>
        served.push({ route: layer.route, method }),
      );
    } else if (layer.handle.stack) {
      collect(layer.handle);
    }
  }
};
// /docs is left out: it serves the documentation itself.
apiRouter.stack
  .filter((layer) => !layer.match('/docs'))
  .forEach((layer) => collect({ stack: [layer] }));

const reached = operations.map((item) => {
  const path = item.path.replace(/:\w+/g, 'abc123');
  const route = findRoute(apiRouter, item.method, path);
  if (!route) problems.push(`Documented, no route serves it: ${key(item)}`);
  return { route, method: item.method };
});

served
  .filter(
    ({ route, method }) =>
      !reached.some((hit) => hit.route === route && hit.method === method),
  )
  .forEach(({ route, method }) =>
    problems.push(
      `Route not documented: ${method.toUpperCase()} ${route.path}`,
    ),
  );

for (const item of operations) {
  if (!item.body) continue;
  const result = item.body.safeParse(item.bodyExample);
  if (!result.success) {
    problems.push(
      `Bad body example: ${key(item)}: ${result.error.issues[0].message}`,
    );
  }
}

console.log(
  `documented ${documented.length}, matrix ${rows.length}, routes ${served.length}`,
);
problems.forEach((problem) => console.log(problem));
console.log(problems.length === 0 ? 'OK' : `${problems.length} problem(s)`);
process.exit(problems.length === 0 ? 0 : 1);

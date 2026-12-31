// Looks for secrets in the exported Postman files before they are committed:
//
//   node scripts/check-postman.js              every .json file in postman/
//   node scripts/check-postman.js <file> ...   only these files
//
// It prints where a secret is and what kind it is, never the value. Only files: it
// needs no .env, no database and no running server.
// A clean result is not a proof: it knows the names and the shapes below, nothing else.
// Exit codes: 0 = nothing found, 1 = something found, or a file could not be read.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const POSTMAN_FOLDER = path.join(import.meta.dirname, '..', 'postman');

// Secrets that are recognised by their shape, wherever they are.
const SHAPES = [
  { kind: 'a token (JWT)', pattern: /eyJ[\w-]{10,}\.[\w-]{10,}/ },
  { kind: 'a Resend API key', pattern: /\bre_\w{16,}/ },
  {
    kind: 'a connection string with a password',
    pattern: /mongodb(\+srv)?:\/\/[^\s:/@]+:[^\s@]+@/,
  },
  { kind: 'a password reset token', pattern: /\b[0-9a-f]{64}\b/ },
];

// Secrets that are recognised by the name next to them: { key: 'token', value: '...' }
// in the files of Postman, "password": "..." inside a JSON body, or a variable that
// a script fills.
const SECRET_NAME = /pass|pwd|token|secret|api[-_ ]?key|authorization/i;
const NAME_IN_BODY = /"([^"]+)"\s*:\s*"([^"]*)"/g;
// pm.environment.set('adminPassword', '...') in a script.
const NAME_IN_SCRIPT = /\.set\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]*)['"]/g;

// {{adminPassword}} is a name, not a value: Postman fills it in when it sends.
const isLiteral = (value) =>
  value.replaceAll(/\{\{[^}]*\}\}/g, '').replace(/^\s*bearer\s*$/i, '') !== '';

const findInText = (text) => {
  const kinds = SHAPES.filter(({ pattern }) => pattern.test(text)).map(
    ({ kind }) => kind,
  );
  const named = [
    ...text.matchAll(NAME_IN_BODY),
    ...text.matchAll(NAME_IN_SCRIPT),
  ];
  for (const [, name, value] of named) {
    if (SECRET_NAME.test(name) && isLiteral(value)) {
      kinds.push(`a typed value for "${name}"`);
    }
  }
  return kinds;
};

// Walks the whole file. `place` is the list of names that leads to the current part,
// for example: Auth > Log in.
const findSecrets = (part, place = []) => {
  if (typeof part === 'string') {
    return findInText(part).map((kind) => ({ place, kind }));
  }
  if (part === null || typeof part !== 'object') return [];

  const here = typeof part.name === 'string' ? [...place, part.name] : place;
  const found = Object.values(part).flatMap((child) =>
    findSecrets(child, here),
  );
  if (
    typeof part.key === 'string' &&
    typeof part.value === 'string' &&
    SECRET_NAME.test(part.key) &&
    isLiteral(part.value)
  ) {
    found.push({ place: here, kind: `a typed value for "${part.key}"` });
  }
  return found;
};

const listPostmanFiles = () =>
  readdirSync(POSTMAN_FOLDER)
    .filter((file) => file.endsWith('.json'))
    .map((file) => path.join(POSTMAN_FOLDER, file));

const files =
  process.argv.length > 2 ? process.argv.slice(2) : listPostmanFiles();

for (const file of files) {
  const name = path.basename(file);
  try {
    const found = findSecrets(JSON.parse(readFileSync(file, 'utf8')));
    const lines = new Set(
      found.map(({ place, kind }) => `  ${place.join(' > ')}: ${kind}`),
    );
    if (lines.size > 0) process.exitCode = 1;
    console.log(
      lines.size > 0
        ? `${name}: do not commit it yet\n${[...lines].join('\n')}`
        : `${name}: nothing found`,
    );
  } catch (err) {
    // Not err.message: a JSON error quotes a piece of the file.
    console.error(`${name}: could not be read (${err.code ?? err.name})`);
    process.exitCode = 1;
  }
}

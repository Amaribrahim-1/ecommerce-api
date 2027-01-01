// The only module allowed to read process.env.
// Environment variables are loaded by Node itself (--env-file-if-exists in the
// npm scripts), so by the time this file runs they are already in process.env.
import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'production', 'test'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535),
    // The network interface the server listens on. The default accepts only
    // this computer. A hosting platform needs 0.0.0.0, every interface.
    HOST: z.string().min(1).default('localhost'),
    // Not z.url(): it uses the WHATWG URL parser, which rejects the multi-host
    // "legacy" Atlas string (mongodb://host1:27017,host2:27017,.../db).
    // Only the scheme is checked here; the driver validates the rest on connect.
    MONGODB_URI: z
      .string()
      .regex(
        /^mongodb(\+srv)?:\/\/\S+$/,
        'must be a mongodb:// or mongodb+srv:// connection string',
      ),
    // Comma-separated list of browser origins allowed to call the API, for example
    // "http://localhost:5173,https://shop.example.com". Empty = no cross-origin
    // browser access. A browser origin has no path and no trailing slash.
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      )
      .refine(
        (origins) =>
          origins.every(
            (origin) => origin === '*' || /^https?:\/\/[^/\s]+$/.test(origin),
          ),
        'each origin must look like http(s)://host[:port], with no path or trailing slash',
      ),
    // Maximum size of a JSON request body (bytes or a string such as "100kb").
    BODY_LIMIT: z.string().min(1).default('100kb'),
    // How many reverse proxies sit in front of the app (0 = none, the app is
    // reached directly). Express uses it to find the real client IP in
    // X-Forwarded-For. Never use "trust everything": clients could fake their IP.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
    // bcrypt cost factor: each +1 doubles the hashing time (2^rounds iterations).
    // 10 is the OWASP minimum; 12 balances safety and login speed.
    BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(14).default(12),

    // HMAC key for signing access tokens. RFC 7518 (3.2): an HS256 key must be
    // at least as long as the hash output, 256 bits = 32 bytes. Generate it
    // randomly (see .env.example); a short or guessable secret can be brute-forced
    // offline from any token, and then anyone can forge tokens.
    JWT_SECRET: z
      .string()
      .min(32, 'must be at least 32 characters (256 bits for HS256)'),
    // Access token lifetime: a whole number followed by a unit (s, m, h, d),
    // for example "15m" or "1d". The unit is required on purpose: jsonwebtoken
    // reads a string without a unit as milliseconds ("120" = 120 ms), and every
    // env value is a string, so a bare number would create tokens that expire
    // almost immediately.
    JWT_EXPIRES_IN: z
      .string()
      .regex(
        /^[1-9]\d*[smhd]$/,
        'must be a number followed by s, m, h or d (for example 15m or 1d)',
      ),

    // Sender address for outgoing emails. A plain address only (for example
    // onboarding@resend.dev), not the "Name <address>" form. Resend sends only
    // from a domain verified in the Resend account; onboarding@resend.dev is
    // Resend's test sender and can only send to the account owner's own email
    // (or to test addresses such as delivered@resend.dev).
    EMAIL_FROM: z.email(),
    // Resend API key. Resend keys start with "re_". This key can send email as
    // the account, so it is a secret: never commit it or log it.
    RESEND_API_KEY: z
      .string()
      .startsWith('re_', 'must be a Resend API key (starts with re_)'),

    // Page of the frontend where the user types the new password. The reset
    // email links to it with the plain token added as ?token=... (P2-T07).
    PASSWORD_RESET_URL: z.url(),
    // How long a reset token stays valid. Short on purpose: the link sits in
    // an inbox, and anyone who reads it can reset the password until it expires.
    PASSWORD_RESET_EXPIRES_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(60)
      .default(10),

    // Rate limiting of the auth routes (P2-T08), per client IP. Each auth
    // route counts on its own: at most AUTH_RATE_LIMIT_MAX requests per route
    // in a window of AUTH_RATE_LIMIT_WINDOW_MINUTES. Lower the max to test it.
    // The bounds only catch a broken setting: a window over an hour would lock
    // a real user out for too long, and more than 100 tries per window would
    // leave almost no protection.
    AUTH_RATE_LIMIT_WINDOW_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(60)
      .default(15),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100).default(10),

    // Rate limiting of placing orders (P7-T01), per customer account. Every
    // order sends emails, and email addresses are not verified at register, so
    // without a limit one account could flood an inbox or use up the email quota
    // that password resets need too.
    ORDER_RATE_LIMIT_WINDOW_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(60)
      .default(15),
    ORDER_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100).default(10),

    // Low-stock report (P7-T03): a SKU with this many units or fewer is low,
    // when the request does not say another number. 0 = only what is sold out.
    // Not z.coerce: Number('') is 0, so a line left empty in .env would quietly
    // mean "sold out only". This way the server stops and names the key.
    LOW_STOCK_THRESHOLD: z
      .string()
      .regex(/^\d+$/, 'must be a whole number, 0 or more')
      .transform(Number)
      .default(5),

    // How many days after delivery a customer can ask for a return (P7-T04). Not
    // z.coerce, for the same reason. It is read on every request, not saved on the
    // order, so a new number counts for the orders already delivered too.
    RETURN_WINDOW_DAYS: z
      .string()
      .regex(/^[1-9]\d{0,2}$/, 'must be a whole number from 1 to 999')
      .transform(Number)
      .default(14),
  })
  // Allowing every origin is acceptable on a developer machine only.
  .refine(
    (env) => !(env.NODE_ENV === 'production' && env.CORS_ORIGINS.includes('*')),
    {
      path: ['CORS_ORIGINS'],
      message: 'must not contain * in production',
    },
  );

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // Print only the key and the reason. Never print the received values,
  // because they may be secrets (for example a database password).
  const problems = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
    .join('\n');
  console.error(`Invalid environment configuration:\n${problems}`);
  process.exit(1);
}

const env = parsed.data;

export const config = Object.freeze({
  env: env.NODE_ENV,
  isProduction: env.NODE_ENV === 'production',
  port: env.PORT,
  host: env.HOST,
  db: Object.freeze({
    uri: env.MONGODB_URI,
  }),
  cors: Object.freeze({
    origins: Object.freeze(env.CORS_ORIGINS),
  }),
  bodyLimit: env.BODY_LIMIT,
  trustProxyHops: env.TRUST_PROXY_HOPS,
  bcryptSaltRounds: env.BCRYPT_SALT_ROUNDS,
  jwt: Object.freeze({
    secret: env.JWT_SECRET,
    expiresIn: env.JWT_EXPIRES_IN,
    // Fixed in code, not in env: signing and verifying must use the same
    // algorithm, and verify() must be told to accept only this one.
    algorithm: 'HS256',
  }),
  email: Object.freeze({
    from: env.EMAIL_FROM,
    resendApiKey: env.RESEND_API_KEY,
  }),
  passwordReset: Object.freeze({
    url: env.PASSWORD_RESET_URL,
    expiresInMinutes: env.PASSWORD_RESET_EXPIRES_MINUTES,
  }),
  rateLimit: Object.freeze({
    auth: Object.freeze({
      // express-rate-limit takes the window in milliseconds.
      windowMs: env.AUTH_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
      limit: env.AUTH_RATE_LIMIT_MAX,
    }),
    placeOrder: Object.freeze({
      windowMs: env.ORDER_RATE_LIMIT_WINDOW_MINUTES * 60 * 1000,
      limit: env.ORDER_RATE_LIMIT_MAX,
    }),
  }),
  reports: Object.freeze({
    lowStockThreshold: env.LOW_STOCK_THRESHOLD,
  }),
  returns: Object.freeze({
    windowDays: env.RETURN_WINDOW_DAYS,
  }),
});

// First-admin credentials, used only by the seed scripts. Kept out of the
// schema above on purpose: the running server never needs the admin password,
// so these keys are optional for it and can be left out of the server's env
// (least privilege). Read on demand and returned raw; the seed script checks
// them with the same Zod rules as register and names the missing keys.
export const getSeedAdminConfig = () => ({
  name: process.env.SEED_ADMIN_NAME,
  email: process.env.SEED_ADMIN_EMAIL,
  phone: process.env.SEED_ADMIN_PHONE,
  password: process.env.SEED_ADMIN_PASSWORD,
});

// The password of every demo account of scripts/seed.js (P7-T05): staff and
// customers. Their emails are not a secret, so they are in scripts/seed/data.js.
// Outside the schema and raw, for the same reasons as the first admin.
export const getSeedDemoConfig = () => ({
  password: process.env.SEED_DEMO_PASSWORD,
});

// Settings of scripts/check-race.js only (P5-T03). Not in the schema above for
// the same reason as the seed: the running server never needs them. Returned
// raw; the script checks them and names the missing keys.
export const getRaceCheckConfig = () => ({
  baseUrl: process.env.RACE_BASE_URL,
  adminEmail: process.env.RACE_ADMIN_EMAIL,
  adminPassword: process.env.RACE_ADMIN_PASSWORD,
  customerPassword: process.env.RACE_CUSTOMER_PASSWORD,
  productId: process.env.RACE_PRODUCT_ID,
});

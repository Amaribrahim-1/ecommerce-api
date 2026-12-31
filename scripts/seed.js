// Fills a development database with a small demo store: accounts for every role,
// products, zones, coupons, orders in every status and return requests.
//
//   npm run seed                      adds what is missing, changes nothing else
//   npm run seed -- --wipe=<name>     deletes EVERYTHING in the database first
//
// <name> is the name of the database, typed by hand, so a run against the wrong
// database stops before it deletes anything.
//
// It needs SEED_ADMIN_* and SEED_DEMO_PASSWORD. It works on the database directly
// (the server does not have to run), but only through the Zod schemas and the
// services of the app, so nothing it saves could not have come from the API.
// - Never in production, in both modes.
// - It sends no email.
// - Its dates are in the past, on purpose: see seed/clock.js.
// - It is slow on a database that is far away: more than 1,000 small requests, one
//   after the other. Seconds on a local one, minutes on a remote one.
// - "Missing" is decided by email, SKU, name, code and address label. So something
//   of the demo that you deleted, or an address you renamed, is added again.
// - A run that stopped halfway is finished by running it again. If it was killed,
//   the next run may stand still for a minute or two: MongoDB keeps the half-done
//   transaction, and its locks, for 60 seconds (MongoDB Manual,
//   "transactionLifetimeLimitSeconds").
// Do not start two runs at the same moment: both could place the same order.
//
// The data is in seed/data.js, the work in the other files of seed/.
// Exit codes: 0 = everything is there, 1 = anything went wrong.
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import { ROLES } from '../src/common/constants/roles.js';
import { disableEmails } from '../src/common/email/sendEmail.js';
import { config, getSeedDemoConfig } from '../src/config/index.js';
import { Variant } from '../src/modules/catalog/variant.model.js';
import { User } from '../src/modules/users/user.model.js';
import { passwordSchema } from '../src/modules/users/user.validation.js';
import { addAccounts, hasPassword } from './seed/accounts.js';
import { ensureAdmin, readAdminInput } from './seed/admin.js';
import { DAY_MS, runAt } from './seed/clock.js';
import { ensureNoConflicts } from './seed/conflicts.js';
import {
  CUSTOMERS,
  RACE_PRODUCT_SKU,
  STAFF,
  STORE_OPENED_DAYS_AGO,
} from './seed/data.js';
import { addLeftCart, addOrders } from './seed/orders.js';
import { addCatalog, addCoupons, addShippingZones } from './seed/store.js';

// Same reason as in server.js: a connection error can carry the URI.
const describeError = (err) =>
  `${err?.name ?? 'Error'}: ${err?.message ?? err}`;

// ---------- Before connecting ----------

// The value of --wipe, or undefined without it. An option it does not know is an
// error (Node.js docs, "util.parseArgs"), so a typing mistake such as --wip=shop
// never becomes a normal run. (Without the "--" npm keeps the option for itself,
// and we never see it: that one is a normal run.)
const readWipeName = () =>
  parseArgs({ options: { wipe: { type: 'string' } } }).values.wipe;

const readDemoPassword = () => {
  const parsed = passwordSchema.safeParse(getSeedDemoConfig().password);
  if (!parsed.success) {
    // The rule, never the value.
    throw new Error(
      `Invalid seed settings:\n  - SEED_DEMO_PASSWORD: ${parsed.error.issues[0].message}`,
    );
  }
  return parsed.data;
};

// The admin is one more account, not one of the demo ones. With the same email, a
// demo customer would become an admin, or a staff role would be missing.
const ensureOwnAdminEmail = ({ email }) => {
  if ([...STAFF, ...CUSTOMERS].some((account) => account.email === email)) {
    throw new Error(
      'Invalid seed settings:\n  - SEED_ADMIN_EMAIL: this email belongs to a demo account; use your own',
    );
  }
};

// ---------- Indexes ----------

// The unique indexes are what refuses a duplicate, and a new database does not have
// them yet: Mongoose builds them in the background.
// init() also creates the search index of the products, and that one is refused by
// a MongoDB without Search (a local one). The server ignores that, so the seed does
// too. createIndexes() then repeats the normal indexes only, so a real problem with
// one of them still stops the run.
const waitForIndexes = () =>
  Promise.all(
    Object.values(mongoose.models).map((model) =>
      model.init().catch(() => model.createIndexes()),
    ),
  );

// ---------- Wipe ----------

// Deletes the documents, not the database. Dropping it would delete the indexes
// too, and with them the search index of the products: Atlas builds that one in the
// background, and until it is ready every search finds nothing.
// Only the collections of the app's models: the imports above load all of them.
// One transaction, so a wipe that fails deletes nothing: half of a store (orders
// without products) is worse than a full one.
const wipe = async (typedName) => {
  const { name } = mongoose.connection;
  if (typedName !== name) {
    throw new Error(
      `--wipe=${typedName} is not the name of this database (${name}). Nothing was deleted.`,
    );
  }

  console.log(`Deleting everything in ${name}:`);
  const deleted = await mongoose.connection.transaction(async (session) => {
    const lines = [];
    for (const model of Object.values(mongoose.models)) {
      const { deletedCount } = await model.deleteMany({}, { session });
      lines.push(`  ${model.collection.name}: ${deletedCount} deleted`);
    }
    return lines;
  });
  console.log(deleted.join('\n'));
};

// ---------- Time ----------

// All the dates are counted back from one moment: when the seed ran for the first
// time. A later run must count from the same moment, or it would not recognise what
// is already there. That moment is not saved anywhere: the first staff account was
// created exactly STORE_OPENED_DAYS_AGO before it.
const findSeededAt = async () => {
  const firstAccount = await User.findOne({ email: STAFF[0].email });
  if (!firstAccount) return new Date();

  const seededAt = new Date(
    firstAccount.createdAt.getTime() + STORE_OPENED_DAYS_AGO * DAY_MS,
  );
  if (seededAt > new Date()) {
    throw new Error(
      `The account ${firstAccount.email} was not made by this seed. Nothing was written.`,
    );
  }
  return seededAt;
};

// ---------- What is printed ----------

// added: true or false for each item.
const printCount = (what, added) => {
  const addedCount = added.filter(Boolean).length;
  console.log(
    `  ${what}: ${addedCount} added, ${added.length - addedCount} already there`,
  );
};

// Who can log in, and which key of .env holds the password. Never the password.
const printAccounts = async (admin, adminInput, demoPassword) => {
  const accounts = [
    {
      email: admin.email,
      role: admin.role,
      key: 'SEED_ADMIN_PASSWORD',
      password: adminInput.password,
    },
    ...[...STAFF, ...CUSTOMERS].map(({ email, role = ROLES.CUSTOMER }) => ({
      email,
      role,
      key: 'SEED_DEMO_PASSWORD',
      password: demoPassword,
    })),
  ];

  console.log('\nAccounts:');
  for (const { email, role, key, password } of accounts) {
    const note = (await hasPassword(email, password))
      ? `password: ${key}`
      : `it was there before, and its password is NOT ${key}`;
    console.log(`  ${role.padEnd(16)} ${email.padEnd(32)} ${note}`);
  }
};

const printRaceProduct = async () => {
  const variant = await Variant.findOne({ sku: RACE_PRODUCT_SKU });
  console.log(`\nFor npm run check:race: RACE_PRODUCT_ID=${variant.productId}`);
};

// ---------- The run ----------

const seed = async () => {
  // Everything that can be checked without the database comes first, so a missing
  // setting is never found after the old data is gone.
  if (config.isProduction) {
    throw new Error('The seed never runs with NODE_ENV=production.');
  }
  const wipeName = readWipeName();
  const adminInput = readAdminInput();
  ensureOwnAdminEmail(adminInput);
  const demoPassword = readDemoPassword();
  disableEmails();

  await mongoose.connect(config.db.uri);
  // Name and host only: the connection string holds the password.
  const { name, host } = mongoose.connection;
  console.log(`Database: ${name} on ${host}`);

  // Before the wipe too: Mongoose creates the missing collections meanwhile, and
  // that must not cross the transaction.
  await waitForIndexes();
  if (wipeName !== undefined) await wipe(wipeName);

  const seededAt = await findSeededAt();
  const timeAgo = (days) => new Date(seededAt.getTime() - days * DAY_MS);
  await ensureNoConflicts(timeAgo);

  console.log(
    'Adding the demo store (seconds on a local database, up to 10 minutes on one that is far away):',
  );
  const { admin, isCreated } = await runAt(timeAgo(STORE_OPENED_DAYS_AGO), () =>
    ensureAdmin(adminInput),
  );
  printCount('admin', [isCreated]);
  printCount('accounts', await addAccounts(demoPassword, timeAgo));

  // Everybody does their own job, so the audit log shows the right names. The
  // services do not check the role (the routes do), so it is up to us.
  const [catalogManager, operator] = await Promise.all(
    STAFF.map(({ email }) => User.findOne({ email })),
  );
  printCount(
    'categories and products',
    await addCatalog(catalogManager, timeAgo),
  );
  printCount('shipping zones', await addShippingZones(admin, timeAgo));
  printCount('coupons', await addCoupons(admin, timeAgo));
  printCount('orders', await addOrders(operator, timeAgo));
  printCount('carts', await addLeftCart(timeAgo));

  await printAccounts(admin, adminInput, demoPassword);
  await printRaceProduct();
};

// exitCode instead of process.exit(): the finally block still disconnects, and
// Node exits by itself only when nothing is left to do.
try {
  await seed();
} catch (err) {
  console.error(`Seeding failed. ${describeError(err)}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

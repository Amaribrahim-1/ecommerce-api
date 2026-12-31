// Creates the first admin from the SEED_ADMIN_* env keys. Run: npm run seed:admin
// Register always creates a customer, so the first admin cannot come from the
// API (docs/02-decisions.md, "Staff and roles"). Later staff accounts are
// created by an admin through the API (P2-T05).
// Only the admin, so it is fine for a real store too. The demo data is seed.js.
//
// Idempotent: when any admin already exists it changes nothing and exits with
// 0, so running it again (by hand or in a deploy step) is always safe.
// Exit codes: 0 = created or already there, 1 = anything went wrong.
import mongoose from 'mongoose';
import { config } from '../src/config/index.js';
import { ensureAdmin, readAdminInput } from './seed/admin.js';

// Same reason as in server.js: a connection error can carry the URI.
const describeError = (err) =>
  `${err?.name ?? 'Error'}: ${err?.message ?? err}`;

const seedAdmin = async () => {
  const input = readAdminInput();

  await mongoose.connect(config.db.uri);

  const { admin, isCreated } = await ensureAdmin(input);
  console.log(
    isCreated
      ? `Admin created: ${admin.email}`
      : 'An admin already exists. Nothing to do.',
  );
};

// exitCode instead of process.exit(): the finally block still disconnects
// and the logs are flushed before Node exits on its own.
try {
  await seedAdmin();
} catch (err) {
  console.error(`Seeding failed. ${describeError(err)}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}

// The seed plays three months of a store in one run. Every date in the
// database comes from "new Date()" inside the app's own code: createdAt, the
// status history, the shipment, the audit log, even the day in the order number
// and the time inside an _id. So the seed does not write or repair any date. It
// changes what time it is, and lets the services work as they always do.
//
// The clock is the one Node has for tests (Node.js docs, "Test runner", "Dates").
// Only Date is replaced: timers stay real, so the MongoDB driver works normally.
//
// One trap: code that keeps the function itself, such as "default: Date.now" in a
// schema, took the real one when the file was loaded, and gives today's date. Write
// "default: () => new Date()" there.
import { mock } from 'node:test';

export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;

// Runs one action as if it happened at `time`, and returns its result. The clock
// stands still meanwhile, so everything the action saves has exactly this time.
// finally: the real time comes back even when the action fails.
export const runAt = async (time, action) => {
  mock.timers.enable({ apis: ['Date'], now: time });
  try {
    return await action();
  } finally {
    mock.timers.reset();
  }
};

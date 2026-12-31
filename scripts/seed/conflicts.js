// "Add what is missing" on a database that already holds other data. The services
// would refuse a coupon code that is taken, or a second zone for Cairo, but in the
// middle of the run, with half of the demo saved. So everything that could be in
// the way is looked for first, and nothing is written when something is found.
import { Variant } from '../../src/modules/catalog/variant.model.js';
import { ShippingZone } from '../../src/modules/shipping/shippingZone.model.js';
import { User } from '../../src/modules/users/user.model.js';
import {
  COUPONS,
  CUSTOMERS,
  PRODUCTS,
  SHELVES_FILLED_DAYS_AGO,
  SHIPPING_ZONES,
  STAFF,
  STORE_OPENED_DAYS_AGO,
} from './data.js';
import {
  findCategory,
  findCoupon,
  findProduct,
  findShippingZone,
} from './store.js';

// Everything the seed makes gets a createdAt that is known to the millisecond, so
// the same key with another date was made by somebody else.
const isFromSeed = (document, createdAt) =>
  document.createdAt.getTime() === createdAt.getTime();

const findAccountConflicts = async (timeAgo) => {
  const accounts = [
    ...STAFF.map(({ email }) => ({
      email,
      at: timeAgo(STORE_OPENED_DAYS_AGO),
    })),
    ...CUSTOMERS.map(({ email, joinedDaysAgo }) => ({
      email,
      at: timeAgo(joinedDaysAgo),
    })),
  ];

  const conflicts = [];
  for (const { email, at } of accounts) {
    const user = await User.findOne({ email });
    if (user && !isFromSeed(user, at)) {
      conflicts.push(`the account ${email} was not made by this seed`);
    }
  }
  return conflicts;
};

const findProductConflicts = async (timeAgo) => {
  const conflicts = [];
  for (const { title, category: categoryName, variants } of PRODUCTS) {
    const product = await findProduct(title);
    if (product) {
      if (!isFromSeed(product, timeAgo(SHELVES_FILLED_DAYS_AGO))) {
        conflicts.push(`another product is called "${title}"`);
      }
      continue;
    }

    const takenSku = await Variant.findOne({
      sku: { $in: variants.map(({ sku }) => sku) },
    });
    if (takenSku) conflicts.push(`the SKU ${takenSku.sku} is taken`);

    // A category that is already there is used as it is, unless it is hidden: it
    // accepts no new products.
    const category = await findCategory(categoryName);
    if (category && !category.isActive) {
      conflicts.push(`the category "${category.name}" is hidden`);
    }
  }
  return conflicts;
};

const findShippingZoneConflicts = async (timeAgo) => {
  const conflicts = [];
  for (const { name, governorates } of SHIPPING_ZONES) {
    const shippingZone = await findShippingZone(name);
    if (shippingZone) {
      if (!isFromSeed(shippingZone, timeAgo(SHELVES_FILLED_DAYS_AGO))) {
        conflicts.push(`another shipping zone is called "${name}"`);
      }
      continue;
    }

    const otherZones = await ShippingZone.find({
      governorates: { $in: governorates },
      isActive: true,
    });
    for (const otherZone of otherZones) {
      const shared = governorates.filter((governorate) =>
        otherZone.governorates.includes(governorate),
      );
      conflicts.push(
        `the shipping zone "${otherZone.name}" already covers ${shared.join(', ')}`,
      );
    }
  }
  return conflicts;
};

const findCouponConflicts = async (timeAgo) => {
  const conflicts = [];
  for (const { code, startsDaysAgo } of COUPONS) {
    const coupon = await findCoupon(code);
    if (coupon && !isFromSeed(coupon, timeAgo(startsDaysAgo))) {
      conflicts.push(`another coupon has the code ${code}`);
    }
  }
  return conflicts;
};

// Throws one error that names every conflict. Reads only.
export const ensureNoConflicts = async (timeAgo) => {
  // Side by side: they only read.
  const found = await Promise.all([
    findAccountConflicts(timeAgo),
    findProductConflicts(timeAgo),
    findShippingZoneConflicts(timeAgo),
    findCouponConflicts(timeAgo),
  ]);
  const conflicts = found.flat();
  if (conflicts.length === 0) return;

  // Two products can share a hidden category: said once.
  const lines = [...new Set(conflicts)].map((conflict) => `  - ${conflict}`);
  throw new Error(
    `This database holds other data that is in the way:\n${lines.join('\n')}\n` +
      'Nothing was written. Change that data, use another database, or empty this one with --wipe.',
  );
};

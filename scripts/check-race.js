// Proves that the last unit, and the last use of a coupon, are sold only once
// when several customers order at the same moment, and that an order is shipped
// only once when several staff members press "ship" together.
// Run: npm run check:race
// (the server must be running, for example with npm run dev).
//
// It is a client, like Postman: it talks to the API over HTTP only and never
// opens the database. Every run leaves test orders and one used coupon behind,
// so use it on a development database only.
//
// Exit codes: 0 = every scenario is right, 1 = one is not, or the setup failed.
import { z } from 'zod';
import { getRaceCheckConfig } from '../src/config/index.js';
import { CART_LINE_ISSUES } from '../src/modules/cart/cart.constants.js';
import { COUPON_TYPES } from '../src/modules/coupons/coupon.constants.js';
import {
  ORDER_STATUSES,
  PAYMENT_METHODS,
} from '../src/modules/orders/order.constants.js';
import { MANUAL_STOCK_REASONS } from '../src/modules/audit/auditLog.constants.js';

const CUSTOMER_COUNT = 5;
const SHIP_CLICK_COUNT = 5;
// More than enough for everyone, so only the coupon can refuse an order.
const PLENTY_OF_STOCK = 10;
const COUPON_LIFETIME_MS = 60 * 60 * 1000;

// Needs an active shipping zone that covers this governorate.
const TEST_ADDRESS = {
  label: 'Home',
  recipientName: 'Race Tester',
  phone: '01000000000',
  governorate: 'cairo',
  city: 'Nasr City',
  street: 'Test Street',
  building: '1',
};

const settingsSchema = z.object({
  baseUrl: z.url(),
  adminEmail: z.email(),
  adminPassword: z.string().min(1),
  // The register rule; checked here so the message names the env key.
  customerPassword: z.string().min(8).max(64),
  productId: z.string().regex(/^[0-9a-f]{24}$/i, 'must be a product id'),
});

const ENV_KEYS = {
  baseUrl: 'RACE_BASE_URL',
  adminEmail: 'RACE_ADMIN_EMAIL',
  adminPassword: 'RACE_ADMIN_PASSWORD',
  customerPassword: 'RACE_CUSTOMER_PASSWORD',
  productId: 'RACE_PRODUCT_ID',
};

const readSettings = () => {
  const parsed = settingsSchema.safeParse(getRaceCheckConfig());
  if (!parsed.success) {
    // The key and the rule, never the value (it may be a password).
    const problems = parsed.error.issues
      .map((issue) => `  - ${ENV_KEYS[issue.path[0]]}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid race check settings:\n${problems}`);
  }
  return parsed.data;
};

// Filled once by checkRaces, so a bad .env fails before any request.
const settings = {};

// ---------- Talking to the API ----------

// The only place with fetch. Returns the status and the body whatever the
// answer is: fetch does not throw on 409 or 500, only when the request itself
// fails (MDN, "Window: fetch() method").
const sendRequest = async (method, path, { token, body } = {}) => {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`${settings.baseUrl}${path}`, {
      method,
      headers,
      body: body && JSON.stringify(body),
    });
  } catch (err) {
    throw new Error(
      `${method} ${path}: no answer from ${settings.baseUrl}. Is the server running?`,
      { cause: err },
    );
  }

  // Something that is not our API (a wrong port, for example) may answer with
  // HTML. An empty object keeps the status visible instead of a JSON error.
  const { data, message, details } = await response.json().catch(() => ({}));
  return { status: response.status, data, message, details };
};

const describeRefusal = (method, path, { status, message, details }) => {
  const reasons = Array.isArray(details) ? ` ${JSON.stringify(details)}` : '';
  return `${method} ${path} -> ${status} ${message ?? ''}${reasons}`;
};

// For the setup, where any refusal means the race cannot start. The race itself
// uses sendRequest, because there a 409 is an expected answer.
const callApi = async (method, path, options) => {
  const response = await sendRequest(method, path, options);
  if (response.status >= 400) {
    throw new Error(describeRefusal(method, path, response));
  }
  return response.data;
};

// ---------- Setup ----------

const logInAdmin = async () => {
  const { token } = await callApi('POST', '/auth/login', {
    body: { email: settings.adminEmail, password: settings.adminPassword },
  });
  return token;
};

// Logs in, or registers on the first run ever. Login first: 401 is how the API
// answers an email it does not know.
const getCustomerToken = async (name) => {
  // example.com is reserved for examples, so this is nobody's real address.
  const email = `${name}@example.com`;
  const password = settings.customerPassword;

  const login = await sendRequest('POST', '/auth/login', {
    body: { email, password },
  });
  if (login.status === 200) return login.data.token;
  if (login.status !== 401) {
    throw new Error(describeRefusal('POST', '/auth/login', login));
  }

  const register = await sendRequest('POST', '/auth/register', {
    body: {
      name: 'Race Tester',
      email,
      phone: TEST_ADDRESS.phone,
      password,
      passwordConfirmation: password,
    },
  });
  if (register.status === 409) {
    // 401 on login and "already exists" here: only the password can be wrong.
    throw new Error(
      `${email} exists with another password. Use the RACE_CUSTOMER_PASSWORD of the first run.`,
    );
  }
  if (register.status !== 201) {
    throw new Error(describeRefusal('POST', '/auth/register', register));
  }
  return register.data.token;
};

// One customer ready to buy: { name, token, addressId }.
const prepareCustomer = async (name) => {
  const token = await getCustomerToken(name);

  const { addresses } = await callApi('GET', '/users/me/addresses', { token });
  if (addresses.length > 0) return { name, token, addressId: addresses[0]._id };

  const { address } = await callApi('POST', '/users/me/addresses', {
    token,
    body: TEST_ADDRESS,
  });
  return { name, token, addressId: address._id };
};

// What the race sells: the first variant of the product. Read through the
// product, because the API has no endpoint for one variant with its stock.
const getVariant = async (adminToken) => {
  const { product } = await callApi(
    'GET',
    `/admin/products/${settings.productId}`,
    { token: adminToken },
  );
  return product.variants[0];
};

// The API has no "stock = 1", only "add or take this many" (P3-T05), so this
// sends the difference.
const setStock = async (adminToken, target) => {
  const variant = await getVariant(adminToken);

  const change = target - variant.stock;
  // The API refuses a change of 0.
  if (change === 0) return;

  await callApi('POST', `/admin/variants/${variant._id}/stock-adjustments`, {
    token: adminToken,
    body: {
      change,
      reason: MANUAL_STOCK_REASONS.CORRECTION,
      note: 'race check',
    },
  });
};

// Exactly one unit in the cart, and the body of the order that will buy it.
// Cleared first: whoever lost the last race still has the unit in the cart, and
// adding again would make it 2.
const prepareOrder = async ({ token, addressId }, variantId, couponCode) => {
  await callApi('DELETE', '/cart', { token });
  await callApi('POST', '/cart/items', {
    token,
    body: { variantId, quantity: 1 },
  });

  const { quote } = await callApi('POST', '/checkout/quote', {
    token,
    body: { addressId, couponCode },
  });

  return {
    addressId,
    couponCode,
    expectedTotal: quote.total,
    paymentMethod: PAYMENT_METHODS.COD,
  };
};

// A new coupon for every run, because a used one can never be used again.
const createSingleUseCoupon = async (adminToken) => {
  const now = Date.now();
  const { coupon } = await callApi('POST', '/admin/coupons', {
    token: adminToken,
    body: {
      // The time in base 36 (digits and letters): short, and new every time.
      code: `RACE${now.toString(36).toUpperCase()}`,
      type: COUPON_TYPES.PERCENT,
      value: 10,
      usageLimit: 1,
      startsAt: new Date(now - COUPON_LIFETIME_MS).toISOString(),
      expiresAt: new Date(now + COUPON_LIFETIME_MS).toISOString(),
    },
  });
  return coupon;
};

// ---------- The race ----------

// Everything is ready before this, so the only thing left to send is the order.
// map starts all the requests without waiting for any of them; Promise.all then
// waits for all the answers. A 409 is an answer, not a rejection, so Promise.all
// is enough: it rejects only if a request got no answer at all, and then the
// result of the whole race means nothing.
const race = async (customers, variantId, couponCode) => {
  // Printed because a run can take a minute on a remote database, and silence
  // looks like a hang.
  console.log('  Filling the carts...');
  const orders = await Promise.all(
    customers.map((customer) => prepareOrder(customer, variantId, couponCode)),
  );

  console.log(`  Sending ${orders.length} orders at the same moment...`);
  const startedAt = Date.now();
  const answers = await Promise.all(
    customers.map(({ token }, index) =>
      sendRequest('POST', '/orders', { token, body: orders[index] }),
    ),
  );
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`  All answered after ${seconds}s`);

  return answers;
};

// ---------- Judging the result ----------

const isRefusedForStock = ({ status, details }) =>
  status === 409 && details?.[0]?.issue === CART_LINE_ISSUES.INSUFFICIENT_STOCK;

// The API sends no code for a coupon refusal, only its message.
const isRefusedForCouponLimit = ({ status, message }) =>
  status === 409 && message === 'This coupon has reached its usage limit';

// senders: { name } each, in the order of the answers. A refusal has no data.
const printAnswers = (senders, answers) => {
  answers.forEach(({ status, data, message }, index) => {
    const text = data ? data.order.orderNumber : message;
    console.log(`  ${senders[index].name}  ${status}  ${text}`);
  });
};

// checks: { what, expected, actual } each. Returns true when all of them match.
const reportChecks = (checks) => {
  for (const { what, expected, actual } of checks) {
    console.log(
      expected === actual
        ? `  PASS  ${what}: ${actual}`
        : `  FAIL  ${what}: expected ${expected}, got ${actual}`,
    );
  }
  return checks.every(({ expected, actual }) => expected === actual);
};

const countCreated = (answers) =>
  answers.filter(({ status }) => status === 201).length;

// "4 failed" is not enough: a wrong total or an empty cart is a 409 too, and it
// would look like a win for the guard. So the reason is counted, not only the
// status.
const checkLastUnit = async (adminToken, customers) => {
  console.log(`\nScenario A: 1 unit, ${customers.length} customers`);

  // Before the carts: an item without stock cannot be added to a cart.
  await setStock(adminToken, 1);
  const variant = await getVariant(adminToken);

  const answers = await race(customers, variant._id);
  printAnswers(customers, answers);

  const { stock } = await getVariant(adminToken);
  return reportChecks([
    { what: 'orders created', expected: 1, actual: countCreated(answers) },
    {
      what: 'refused because of the stock',
      expected: customers.length - 1,
      actual: answers.filter(isRefusedForStock).length,
    },
    { what: 'stock left', expected: 0, actual: stock },
  ]);
};

const checkLastCouponUse = async (adminToken, customers) => {
  console.log(
    `\nScenario B: a coupon with 1 use, ${PLENTY_OF_STOCK} units, ${customers.length} customers`,
  );

  await setStock(adminToken, PLENTY_OF_STOCK);
  const variant = await getVariant(adminToken);
  const { _id: couponId, code } = await createSingleUseCoupon(adminToken);

  const answers = await race(customers, variant._id, code);
  printAnswers(customers, answers);

  const { stock } = await getVariant(adminToken);
  const { coupon } = await callApi('GET', `/admin/coupons/${couponId}`, {
    token: adminToken,
  });
  return reportChecks([
    { what: 'orders created', expected: 1, actual: countCreated(answers) },
    {
      what: 'refused because of the coupon limit',
      expected: customers.length - 1,
      actual: answers.filter(isRefusedForCouponLimit).length,
    },
    { what: 'coupon uses counted', expected: 1, actual: coupon.usedCount },
    // The refused orders had already taken a unit inside their transaction, or
    // never got that far. Either way it must be back.
    { what: 'stock left', expected: PLENTY_OF_STOCK - 1, actual: stock },
  ]);
};

// Makes one order that is ready to be shipped, and returns its id. It sets the
// stock itself, so it works even when the scenario before it failed.
const preparePackedOrder = async (adminToken, customer) => {
  await setStock(adminToken, PLENTY_OF_STOCK);
  const variant = await getVariant(adminToken);

  const { order } = await callApi('POST', '/orders', {
    token: customer.token,
    body: await prepareOrder(customer, variant._id),
  });

  await callApi('POST', `/admin/orders/${order._id}/accept`, {
    token: adminToken,
  });
  await callApi('POST', `/admin/orders/${order._id}/pack`, {
    token: adminToken,
  });
  return order._id;
};

// One admin account sends all the clicks: the guard looks at the order, not at
// who asks. A 409 has only one meaning on this endpoint (the order is not in
// "packing"), so the status is enough here.
const checkDoubleShip = async (adminToken, customer) => {
  console.log(
    `\nScenario C: 1 packed order, ${SHIP_CLICK_COUNT} "ship" clicks`,
  );

  const orderId = await preparePackedOrder(adminToken, customer);

  // A different carrier in each click, to see whose data was saved.
  const clicks = Array.from({ length: SHIP_CLICK_COUNT }, (_, index) => ({
    name: `click${index + 1}`,
    carrier: `Carrier ${index + 1}`,
  }));

  console.log(`  Sending ${clicks.length} clicks at the same moment...`);
  const answers = await Promise.all(
    clicks.map(({ carrier }) =>
      sendRequest('POST', `/admin/orders/${orderId}/ship`, {
        token: adminToken,
        body: { carrier },
      }),
    ),
  );
  printAnswers(clicks, answers);

  const { order } = await callApi('GET', `/admin/orders/${orderId}`, {
    token: adminToken,
  });
  const { auditLogs } = await callApi(
    'GET',
    `/admin/audit-logs?entityId=${orderId}`,
    { token: adminToken },
  );

  const winner = clicks[answers.findIndex(({ status }) => status === 200)];
  return reportChecks([
    {
      what: 'clicks accepted',
      expected: 1,
      actual: answers.filter(({ status }) => status === 200).length,
    },
    {
      what: 'clicks refused',
      expected: clicks.length - 1,
      actual: answers.filter(({ status }) => status === 409).length,
    },
    {
      what: '"shipped" entries in the history',
      expected: 1,
      actual: order.statusHistory.filter(
        ({ status }) => status === ORDER_STATUSES.SHIPPED,
      ).length,
    },
    {
      what: '"shipped" entries in the audit log',
      expected: 1,
      actual: auditLogs.filter(
        ({ after }) => after?.status === ORDER_STATUSES.SHIPPED,
      ).length,
    },
    {
      what: 'carrier saved',
      expected: winner?.carrier,
      actual: order.shipment?.carrier,
    },
  ]);
};

const checkRaces = async () => {
  Object.assign(settings, readSettings());

  const adminToken = await logInAdmin();
  const names = Array.from(
    { length: CUSTOMER_COUNT },
    (_, index) => `race${index + 1}`,
  );
  const customers = await Promise.all(names.map(prepareCustomer));
  console.log(`${customers.length} customers are ready.`);

  const { sku, stock } = await getVariant(adminToken);
  console.log(
    `Selling ${sku}. Its stock is ${stock} now; this check changes it.`,
  );

  // One after the other: the scenarios use the same variant and carts.
  const isStockSafe = await checkLastUnit(adminToken, customers);
  const isCouponSafe = await checkLastCouponUse(adminToken, customers);
  const isShippingSafe = await checkDoubleShip(adminToken, customers[0]);

  return isStockSafe && isCouponSafe && isShippingSafe;
};

// exitCode instead of process.exit(), so the output is flushed first (Node.js
// docs, "process.exitCode").
try {
  const isSafe = await checkRaces();
  console.log(isSafe ? '\nAll scenarios passed.' : '\nThe race check FAILED.');
  if (!isSafe) process.exitCode = 1;
} catch (err) {
  console.error(`\nThe race check could not finish. ${err.message}`);
  process.exitCode = 1;
}

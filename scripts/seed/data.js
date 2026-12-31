// What the demo store holds. Plain data: how it is saved is in the other files of
// this folder, and every value goes through the same Zod schemas as a request.
//
// Times are written as "days before the seed ran" (daysAgo) and, inside an order,
// as "hours after it was placed" (afterHours).
import { ROLES } from '../../src/common/constants/roles.js';
import { COUPON_TYPES } from '../../src/modules/coupons/coupon.constants.js';

// Prices are easier to read in pounds; the app stores integer piasters.
const egp = (pounds) => pounds * 100;

// The staff accounts come first, then the shelves are filled the next day.
export const STORE_OPENED_DAYS_AGO = 90;
export const SHELVES_FILLED_DAYS_AGO = 89;

// ---------- Accounts ----------

// The emails are fixed, because the seed finds its own accounts by them. The
// password is not here: it is SEED_DEMO_PASSWORD, one for all of them.
// delivered+anything@resend.dev is Resend's own test inbox (Resend docs, "Send
// Test Emails"). The seed sends nothing, but the server will, as soon as somebody
// ships a demo order: these emails arrive nowhere and hurt nobody. An
// @example.com address would be refused, and an invented one may be real.
export const STAFF = [
  {
    name: 'Karim Catalog',
    email: 'delivered+catalog@resend.dev',
    phone: '01000000001',
    role: ROLES.CATALOG_MANAGER,
  },
  {
    name: 'Hoda Orders',
    email: 'delivered+operator@resend.dev',
    phone: '01000000002',
    role: ROLES.ORDER_OPERATOR,
  },
];

export const CUSTOMERS = [
  {
    key: 'mona',
    name: 'Mona Adel',
    email: 'delivered+mona@resend.dev',
    phone: '01000000011',
    joinedDaysAgo: 80,
    addresses: [
      {
        label: 'Home',
        governorate: 'cairo',
        city: 'Nasr City',
        street: 'Abbas El Akkad Street',
        building: '14',
        apartment: 'Floor 3, apartment 7',
      },
      {
        label: 'Family',
        governorate: 'alexandria',
        city: 'Sidi Gaber',
        street: 'Port Said Street',
        building: '52',
        notes: 'Call before you come',
      },
    ],
  },
  {
    key: 'omar',
    name: 'Omar Hassan',
    email: 'delivered+omar@resend.dev',
    phone: '01100000012',
    joinedDaysAgo: 70,
    addresses: [
      {
        label: 'Work',
        governorate: 'giza',
        city: 'Dokki',
        street: 'Tahrir Street',
        building: '30',
      },
    ],
  },
  {
    key: 'salma',
    name: 'Salma Fathy',
    email: 'delivered+salma@resend.dev',
    phone: '01200000013',
    joinedDaysAgo: 66,
    addresses: [
      {
        label: 'Home',
        governorate: 'alexandria',
        city: 'Smouha',
        street: 'Victor Emanuel Street',
        building: '8',
      },
    ],
  },
  {
    key: 'youssef',
    name: 'Youssef Nabil',
    email: 'delivered+youssef@resend.dev',
    phone: '01500000014',
    joinedDaysAgo: 78,
    addresses: [
      {
        label: 'Home',
        governorate: 'asyut',
        city: 'Asyut',
        street: 'El Gomhoreya Street',
        building: '21',
      },
    ],
  },
  {
    // Lives where no zone delivers, so checkout refuses this address. No orders.
    key: 'nour',
    name: 'Nour Samir',
    email: 'delivered+nour@resend.dev',
    phone: '01000000015',
    joinedDaysAgo: 9,
    addresses: [
      {
        label: 'Home',
        governorate: 'aswan',
        city: 'Aswan',
        street: 'Corniche El Nile',
        building: '3',
      },
    ],
  },
];

// ---------- Catalog ----------

// The photos are DummyJSON's, a public catalog made for demos (the web frontend
// uses the same ones).
const photos = (folder, count) =>
  Array.from(
    { length: count },
    (_, index) =>
      `https://cdn.dummyjson.com/product-images/${folder}/${index + 1}.webp`,
  );

export const CATEGORIES = [
  { name: "Men's shirts", description: 'Cotton and linen, from S to L.' },
  { name: 'Dresses', description: 'For the day and for the evening.' },
  { name: 'Sneakers', description: 'For the street and for the hills.' },
  { name: 'Bags', description: 'From a card holder to a backpack.' },
];

// One variant for each size of one color. stock is { size: units }: the units of
// the first day (initial_stock). The orders below take some of them.
const inSizes = (code, color, price, stock) =>
  Object.entries(stock).map(([size, units]) => ({
    sku: `${code}-${size}`,
    size,
    color,
    price,
    stock: units,
  }));

// isHidden and hiddenSkus: a product and variants that shoppers do not see.
export const PRODUCTS = [
  {
    category: 'Sneakers',
    title: 'Everyday canvas sneakers',
    description: 'Light canvas on a flat rubber sole. They run true to size.',
    images: photos('mens-shoes/puma-future-rider-trainers', 4),
    attributes: [
      { name: 'Upper', value: 'Canvas' },
      { name: 'Sole', value: 'Rubber' },
    ],
    variants: [
      ...inSizes('DEMO-CNV-WHT', 'white', egp(1150), { 41: 12, 42: 6 }),
      ...inSizes('DEMO-CNV-BLK', 'black', egp(1190), { 42: 15, 46: 3 }),
    ],
    hiddenSkus: ['DEMO-CNV-BLK-46'],
  },
  {
    category: 'Sneakers',
    title: 'Trail running shoes',
    description: 'A deep sole that holds on sand and wet rock.',
    images: photos('mens-shoes/sports-sneakers-off-white-red', 4),
    attributes: [
      { name: 'Upper', value: 'Mesh' },
      { name: 'Weight', value: '290 g' },
    ],
    // The orders buy all the units of size 42: sold out.
    variants: inSizes('DEMO-TRL-GRY', 'grey', egp(2650), {
      42: 3,
      43: 9,
      44: 2,
    }),
  },
  {
    category: "Men's shirts",
    title: 'Oxford cotton shirt',
    description: 'Thick cotton that keeps its shape. Good for the office.',
    images: photos('mens-shirts/man-plaid-shirt', 4),
    attributes: [{ name: 'Material', value: 'Cotton' }],
    variants: [
      ...inSizes('DEMO-OXF-WHT', 'white', egp(620), { M: 20, L: 14 }),
      ...inSizes('DEMO-OXF-BLU', 'blue', egp(650), { M: 4 }),
    ],
  },
  {
    category: "Men's shirts",
    title: 'Linen summer shirt',
    description: 'Loose, cool, and meant to be wrinkled.',
    images: photos('mens-shirts/man-short-sleeve-shirt', 4),
    attributes: [{ name: 'Material', value: 'Linen' }],
    variants: inSizes('DEMO-LIN-BGE', 'beige', egp(780), { S: 10, M: 11 }),
  },
  {
    category: 'Dresses',
    title: 'Pleated midi dress',
    description: 'Soft pleats below the knee, with two pockets.',
    images: photos('womens-dresses/dress-pea', 4),
    attributes: [
      { name: 'Length', value: 'Midi' },
      { name: 'Pockets', value: 'Two' },
    ],
    variants: inSizes('DEMO-PLT-GRN', 'green', egp(1480), { S: 8, M: 9, L: 7 }),
  },
  {
    // Every unit is sold, so the whole product shows as sold out.
    category: 'Bags',
    title: 'Leather card holder',
    description: 'Four cards and a folded note. Made by hand.',
    images: photos("womens-bags/heshe-women's-leather-bag", 3),
    variants: [
      { sku: 'DEMO-CRD-TAN', color: 'tan', price: egp(390), stock: 2 },
    ],
  },
  {
    // In no order: it is the product for npm run check:race.
    category: 'Bags',
    title: 'Canvas tote bag',
    description: 'Carries the groceries and a laptop.',
    images: photos('womens-bags/women-handbag-black', 3),
    variants: [{ sku: 'DEMO-TOTE', price: egp(350), stock: 25 }],
  },
  {
    category: 'Bags',
    title: 'Weekend leather backpack',
    description: 'Waiting for next season.',
    images: photos('womens-bags/white-faux-leather-backpack', 3),
    isHidden: true,
    variants: [
      { sku: 'DEMO-BPK-BRN', color: 'brown', price: egp(2900), stock: 5 },
    ],
  },
];

export const RACE_PRODUCT_SKU = 'DEMO-TOTE';

// ---------- Delivery and coupons ----------

// The governorates that are in no zone have no delivery: Aswan, Luxor, Sinai, ...
export const SHIPPING_ZONES = [
  {
    name: 'Greater Cairo',
    governorates: ['cairo', 'giza', 'qalyubia'],
    fee: egp(50),
  },
  {
    name: 'Alexandria and the Delta',
    governorates: ['alexandria', 'beheira', 'gharbia', 'dakahlia', 'sharqia'],
    fee: egp(75),
  },
  {
    name: 'Upper Egypt',
    governorates: ['faiyum', 'beni_suef', 'minya', 'asyut'],
    fee: egp(95),
  },
];

// startsDaysAgo is also the day the admin made the coupon. A negative
// expiresDaysAgo is in the future.
export const COUPONS = [
  {
    // Works now.
    code: 'DEMO10',
    type: COUPON_TYPES.PERCENT,
    value: 10,
    maxDiscount: egp(150),
    minSubtotal: egp(500),
    startsDaysAgo: 80,
    expiresDaysAgo: -365,
  },
  {
    // Works now.
    code: 'DEMO75',
    type: COUPON_TYPES.FIXED,
    value: egp(75),
    minSubtotal: egp(1000),
    startsDaysAgo: 30,
    expiresDaysAgo: -365,
  },
  {
    // Expired.
    code: 'DEMOSPRING',
    type: COUPON_TYPES.PERCENT,
    value: 20,
    startsDaysAgo: 85,
    expiresDaysAgo: 50,
  },
  {
    // Used up: two orders below keep it. A third one gave its use back.
    code: 'DEMOFIRST2',
    type: COUPON_TYPES.FIXED,
    value: egp(50),
    usageLimit: 2,
    startsDaysAgo: 85,
    expiresDaysAgo: -180,
  },
];

// ---------- Orders ----------

// The usual journey, up to a step. deliveredAfter: hours after the order.
const accepted = [{ step: 'accept', afterHours: 3 }];
const packed = [...accepted, { step: 'pack', afterHours: 20 }];
const shipped = [
  ...packed,
  {
    step: 'ship',
    afterHours: 26,
    carrier: 'Bosta',
    trackingNote: 'The courier calls before arriving',
  },
];
const delivered = (deliveredAfter) => [
  ...shipped,
  { step: 'deliver', afterHours: deliveredAfter },
];
const paid = (deliveredAfter) => [
  ...delivered(deliveredAfter),
  { step: 'markPaid', afterHours: deliveredAfter + 1 },
];

// Two orders of one customer never have the same placedDaysAgo: customer and time
// are how the seed finds an order it already made.
// Every return is requested less than 24 hours after the delivery, so the seed
// works with the shortest RETURN_WINDOW_DAYS too.
export const ORDERS = [
  {
    customer: 'youssef',
    placedDaysAgo: 75,
    items: [{ sku: 'DEMO-CRD-TAN', quantity: 1 }],
    couponCode: 'DEMOFIRST2',
    steps: paid(96),
  },
  {
    // Its return window has closed, unless RETURN_WINDOW_DAYS is 57 or more.
    customer: 'salma',
    placedDaysAgo: 60,
    items: [{ sku: 'DEMO-PLT-GRN-M', quantity: 2 }],
    couponCode: 'DEMOSPRING',
    steps: paid(72),
  },
  {
    customer: 'omar',
    placedDaysAgo: 52,
    items: [{ sku: 'DEMO-LIN-BGE-M', quantity: 1 }],
    couponCode: 'DEMOFIRST2',
    steps: [
      {
        step: 'cancelAsCustomer',
        afterHours: 2,
        reason: 'I chose a wrong size',
      },
    ],
  },
  {
    // Return: finished, the money went back.
    customer: 'mona',
    placedDaysAgo: 45,
    items: [
      { sku: 'DEMO-CNV-WHT-42', quantity: 2 },
      { sku: 'DEMO-OXF-WHT-M', quantity: 1 },
    ],
    steps: [
      ...paid(48),
      {
        step: 'requestReturn',
        afterHours: 60,
        items: [{ sku: 'DEMO-CNV-WHT-42', quantity: 1 }],
        reason: 'One pair is too small',
      },
      { step: 'approveReturn', afterHours: 80 },
      { step: 'receiveReturn', afterHours: 130 },
      { step: 'confirmRefund', afterHours: 150 },
    ],
  },
  {
    customer: 'omar',
    placedDaysAgo: 33,
    items: [{ sku: 'DEMO-TRL-GRY-42', quantity: 1 }],
    couponCode: 'DEMOFIRST2',
    steps: paid(50),
  },
  {
    customer: 'mona',
    placedDaysAgo: 28,
    items: [{ sku: 'DEMO-OXF-BLU-M', quantity: 1 }],
    steps: [
      ...packed,
      {
        step: 'cancelAsStaff',
        afterHours: 22,
        reason: 'We found a stain on the last shirt of this size',
      },
    ],
  },
  {
    // Return: refused.
    customer: 'salma',
    placedDaysAgo: 24,
    items: [{ sku: 'DEMO-PLT-GRN-S', quantity: 1 }],
    steps: [
      ...paid(70),
      {
        step: 'requestReturn',
        afterHours: 85,
        items: [{ sku: 'DEMO-PLT-GRN-S', quantity: 1 }],
        reason: 'I changed my mind',
      },
      {
        step: 'rejectReturn',
        afterHours: 100,
        rejectionReason: 'The tag is cut and the dress was worn',
      },
    ],
  },
  {
    // Return: the items are back, the store still owes the money.
    customer: 'youssef',
    placedDaysAgo: 20,
    items: [
      { sku: 'DEMO-CRD-TAN', quantity: 1 },
      { sku: 'DEMO-OXF-WHT-L', quantity: 2 },
    ],
    steps: [
      ...paid(96),
      {
        step: 'requestReturn',
        afterHours: 110,
        items: [{ sku: 'DEMO-OXF-WHT-L', quantity: 1 }],
        reason: 'The second shirt has a loose button',
      },
      { step: 'approveReturn', afterHours: 130 },
      { step: 'receiveReturn', afterHours: 220 },
    ],
  },
  {
    customer: 'omar',
    placedDaysAgo: 15,
    items: [{ sku: 'DEMO-TRL-GRY-42', quantity: 2 }],
    couponCode: 'DEMO10',
    steps: paid(47),
  },
  {
    // Return: approved, the items are not back yet.
    customer: 'youssef',
    placedDaysAgo: 10,
    items: [{ sku: 'DEMO-TRL-GRY-43', quantity: 1 }],
    steps: [
      ...paid(100),
      {
        step: 'requestReturn',
        afterHours: 115,
        items: [{ sku: 'DEMO-TRL-GRY-43', quantity: 1 }],
        reason: 'I need size 44',
      },
      { step: 'approveReturn', afterHours: 140 },
    ],
  },
  {
    // Return: just asked, waiting for the store.
    customer: 'salma',
    placedDaysAgo: 5,
    items: [
      { sku: 'DEMO-PLT-GRN-L', quantity: 1 },
      { sku: 'DEMO-CNV-WHT-41', quantity: 1 },
    ],
    steps: [
      ...paid(100),
      {
        step: 'requestReturn',
        afterHours: 112,
        items: [{ sku: 'DEMO-CNV-WHT-41', quantity: 1 }],
        reason: 'The color is not like the photo',
      },
    ],
  },
  {
    // Delivered 18 hours before the seed ran: Mona can still return it.
    customer: 'mona',
    placedDaysAgo: 4,
    items: [{ sku: 'DEMO-CNV-WHT-42', quantity: 1 }],
    couponCode: 'DEMO10',
    steps: paid(78),
  },
  {
    // Delivered, but nobody confirmed the cash yet.
    customer: 'omar',
    placedDaysAgo: 4,
    items: [{ sku: 'DEMO-CNV-BLK-42', quantity: 1 }],
    steps: delivered(84),
  },
  {
    customer: 'youssef',
    placedDaysAgo: 3,
    items: [{ sku: 'DEMO-LIN-BGE-S', quantity: 2 }],
    steps: shipped,
  },
  {
    customer: 'salma',
    placedDaysAgo: 2,
    items: [{ sku: 'DEMO-PLT-GRN-M', quantity: 1 }],
    steps: packed,
  },
  {
    // To the other address of Mona.
    customer: 'mona',
    address: 'Family',
    placedDaysAgo: 1,
    items: [{ sku: 'DEMO-OXF-WHT-M', quantity: 3 }],
    steps: accepted,
  },
  {
    customer: 'omar',
    placedDaysAgo: 0.5,
    items: [{ sku: 'DEMO-TRL-GRY-43', quantity: 1 }],
    couponCode: 'DEMO75',
    steps: [],
  },
  {
    customer: 'youssef',
    placedDaysAgo: 0.25,
    items: [{ sku: 'DEMO-LIN-BGE-M', quantity: 1 }],
    steps: [],
  },
];

// A cart that somebody left without ordering, so the cart page is not empty.
export const LEFT_CART = {
  customer: 'mona',
  daysAgo: 0.125,
  item: { sku: 'DEMO-PLT-GRN-M', quantity: 1 },
};

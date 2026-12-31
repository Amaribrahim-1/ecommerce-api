// Example responses. The data is invented; the fields are the ones the
// controllers and services return. Money is in piasters (EGP x 100), dates are
// ISO 8601 in UTC. A field with no value is left out of the response.

const CREATED = '2026-10-01T09:30:00.000Z';
const UPDATED = '2026-10-02T11:00:00.000Z';

export const ids = Object.freeze({
  user: '6ac18cff1e8007eb3720c101',
  staff: '6ac18cff1e8007eb3720c102',
  address: '6ac18cff1e8007eb3720c201',
  category: '6ac18cff1e8007eb3720c301',
  product: '6ac18cff1e8007eb3720c401',
  variant: '6ac18cff1e8007eb3720c501',
  zone: '6ac18cff1e8007eb3720c601',
  coupon: '6ac18cff1e8007eb3720c701',
  order: '6ac18cff1e8007eb3720c801',
  returnRequest: '6ac18cff1e8007eb3720c901',
  auditLog: '6ac18cff1e8007eb3720ca01',
});

export const meta = { page: 1, limit: 20, total: 1, totalPages: 1 };

export const user = {
  _id: ids.user,
  name: 'Sara Ali',
  email: 'sara@example.com',
  phone: '01012345678',
  role: 'customer',
  isActive: true,
  createdAt: CREATED,
  updatedAt: UPDATED,
};

export const staffUser = {
  ...user,
  _id: ids.staff,
  name: 'Omar Hassan',
  email: 'omar@example.com',
  role: 'order_operator',
};

export const token = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...';

export const address = {
  _id: ids.address,
  label: 'Home',
  recipientName: 'Sara Ali',
  phone: '01012345678',
  governorate: 'cairo',
  city: 'Nasr City',
  street: '12 Abbas El Akkad',
  building: '4',
  apartment: '9',
  notes: 'Call on arrival',
  isDefault: true,
};

export const category = {
  _id: ids.category,
  name: 'Bags',
  slug: 'bags',
  description: 'From a card holder to a backpack.',
};

export const staffCategory = {
  ...category,
  isActive: true,
  createdAt: CREATED,
  updatedAt: UPDATED,
};

const image = 'https://cdn.example.com/products/canvas-tote-bag.webp';

export const productCard = {
  _id: ids.product,
  title: 'Canvas tote bag',
  slug: 'canvas-tote-bag',
  image,
  minPrice: 35000,
  maxPrice: 35000,
  inStock: true,
};

export const publicProduct = {
  _id: ids.product,
  title: 'Canvas tote bag',
  slug: 'canvas-tote-bag',
  description: 'Carries the groceries and a laptop.',
  images: [image],
  attributes: [{ name: 'material', value: 'canvas' }],
  category: { name: 'Bags', slug: 'bags' },
  variants: [
    {
      _id: ids.variant,
      size: 'large',
      color: 'black',
      price: 35000,
      inStock: true,
    },
  ],
};

export const variant = {
  _id: ids.variant,
  productId: ids.product,
  sku: 'TOTE-L-BLK',
  size: 'large',
  color: 'black',
  price: 35000,
  stock: 12,
  initialStockSet: true,
  isActive: true,
  createdAt: CREATED,
  updatedAt: UPDATED,
};

export const product = {
  _id: ids.product,
  title: 'Canvas tote bag',
  slug: 'canvas-tote-bag',
  description: 'Carries the groceries and a laptop.',
  categoryId: ids.category,
  images: [image],
  attributes: [{ name: 'material', value: 'canvas' }],
  isActive: true,
  createdAt: CREATED,
  updatedAt: UPDATED,
};

export const staffProduct = (() => {
  const { categoryId, ...fields } = product;
  return {
    ...fields,
    category: {
      _id: categoryId,
      name: 'Bags',
      slug: 'bags',
      isActive: true,
    },
    variants: [variant],
  };
})();

const cartItem = {
  variantId: ids.variant,
  productId: ids.product,
  title: 'Canvas tote bag',
  slug: 'canvas-tote-bag',
  image,
  sku: 'TOTE-L-BLK',
  size: 'large',
  color: 'black',
  unitPrice: 35000,
  quantity: 2,
  lineTotal: 70000,
  issue: null,
  availableQuantity: null,
};

export const cart = { items: [cartItem], subtotal: 70000 };

const orderCoupon = {
  couponId: ids.coupon,
  code: 'SAVE10',
  type: 'percent',
  value: 10,
};

export const quote = {
  items: [cartItem],
  subtotal: 70000,
  coupon: orderCoupon,
  discount: 7000,
  shippingFee: 5000,
  total: 68000,
  currency: 'EGP',
};

export const shippingZone = {
  _id: ids.zone,
  name: 'Greater Cairo',
  governorates: ['cairo', 'giza', 'qalyubia'],
  fee: 5000,
  isActive: true,
  createdAt: CREATED,
  updatedAt: UPDATED,
};

export const coupon = {
  _id: ids.coupon,
  code: 'SAVE10',
  type: 'percent',
  value: 10,
  maxDiscount: 20000,
  minSubtotal: 50000,
  usageLimit: 100,
  usedCount: 3,
  startsAt: '2026-10-01T00:00:00.000Z',
  expiresAt: '2027-12-31T23:59:59.000Z',
  isActive: true,
  createdAt: CREATED,
  updatedAt: UPDATED,
};

const orderNumber = 'ORD-20261001-9F3A61C2';

const orderSummary = {
  _id: ids.order,
  orderNumber,
  createdAt: CREATED,
  status: 'pending',
  statusLabel: 'Awaiting confirmation',
  firstItemTitle: 'Canvas tote bag',
  itemCount: 1,
  total: 68000,
};

export const myOrderSummary = orderSummary;

export const staffOrderSummary = {
  ...orderSummary,
  paymentStatus: 'pending',
  paymentStatusLabel: 'Payment due on delivery',
  customer: { _id: ids.user, name: 'Sara Ali' },
  governorate: 'cairo',
};

// An order keeps a copy of the address, without the id, label and default flag.
const shippingAddress = Object.fromEntries(
  Object.entries(address).filter(
    ([name]) => !['_id', 'label', 'isDefault'].includes(name),
  ),
);

export const order = {
  _id: ids.order,
  orderNumber,
  createdAt: CREATED,
  status: 'pending',
  statusLabel: 'Awaiting confirmation',
  statusHistory: [
    {
      status: 'pending',
      statusLabel: 'Awaiting confirmation',
      at: CREATED,
      byRole: 'customer',
    },
  ],
  paymentMethod: 'cod',
  paymentStatus: 'pending',
  paymentStatusLabel: 'Payment due on delivery',
  items: [
    {
      productId: ids.product,
      variantId: ids.variant,
      sku: 'TOTE-L-BLK',
      title: 'Canvas tote bag',
      size: 'large',
      color: 'black',
      unitPrice: 35000,
      quantity: 2,
      lineTotal: 70000,
    },
  ],
  shippingAddress,
  coupon: orderCoupon,
  subtotal: 70000,
  discount: 7000,
  shippingFee: 5000,
  total: 68000,
  currency: 'EGP',
};

export const staffOrder = {
  ...order,
  statusHistory: [{ ...order.statusHistory[0], by: ids.user }],
  customer: {
    _id: ids.user,
    name: 'Sara Ali',
    email: 'sara@example.com',
    phone: '01012345678',
  },
  allowedActions: ['accepted', 'cancelled'],
};

export const returnRequest = {
  _id: ids.returnRequest,
  orderId: ids.order,
  orderNumber,
  items: [
    {
      variantId: ids.variant,
      sku: 'TOTE-L-BLK',
      title: 'Canvas tote bag',
      size: 'large',
      color: 'black',
      quantity: 1,
    },
  ],
  reason: 'The colour is not what I expected',
  status: 'requested',
  statusLabel: 'Waiting for an answer',
  refundStatus: 'not_required',
  refundStatusLabel: 'No refund',
  refundAmount: 31500,
  restocked: false,
  statusHistory: [
    {
      status: 'requested',
      statusLabel: 'Waiting for an answer',
      at: CREATED,
      byRole: 'customer',
    },
  ],
  createdAt: CREATED,
  updatedAt: CREATED,
};

export const staffReturnRequest = {
  ...returnRequest,
  orderPaymentStatus: 'paid',
  customer: staffOrder.customer,
  statusHistory: [{ ...returnRequest.statusHistory[0], by: ids.user }],
};

export const auditLog = {
  _id: ids.auditLog,
  actorId: ids.staff,
  actorRole: 'order_operator',
  action: 'order.status_changed',
  entityType: 'Order',
  entityId: ids.order,
  before: { status: 'pending' },
  after: { status: 'accepted' },
  createdAt: UPDATED,
  actorName: 'Omar Hassan',
  entityName: orderNumber,
};

export const salesReport = {
  from: '2026-10-01T00:00:00.000Z',
  to: '2026-10-31T23:59:59.000Z',
  revenue: 68000,
  refunded: 0,
  paidOrders: 1,
  averageOrderValue: 68000,
  ordersByStatus: {
    pending: 2,
    accepted: 1,
    packing: 0,
    shipped: 0,
    delivered: 1,
    cancelled: 0,
  },
  couponOrders: 1,
  totalDiscount: 7000,
};

export const lowStockRow = {
  variantId: ids.variant,
  productId: ids.product,
  title: 'Canvas tote bag',
  sku: 'TOTE-L-BLK',
  size: 'large',
  color: 'black',
  stock: 2,
};

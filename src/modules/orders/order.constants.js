// The only place where order states are written. The Order schema (enum), the
// Zod schemas and the services read them from here. The allowed moves between
// them are in docs/design/order-state-machine.md.

// The journey of the order. delivered and cancelled are final.
export const ORDER_STATUSES = Object.freeze({
  PENDING: 'pending', // placed, waiting for the store to confirm
  ACCEPTED: 'accepted',
  PACKING: 'packing',
  SHIPPED: 'shipped',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
});

// The money, separate from the journey: a delivered order may still be unpaid.
export const PAYMENT_STATUSES = Object.freeze({
  PENDING: 'pending', // cash not collected yet
  PAID: 'paid',
  VOIDED: 'voided', // cancelled before any money was collected
});

// Cash on Delivery only in the MVP. A payment gateway adds its method here.
export const PAYMENT_METHODS = Object.freeze({
  COD: 'cod',
});

export const ORDER_CURRENCY = 'EGP';

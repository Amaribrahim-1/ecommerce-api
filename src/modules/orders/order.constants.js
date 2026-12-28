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

// A customer may cancel only before the store starts preparing the order.
export const CUSTOMER_CANCELLABLE_STATUSES = Object.freeze([
  ORDER_STATUSES.PENDING,
  ORDER_STATUSES.ACCEPTED,
]);

// Every status an order can still be cancelled from, by anyone: staff may also
// cancel while it is being prepared (P6-T04).
export const CANCELLABLE_STATUSES = Object.freeze([
  ORDER_STATUSES.PENDING,
  ORDER_STATUSES.ACCEPTED,
  ORDER_STATUSES.PACKING,
]);

// Longest reason for a cancellation. A practical limit, the same as
// AUDIT_NOTE_MAX.
export const ORDER_CANCEL_REASON_MAX = 500;

// What people read instead of the code, sent next to it as statusLabel. Display
// text only: the code is what is stored and compared. One map, so the customer
// and the staff read the same words.
export const ORDER_STATUS_LABELS = Object.freeze({
  [ORDER_STATUSES.PENDING]: 'Awaiting confirmation',
  [ORDER_STATUSES.ACCEPTED]: 'Confirmed',
  [ORDER_STATUSES.PACKING]: 'Being prepared',
  [ORDER_STATUSES.SHIPPED]: 'Out for delivery',
  [ORDER_STATUSES.DELIVERED]: 'Delivered',
  [ORDER_STATUSES.CANCELLED]: 'Cancelled',
});

// The money, separate from the journey: a delivered order may still be unpaid.
export const PAYMENT_STATUSES = Object.freeze({
  PENDING: 'pending', // cash not collected yet
  PAID: 'paid',
  VOIDED: 'voided', // cancelled before any money was collected
});

// Same idea as ORDER_STATUS_LABELS, sent as paymentStatusLabel.
export const PAYMENT_STATUS_LABELS = Object.freeze({
  [PAYMENT_STATUSES.PENDING]: 'Payment due on delivery',
  [PAYMENT_STATUSES.PAID]: 'Paid',
  [PAYMENT_STATUSES.VOIDED]: 'Not charged (order cancelled)',
});

// Cash on Delivery only in the MVP. A payment gateway adds its method here.
export const PAYMENT_METHODS = Object.freeze({
  COD: 'cod',
});

export const ORDER_CURRENCY = 'EGP';

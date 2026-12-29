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

// The one step forward from each status. delivered and cancelled are final, so
// they are not here. Cancelling is not here either: it is CANCELLABLE_STATUSES.
// The same moves as the transition table in docs/design/order-state-machine.md.
export const NEXT_ORDER_STATUS = Object.freeze({
  [ORDER_STATUSES.PENDING]: ORDER_STATUSES.ACCEPTED,
  [ORDER_STATUSES.ACCEPTED]: ORDER_STATUSES.PACKING,
  [ORDER_STATUSES.PACKING]: ORDER_STATUSES.SHIPPED,
  [ORDER_STATUSES.SHIPPED]: ORDER_STATUSES.DELIVERED,
});

// Longest reason for a cancellation. A practical limit, the same as
// AUDIT_NOTE_MAX.
export const ORDER_CANCEL_REASON_MAX = 500;

// Shipment texts, both optional. Practical limits, not documented rules. The
// customer sees both of them.
export const ORDER_CARRIER_MAX = 100; // "Bosta"
export const ORDER_TRACKING_NOTE_MAX = 500; // tracking number, courier phone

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

// Length of a whole order number, ORD-20261227-9F3A61C2 (createOrderNumber). The
// limit of the staff search: a longer text can never match, so it is refused
// without asking the database. Change it if the shape of the number changes.
export const ORDER_NUMBER_LENGTH = 21;

// The sort allow-list of the staff queue: each name a client may send in ?sort=
// and the sort it means, as in PRODUCT_SORTS. "-" means newest first.
// _id breaks ties, and it always goes in the same direction as createdAt: an
// index can be read from its start or from its end, but not one key up and the
// other down (MongoDB Manual, "Use Indexes to Sort Query Results").
export const ORDER_QUEUE_SORTS = Object.freeze({
  createdAt: { createdAt: 1, _id: 1 },
  '-createdAt': { createdAt: -1, _id: -1 },
});
// Oldest first: this is a work queue, so who waits longest is served first.
export const DEFAULT_ORDER_QUEUE_SORT = 'createdAt';

// The only place where return states are written. The ReturnRequest schema
// (enum), the Zod schemas and the service read them from here.
//
// Three states that never mix: the order keeps its own status and paymentStatus,
// and nothing in this module changes them. A return request has two of its own:
// where the goods are (status) and where the money is (refundStatus).

// Where the goods are. rejected and received are final.
export const RETURN_STATUSES = Object.freeze({
  REQUESTED: 'requested', // the customer asked, waiting for the store
  APPROVED: 'approved', // the store takes the items back, not here yet
  REJECTED: 'rejected',
  RECEIVED: 'received', // the items are back in the store
});

// A request that staff still have to work on. An order can have only one of
// these at a time (the partial unique index in returnRequest.model.js).
export const OPEN_RETURN_STATUSES = Object.freeze([
  RETURN_STATUSES.REQUESTED,
  RETURN_STATUSES.APPROVED,
]);

// Every move staff can make, as "where it goes: where it must be now". Written
// from the target, because that is what the client sends. requested is not here:
// only the customer starts a request.
export const PREVIOUS_RETURN_STATUS = Object.freeze({
  [RETURN_STATUSES.APPROVED]: RETURN_STATUSES.REQUESTED,
  [RETURN_STATUSES.REJECTED]: RETURN_STATUSES.REQUESTED,
  [RETURN_STATUSES.RECEIVED]: RETURN_STATUSES.APPROVED,
});

// Where the money is. It becomes pending when the items are received, and staff
// confirm by hand that they gave the money back: no provider is involved.
export const REFUND_STATUSES = Object.freeze({
  NOT_REQUIRED: 'not_required',
  PENDING: 'pending',
  REFUNDED_MANUALLY: 'refunded_manually',
});

// What people read instead of the codes, as ORDER_STATUS_LABELS.
export const RETURN_STATUS_LABELS = Object.freeze({
  [RETURN_STATUSES.REQUESTED]: 'Waiting for an answer',
  [RETURN_STATUSES.APPROVED]: 'Approved',
  [RETURN_STATUSES.REJECTED]: 'Refused',
  [RETURN_STATUSES.RECEIVED]: 'Items received',
});

export const REFUND_STATUS_LABELS = Object.freeze({
  [REFUND_STATUSES.NOT_REQUIRED]: 'No refund',
  [REFUND_STATUSES.PENDING]: 'Refund due',
  [REFUND_STATUSES.REFUNDED_MANUALLY]: 'Refunded',
});

// Longest text of the customer's reason and of the staff's reason for refusing.
// Practical limits, the same as ORDER_CANCEL_REASON_MAX.
export const RETURN_REASON_MAX = 500;
export const RETURN_REJECTION_REASON_MAX = 500;

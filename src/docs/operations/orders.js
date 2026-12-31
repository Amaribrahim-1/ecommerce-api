import { ROLES } from '../../common/constants/roles.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import {
  cancelMyOrderSchema,
  cancelOrderSchema,
  listMyOrdersQuerySchema,
  listOrdersQuerySchema,
  placeOrderSchema,
  shipOrderSchema,
} from '../../modules/orders/order.validation.js';
import {
  createReturnRequestSchema,
  listMyReturnRequestsQuerySchema,
  listReturnRequestsQuerySchema,
  updateReturnRequestSchema,
} from '../../modules/returns/returnRequest.validation.js';
import {
  ids,
  meta,
  myOrderSummary,
  order,
  returnRequest,
  staffOrder,
  staffOrderSummary,
  staffReturnRequest,
} from '../examples.js';
import { operation } from '../operation.js';

const CUSTOMER = [ROLES.CUSTOMER];
const ORDER_STAFF = [ROLES.ADMIN, ROLES.ORDER_OPERATOR];

const NOT_FOUND = { 404: 'Order not found' };

const staffStep = (action, summary, { description, ...rest } = {}) =>
  operation('post', `/admin/orders/:id/${action}`, {
    tag: 'Admin: orders',
    summary,
    description,
    roles: ORDER_STAFF,
    params: idParamsSchema,
    data: { order: staffOrder },
    errors: {
      ...NOT_FOUND,
      409: 'This step is not allowed in the current status of the order',
    },
    ...rest,
  });

export const orderOperations = [
  operation('post', '/orders', {
    tag: 'Checkout',
    summary: 'Place an order from my cart (cash on delivery)',
    description:
      'The server prices the cart again. expectedTotal is the total you showed the customer; if it differs, nothing is ordered.',
    roles: CUSTOMER,
    body: placeOrderSchema,
    bodyExample: {
      addressId: ids.address,
      expectedTotal: 68000,
      paymentMethod: 'cod',
    },
    status: 201,
    data: { order },
    errors: {
      404: 'Address or coupon code not found',
      409: 'The total changed, not enough stock, empty cart, no delivery, or the coupon cannot be used',
      429: 'Too many orders from this account (see Retry-After)',
    },
  }),
  operation('get', '/users/me/orders', {
    tag: 'My orders',
    summary: 'List my orders, newest first',
    roles: CUSTOMER,
    query: listMyOrdersQuerySchema,
    data: { orders: [myOrderSummary] },
    meta,
  }),
  operation('get', '/users/me/orders/:id', {
    tag: 'My orders',
    summary: 'Read one of my orders',
    description:
      'returnableUntil appears once the order is delivered. shipment and cancellation appear when they happen.',
    roles: CUSTOMER,
    params: idParamsSchema,
    data: { order },
    errors: NOT_FOUND,
  }),
  operation('post', '/users/me/orders/:id/cancel', {
    tag: 'My orders',
    summary: 'Cancel my order',
    description: 'Allowed while the order is pending or accepted.',
    roles: CUSTOMER,
    params: idParamsSchema,
    body: cancelMyOrderSchema,
    bodyExample: { reason: 'Ordered by mistake' },
    data: { order },
    errors: { ...NOT_FOUND, 409: 'The order can no longer be cancelled' },
  }),
  operation('post', '/users/me/orders/:id/return-requests', {
    tag: 'My returns',
    summary: 'Ask to return items of a delivered order',
    description: ':id is the order. Each item can be listed once.',
    roles: CUSTOMER,
    params: idParamsSchema,
    body: createReturnRequestSchema,
    bodyExample: {
      items: [{ variantId: ids.variant, quantity: 1 }],
      reason: 'The colour is not what I expected',
    },
    status: 201,
    data: { returnRequest },
    errors: {
      400: 'An item is not in the order, or more units than were bought',
      ...NOT_FOUND,
      409: 'Not delivered, the return window closed, a request is already open, or no units are left',
    },
  }),
  operation('get', '/users/me/return-requests', {
    tag: 'My returns',
    summary: 'List my return requests',
    roles: CUSTOMER,
    query: listMyReturnRequestsQuerySchema,
    data: { returnRequests: [returnRequest] },
    meta,
  }),
  operation('get', '/admin/orders', {
    tag: 'Admin: orders',
    summary: 'The order queue, oldest first',
    description:
      'status takes one value or several, separated by commas. Send email or customerId, not both.',
    roles: ORDER_STAFF,
    query: listOrdersQuerySchema,
    data: { orders: [staffOrderSummary] },
    meta,
  }),
  operation('get', '/admin/orders/:id', {
    tag: 'Admin: orders',
    summary: 'Read one order, with the customer and the allowed actions',
    roles: ORDER_STAFF,
    params: idParamsSchema,
    data: { order: staffOrder },
    errors: NOT_FOUND,
  }),
  staffStep('accept', 'Accept a pending order'),
  staffStep('pack', 'Start preparing an accepted order'),
  staffStep('ship', 'Hand a packed order to the carrier', {
    body: shipOrderSchema,
    bodyExample: { carrier: 'Bosta', trackingNote: 'BST-12345' },
  }),
  staffStep('deliver', 'Mark a shipped order as delivered'),
  staffStep('mark-paid', 'Confirm that the cash was collected', {
    description: 'Only after delivery, once.',
    errors: {
      ...NOT_FOUND,
      409: 'Not delivered yet, or the payment is already confirmed',
    },
  }),
  staffStep('cancel', 'Cancel an order before it is shipped', {
    description: 'The stock goes back.',
    body: cancelOrderSchema,
    bodyExample: { reason: 'The customer did not answer' },
  }),
  operation('get', '/admin/return-requests', {
    tag: 'Admin: returns',
    summary: 'List the return requests of every customer',
    roles: ORDER_STAFF,
    query: listReturnRequestsQuerySchema,
    data: { returnRequests: [staffReturnRequest] },
    meta,
  }),
  operation('patch', '/admin/return-requests/:id', {
    tag: 'Admin: returns',
    summary: 'Answer a return request, or confirm its refund',
    description:
      'Send status or refundStatus, one of them. rejectionReason goes with rejected only. restock (default true) goes with received only.',
    roles: ORDER_STAFF,
    params: idParamsSchema,
    body: updateReturnRequestSchema,
    bodyExample: { status: 'approved' },
    data: { returnRequest: staffReturnRequest },
    errors: {
      404: 'Return request not found',
      409: 'This change is not allowed in the current status, or the order is not paid yet',
    },
  }),
];

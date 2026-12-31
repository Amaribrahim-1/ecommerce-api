import { ROLES } from '../../common/constants/roles.js';
import { sendEmail } from '../../common/email/sendEmail.js';
import {
  ORDER_CURRENCY,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
} from './order.constants.js';

// The emails a customer gets about one order. order.service.js says that a step
// happened; what is written, and whether that step has an email, is here.
// Plain text, as sendEmail sends it, so nothing in it can become HTML.
//
// Never put text that the customer wrote in here (their name, their own cancel
// reason). Register does not prove that the email address is theirs, so they
// could make the store send their words, a phishing link for example, to someone
// else. Texts written by staff are fine.

// For reading only. Amounts are piasters everywhere else, so they are divided by
// 100 here, at the last moment, and the result is never used in a calculation.
const moneyFormat = new Intl.NumberFormat('en-EG', {
  style: 'currency',
  currency: ORDER_CURRENCY,
});
const formatMoney = (piasters) => moneyFormat.format(piasters / 100);

// Stored in UTC, read in Cairo. The zone is named here, so the text is the same
// whatever the time zone of the server is. It also knows summer time.
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Africa/Cairo',
});

// "2 x Runner (42, black): EGP 1,000.00". A variant may have no size or color.
const toItemLine = ({ quantity, title, size, color, lineTotal }) => {
  const choice = [size, color].filter(Boolean).join(', ');
  const name = choice ? `${title} (${choice})` : title;

  return `${quantity} x ${name}: ${formatMoney(lineTotal)}`;
};

// One entry for each status that has an email; accepted and packing have none.
// getIntro: the first lines, which are what differs between the emails.
const ORDER_EMAILS = Object.freeze({
  [ORDER_STATUSES.PENDING]: {
    subject: 'We received your order',
    // A coupon and a free delivery can make the total 0.
    getIntro: ({ total }) => [
      'Thank you for your order. We will confirm it soon.',
      ...(total > 0 ? ['You pay in cash when it is delivered.'] : []),
    ],
  },
  [ORDER_STATUSES.SHIPPED]: {
    subject: 'Your order is on its way',
    // Staff may leave both shipment texts empty.
    getIntro: ({ shipment }) => [
      'Your order left our store.',
      ...(shipment.carrier ? [`Carrier: ${shipment.carrier}`] : []),
      ...(shipment.trackingNote ? [`Tracking: ${shipment.trackingNote}`] : []),
    ],
  },
  [ORDER_STATUSES.DELIVERED]: {
    subject: 'Your order was delivered',
    getIntro: () => ['Your order was delivered. Thank you for buying from us.'],
  },
  [ORDER_STATUSES.CANCELLED]: {
    subject: 'Your order was cancelled',
    // The reason only when staff wrote it: see the rule at the top.
    getIntro: ({ cancellation }) => [
      ...(cancellation.cancelledByRole === ROLES.CUSTOMER
        ? ['Your order was cancelled, as you asked.']
        : [
            'The store cancelled your order.',
            `Reason: ${cancellation.reason}`,
          ]),
      'You do not have to pay anything.',
    ],
  },
});

const buildOrderEmailText = (status, order) => {
  // An order enters each status once at most, so this is the one entry.
  const step = order.statusHistory.find((entry) => entry.status === status);

  return [
    'Hello,',
    '',
    ...ORDER_EMAILS[status].getIntro(order),
    '',
    `Order: ${order.orderNumber}`,
    `Status: ${ORDER_STATUS_LABELS[status]}`,
    `Date: ${dateFormat.format(step.at)} (Cairo time)`,
    '',
    'Items:',
    ...order.items.map(toItemLine),
    '',
    `Subtotal: ${formatMoney(order.subtotal)}`,
    ...(order.discount > 0
      ? [`Discount: -${formatMoney(order.discount)}`]
      : []),
    `Delivery: ${formatMoney(order.shippingFee)}`,
    `Total: ${formatMoney(order.total)}`,
  ].join('\n');
};

// What the log says about a failure. The message is needed: Resend uses the same
// name and status for different problems (validation_error, 403, is a test sender
// and also a domain that is not verified). It can hold an email address, which is
// personal data, so anything that looks like one is replaced.
// cause is Resend's error (sendEmail). An error without one comes from this file.
const describeFailure = (error) => {
  const { name, statusCode, message } = error.cause ?? error;

  return `${name} (${statusCode ?? 'no status'}): ${message}`.replace(
    /\S+@\S+/g,
    '<email>',
  );
};

// Tells the customer that their order reached this status.
// Call it only after the transaction: an email cannot be undone, and the
// callback of a transaction may run more than once.
//
// Call it without await. The order is already saved, so the client must not wait
// for the email provider. That is safe only because this function never rejects:
// nobody would catch the error, and an unhandled rejection stops the server
// (server.js). So everything is inside the try, the text included.
//
// Known limit: one try only. An email that fails (the provider is down, or 429
// when many are sent at once), or that is still being sent when the server stops,
// is lost.
//
// status: the step that just happened.
// order: as toCustomerOrder or toStaffOrder shapes it. customer: { email }, or
// null when the account no longer exists.
export const sendOrderEmail = async (status, order, customer) => {
  try {
    const orderEmail = ORDER_EMAILS[status];
    if (!orderEmail) return;
    if (!customer) throw new Error('The customer account no longer exists');

    await sendEmail(
      customer.email,
      `${orderEmail.subject} (${order.orderNumber})`,
      buildOrderEmailText(status, order),
    );
  } catch (error) {
    console.error(
      `Order email not sent: ${order.orderNumber}, ${status}, ${describeFailure(error)}`,
    );
  }
};

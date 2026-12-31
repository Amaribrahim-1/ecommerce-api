// The rule of every from / to pair in a query: a range that ends before it starts
// is a client mistake, not an empty result. Used as
// .refine(isDateRangeInOrder, DATE_RANGE_ORDER_ERROR) on the whole object,
// because one field cannot see the other. An end that was not sent is fine here;
// a schema that needs both makes them required itself.
// In common because the audit log, the order queue and the reports all use it.
export const isDateRangeInOrder = ({ from, to }) => !from || !to || from <= to;

export const DATE_RANGE_ORDER_ERROR = Object.freeze({
  error: 'from must not be after to',
  path: ['from'],
});

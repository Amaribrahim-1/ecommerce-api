// The success shape of the whole API: { status: 'success', data, meta? }.
// "meta" is added only when given (list endpoints, for pagination), so every
// other response keeps exactly the shape it had before P2-T05.
export const sendSuccess = (res, statusCode, data, meta) => {
  const response = { status: 'success', data };
  if (meta) {
    response.meta = meta;
  }
  return res.status(statusCode).json(response);
};

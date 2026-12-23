// A Mongoose validator (not Zod) for integer fields: money in piasters and
// counts. Mongoose Number has only min and max, no "whole number" check
// (Mongoose docs, schematypes.md, "Number validators"), so 99.5 would pass
// without this. In common because every model that stores money needs it.
//   price: { type: Number, validate: wholeNumber('Price') }
export const wholeNumber = (field) => ({
  validator: Number.isInteger,
  message: `${field} must be a whole number`,
});

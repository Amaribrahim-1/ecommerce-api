export class AppError extends Error {
  // `details` is optional: a list of what exactly is wrong. Validation (400)
  // lists fields; checkout (409) lists the cart lines that cannot be bought, or
  // holds the new total when it is not the one the customer saw.
  constructor(message, statusCode, details) {
    super(message);
    if (details) this.details = details;
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

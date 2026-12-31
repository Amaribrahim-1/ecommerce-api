import { ROLES } from '../common/constants/roles.js';

export const PUBLIC = 'public';
export const ANY_ACCOUNT = Object.freeze(Object.values(ROLES));

// One endpoint of the API. path uses the Express form (/orders/:id) and starts
// after /api/v1. errors holds only what the role and the input do not already
// imply: { 404: 'Product not found' }.
export const operation = (method, path, details) => ({
  method,
  path,
  ...details,
});

import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  listMyReturnRequestsController,
  requestReturnController,
} from './returnRequest.controller.js';
import {
  createReturnRequestSchema,
  listMyReturnRequestsQuerySchema,
} from './returnRequest.validation.js';

// A customer's own return requests, mounted at /api/v1/users/me. One of the paths
// starts with /orders, but the work belongs here: orders must not import returns.
// Customers only. The guard is on each route, not on the router: requests for
// /users/me/orders pass through here on their way to myOrderRouter, and a guard on
// the router would check their token twice.
export const myReturnRequestRouter = Router();

// :id is the order. Order of checks: 401 -> 403 -> 400 (a bad id or body) -> 404
// (not found, or not this customer's) -> 409 (not delivered, or too late) -> 400
// (an item that was not bought) -> 409 (an open request, or no units left).
myReturnRequestRouter.post(
  '/orders/:id/return-requests',
  authenticate,
  authorize(ROLES.CUSTOMER),
  validation({ params: idParamsSchema, body: createReturnRequestSchema }),
  requestReturnController,
);

myReturnRequestRouter.get(
  '/return-requests',
  authenticate,
  authorize(ROLES.CUSTOMER),
  validation({ query: listMyReturnRequestsQuerySchema }),
  listMyReturnRequestsController,
);

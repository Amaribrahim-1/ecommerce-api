import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  listReturnRequestsController,
  updateReturnRequestController,
} from './returnRequest.controller.js';
import {
  listReturnRequestsQuerySchema,
  updateReturnRequestSchema,
} from './returnRequest.validation.js';

// The return requests of every customer, mounted at /api/v1/admin/return-requests.
// The same people as the orders queue, and the guard is set once for the whole
// router for the same reason: the role is the only thing that protects this data.
export const returnRequestAdminRouter = Router();

returnRequestAdminRouter.use(
  authenticate,
  authorize(ROLES.ADMIN, ROLES.ORDER_OPERATOR),
);

returnRequestAdminRouter.get(
  '/',
  validation({ query: listReturnRequestsQuerySchema }),
  listReturnRequestsController,
);

// Order of checks: 401 -> 403 -> 400 (a bad id or body) -> 404 (not found) -> 409
// (this change is not possible now).
returnRequestAdminRouter.patch(
  '/:id',
  validation({ params: idParamsSchema, body: updateReturnRequestSchema }),
  updateReturnRequestController,
);

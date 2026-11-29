import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  changeUserRoleController,
  changeUserStatusController,
  createStaffUserController,
  listUsersController,
} from './user.controller.js';
import {
  changeUserRoleSchema,
  changeUserStatusSchema,
  createStaffUserSchema,
  listUsersQuerySchema,
} from './user.validation.js';

// Staff management, mounted at /api/v1/admin/users. A second routes file of
// the users module, not an "admin" module: "admin" is who may call these
// endpoints (authorize), not a business area. The controller, service and
// validation files are shared with the rest of the users module.
export const userAdminRouter = Router();

// Every route below is admin only, so the guard is set once for the whole
// router (it must come before the routes: Express runs middleware in order).
// A new route cannot be added unprotected by mistake, and an unknown path
// under /admin/users answers 401/403 before 404, so its routes stay hidden.
userAdminRouter.use(authenticate, authorize(ROLES.ADMIN));

userAdminRouter
  .route('/')
  .post(validation({ body: createStaffUserSchema }), createStaffUserController)
  .get(validation({ query: listUsersQuerySchema }), listUsersController);

userAdminRouter
  .route('/:id/role')
  .patch(
    validation({ body: changeUserRoleSchema, params: idParamsSchema }),
    changeUserRoleController,
  );

userAdminRouter
  .route('/:id/status')
  .patch(
    validation({ body: changeUserStatusSchema, params: idParamsSchema }),
    changeUserStatusController,
  );

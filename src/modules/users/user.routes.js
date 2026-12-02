import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  addMyAddressController,
  listMyAddressesController,
  updateMyAddressController,
  deleteMyAddressController,
} from './address.controller.js';
import {
  addressIdParamsSchema,
  createAddressSchema,
  updateAddressSchema,
} from './address.validation.js';
import { getMe, updateMyProfileController } from './user.controller.js';
import { updateMyProfileSchema } from './user.validation.js';

export const userRouter = Router();

// "me" instead of an id in the path: the user always comes from the verified
// token, so one user can never ask for another user's profile here.
userRouter
  .route('/me')
  .get(authenticate, getMe)
  .patch(
    authenticate,
    validation({ body: updateMyProfileSchema }),
    updateMyProfileController,
  );

userRouter
  .route('/me/addresses')
  .get(authenticate, authorize(ROLES.CUSTOMER), listMyAddressesController)
  .post(
    authenticate,
    authorize(ROLES.CUSTOMER),
    validation({ body: createAddressSchema }),
    addMyAddressController,
  );

// The address id comes from the client, so ownership is checked in the
// service (the address is looked up inside this user's own addresses only).
// Order of checks: 401 (authenticate) -> 403 (authorize) -> 400 (validation)
// -> 404 (service).
userRouter
  .route('/me/addresses/:addressId')
  .patch(
    authenticate,
    authorize(ROLES.CUSTOMER),
    validation({ params: addressIdParamsSchema, body: updateAddressSchema }),
    updateMyAddressController,
  )
  .delete(
    authenticate,
    authorize(ROLES.CUSTOMER),
    validation({ params: addressIdParamsSchema }),
    deleteMyAddressController,
  );

import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  createCouponController,
  getCouponController,
  listCouponsController,
  updateCouponController,
} from './coupon.controller.js';
import {
  createCouponSchema,
  listCouponsQuerySchema,
  updateCouponSchema,
} from './coupon.validation.js';

// Coupon management, mounted at /api/v1/admin/coupons. Admin only: a coupon is
// money. The guard is set once for the whole router, so a new route cannot be
// added unprotected by mistake.
export const couponAdminRouter = Router();

couponAdminRouter.use(authenticate, authorize(ROLES.ADMIN));

couponAdminRouter
  .route('/')
  .get(validation({ query: listCouponsQuerySchema }), listCouponsController)
  .post(validation({ body: createCouponSchema }), createCouponController);

couponAdminRouter
  .route('/:id')
  .get(validation({ params: idParamsSchema }), getCouponController)
  .patch(
    validation({ params: idParamsSchema, body: updateCouponSchema }),
    updateCouponController,
  );

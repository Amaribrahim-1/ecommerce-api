import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  createShippingZoneController,
  deleteShippingZoneController,
  getShippingZoneController,
  listShippingZonesController,
  updateShippingZoneController,
} from './shippingZone.controller.js';
import {
  createShippingZoneSchema,
  listShippingZonesQuerySchema,
  updateShippingZoneSchema,
} from './shippingZone.validation.js';

// Shipping zone management, mounted at /api/v1/admin/shipping-zones. Admin
// only: delivery fees are money settings, not catalog work. The guard is set
// once for the whole router, so a new route cannot be added unprotected by
// mistake.
export const shippingZoneAdminRouter = Router();

shippingZoneAdminRouter.use(authenticate, authorize(ROLES.ADMIN));

shippingZoneAdminRouter
  .route('/')
  .get(
    validation({ query: listShippingZonesQuerySchema }),
    listShippingZonesController,
  )
  .post(
    validation({ body: createShippingZoneSchema }),
    createShippingZoneController,
  );

shippingZoneAdminRouter
  .route('/:id')
  .get(validation({ params: idParamsSchema }), getShippingZoneController)
  .patch(
    validation({ params: idParamsSchema, body: updateShippingZoneSchema }),
    updateShippingZoneController,
  )
  .delete(validation({ params: idParamsSchema }), deleteShippingZoneController);

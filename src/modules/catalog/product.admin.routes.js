import { Router } from 'express';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import {
  createProductController,
  updateProductController,
  deleteProductController,
} from './product.controller.js';
import {
  createProductSchema,
  updateProductSchema,
} from './product.validation.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';

// Product management, mounted at /api/v1/admin/products. Staff with catalog
// rights only (admin and catalog manager). The guard is set once for the whole
// router, so a new route cannot be added unprotected by mistake.
export const productAdminRouter = Router();

productAdminRouter.use(
  authenticate,
  authorize(ROLES.ADMIN, ROLES.CATALOG_MANAGER),
);

productAdminRouter
  .route('/')
  .post(validation({ body: createProductSchema }), createProductController);

productAdminRouter
  .route('/:id')
  .patch(
    validation({ body: updateProductSchema, params: idParamsSchema }),
    updateProductController,
  )
  .delete(validation({ params: idParamsSchema }), deleteProductController);

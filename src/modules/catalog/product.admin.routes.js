import { Router } from 'express';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import {
  createProductController,
  updateProductController,
  deleteProductController,
  getStaffProductController,
  listStaffProductsController,
} from './product.controller.js';
import {
  createProductSchema,
  listStaffProductsQuerySchema,
  updateProductSchema,
} from './product.validation.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import {
  createVariantSchema,
  updateVariantSchema,
  variantParamsSchema,
} from './variant.validation.js';
import {
  createVariantController,
  updateVariantController,
} from './variant.controller.js';

// Product management, mounted at /api/v1/admin/products. Staff with catalog
// rights only (admin and catalog manager). The guard is set once for the whole
// router, so a new route cannot be added unprotected by mistake.
// Variant routes live here too: their URL is under a product, so :id reaches
// them without mergeParams, and the same guard covers them. Their controller,
// service and validation are in the variant.* files.
export const productAdminRouter = Router();

productAdminRouter.use(
  authenticate,
  authorize(ROLES.ADMIN, ROLES.CATALOG_MANAGER),
);

productAdminRouter
  .route('/')
  .get(
    validation({ query: listStaffProductsQuerySchema }),
    listStaffProductsController,
  )
  .post(validation({ body: createProductSchema }), createProductController);

productAdminRouter
  .route('/:id')
  .get(validation({ params: idParamsSchema }), getStaffProductController)
  .patch(
    validation({ body: updateProductSchema, params: idParamsSchema }),
    updateProductController,
  )
  .delete(validation({ params: idParamsSchema }), deleteProductController);

productAdminRouter
  .route('/:id/variants')
  .post(
    validation({ body: createVariantSchema, params: idParamsSchema }),
    createVariantController,
  );

productAdminRouter
  .route('/:id/variants/:variantId')
  .patch(
    validation({ body: updateVariantSchema, params: variantParamsSchema }),
    updateVariantController,
  );

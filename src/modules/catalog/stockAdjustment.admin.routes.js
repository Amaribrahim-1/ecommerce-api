import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  createStockAdjustmentSchema,
  stockAdjustmentParamsSchema,
} from './stockAdjustment.validation.js';
import { createStockAdjustmentController } from './stockAdjustment.controller.js';

// Stock adjustments, mounted at /api/v1/admin/variants. Their URL is under the
// variant, not the product (a SKU is enough to change stock), so they cannot
// live in product.admin.routes.js. Staff with catalog rights only (admin and
// catalog manager); the order operator has no stock rights. The guard is set
// once for the whole router, like the other admin routers.
export const stockAdjustmentAdminRouter = Router();

stockAdjustmentAdminRouter.use(
  authenticate,
  authorize(ROLES.ADMIN, ROLES.CATALOG_MANAGER),
);

stockAdjustmentAdminRouter.route('/:variantId/stock-adjustments').post(
  validation({
    body: createStockAdjustmentSchema,
    params: stockAdjustmentParamsSchema,
  }),
  createStockAdjustmentController,
);

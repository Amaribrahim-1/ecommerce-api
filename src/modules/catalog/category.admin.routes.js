import { Router } from 'express';
import { ROLES } from '../../common/constants/roles.js';
import { validation } from '../../common/middlewares/validation.js';
import { authenticate, authorize } from '../auth/auth.middleware.js';
import {
  createCategorySchema,
  listCategoriesQuerySchema,
  updateCategorySchema,
} from './category.validation.js';
import {
  createCategoryController,
  deleteCategoryController,
  listStaffCategoriesController,
  updateCategoryController,
} from './category.controller.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';

// Category management, mounted at /api/v1/admin/categories. Staff with
// catalog rights only (admin and catalog manager). The guard is set once for
// the whole router, so a new route cannot be added unprotected by mistake.
export const categoryAdminRouter = Router();

categoryAdminRouter.use(
  authenticate,
  authorize(ROLES.ADMIN, ROLES.CATALOG_MANAGER),
);

categoryAdminRouter
  .route('/')
  .get(
    validation({ query: listCategoriesQuerySchema }),
    listStaffCategoriesController,
  )
  .post(validation({ body: createCategorySchema }), createCategoryController);

categoryAdminRouter
  .route('/:id')
  .patch(
    validation({ body: updateCategorySchema, params: idParamsSchema }),
    updateCategoryController,
  )
  .delete(validation({ params: idParamsSchema }), deleteCategoryController);

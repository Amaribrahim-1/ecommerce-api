import { Router } from 'express';
import { validation } from '../../common/middlewares/validation.js';
import { listCategoriesQuerySchema } from './category.validation.js';
import {
  getActiveCategoryBySlugController,
  listActiveCategoriesController,
} from './category.controller.js';
import { slugParamsSchema } from './slug.validation.js';

// Public category reads, mounted at /api/v1/categories. No token needed;
// shoppers see active categories only (filtered in the service).
export const categoryRouter = Router();

categoryRouter
  .route('/')
  .get(
    validation({ query: listCategoriesQuerySchema }),
    listActiveCategoriesController,
  );

categoryRouter
  .route('/:slug')
  .get(
    validation({ params: slugParamsSchema }),
    getActiveCategoryBySlugController,
  );

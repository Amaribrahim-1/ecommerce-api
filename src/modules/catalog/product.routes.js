import { Router } from 'express';
import { validation } from '../../common/middlewares/validation.js';
import { listProductsQuerySchema } from './product.validation.js';
import {
  getActiveProductBySlugController,
  listActiveProductsController,
} from './product.controller.js';
import { slugParamsSchema } from './slug.validation.js';

// Public product reads, mounted at /api/v1/products. No token needed;
// shoppers see only products they can buy (active product, active category,
// at least one active variant), filtered in the service. The list and the page
// of one product follow the same rule.
export const productRouter = Router();

productRouter
  .route('/')
  .get(
    validation({ query: listProductsQuerySchema }),
    listActiveProductsController,
  );

productRouter
  .route('/:slug')
  .get(
    validation({ params: slugParamsSchema }),
    getActiveProductBySlugController,
  );

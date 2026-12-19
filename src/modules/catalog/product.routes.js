import { Router } from 'express';
import { validation } from '../../common/middlewares/validation.js';
import { listProductsQuerySchema } from './product.validation.js';
import { listActiveProductsController } from './product.controller.js';

// Public product reads, mounted at /api/v1/products. No token needed;
// shoppers see only products they can buy (active product, active category,
// at least one active variant), filtered in the service. P3-T08 adds /:slug.
export const productRouter = Router();

productRouter
  .route('/')
  .get(
    validation({ query: listProductsQuerySchema }),
    listActiveProductsController,
  );

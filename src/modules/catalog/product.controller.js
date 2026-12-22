import {
  createProduct,
  updateProduct,
  deleteProduct,
  listActiveProducts,
  getActiveProductBySlug,
  getStaffProduct,
  listStaffProducts,
} from './product.service.js';
import { sendSuccess } from '../../common/http/sendSuccess.js';
import { buildPaginationMeta } from '../../common/http/buildPaginationMeta.js';

// HTTP in and out only: read the validated request, call the service, send
// the response. The rules live in product.service.js.

// The actor (req.currentUser, loaded by authenticate) is passed for the audit
// entry; it is never taken from the request body.
export const createProductController = async (req, res) => {
  const { product, variants } = await createProduct(
    req.currentUser,
    req.validated.body,
  );
  sendSuccess(res, 201, { product, variants });
};

export const updateProductController = async (req, res) => {
  const updatedProduct = await updateProduct(
    req.validated.params.id,
    req.validated.body,
  );

  sendSuccess(res, 200, { product: updatedProduct });
};

// Nothing is left to return: 200 with data null, like the category delete.
// The actor comes first, as in createProduct.
export const deleteProductController = async (req, res) => {
  await deleteProduct(req.currentUser, req.validated.params.id);
  sendSuccess(res, 200, null);
};

export const listActiveProductsController = async (req, res) => {
  const { products, total } = await listActiveProducts(req.validated.query);
  const meta = buildPaginationMeta({ ...req.validated.query, total });
  sendSuccess(res, 200, { products }, meta);
};

export const getActiveProductBySlugController = async (req, res) => {
  const product = await getActiveProductBySlug(req.validated.params);
  sendSuccess(res, 200, { product });
};

export const getStaffProductController = async (req, res) => {
  const product = await getStaffProduct(req.validated.params);
  sendSuccess(res, 200, { product });
};

export const listStaffProductsController = async (req, res) => {
  const { products, total } = await listStaffProducts(req.validated.query);
  const meta = buildPaginationMeta({ ...req.validated.query, total });
  sendSuccess(res, 200, { products }, meta);
};

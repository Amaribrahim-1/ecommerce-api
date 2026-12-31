import { sendSuccess } from '../../common/http/sendSuccess.js';
import { buildPaginationMeta } from '../../common/http/buildPaginationMeta.js';
import {
  createCategory,
  deleteCategory,
  getActiveCategoryBySlug,
  listActiveCategories,
  listStaffCategories,
  updateCategory,
} from './category.service.js';

// HTTP in and out only: read the validated request, call the service, send
// the response. The rules live in category.service.js.

export const createCategoryController = async (req, res) => {
  const category = await createCategory(req.validated.body);
  sendSuccess(res, 201, { category });
};

export const updateCategoryController = async (req, res) => {
  const updatedCategory = await updateCategory(
    req.validated.params.id,
    req.validated.body,
  );

  sendSuccess(res, 200, { category: updatedCategory });
};

// Nothing is left to return: 200 with data null keeps the one response shape
// of the API (a 204 cannot carry a body).
export const deleteCategoryController = async (req, res) => {
  await deleteCategory(req.validated.params.id);

  sendSuccess(res, 200, null);
};

export const listActiveCategoriesController = async (req, res) => {
  const { categories, total } = await listActiveCategories(req.validated.query);
  const meta = buildPaginationMeta({ ...req.validated.query, total });

  sendSuccess(res, 200, { categories }, meta);
};

// GET /admin/categories. Staff only (category.admin.routes.js).
export const listStaffCategoriesController = async (req, res) => {
  const { categories, total } = await listStaffCategories(req.validated.query);
  const meta = buildPaginationMeta({ ...req.validated.query, total });

  sendSuccess(res, 200, { categories }, meta);
};

export const getActiveCategoryBySlugController = async (req, res) => {
  const category = await getActiveCategoryBySlug(req.validated.params.slug);

  sendSuccess(res, 200, { category });
};

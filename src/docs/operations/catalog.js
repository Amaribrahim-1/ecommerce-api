import { ROLES } from '../../common/constants/roles.js';
import { idParamsSchema } from '../../common/validators/objectIdSchema.js';
import {
  createCategorySchema,
  listCategoriesQuerySchema,
  updateCategorySchema,
} from '../../modules/catalog/category.validation.js';
import {
  createProductSchema,
  listProductsQuerySchema,
  listStaffProductsQuerySchema,
  updateProductSchema,
} from '../../modules/catalog/product.validation.js';
import { slugParamsSchema } from '../../modules/catalog/slug.validation.js';
import {
  createStockAdjustmentSchema,
  stockAdjustmentParamsSchema,
} from '../../modules/catalog/stockAdjustment.validation.js';
import {
  createVariantSchema,
  updateVariantSchema,
  variantParamsSchema,
} from '../../modules/catalog/variant.validation.js';
import {
  category,
  ids,
  meta,
  product,
  productCard,
  publicProduct,
  staffCategory,
  staffProduct,
  variant,
} from '../examples.js';
import { PUBLIC, operation } from '../operation.js';

const CATALOG_STAFF = [ROLES.ADMIN, ROLES.CATALOG_MANAGER];

export const catalogOperations = [
  operation('get', '/categories', {
    tag: 'Shop',
    summary: 'List the visible categories',
    roles: PUBLIC,
    query: listCategoriesQuerySchema,
    data: { categories: [category] },
    meta,
  }),
  operation('get', '/categories/:slug', {
    tag: 'Shop',
    summary: 'Read one category',
    roles: PUBLIC,
    params: slugParamsSchema,
    data: { category },
    errors: { 404: 'Category not found' },
  }),
  operation('get', '/products', {
    tag: 'Shop',
    summary: 'Search, filter and sort the products',
    description:
      'q searches the titles. Prices are in piasters. sort=relevance needs q, and is the default with q; newest is the default without it.',
    roles: PUBLIC,
    query: listProductsQuerySchema,
    data: { products: [productCard] },
    meta,
  }),
  operation('get', '/products/:slug', {
    tag: 'Shop',
    summary: 'Read one product with its variants',
    roles: PUBLIC,
    params: slugParamsSchema,
    data: { product: publicProduct },
    errors: { 404: 'Product not found' },
  }),
  operation('get', '/admin/categories', {
    tag: 'Admin: catalog',
    summary: 'List every category, with its number of products',
    roles: CATALOG_STAFF,
    query: listCategoriesQuerySchema,
    data: { categories: [{ ...staffCategory, productCount: 4 }] },
    meta,
  }),
  operation('post', '/admin/categories', {
    tag: 'Admin: catalog',
    summary: 'Create a category',
    description: 'The slug is made from the name and never changes.',
    roles: CATALOG_STAFF,
    body: createCategorySchema,
    bodyExample: {
      name: 'Bags',
      description: 'From a card holder to a backpack.',
    },
    status: 201,
    data: { category: staffCategory },
    errors: { 409: 'A category with this name already exists' },
  }),
  operation('patch', '/admin/categories/:id', {
    tag: 'Admin: catalog',
    summary: 'Change, hide or show a category',
    description: 'Send at least one field. null removes the description.',
    roles: CATALOG_STAFF,
    params: idParamsSchema,
    body: updateCategorySchema,
    bodyExample: { isActive: false },
    data: { category: staffCategory },
    errors: {
      404: 'Category not found',
      409: 'A category with this name already exists',
    },
  }),
  operation('delete', '/admin/categories/:id', {
    tag: 'Admin: catalog',
    summary: 'Delete an empty category',
    roles: CATALOG_STAFF,
    params: idParamsSchema,
    data: null,
    errors: {
      404: 'Category not found',
      409: 'The category still has products',
    },
  }),
  operation('get', '/admin/products', {
    tag: 'Admin: catalog',
    summary: 'List every product, hidden ones too',
    description: 'q matches a part of a title or a SKU. isActive is true or false.',
    roles: CATALOG_STAFF,
    query: listStaffProductsQuerySchema,
    data: { products: [staffProduct] },
    meta,
  }),
  operation('post', '/admin/products', {
    tag: 'Admin: catalog',
    summary: 'Create a product with its variants',
    description:
      'SKUs, and the pairs of size and color, must be different. Stock starts at 0; add it with a stock adjustment.',
    roles: CATALOG_STAFF,
    body: createProductSchema,
    bodyExample: {
      title: 'Canvas tote bag',
      categoryId: ids.category,
      variants: [
        { sku: 'TOTE-L-BLK', size: 'large', color: 'black', price: 35000 },
      ],
    },
    status: 201,
    data: {
      product,
      variants: [{ ...variant, stock: 0, initialStockSet: false }],
    },
    errors: {
      404: 'Category not found',
      409: 'The category is inactive, or the title or a SKU is already used',
    },
  }),
  operation('get', '/admin/products/:id', {
    tag: 'Admin: catalog',
    summary: 'Read one product as it is stored',
    roles: CATALOG_STAFF,
    params: idParamsSchema,
    data: { product: staffProduct },
    errors: { 404: 'Product not found' },
  }),
  operation('patch', '/admin/products/:id', {
    tag: 'Admin: catalog',
    summary: 'Change, hide or show a product',
    description:
      'Send at least one field. null removes the description. Variants have their own endpoints.',
    roles: CATALOG_STAFF,
    params: idParamsSchema,
    body: updateProductSchema,
    bodyExample: { isActive: false },
    data: { product },
    errors: {
      404: 'Product or category not found',
      409: 'The category is inactive, or the title is already used',
    },
  }),
  operation('delete', '/admin/products/:id', {
    tag: 'Admin: catalog',
    summary: 'Delete a product that has no stock',
    roles: CATALOG_STAFF,
    params: idParamsSchema,
    data: null,
    errors: {
      404: 'Product not found',
      409: 'It still has stock, or is in an order that can still be cancelled',
    },
  }),
  operation('post', '/admin/products/:id/variants', {
    tag: 'Admin: catalog',
    summary: 'Add a variant to a product',
    roles: CATALOG_STAFF,
    params: idParamsSchema,
    body: createVariantSchema,
    bodyExample: {
      sku: 'TOTE-S-BLK',
      size: 'small',
      color: 'black',
      price: 30000,
    },
    status: 201,
    data: { variant },
    errors: {
      404: 'Product not found',
      409: 'The SKU, or this size and color, already exists',
    },
  }),
  operation('patch', '/admin/products/:id/variants/:variantId', {
    tag: 'Admin: catalog',
    summary: 'Change the price, size, color or visibility of a variant',
    description:
      'Send at least one field. null removes size or color. The SKU cannot change.',
    roles: CATALOG_STAFF,
    params: variantParamsSchema,
    body: updateVariantSchema,
    bodyExample: { price: 32000 },
    data: { variant },
    errors: {
      404: 'Variant not found',
      409: 'This size and color already exists',
    },
  }),
  operation('post', '/admin/variants/:variantId/stock-adjustments', {
    tag: 'Admin: catalog',
    summary: 'Add or remove stock, with a reason',
    description:
      'change is positive or negative, never 0. The first adjustment of a variant has the reason initial_stock.',
    roles: CATALOG_STAFF,
    params: stockAdjustmentParamsSchema,
    body: createStockAdjustmentSchema,
    bodyExample: { change: 10, reason: 'restock', note: 'Supplier delivery' },
    data: { variant },
    errors: {
      404: 'Variant not found',
      409: 'Not enough stock, or the initial stock is missing or already set',
    },
  }),
];

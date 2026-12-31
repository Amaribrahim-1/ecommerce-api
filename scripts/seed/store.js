// The shelves: categories, products with their first stock, shipping zones and
// coupons. Like everything in the seed: the Zod schema of the endpoint first, then
// the service of the endpoint.
import { MANUAL_STOCK_REASONS } from '../../src/modules/audit/auditLog.constants.js';
import { CATEGORY_NAME_COLLATION } from '../../src/modules/catalog/category.constants.js';
import { Category } from '../../src/modules/catalog/category.model.js';
import { createCategory } from '../../src/modules/catalog/category.service.js';
import { createCategorySchema } from '../../src/modules/catalog/category.validation.js';
import { Product } from '../../src/modules/catalog/product.model.js';
import {
  createProduct,
  updateProduct,
} from '../../src/modules/catalog/product.service.js';
import {
  createProductSchema,
  updateProductSchema,
} from '../../src/modules/catalog/product.validation.js';
import { createSlug } from '../../src/modules/catalog/slug.service.js';
import { adjustStock } from '../../src/modules/catalog/stockAdjustment.service.js';
import { createStockAdjustmentSchema } from '../../src/modules/catalog/stockAdjustment.validation.js';
import { Variant } from '../../src/modules/catalog/variant.model.js';
import { updateVariant } from '../../src/modules/catalog/variant.service.js';
import { updateVariantSchema } from '../../src/modules/catalog/variant.validation.js';
import { Coupon } from '../../src/modules/coupons/coupon.model.js';
import { createCoupon } from '../../src/modules/coupons/coupon.service.js';
import { createCouponSchema } from '../../src/modules/coupons/coupon.validation.js';
import { SHIPPING_ZONE_NAME_COLLATION } from '../../src/modules/shipping/shippingZone.constants.js';
import { ShippingZone } from '../../src/modules/shipping/shippingZone.model.js';
import { createShippingZone } from '../../src/modules/shipping/shippingZone.service.js';
import { createShippingZoneSchema } from '../../src/modules/shipping/shippingZone.validation.js';
import { runAt } from './clock.js';
import {
  CATEGORIES,
  COUPONS,
  PRODUCTS,
  SHELVES_FILLED_DAYS_AGO,
  SHIPPING_ZONES,
} from './data.js';

// How the seed finds what is already there: by the same keys as the unique
// indexes. conflicts.js uses them too, so the two always look at the same thing.

// By name or by slug: a category that was renamed still holds its old slug.
export const findCategory = (name) =>
  Category.findOne({ $or: [{ name }, { slug: createSlug(name) }] }).collation(
    CATEGORY_NAME_COLLATION,
  );
export const findProduct = (title) =>
  Product.findOne({ slug: createSlug(title) });
export const findShippingZone = (name) =>
  ShippingZone.findOne({ name }).collation(SHIPPING_ZONE_NAME_COLLATION);
export const findCoupon = (code) => Coupon.findOne({ code });

const addCategory = async (data) => {
  if (await findCategory(data.name)) return false;

  await createCategory(createCategorySchema.parse(data));
  return true;
};

// Creating a product, hiding it and filling its stock are separate saves, so a run
// can stop between them. The stock comes last, because it leaves a mark
// (initialStockSet): a variant without it is not finished, so its steps run again.
// A variant with it is finished, and a product that staff showed or changed since
// then is not touched.
const addProduct = async (catalogManager, data) => {
  const { category, isHidden, hiddenSkus = [], variants, ...fields } = data;

  let product = await findProduct(data.title);
  if (!product) {
    const { _id: categoryId } = await findCategory(category);
    const input = {
      ...fields,
      categoryId: String(categoryId),
      // A create request with a stock is refused: it is adjusted below.
      variants: variants.map(({ sku, size, color, price }) => ({
        sku,
        size,
        color,
        price,
      })),
    };
    ({ product } = await createProduct(
      catalogManager,
      createProductSchema.parse(input),
    ));
  }

  const unfinishedVariants = await Variant.find({
    sku: { $in: variants.map(({ sku }) => sku) },
    initialStockSet: { $ne: true },
  });
  if (unfinishedVariants.length === 0) return false;

  const hide = { isActive: false };
  if (isHidden)
    await updateProduct(product._id, updateProductSchema.parse(hide));

  for (const { _id: variantId, sku } of unfinishedVariants) {
    if (hiddenSkus.includes(sku)) {
      await updateVariant(
        catalogManager,
        product._id,
        variantId,
        updateVariantSchema.parse(hide),
      );
    }
    const { stock } = variants.find((variant) => variant.sku === sku);
    await adjustStock(
      catalogManager,
      variantId,
      createStockAdjustmentSchema.parse({
        change: stock,
        reason: MANUAL_STOCK_REASONS.INITIAL_STOCK,
        note: 'Demo data',
      }),
    );
  }
  return true;
};

const addShippingZone = async (admin, data) => {
  if (await findShippingZone(data.name)) return false;

  await createShippingZone(admin, createShippingZoneSchema.parse(data));
  return true;
};

// The schema refuses a coupon that is already over. The expired one passes because
// it is made on its first day, by the clock of runAt.
const addCoupon = async (admin, data, timeAgo) => {
  if (await findCoupon(data.code)) return false;

  const { startsDaysAgo, expiresDaysAgo, ...fields } = data;
  const input = {
    ...fields,
    startsAt: timeAgo(startsDaysAgo).toISOString(),
    expiresAt: timeAgo(expiresDaysAgo).toISOString(),
  };
  await createCoupon(admin, createCouponSchema.parse(input));
  return true;
};

// The three functions the seed calls. One item after the other, so what is printed
// and what is saved are in the order of the data file.

export const addCatalog = async (catalogManager, timeAgo) => {
  const at = timeAgo(SHELVES_FILLED_DAYS_AGO);
  const added = [];
  for (const data of CATEGORIES) {
    added.push(await runAt(at, () => addCategory(data)));
  }
  for (const data of PRODUCTS) {
    added.push(await runAt(at, () => addProduct(catalogManager, data)));
  }
  return added;
};

export const addShippingZones = async (admin, timeAgo) => {
  const at = timeAgo(SHELVES_FILLED_DAYS_AGO);
  const added = [];
  for (const data of SHIPPING_ZONES) {
    added.push(await runAt(at, () => addShippingZone(admin, data)));
  }
  return added;
};

export const addCoupons = async (admin, timeAgo) => {
  const added = [];
  for (const data of COUPONS) {
    added.push(
      await runAt(timeAgo(data.startsDaysAgo), () =>
        addCoupon(admin, data, timeAgo),
      ),
    );
  }
  return added;
};

import { Router } from 'express';
import { sendSuccess } from './common/http/sendSuccess.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { userRouter } from './modules/users/user.routes.js';
import { userAdminRouter } from './modules/users/user.admin.routes.js';
import { auditLogAdminRouter } from './modules/audit/auditLog.admin.routes.js';
import { categoryAdminRouter } from './modules/catalog/category.admin.routes.js';
import { categoryRouter } from './modules/catalog/category.routes.js';
import { productRouter } from './modules/catalog/product.routes.js';
import { productAdminRouter } from './modules/catalog/product.admin.routes.js';
import { stockAdjustmentAdminRouter } from './modules/catalog/stockAdjustment.admin.routes.js';
import { shippingZoneAdminRouter } from './modules/shipping/shippingZone.admin.routes.js';
import { deliveryGovernorateRouter } from './modules/shipping/shippingZone.routes.js';
import { couponAdminRouter } from './modules/coupons/coupon.admin.routes.js';
import { cartRouter } from './modules/cart/cart.routes.js';
import { checkoutRouter } from './modules/checkout/checkout.routes.js';
import { orderRouter } from './modules/orders/order.routes.js';
import { myOrderRouter } from './modules/orders/order.me.routes.js';
import { orderAdminRouter } from './modules/orders/order.admin.routes.js';
import { myReturnRequestRouter } from './modules/returns/returnRequest.me.routes.js';
import { returnRequestAdminRouter } from './modules/returns/returnRequest.admin.routes.js';
import { reportAdminRouter } from './modules/reports/report.admin.routes.js';
import { docsRouter } from './docs/docs.routes.js';

// The root router, mounted under /api/v1 in app.js. It only decides the prefix
// of each module; every module owns its endpoints in <entity>.routes.js and is
// mounted here with its prefix only (app.js adds /api/v1, the module adds the
// rest of the path).
export const apiRouter = Router();

// The API documentation: /api/v1/docs (Swagger UI) and /api/v1/docs/openapi.json.
apiRouter.use('/docs', docsRouter);

apiRouter.get('/health', (req, res) => {
  sendSuccess(res, 200, null);
});

apiRouter.use('/auth', authRouter);

apiRouter.use('/users', userRouter);

apiRouter.use('/admin/users', userAdminRouter);

apiRouter.use('/admin/audit-logs', auditLogAdminRouter);

apiRouter.use('/admin/categories', categoryAdminRouter);

apiRouter.use('/categories', categoryRouter);

apiRouter.use('/products', productRouter);

apiRouter.use('/admin/products', productAdminRouter);

apiRouter.use('/admin/variants', stockAdjustmentAdminRouter);

apiRouter.use('/admin/shipping-zones', shippingZoneAdminRouter);

apiRouter.use('/delivery-governorates', deliveryGovernorateRouter);

apiRouter.use('/admin/coupons', couponAdminRouter);

apiRouter.use('/cart', cartRouter);

apiRouter.use('/checkout', checkoutRouter);

apiRouter.use('/orders', orderRouter);

// Before myOrderRouter: after it, the token of
// /users/me/orders/:id/return-requests would be checked twice.
apiRouter.use('/users/me', myReturnRequestRouter);

apiRouter.use('/users/me/orders', myOrderRouter);

apiRouter.use('/admin/orders', orderAdminRouter);

apiRouter.use('/admin/return-requests', returnRequestAdminRouter);

apiRouter.use('/admin/reports', reportAdminRouter);

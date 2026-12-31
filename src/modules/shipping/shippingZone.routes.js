import { Router } from 'express';
import { listDeliveryGovernoratesController } from './shippingZone.controller.js';

// Public, mounted at /api/v1/delivery-governorates. No token: a visitor may ask
// whether the store delivers to them before making an account. No validation:
// the request has no input.
export const deliveryGovernorateRouter = Router();

deliveryGovernorateRouter.get('/', listDeliveryGovernoratesController);

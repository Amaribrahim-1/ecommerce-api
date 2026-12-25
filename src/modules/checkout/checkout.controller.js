import { sendSuccess } from '../../common/http/sendSuccess.js';
import { priceCart } from './pricing.service.js';

// HTTP in and out only. The calculation lives in pricing.service.js, because
// placing an order will call the same function (P5-T01).

// POST /checkout/quote. The whole user is passed, not only its id: authenticate
// has already loaded it with its addresses. 200, not 201: a quote is an answer,
// nothing is stored.
export const quoteController = async (req, res) => {
  const quote = await priceCart(req.currentUser, req.validated.body);
  sendSuccess(res, 200, { quote });
};

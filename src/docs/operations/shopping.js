import { ROLES } from '../../common/constants/roles.js';
import {
  addCartItemSchema,
  cartItemParamsSchema,
  updateCartItemSchema,
} from '../../modules/cart/cart.validation.js';
import { quoteSchema } from '../../modules/checkout/checkout.validation.js';
import { cart, ids, quote } from '../examples.js';
import { PUBLIC, operation } from '../operation.js';

const CUSTOMER = [ROLES.CUSTOMER];

const CART_NOTE =
  'Prices and stock are read now; issue tells why a line cannot be bought.';

export const shoppingOperations = [
  operation('get', '/delivery-governorates', {
    tag: 'Shop',
    summary: 'Where the store delivers, and the fee of each place',
    roles: PUBLIC,
    data: { governorates: [{ governorate: 'cairo', fee: 5000 }] },
  }),
  operation('get', '/cart', {
    tag: 'Cart',
    summary: 'Read my cart',
    description: CART_NOTE,
    roles: CUSTOMER,
    data: { cart },
  }),
  operation('delete', '/cart', {
    tag: 'Cart',
    summary: 'Empty my cart',
    roles: CUSTOMER,
    data: { cart: { items: [], subtotal: 0 } },
  }),
  operation('post', '/cart/items', {
    tag: 'Cart',
    summary: 'Add an item to my cart',
    description: 'The quantity is added to what is already in the cart.',
    roles: CUSTOMER,
    body: addCartItemSchema,
    bodyExample: { variantId: ids.variant, quantity: 1 },
    data: { cart },
    errors: {
      404: 'Variant not found',
      409: 'Not enough stock, a cart limit is reached, or the cart was just changed',
    },
  }),
  operation('patch', '/cart/items/:variantId', {
    tag: 'Cart',
    summary: 'Set the quantity of an item',
    roles: CUSTOMER,
    params: cartItemParamsSchema,
    body: updateCartItemSchema,
    bodyExample: { quantity: 2 },
    data: { cart },
    errors: {
      404: 'Item not found in your cart',
      409: 'Not enough stock, or the item is no longer available',
    },
  }),
  operation('delete', '/cart/items/:variantId', {
    tag: 'Cart',
    summary: 'Remove an item from my cart',
    roles: CUSTOMER,
    params: cartItemParamsSchema,
    data: { cart },
    errors: { 404: 'Item not found in your cart' },
  }),
  operation('post', '/checkout/quote', {
    tag: 'Checkout',
    summary: 'Price my cart for an address, with an optional coupon',
    description:
      'Nothing is saved. Send total as expectedTotal when you place the order.',
    roles: CUSTOMER,
    body: quoteSchema,
    bodyExample: { addressId: ids.address, couponCode: 'SAVE10' },
    data: { quote },
    errors: {
      404: 'Address or coupon code not found',
      409: 'Empty cart, an item cannot be bought, no delivery to this governorate, or the coupon cannot be used',
    },
  }),
];

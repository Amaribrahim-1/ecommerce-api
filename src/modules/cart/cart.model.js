import mongoose from 'mongoose';
import { wholeNumber } from '../../common/validators/wholeNumber.js';
import { CART_ITEMS_MAX, CART_ITEM_QUANTITY_MAX } from './cart.constants.js';

// One line of the cart: which variant, and how many. No price, title or SKU:
// the cart is an intention to buy, not a sale, so they are read from the
// catalog every time the cart is shown.
// No _id: a cart has one line per variant, so variantId already identifies it.
const cartItemSchema = new mongoose.Schema(
  {
    variantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Variant',
      required: true,
    },
    // min and max guard save(), $push and $set only: update validators never
    // run on $inc, even with runValidators (Mongoose docs, "Update Validators
    // Only Run For Some Operations"), so the service checks the new total
    // itself.
    quantity: {
      type: Number,
      required: true,
      min: [1, 'Quantity must be at least 1'],
      max: [
        CART_ITEM_QUANTITY_MAX,
        `Quantity must be at most ${CART_ITEM_QUANTITY_MAX}`,
      ],
      validate: wholeNumber('Quantity'),
    },
  },
  { _id: false },
);

// The cart of one customer. It stays in the database between visits and
// devices.
const cartSchema = new mongoose.Schema(
  {
    // unique: one cart per customer. MongoDB itself refuses a second one, even
    // for two requests at the same moment. A cart never moves to another user.
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      immutable: true,
    },
    // "One line per variant" is NOT guarded here: a unique index compares
    // different documents, never the items of one array. The service adds a
    // line only with a conditional update.
    // The count is checked on save() only ($push skips validators of the array
    // itself), so the service checks it first.
    items: {
      type: [cartItemSchema],
      validate: {
        validator: (items) => items.length <= CART_ITEMS_MAX,
        message: `A cart can have at most ${CART_ITEMS_MAX} different items`,
      },
    },
  },
  {
    timestamps: true,
    // __v hidden from responses, like on the other models.
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        return ret;
      },
    },
  },
);

export const Cart = mongoose.model('Cart', cartSchema);

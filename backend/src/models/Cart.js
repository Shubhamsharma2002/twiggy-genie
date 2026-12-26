import mongoose from 'mongoose';

// Prices are NOT stored here: the cart always reads live prices. The order snapshots them.
const cartSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    restaurantId: { type: String, default: null },
    items: [{ _id: false, dishId: { type: String, required: true }, quantity: { type: Number, required: true, min: 1, max: 20 } }],
  },
  { timestamps: true },
);

export const Cart = mongoose.model('Cart', cartSchema);

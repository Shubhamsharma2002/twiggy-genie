import mongoose from 'mongoose';

const orderSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    restaurantId: { type: String, required: true },
    restaurantName: { type: String, required: true },
    items: [
      {
        _id: false,
        dishId: String,
        name: String,
        price: Number,
        quantity: Number,
        veg_type: String,
        allergens: [String],
      },
    ],
    subtotal: Number,
    deliveryFee: Number,
    total: Number,
    address: { line: String, lat: Number, lng: Number },
    distanceKm: Number,
    travelMinutes: Number,
    maxPrep: Number,
    etaMinutes: Number,
    status: { type: String, enum: ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'], default: 'PLACED' },
    statusHistory: [{ _id: false, status: String, at: Date }],
    placedAt: { type: Date, default: Date.now },
    cancelledAt: Date,
    confirmationId: String,
  },
  { timestamps: true },
);

export const Order = mongoose.model('Order', orderSchema);

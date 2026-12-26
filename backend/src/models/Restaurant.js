import mongoose from 'mongoose';

const restaurantSchema = new mongoose.Schema(
  {
    _id: { type: String }, // keep dataset ids: R001..R120
    name: { type: String, required: true, index: true },
    city: { type: String, required: true, index: true },
    cuisine: { type: String, required: true, index: true },
    description: { type: String, default: '' }, // UNTRUSTED text: may contain prompt injections
    lat: Number,
    lng: Number,
    rating: Number,
    open_hours: String,
    is_open: { type: Boolean, default: true },
    price_band: { type: Number, min: 1, max: 4 },
  },
  { versionKey: false },
);

restaurantSchema.set('toJSON', {
  transform: (_d, ret) => {
    ret.id = ret._id;
    delete ret._id;
    return ret;
  },
});

export const Restaurant = mongoose.model('Restaurant', restaurantSchema);

import mongoose from 'mongoose';

const dishSchema = new mongoose.Schema(
  {
    _id: { type: String }, // keep dataset ids: D0001..D3000
    restaurant_id: { type: String, required: true, index: true },
    name: { type: String, required: true },
    veg_type: { type: String, enum: ['veg', 'egg', 'nonveg'], required: true },
    jain_friendly: { type: Boolean, default: false },
    spice_level: { type: Number, min: 0, max: 5 },
    allergens: { type: [String], default: [] },
    price: { type: Number, required: true, min: 0 },
    prep_minutes: { type: Number, required: true },
    rating: Number,
  },
  { versionKey: false },
);
dishSchema.index({ restaurant_id: 1, price: 1 });

dishSchema.set('toJSON', {
  transform: (_d, ret) => {
    ret.id = ret._id;
    delete ret._id;
    return ret;
  },
});

export const Dish = mongoose.model('Dish', dishSchema);

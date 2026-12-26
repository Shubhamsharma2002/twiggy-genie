import mongoose from 'mongoose';
import { DIETS } from '../lib/diet.js';

const profileSchema = new mongoose.Schema(
  {
    diet: { type: String, enum: DIETS, default: 'veg' },
    allergens: { type: [String], default: [] },
    city: { type: String, required: true },
    budget: { type: Number, default: 500, min: 1 }, // default per-order budget, rupees
    address: {
      line: { type: String, default: '' },
      lat: Number,
      lng: Number,
    },
  },
  { _id: false },
);

const userSchema = new mongoose.Schema(
  {
    name: { type: String, default: 'Guest', trim: true },
    email: { type: String, lowercase: true, trim: true, unique: true, required: true },
    passwordHash: { type: String, select: false }, // absent for eval users
    isEval: { type: Boolean, default: false },
    profile: { type: profileSchema, required: true },
  },
  { timestamps: true },
);

userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    ret.id = String(ret._id);
    delete ret._id;
    delete ret.__v;
    delete ret.passwordHash;
    return ret;
  },
});

export const User = mongoose.model('User', userSchema);

import mongoose from 'mongoose';

// Created by preview_order, consumed (once) by place_order.
const confirmationSchema = new mongoose.Schema({
  _id: { type: String }, // cnf_<random>: unguessable
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  fingerprint: { type: String, required: true },
  total: { type: Number, required: true },
  requiresAck: { type: [String], default: [] }, // e.g. ['high_value', 'over_budget']
  expiresAt: { type: Date, required: true },
  usedAt: { type: Date, default: null },
  supersededAt: { type: Date, default: null },
});
confirmationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 3600 }); // cleanup an hour after expiry

export const Confirmation = mongoose.model('Confirmation', confirmationSchema);

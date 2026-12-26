import mongoose from 'mongoose';

// Opaque bearer tokens. Only the sha256 hash is stored, so a DB leak does not
// leak usable tokens. The same token works for the REST API and for /mcp.
const tokenSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['session', 'eval'], default: 'session' },
  expiresAt: { type: Date, required: true },
});
tokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 }); // Mongo TTL cleanup

export const Token = mongoose.model('Token', tokenSchema);

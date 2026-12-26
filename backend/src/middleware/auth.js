import { Token } from '../models/Token.js';
import { User } from '../models/User.js';
import { hashToken } from '../lib/tokens.js';

// Resolve `Authorization: Bearer <token>` to a user. Shared by the REST API and /mcp.
export async function userFromAuthHeader(header) {
  const m = /^Bearer\s+(\S+)$/i.exec(header || '');
  if (!m) return null;
  const tok = await Token.findOne({ tokenHash: hashToken(m[1]), expiresAt: { $gt: new Date() } });
  if (!tok) return null;
  return User.findById(tok.userId);
}

export async function requireAuth(req, res, next) {
  try {
    const user = await userFromAuthHeader(req.headers.authorization);
    if (!user) return res.status(401).json({ error: 'UNAUTHENTICATED', message: 'Missing or invalid bearer token.' });
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

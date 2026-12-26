import crypto from 'node:crypto';
import { Token } from '../models/Token.js';
import { config } from '../config.js';

export const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

export async function issueToken(userId, kind = 'session') {
  const token = 'tw_' + crypto.randomBytes(32).toString('hex');
  await Token.create({
    tokenHash: hashToken(token),
    userId,
    kind,
    expiresAt: new Date(Date.now() + config.tokenTtlDays * 86400_000),
  });
  return token;
}

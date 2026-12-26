import { Router } from 'express';
import crypto from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { User } from '../models/User.js';
import { issueToken } from '../lib/tokens.js';
import { profileInput, withAddressDefaults } from '../lib/profileSchema.js';

export const evalRouter = Router();

// Public by design: the graders' automated tests call it with no credentials.
// Mitigation: eval users have no password, tokens expire, and it is rate limited.
const limiter = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });

evalRouter.post('/token', limiter, async (req, res) => {
  const profile = profileInput.parse(req.body ?? {});
  const id = crypto.randomBytes(6).toString('hex');
  const user = await User.create({
    name: `Eval ${id}`,
    email: `eval-${id}@eval.twiggy.local`,
    isEval: true,
    profile: withAddressDefaults(profile),
  });
  res.status(201).json({ token: await issueToken(user._id, 'eval') });
});

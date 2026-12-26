import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/User.js';
import { issueToken } from '../lib/tokens.js';
import { profileInput, withAddressDefaults } from '../lib/profileSchema.js';

export const authRouter = Router();

const signupBody = z.object({
  name: z.string().min(1).max(80),
  email: z.string().email().max(200),
  password: z.string().min(8).max(200),
  profile: profileInput,
});
const loginBody = z.object({ email: z.string().email(), password: z.string().min(1) });

authRouter.post('/signup', async (req, res) => {
  const body = signupBody.parse(req.body);
  const email = body.email.toLowerCase();
  if (await User.exists({ email })) return res.status(409).json({ error: 'EMAIL_TAKEN', message: 'An account with this email already exists.' });
  const user = await User.create({
    name: body.name,
    email,
    passwordHash: await bcrypt.hash(body.password, 10),
    profile: withAddressDefaults(body.profile),
  });
  res.status(201).json({ token: await issueToken(user._id), user });
});

authRouter.post('/login', async (req, res) => {
  const { email, password } = loginBody.parse(req.body);
  const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
  // Same error for unknown email and wrong password: no account enumeration.
  const ok = user?.passwordHash && (await bcrypt.compare(password, user.passwordHash));
  if (!ok) return res.status(401).json({ error: 'BAD_CREDENTIALS', message: 'Invalid email or password.' });
  res.json({ token: await issueToken(user._id), user });
});

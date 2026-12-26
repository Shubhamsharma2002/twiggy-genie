import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { profilePatch, withAddressDefaults } from '../lib/profileSchema.js';

export const meRouter = Router();
meRouter.use(requireAuth);

meRouter.get('/', (req, res) => res.json({ user: req.user }));

meRouter.put('/profile', async (req, res) => {
  const patch = profilePatch.parse(req.body);
  const merged = withAddressDefaults({ ...req.user.profile.toObject(), ...patch, address: { ...req.user.profile.address?.toObject?.(), ...patch.address } });
  req.user.profile = merged;
  await req.user.save();
  res.json({ user: req.user });
});

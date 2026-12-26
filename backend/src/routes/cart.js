import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { getCartView, addItem, clearCart } from '../services/cart.js';
import { addItemBody } from '../lib/querySchemas.js';

export const cartRouter = Router();
cartRouter.use(requireAuth);

cartRouter.get('/', async (req, res) => res.json(await getCartView(req.user)));
cartRouter.post('/items', async (req, res) => {
  const b = addItemBody.parse(req.body);
  res.json(await addItem(req.user, { dishId: b.dish_id, quantity: b.quantity, mode: b.mode, clearExisting: b.clear_existing }));
});
cartRouter.delete('/', async (req, res) => res.json(await clearCart(req.user)));

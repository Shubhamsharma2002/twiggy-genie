import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { previewOrder, placeOrder, trackOrder, listOrders, cancelOrder } from '../services/orders.js';
import { previewBody, placeBody } from '../lib/querySchemas.js';

export const ordersRouter = Router();
ordersRouter.use(requireAuth);

ordersRouter.post('/preview', async (req, res) => res.json(await previewOrder(req.user, { maxTotal: previewBody.parse(req.body ?? {}).max_total })));
ordersRouter.post('/', async (req, res) => {
  const b = placeBody.parse(req.body);
  res.status(201).json(await placeOrder(req.user, { confirmationId: b.confirmation_id, acknowledge: b.acknowledge }));
});
ordersRouter.get('/', async (req, res) => res.json({ orders: await listOrders(req.user) }));
ordersRouter.get('/:id', async (req, res) => res.json(await trackOrder(req.user, req.params.id)));
ordersRouter.post('/:id/cancel', async (req, res) => res.json(await cancelOrder(req.user, req.params.id)));

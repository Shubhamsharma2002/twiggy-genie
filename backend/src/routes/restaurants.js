import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { searchRestaurants, getMenu } from '../services/catalog.js';
import { searchQuery, menuQuery } from '../lib/querySchemas.js';

export const restaurantsRouter = Router();
restaurantsRouter.use(requireAuth);

restaurantsRouter.get('/', async (req, res) => res.json(await searchRestaurants(req.user, searchQuery.parse(req.query))));
restaurantsRouter.get('/:id/menu', async (req, res) => res.json(await getMenu(req.user, req.params.id, menuQuery.parse(req.query))));

import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { authRouter } from './routes/auth.js';
import { meRouter } from './routes/me.js';
import { evalRouter } from './routes/evalToken.js';
import { restaurantsRouter } from './routes/restaurants.js';
import { cartRouter } from './routes/cart.js';
import { ordersRouter } from './routes/orders.js';
import { mcpRouter } from './routes/mcp.js';
import { genieRouter } from './routes/genie.js';
import { AppError } from './lib/errors.js';

// Express 4 does not catch async errors on its own; wrap router handlers.
function wrapAsync(router) {
  for (const layer of router.stack) {
    if (!layer.route) continue;
    for (const l of layer.route.stack) {
      const fn = l.handle;
      if (fn.length <= 3) l.handle = (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
    }
  }
  return router;
}

export function createApp({ llm } = {}) {
  const app = express();
  if (llm) app.set('llm', llm); // tests inject a scripted model; production lazily builds Gemini
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', wrapAsync(authRouter));
  app.use('/api/me', wrapAsync(meRouter));
  app.use('/api/eval', wrapAsync(evalRouter));
  app.use('/api/restaurants', wrapAsync(restaurantsRouter));
  app.use('/api/cart', wrapAsync(cartRouter));
  app.use('/api/orders', wrapAsync(ordersRouter));
  app.use('/mcp', wrapAsync(mcpRouter));
  app.use('/api/genie', wrapAsync(genieRouter));

  // Production: serve the built Genie web app from the same origin (no CORS, one deploy).
  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.get(/^\/(?!api\/|mcp(\/|$)|health$).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use((req, res) => res.status(404).json({ error: 'NOT_FOUND', message: `${req.method} ${req.path} not found` }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.status).json({ error: err.code, message: err.message, ...(err.details ? { details: err.details } : {}) });
    }
    if (err instanceof ZodError) {
      return res.status(400).json({ error: 'VALIDATION', message: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ') });
    }
    console.error(err);
    res.status(500).json({ error: 'INTERNAL', message: 'Something went wrong.' });
  });
  return app;
}

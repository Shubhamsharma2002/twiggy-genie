import { Router } from 'express';
import crypto from 'node:crypto';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { runTurn } from '../agent/runner.js';
import { getConversation } from '../agent/conversations.js';
import { GeminiLlm } from '../agent/gemini.js';
import { withLock } from '../lib/lock.js';
import { config } from '../config.js';

export const genieRouter = Router();
genieRouter.use(requireAuth);

const body = z.object({ message: z.string().min(1).max(2000), conversation_id: z.string().max(64).nullish() });
let defaultLlm;
const llmFor = (req) => req.app.get('llm') || (defaultLlm ??= new GeminiLlm({ apiKey: config.geminiApiKey, model: config.geminiModel }));

// Streams the agent's turn as Server-Sent Events: meta, text, tool_call, tool_result, cart, order, done | error.
genieRouter.post('/chat', async (req, res) => {
  const b = body.parse(req.body);
  const convId = b.conversation_id || crypto.randomBytes(8).toString('hex');
  const llm = llmFor(req);

  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const emit = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  emit('meta', { conversation_id: convId });

  const { key, conversation } = getConversation(req.user._id, convId);
  try {
    // One turn at a time per conversation: a double-click must not interleave two agent loops.
    const result = await withLock(key, () => runTurn({ user: req.user, conversation, text: b.message, llm, emit }));
    emit('done', { text: result.text, stats: result.stats });
  } catch (e) {
    console.error('[genie] turn failed:', e?.message || e);
    emit('error', { message: /GEMINI_API_KEY/.test(e?.message) ? e.message : 'Genie had trouble thinking just now. Please try again.' });
  }
  res.end();
});

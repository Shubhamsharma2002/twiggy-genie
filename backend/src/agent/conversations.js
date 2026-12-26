import { newConversation } from './runner.js';

// In-memory per-user conversation store (single server instance). Lost on restart; users just start a new chat.
const store = new Map();
const TTL_MS = 6 * 3600_000;
const MAX = 500;

export function getConversation(userId, convId) {
  const now = Date.now();
  for (const [k, v] of store) if (now - v.touched > TTL_MS) store.delete(k);
  if (store.size >= MAX) store.delete(store.keys().next().value);
  const key = `${userId}:${convId}`;
  let c = store.get(key);
  if (!c) { c = { ...newConversation(), touched: now }; store.set(key, c); }
  c.touched = now;
  return { key, conversation: c };
}

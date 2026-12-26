// Per-key async mutex. An agent can fire several tool calls in parallel (add 3 dishes at once);
// serialising cart/order mutations per user avoids lost updates and Mongoose VersionErrors.
// In-process only: fine for a single server instance, which is what we deploy.
const tails = new Map();

export function withLock(key, fn) {
  const k = String(key);
  const prev = tails.get(k) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  tails.set(k, tail);
  tail.then(() => { if (tails.get(k) === tail) tails.delete(k); });
  return run;
}

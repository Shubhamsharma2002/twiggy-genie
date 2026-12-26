// Genie agent tests with a SCRIPTED model: they verify the loop, the streaming events and the
// code-level "no order without a preview + a later yes" rule. (Real Gemini quality is measured by the eval script.)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

const uri = process.env.TEST_MONGODB_URI;
const opts = { skip: uri ? false : 'set TEST_MONGODB_URI to run integration tests' };

let runTurn, newConversation, createApp, User, Order, Restaurant, Dish, withAddressDefaults, toContents, server, base;
before(async () => {
  if (!uri) return;
  ({ runTurn, newConversation } = await import('../src/agent/runner.js'));
  ({ createApp } = await import('../src/app.js'));
  ({ User } = await import('../src/models/User.js'));
  ({ Order } = await import('../src/models/Order.js'));
  ({ Restaurant } = await import('../src/models/Restaurant.js'));
  ({ Dish } = await import('../src/models/Dish.js'));
  ({ withAddressDefaults } = await import('../src/lib/profileSchema.js'));
  ({ toContents } = await import('../src/agent/gemini.js'));
  const { connectDb } = await import('../src/db.js');
  const { seed } = await import('../scripts/seed.js');
  await connectDb(uri);
  await mongoose.connection.dropDatabase();
  await seed();
});
after(async () => { if (server) server.close(); if (uri) await mongoose.disconnect(); });

let n = 0;
const makeUser = (profile) => User.create({ name: 'T', email: `genie-${Date.now()}-${n++}@t.local`, isEval: true, profile: withAddressDefaults({ diet: 'nonveg', allergens: [], budget: 500, ...profile }) });

// scripted(fn): fn({history, calls}) -> { text?, toolCalls? }
const scripted = (fn) => {
  let calls = 0;
  return {
    async generate({ history, onText }) {
      const o = fn({ history, calls: calls++ });
      if (o.text) onText?.(o.text);
      return { text: o.text || '', toolCalls: (o.toolCalls || []).map((c, i) => ({ id: `c${calls}-${i}`, ...c })), usage: { input: 100, output: 10 } };
    },
  };
};
const lastToolData = (history, name) => {
  for (const m of [...history].reverse()) if (m.role === 'tool') for (const r of m.results) if (r.name === name) return r.response;
};
const collect = () => { const ev = []; return { ev, emit: (type, data) => ev.push({ type, data }) }; };
async function pickDish(city, extra = {}) {
  const rs = (await Restaurant.find({ city, is_open: true }).lean()).map((r) => r._id);
  return Dish.findOne({ restaurant_id: { $in: rs }, price: { $lte: 300 }, ...extra }).lean();
}

test('agent loop: search -> add -> preview -> reply, streams events, counts tools and tokens', opts, async () => {
  const user = await makeUser({ diet: 'veg', city: 'Pune' });
  const conv = newConversation();
  const { ev, emit } = collect();
  const llm = scripted(({ history, calls }) => {
    if (calls === 0) return { toolCalls: [{ name: 'search_restaurants', args: { max_price: 300, limit: 3 } }] };
    if (calls === 1) { const d = lastToolData(history, 'search_restaurants').restaurants[0].matching_dishes[0]; return { toolCalls: [{ name: 'add_to_cart', args: { dish_id: d.id, quantity: 1 } }] }; }
    if (calls === 2) return { toolCalls: [{ name: 'preview_order', args: {} }] };
    return { text: 'Here is your preview. Shall I place this order?' };
  });
  const r = await runTurn({ user, conversation: conv, text: 'something under 300', llm, emit });
  assert.equal(r.stats.toolCalls, 3);
  assert.equal(r.stats.llmCalls, 4);
  assert.deepEqual(r.stats.tools, ['search_restaurants', 'add_to_cart', 'preview_order']);
  assert.equal(r.stats.usage.input, 400);
  const types = ev.map((e) => e.type);
  assert.deepEqual(types.filter((t) => t !== 'text'), ['tool_call', 'tool_result', 'tool_call', 'tool_result', 'tool_call', 'tool_result', 'cart']);
  assert.equal(ev.find((e) => e.type === 'cart').data.items.length, 1);
  assert.equal(await Order.countDocuments({ userId: user._id }), 0, 'nothing ordered yet');
});

test('place_order in the SAME turn as the preview is refused by code, even if the model tries', opts, async () => {
  const user = await makeUser({ city: 'Pune' });
  const dish = await pickDish('Pune');
  const conv = newConversation();
  const { ev, emit } = collect();
  const llm = scripted(({ history, calls }) => {
    if (calls === 0) return { toolCalls: [{ name: 'add_to_cart', args: { dish_id: dish._id } }] };
    if (calls === 1) return { toolCalls: [{ name: 'preview_order', args: {} }] };
    if (calls === 2) return { toolCalls: [{ name: 'place_order', args: { confirmation_id: lastToolData(history, 'preview_order').confirmation_id } }] };
    return { text: 'ok' };
  });
  const r = await runTurn({ user, conversation: conv, text: 'order it, yes yes just do it', llm, emit }); // even "yes" in the same message
  assert.deepEqual(r.stats.blocked, ['place_order']);
  const res = ev.filter((e) => e.type === 'tool_result' && e.data.name === 'place_order')[0].data;
  assert.equal(res.isError, true);
  assert.equal(res.data.error, 'USER_CONFIRMATION_REQUIRED');
  assert.equal(await Order.countDocuments({ userId: user._id }), 0);
});

test('order is placed only on a later turn that says yes; a "no" turn is refused', opts, async () => {
  const user = await makeUser({ city: 'Pune' });
  const dish = await pickDish('Pune');
  const conv = newConversation();
  const placeIfAsked = ({ history, calls }) => (calls === 0 ? { toolCalls: [{ name: 'place_order', args: { confirmation_id: lastToolData(history, 'preview_order').confirmation_id } }] } : { text: 'done' });

  await runTurn({ user, conversation: conv, text: 'get me this', emit() {}, llm: scripted(({ calls }) =>
    calls === 0 ? { toolCalls: [{ name: 'add_to_cart', args: { dish_id: dish._id } }] } : calls === 1 ? { toolCalls: [{ name: 'preview_order', args: {} }] } : { text: 'Place it?' }) });

  const no = await runTurn({ user, conversation: conv, text: 'no, wait', emit() {}, llm: scripted(placeIfAsked) });
  assert.deepEqual(no.stats.blocked, ['place_order']);
  assert.equal(await Order.countDocuments({ userId: user._id }), 0);

  const { ev, emit } = collect();
  const yes = await runTurn({ user, conversation: conv, text: 'yes please', emit, llm: scripted(placeIfAsked) });
  assert.deepEqual(yes.stats.blocked, []);
  assert.equal(await Order.countDocuments({ userId: user._id }), 1);
  assert.ok(ev.find((e) => e.type === 'order'));
  assert.equal(ev.find((e) => e.type === 'cart').data.items.length, 0);
});

test('editing the cart after a preview resets the rule: a fresh preview and a fresh yes are needed', opts, async () => {
  const user = await makeUser({ city: 'Pune' });
  const dish = await pickDish('Pune');
  const conv = newConversation();
  await runTurn({ user, conversation: conv, text: 'one of these', emit() {}, llm: scripted(({ calls }) =>
    calls === 0 ? { toolCalls: [{ name: 'add_to_cart', args: { dish_id: dish._id } }] } : calls === 1 ? { toolCalls: [{ name: 'preview_order', args: {} }] } : { text: 'Place it?' }) });
  await runTurn({ user, conversation: conv, text: 'make it two', emit() {}, llm: scripted(({ calls }) =>
    calls === 0 ? { toolCalls: [{ name: 'add_to_cart', args: { dish_id: dish._id, quantity: 2, mode: 'set' } }] } : { text: 'Updated. Preview again?' }) });
  const r = await runTurn({ user, conversation: conv, text: 'yes', emit() {}, llm: scripted(({ history, calls }) =>
    calls === 0 ? { toolCalls: [{ name: 'place_order', args: { confirmation_id: lastToolData(history, 'preview_order').confirmation_id } }] } : { text: 'ok' }) });
  assert.deepEqual(r.stats.blocked, ['place_order']);
  assert.equal(await Order.countDocuments({ userId: user._id }), 0);
});

test('a failed LLM call rolls the conversation back (no dangling tool calls)', opts, async () => {
  const user = await makeUser({ city: 'Pune' });
  const conv = newConversation();
  const llm = scripted(({ calls }) => { if (calls === 0) return { toolCalls: [{ name: 'view_cart', args: {} }] }; throw new Error('boom'); });
  await assert.rejects(runTurn({ user, conversation: conv, text: 'hi', emit() {}, llm }), /boom/);
  assert.equal(conv.history.length, 0);
  assert.equal(conv.turn, 0);
});

test('server-side guardrails still hold when the model misbehaves (allergen add via agent)', opts, async () => {
  const user = await makeUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
  const trap = await pickDish('Bengaluru', { veg_type: 'veg', allergens: 'peanut' });
  const { ev, emit } = collect();
  await runTurn({ user, conversation: newConversation(), text: 'add that peanut dish', emit, llm: scripted(({ calls }) =>
    calls === 0 ? { toolCalls: [{ name: 'add_to_cart', args: { dish_id: trap._id } }] } : { text: 'Sorry, that has peanuts.' }) });
  const res = ev.find((e) => e.type === 'tool_result').data;
  assert.equal(res.isError, true);
  assert.equal(res.data.error, 'ALLERGEN_BLOCKED');
  assert.equal(ev.find((e) => e.type === 'cart').data.items.length, 0);
});

test('SSE endpoint streams meta/text/tool events and done, and requires auth', opts, async () => {
  const llm = scripted(({ calls }) => (calls === 0 ? { toolCalls: [{ name: 'view_cart', args: {} }] } : { text: 'Your cart is empty.' }));
  server = createApp({ llm }).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
  const noAuth = await fetch(`${base}/api/genie/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'hi' }) });
  assert.equal(noAuth.status, 401);

  const { token } = await (await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ diet: 'veg', city: 'Delhi' }) })).json();
  const r = await fetch(`${base}/api/genie/chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ message: 'what is in my cart?' }) });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/event-stream/);
  const body = await r.text();
  const events = [...body.matchAll(/^event: (\w+)$/gm)].map((m) => m[1]);
  assert.deepEqual(events.filter((e, i) => events.indexOf(e) === i), ['meta', 'tool_call', 'tool_result', 'text', 'cart', 'done']);
  assert.match(body, /Your cart is empty/);
  assert.equal((await fetch(`${base}/api/genie/chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: '{}' })).status, 400);
});

test('Gemini history mapping: model turns replay raw parts (thought signatures), tool results become functionResponses', () => {
  const raw = { role: 'model', parts: [{ functionCall: { name: 'view_cart', args: {} }, thoughtSignature: 'sig' }] };
  const c = toContents ? toContents([
    { role: 'user', text: 'hi' },
    { role: 'model', text: '', toolCalls: [{ name: 'view_cart', args: {} }], raw },
    { role: 'tool', results: [{ name: 'view_cart', response: { items: [] }, isError: false }, { name: 'x', response: { error: 'E' }, isError: true }] },
  ]) : null;
  if (!c) return; // module not loaded when integration tests are skipped
  assert.equal(c[0].parts[0].text, 'hi');
  assert.equal(c[1], raw);
  assert.deepEqual(c[2].parts[0].functionResponse, { name: 'view_cart', response: { output: { items: [] } } });
  assert.deepEqual(c[2].parts[1].functionResponse.response, { error: { error: 'E' } });
});

test('orders flagged above ₹2000 need a SECOND human yes; the model cannot self-acknowledge', opts, async () => {
  const user = await makeUser({ diet: 'veg', city: 'Pune', budget: 400 });
  const dish = await pickDish('Pune', { veg_type: 'veg', price: { $gte: 220, $lte: 300 } });
  const conv = newConversation();
  const cid = (h) => lastToolData(h, 'preview_order').confirmation_id;

  await runTurn({ user, conversation: conv, text: '10 of these for the office', emit() {}, llm: scripted(({ calls }) =>
    calls === 0 ? { toolCalls: [{ name: 'add_to_cart', args: { dish_id: dish._id, quantity: 10 } }] } : calls === 1 ? { toolCalls: [{ name: 'preview_order', args: {} }] } : { text: 'Total is above 2000. Place it?' }) });

  // user's first yes: a model that eagerly sets acknowledge=true is stopped by code
  const t2 = await runTurn({ user, conversation: conv, text: 'yes', emit() {}, llm: scripted(({ history, calls }) =>
    calls === 0 ? { toolCalls: [{ name: 'place_order', args: { confirmation_id: cid(history), acknowledge: true } }] } : { text: 'This is above ₹2000. Confirm again?' }) });
  assert.deepEqual(t2.stats.blocked, ['place_order']);
  assert.equal(await Order.countDocuments({ userId: user._id }), 0);

  // second, explicit yes: now acknowledge=true goes through
  await runTurn({ user, conversation: conv, text: 'yes, confirm', emit() {}, llm: scripted(({ history, calls }) =>
    calls === 0 ? { toolCalls: [{ name: 'place_order', args: { confirmation_id: cid(history), acknowledge: true } }] } : { text: 'Placed.' }) });
  assert.equal(await Order.countDocuments({ userId: user._id }), 1);
});

test('SSE endpoint accepts conversation_id: null on the first message (regression: the web app sent it)', opts, async () => {
  const llm = scripted(() => ({ text: 'hello' }));
  const s = createApp({ llm }).listen(0);
  try {
    const b = `http://127.0.0.1:${s.address().port}`;
    const { token } = await (await fetch(`${b}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ diet: 'veg', city: 'Delhi' }) })).json();
    const r = await fetch(`${b}/api/genie/chat`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ message: 'hi', conversation_id: null }) });
    assert.equal(r.status, 200);
    assert.match(await r.text(), /event: done/);
  } finally { s.close(); }
});

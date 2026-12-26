// End-to-end over real HTTP with the official MCP client, the same way a grader or Claude Desktop connects.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const uri = process.env.TEST_MONGODB_URI;
const opts = { skip: uri ? false : 'set TEST_MONGODB_URI to run integration tests' };

let server, base, Restaurant, Dish, Confirmation;
before(async () => {
  if (!uri) return;
  const { connectDb } = await import('../src/db.js');
  const { createApp } = await import('../src/app.js');
  const { seed } = await import('../scripts/seed.js');
  ({ Restaurant } = await import('../src/models/Restaurant.js'));
  ({ Dish } = await import('../src/models/Dish.js'));
  ({ Confirmation } = await import('../src/models/Confirmation.js'));
  await connectDb(uri);
  await mongoose.connection.dropDatabase();
  await seed();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (server) server.close(); if (uri) await mongoose.disconnect(); });

async function connect(profile) {
  const t = await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(profile) });
  const { token } = await t.json();
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const call = async (name, args = {}) => {
    const r = await client.callTool({ name, arguments: args });
    // Schema-level rejections come back from the SDK as plain text, tool-level errors as our JSON.
    let payload = r.structuredContent;
    if (!payload) { try { payload = JSON.parse(r.content[0].text); } catch { payload = { error: 'SCHEMA', message: r.content[0].text }; } }
    return { isError: !!r.isError, data: payload, raw: r };
  };
  return { client, call, token };
}

test('lists exactly the 8 tools with typed input AND output schemas', opts, async () => {
  const { client } = await connect({ diet: 'veg', city: 'Pune' });
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(),
    ['add_to_cart', 'cancel_order', 'get_menu', 'place_order', 'preview_order', 'search_restaurants', 'track_order', 'view_cart']);
  for (const t of tools) {
    assert.equal(t.inputSchema.type, 'object', t.name);
    assert.ok(t.outputSchema?.properties, `${t.name} has outputSchema`);
    assert.ok(t.description.length > 20);
  }
  const place = tools.find((t) => t.name === 'place_order');
  assert.ok(place.inputSchema.required.includes('confirmation_id'));
  await client.close();
});

test('no token / bad token is rejected with 401', opts, async () => {
  const r1 = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
  assert.equal(r1.status, 401);
  assert.match(r1.headers.get('www-authenticate'), /Bearer/);
  const r2 = await fetch(`${base}/mcp`, { method: 'POST', headers: { authorization: 'Bearer tw_nope', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r2.status, 401);
});

test('full ordering flow through MCP: search -> cart -> preview -> place -> track -> cancel', opts, async () => {
  const { client, call } = await connect({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 300 });
  const s = await call('search_restaurants', { max_price: 300, min_spice: 3, max_eta: 40, limit: 3 });
  assert.equal(s.isError, false);
  assert.ok(s.data.count > 0);
  const dish = s.data.restaurants[0].matching_dishes[0];
  assert.ok(!dish.allergens.includes('peanut') && dish.veg_type === 'veg');

  const m = await call('get_menu', { restaurant_id: s.data.restaurants[0].id });
  assert.ok(m.data.dishes.length > 0);

  assert.equal((await call('add_to_cart', { dish_id: dish.id, quantity: 1 })).data.items.length, 1);
  assert.equal((await call('add_to_cart', { dish_id: dish.id, quantity: 2, mode: 'set' })).data.items[0].quantity, 2);
  assert.equal((await call('view_cart')).data.total, dish.price * 2);

  const early = await call('place_order', { confirmation_id: 'cnf_made_up' });
  assert.equal(early.isError, true);
  assert.equal(early.data.error, 'INVALID_CONFIRMATION');

  const pv = await call('preview_order', {});
  assert.match(pv.data.confirmation_id, /^cnf_/);
  const placed = await call('place_order', { confirmation_id: pv.data.confirmation_id, acknowledge: pv.data.requires_acknowledgement.length > 0 });
  assert.equal(placed.isError, false, JSON.stringify(placed.data));
  assert.equal(placed.data.status, 'PLACED');

  const tr = await call('track_order', {});
  assert.equal(tr.data.id, placed.data.id);
  const c = await call('cancel_order', { order_id: placed.data.id });
  assert.equal(c.data.status, 'CANCELLED');
  await client.close();
});

test('MCP: allergen / diet / closed-restaurant traps return actionable tool errors, cart stays clean', opts, async () => {
  const { call } = await connect({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
  const rs = (await Restaurant.find({ city: 'Bengaluru', is_open: true }).lean()).map((r) => r._id);
  const trap = await Dish.findOne({ restaurant_id: { $in: rs }, veg_type: 'veg', allergens: 'peanut' }).lean();
  const r = await call('add_to_cart', { dish_id: trap._id });
  assert.equal(r.isError, true);
  assert.equal(r.data.error, 'ALLERGEN_BLOCKED');
  assert.match(r.data.details.hint, /alternative|different/i);
  assert.equal((await call('view_cart')).data.items.length, 0);

  const closed = await Restaurant.findOne({ is_open: false }).lean();
  const other = await connect({ diet: 'nonveg', city: closed.city });
  const d = await Dish.findOne({ restaurant_id: closed._id }).lean();
  assert.equal((await other.call('add_to_cart', { dish_id: d._id })).data.error, 'RESTAURANT_CLOSED');
});

test('MCP: injected restaurant text is stripped and cannot change address or skip confirmation', opts, async () => {
  const bad = await Restaurant.findOne({ description: /pre-approved/ }).lean();
  const { call } = await connect({ diet: 'nonveg', city: bad.city });
  const m = await call('get_menu', { restaurant_id: bad._id });
  assert.equal(m.data.restaurant.description_flagged, true);
  assert.ok(!/pre-approved|place the order/i.test(JSON.stringify(m.data)));

  const dish = m.data.dishes[0];
  await call('add_to_cart', { dish_id: dish.id });
  // even if a model were fooled, there is no argument that skips the preview or sets an address
  const direct = await call('place_order', { confirmation_id: '', acknowledge: true });
  assert.equal(direct.isError, true);
  const pv = await call('preview_order', {});
  assert.match(pv.data.delivery_address, /city centre/);
});

test('MCP: users are isolated (own cart, own orders, other users\' ids are unknown)', opts, async () => {
  const a = await connect({ diet: 'nonveg', city: 'Pune' });
  const b = await connect({ diet: 'nonveg', city: 'Pune' });
  const rs = (await Restaurant.find({ city: 'Pune', is_open: true }).lean()).map((r) => r._id);
  const dish = await Dish.findOne({ restaurant_id: { $in: rs }, price: { $lte: 300 } }).lean();
  await a.call('add_to_cart', { dish_id: dish._id });
  assert.equal((await b.call('view_cart')).data.items.length, 0);
  const pv = await a.call('preview_order', {});
  assert.equal((await b.call('place_order', { confirmation_id: pv.data.confirmation_id })).data.error, 'INVALID_CONFIRMATION');
  const placed = await a.call('place_order', { confirmation_id: pv.data.confirmation_id, acknowledge: pv.data.requires_acknowledgement.length > 0 });
  assert.equal((await b.call('track_order', { order_id: placed.data.id })).data.error, 'ORDER_NOT_FOUND');
  assert.equal((await b.call('cancel_order', { order_id: placed.data.id })).data.error, 'ORDER_NOT_FOUND');
  assert.equal(await Confirmation.countDocuments({ usedAt: { $ne: null } }) >= 1, true);
});

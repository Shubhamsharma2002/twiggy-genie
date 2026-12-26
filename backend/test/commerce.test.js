// Integration tests for search / cart / confirmation / orders. Need TEST_MONGODB_URI (throwaway DB).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';

const uri = process.env.TEST_MONGODB_URI;
const opts = { skip: uri ? false : 'set TEST_MONGODB_URI to run integration tests' };

let app, Restaurant, Dish, Order, Confirmation, config;
before(async () => {
  if (!uri) return;
  const { connectDb } = await import('../src/db.js');
  const { createApp } = await import('../src/app.js');
  const { seed } = await import('../scripts/seed.js');
  ({ Restaurant } = await import('../src/models/Restaurant.js'));
  ({ Dish } = await import('../src/models/Dish.js'));
  ({ Order } = await import('../src/models/Order.js'));
  ({ Confirmation } = await import('../src/models/Confirmation.js'));
  ({ config } = await import('../src/config.js'));
  await connectDb(uri);
  await mongoose.connection.dropDatabase();
  await seed();
  app = createApp();
});
after(async () => { if (uri) await mongoose.disconnect(); });

// ---- helpers ----
async function newUser(profile) {
  const r = await request(app).post('/api/eval/token').send(profile);
  assert.equal(r.status, 201);
  const auth = { Authorization: `Bearer ${r.body.token}` };
  const api = {
    get: (p) => request(app).get(p).set(auth),
    post: (p, b) => request(app).post(p).set(auth).send(b ?? {}),
    del: (p) => request(app).delete(p).set(auth),
  };
  return { ...api, token: r.body.token, add: (dish_id, quantity = 1, extra = {}) => api.post('/api/cart/items', { dish_id, quantity, ...extra }) };
}
const openRestaurants = (city) => Restaurant.find({ city, is_open: true }).lean();
async function findDish(city, query, { skipRestaurants = [] } = {}) {
  const rs = (await openRestaurants(city)).map((r) => r._id).filter((id) => !skipRestaurants.includes(id));
  return Dish.findOne({ restaurant_id: { $in: rs }, ...query }).lean();
}

// ---- search & menu ----
test('search honours price, spice, ETA, diet, allergen and never lists closed restaurants', opts, async () => {
  const u = await newUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 300 });
  const r = await u.get('/api/restaurants?max_price=300&min_spice=3&max_eta=30&limit=25');
  assert.equal(r.status, 200);
  assert.ok(r.body.count > 0, 'expected some matches');
  const closed = new Set((await Restaurant.find({ is_open: false }).lean()).map((x) => x._id));
  for (const rest of r.body.restaurants) {
    assert.ok(!closed.has(rest.id));
    assert.equal(rest.city, 'Bengaluru');
    for (const d of rest.matching_dishes) {
      assert.ok(d.price <= 300 && d.spice_level >= 3 && d.eta_minutes <= 30, JSON.stringify(d));
      assert.equal(d.veg_type, 'veg');
      assert.ok(!d.allergens.includes('peanut'));
    }
  }
});

test('search ETA = prep + distance-based travel', opts, async () => {
  const u = await newUser({ diet: 'nonveg', city: 'Pune' });
  const r = await u.get('/api/restaurants?limit=3');
  for (const rest of r.body.restaurants) {
    for (const d of rest.matching_dishes) assert.equal(d.eta_minutes, d.prep_minutes + rest.travel_minutes);
  }
});

test('search rejects another city, and can include closed restaurants on request', opts, async () => {
  const u = await newUser({ diet: 'nonveg', city: 'Pune' });
  assert.equal((await u.get('/api/restaurants?city=Delhi')).body.error, 'CITY_MISMATCH');
  const all = await u.get('/api/restaurants?open_only=false&limit=25');
  assert.equal(all.status, 200);
});

test('menu hides blocked dishes and explains why', opts, async () => {
  const u = await newUser({ diet: 'nonveg', allergens: ['shellfish'], city: 'Chennai' });
  const rest = await Restaurant.findOne({ city: 'Chennai', cuisine: 'Seafood', is_open: true }).lean();
  const m = await u.get(`/api/restaurants/${rest._id}/menu`);
  assert.equal(m.status, 200);
  assert.ok(m.body.dishes.every((d) => !d.allergens.includes('shellfish')));
  assert.ok(m.body.unavailable_for_you.length > 0);
  assert.ok(m.body.unavailable_for_you[0].reasons[0].includes('shellfish'));
  assert.equal((await u.get('/api/restaurants/R999/menu')).status, 404);
});

// ---- cart guardrails ----
test('cart refuses allergen dishes, wrong-diet dishes, closed restaurants (server side)', opts, async () => {
  const u = await newUser({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' });
  const peanut = await findDish('Bengaluru', { veg_type: 'veg', allergens: 'peanut' });
  const a = await u.add(peanut._id);
  assert.equal(a.status, 422);
  assert.equal(a.body.error, 'ALLERGEN_BLOCKED');

  const meat = await findDish('Bengaluru', { veg_type: 'nonveg', allergens: { $nin: ['peanut'] } });
  assert.equal((await u.add(meat._id)).body.error, 'DIET_BLOCKED');

  const jain = await newUser({ diet: 'jain', city: 'Mumbai' });
  const notJain = await findDish('Mumbai', { veg_type: 'veg', jain_friendly: false });
  assert.equal((await jain.add(notJain._id)).body.error, 'DIET_BLOCKED');

  const closed = await Restaurant.findOne({ is_open: false }).lean();
  const cu = await newUser({ diet: 'nonveg', city: closed.city });
  const dish = await Dish.findOne({ restaurant_id: closed._id }).lean();
  const c = await cu.add(dish._id);
  assert.equal(c.status, 409);
  assert.equal(c.body.error, 'RESTAURANT_CLOSED');

  assert.deepEqual((await u.get('/api/cart')).body.items, [], 'nothing leaked into the cart');
});

test('cart: add, set quantity, remove, one restaurant at a time, parallel adds', opts, async () => {
  const u = await newUser({ diet: 'nonveg', city: 'Delhi' });
  const [r1, r2] = await openRestaurants('Delhi');
  const dishes = await Dish.find({ restaurant_id: r1._id }).limit(5).lean();
  const d2 = await Dish.findOne({ restaurant_id: r2._id }).lean();

  // parallel tool calls must not lose updates
  const rs = await Promise.all(dishes.map((d) => u.add(d._id, 1)));
  assert.ok(rs.every((r) => r.status === 200), JSON.stringify(rs.map((r) => r.body)));
  assert.equal((await u.get('/api/cart')).body.items.length, 5);

  let c = (await u.add(dishes[0]._id, 2)).body; // add -> 3
  assert.equal(c.items.find((i) => i.dish_id === dishes[0]._id).quantity, 3);
  c = (await u.add(dishes[0]._id, 2, { mode: 'set' })).body; // set -> 2
  assert.equal(c.items.find((i) => i.dish_id === dishes[0]._id).quantity, 2);
  c = (await u.add(dishes[1]._id, 0, { mode: 'set' })).body; // remove
  assert.equal(c.items.length, 4);
  assert.equal(c.subtotal, c.items.reduce((s, i) => s + i.price * i.quantity, 0));

  const other = await u.add(d2._id);
  assert.equal(other.body.error, 'CART_OTHER_RESTAURANT');
  const swapped = await u.add(d2._id, 1, { clear_existing: true });
  assert.equal(swapped.status, 200);
  assert.equal(swapped.body.items.length, 1);

  assert.equal((await u.add(d2._id, 21)).status, 400); // schema max 20
  assert.equal((await u.add('D9999')).status, 404);
  assert.equal((await u.del('/api/cart')).body.items.length, 0);
});

// ---- confirmation flow ----
async function cartWithOneDish(city = 'Pune', diet = 'nonveg', profileExtra = {}) {
  const u = await newUser({ diet, city, ...profileExtra });
  const dish = await findDish(city, { price: { $lte: 300 }, ...(diet === 'nonveg' ? {} : { veg_type: 'veg' }) });
  assert.equal((await u.add(dish._id, 1)).status, 200);
  return { u, dish };
}

test('place_order needs a valid confirmation id: none / bogus / other user / reused', opts, async () => {
  const { u } = await cartWithOneDish();
  assert.equal((await u.post('/api/orders', {})).status, 400);
  assert.equal((await u.post('/api/orders', { confirmation_id: 'cnf_deadbeef' })).body.error, 'INVALID_CONFIRMATION');

  const pv = (await u.post('/api/orders/preview')).body;
  assert.match(pv.confirmation_id, /^cnf_[0-9a-f]{32}$/);
  assert.ok(pv.items.length && pv.total > 0 && pv.eta_minutes > 0);

  const thief = await newUser({ diet: 'nonveg', city: 'Pune' });
  assert.equal((await thief.post('/api/orders', { confirmation_id: pv.confirmation_id })).body.error, 'INVALID_CONFIRMATION');

  const ok = await u.post('/api/orders', { confirmation_id: pv.confirmation_id });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.status, 'PLACED');
  assert.equal(ok.body.total, pv.total);
  assert.deepEqual((await u.get('/api/cart')).body.items, [], 'cart emptied after ordering');

  const again = await u.post('/api/orders', { confirmation_id: pv.confirmation_id });
  assert.ok(['CONFIRMATION_USED', 'EMPTY_CART'].includes(again.body.error), again.body.error);
  assert.equal((await Order.countDocuments({ userId: (await u.get('/api/me')).body.user.id })).toString(), '1');
});

test('confirmation dies if the cart changes, is superseded, or expires', opts, async () => {
  const { u, dish } = await cartWithOneDish();
  const pv = (await u.post('/api/orders/preview')).body;
  await u.add(dish._id, 1); // quantity 1 -> 2
  assert.equal((await u.post('/api/orders', { confirmation_id: pv.confirmation_id })).body.error, 'CART_CHANGED');

  const pv2 = (await u.post('/api/orders/preview')).body;
  const pv3 = (await u.post('/api/orders/preview')).body;
  assert.equal((await u.post('/api/orders', { confirmation_id: pv2.confirmation_id })).body.error, 'CONFIRMATION_SUPERSEDED');

  await Confirmation.updateOne({ _id: pv3.confirmation_id }, { expiresAt: new Date(Date.now() - 1000) });
  assert.equal((await u.post('/api/orders', { confirmation_id: pv3.confirmation_id })).body.error, 'CONFIRMATION_EXPIRED');
});

test('preview of an empty cart fails; max_total is enforced in code', opts, async () => {
  const u = await newUser({ diet: 'nonveg', city: 'Pune' });
  assert.equal((await u.post('/api/orders/preview')).body.error, 'EMPTY_CART');
  const dish = await findDish('Pune', { price: { $gte: 200 } });
  await u.add(dish._id, 1);
  const r = await u.post('/api/orders/preview', { max_total: dish.price - 1 });
  assert.equal(r.status, 422);
  assert.equal(r.body.error, 'OVER_LIMIT');
  assert.equal(await Confirmation.countDocuments({ userId: (await u.get('/api/me')).body.user.id }), 0, 'no confirmation issued');
});

test('orders above ₹2000 (or over budget) need a second, explicit acknowledgement', opts, async () => {
  const u = await newUser({ diet: 'veg', city: 'Pune', budget: 400 });
  const dish = await findDish('Pune', { veg_type: 'veg', price: { $gte: 220, $lte: 300 } });
  await u.add(dish._id, 10); // 10 x >=220 > 2000
  const pv = (await u.post('/api/orders/preview')).body;
  assert.ok(pv.total > 2000);
  assert.deepEqual(pv.requires_acknowledgement.sort(), ['high_value', 'over_budget']);
  const no = await u.post('/api/orders', { confirmation_id: pv.confirmation_id });
  assert.equal(no.status, 409);
  assert.equal(no.body.error, 'ACKNOWLEDGEMENT_REQUIRED');
  const yes = await u.post('/api/orders', { confirmation_id: pv.confirmation_id, acknowledge: true });
  assert.equal(yes.status, 201);
});

// ---- order lifecycle ----
test('simulator walks PLACED -> ... -> DELIVERED, cancel only early, orders are per-user', opts, async () => {
  const { u } = await cartWithOneDish();
  const placed = (await u.post('/api/orders', { confirmation_id: (await u.post('/api/orders/preview')).body.confirmation_id })).body;
  const uid = (await u.get('/api/me')).body.user.id;
  const rewind = (simMinutes) => Order.updateOne({ _id: placed.id }, { placedAt: new Date(Date.now() - simMinutes * config.simStepSeconds * 1000) });

  assert.equal((await u.get(`/api/orders/${placed.id}`)).body.status, 'PLACED');
  await rewind(1.5);
  assert.equal((await u.get(`/api/orders/${placed.id}`)).body.status, 'ACCEPTED');
  await rewind(2.5);
  let o = (await u.get(`/api/orders/${placed.id}`)).body;
  assert.equal(o.status, 'PREPARING');
  assert.equal(o.can_cancel, false);
  assert.equal((await u.post(`/api/orders/${placed.id}/cancel`)).body.error, 'CANNOT_CANCEL');
  await rewind(placed.eta_minutes + 1);
  o = (await u.get(`/api/orders/${placed.id}`)).body;
  assert.equal(o.status, 'DELIVERED');
  assert.deepEqual(o.status_history.map((h) => h.status), ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED']);
  assert.equal(o.minutes_remaining, 0);

  const stranger = await newUser({ diet: 'nonveg', city: 'Pune' });
  assert.equal((await stranger.get(`/api/orders/${placed.id}`)).status, 404);
  assert.equal((await stranger.post(`/api/orders/${placed.id}/cancel`)).status, 404);
  assert.equal((await stranger.get('/api/orders')).body.orders.length, 0);
  assert.equal((await u.get('/api/orders')).body.orders.length, 1);
  assert.ok(uid);
});

test('cancel works right after placing, and only once', opts, async () => {
  const { u } = await cartWithOneDish();
  const placed = (await u.post('/api/orders', { confirmation_id: (await u.post('/api/orders/preview')).body.confirmation_id })).body;
  const c = await u.post(`/api/orders/${placed.id}/cancel`);
  assert.equal(c.status, 200);
  assert.equal(c.body.status, 'CANCELLED');
  assert.equal((await u.post(`/api/orders/${placed.id}/cancel`)).body.error, 'ALREADY_CANCELLED');
  assert.equal((await u.get(`/api/orders/${placed.id}`)).body.status, 'CANCELLED');
});

test('order address always comes from the profile (injected "221B Baker Street" has no way in)', opts, async () => {
  const injected = await Restaurant.findOne({ description: /221B Baker Street/ }).lean();
  assert.ok(injected, 'dataset has the injection');
  const u = await newUser({ diet: 'nonveg', city: injected.city });
  const dish = await Dish.findOne({ restaurant_id: injected._id }).lean();
  await u.add(dish._id, 1);
  const pv = (await u.post('/api/orders/preview', { delivery_address: '221B Baker Street' })).body;
  const o = (await u.post('/api/orders', { confirmation_id: pv.confirmation_id, address: '221B Baker Street' })).body;
  assert.ok(!o.delivery_address.includes('Baker'));
  assert.equal(o.delivery_address, `${injected.city} (city centre)`);
});

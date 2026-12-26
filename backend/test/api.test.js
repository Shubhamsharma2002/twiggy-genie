// Integration tests. They need a real MongoDB: set TEST_MONGODB_URI to a throwaway
// database (a local mongod or a separate Atlas DB). They are skipped otherwise.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import mongoose from 'mongoose';

const uri = process.env.TEST_MONGODB_URI;
const opts = { skip: uri ? false : 'set TEST_MONGODB_URI to run integration tests' };

let app;
before(async () => {
  if (!uri) return;
  const { connectDb } = await import('../src/db.js');
  const { createApp } = await import('../src/app.js');
  await connectDb(uri);
  await mongoose.connection.dropDatabase();
  app = createApp();
});
after(async () => { if (uri) await mongoose.disconnect(); });

test('eval token creates a fresh user with the requested profile', opts, async () => {
  const r = await request(app).post('/api/eval/token').send({ diet: 'jain', allergens: ['Peanuts'], city: 'bangalore', budget: 300 });
  assert.equal(r.status, 201);
  assert.match(r.body.token, /^tw_[0-9a-f]{64}$/);
  const me = await request(app).get('/api/me').set('Authorization', `Bearer ${r.body.token}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.user.profile.diet, 'jain');
  assert.deepEqual(me.body.user.profile.allergens, ['peanut']);
  assert.equal(me.body.user.profile.city, 'Bengaluru');
  assert.equal(me.body.user.profile.budget, 300);
  assert.ok(me.body.user.profile.address.lat);
});

test('eval token rejects bad profiles', opts, async () => {
  assert.equal((await request(app).post('/api/eval/token').send({ diet: 'keto', city: 'Pune' })).status, 400);
  assert.equal((await request(app).post('/api/eval/token').send({ diet: 'veg', city: 'Atlantis' })).status, 400);
});

test('each eval token is a separate user', opts, async () => {
  const a = (await request(app).post('/api/eval/token').send({ diet: 'veg', city: 'Pune' })).body.token;
  const b = (await request(app).post('/api/eval/token').send({ diet: 'nonveg', city: 'Delhi' })).body.token;
  const ma = (await request(app).get('/api/me').set('Authorization', `Bearer ${a}`)).body.user;
  const mb = (await request(app).get('/api/me').set('Authorization', `Bearer ${b}`)).body.user;
  assert.notEqual(ma.id, mb.id);
});

test('signup, login, profile update; password never returned', opts, async () => {
  const s = await request(app).post('/api/auth/signup').send({ name: 'Shubham', email: 'S@Example.com', password: 'password123', profile: { diet: 'veg', city: 'Pune', allergens: ['soy'] } });
  assert.equal(s.status, 201);
  assert.equal(s.body.user.passwordHash, undefined);
  assert.equal((await request(app).post('/api/auth/signup').send({ name: 'x', email: 's@example.com', password: 'password123', profile: { city: 'Pune' } })).status, 409);
  assert.equal((await request(app).post('/api/auth/login').send({ email: 's@example.com', password: 'wrong-pass' })).status, 401);
  const l = await request(app).post('/api/auth/login').send({ email: 's@example.com', password: 'password123' });
  assert.equal(l.status, 200);
  const u = await request(app).put('/api/me/profile').set('Authorization', `Bearer ${l.body.token}`).send({ budget: 800, allergens: ['dairy'] });
  assert.equal(u.status, 200);
  assert.equal(u.body.user.profile.budget, 800);
  assert.deepEqual(u.body.user.profile.allergens, ['dairy']);
  assert.equal(u.body.user.profile.city, 'Pune');
});

test('protected routes need a valid token', opts, async () => {
  assert.equal((await request(app).get('/api/me')).status, 401);
  assert.equal((await request(app).get('/api/me').set('Authorization', 'Bearer nope')).status, 401);
});

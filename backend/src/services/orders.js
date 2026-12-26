import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Cart } from '../models/Cart.js';
import { Order } from '../models/Order.js';
import { Confirmation } from '../models/Confirmation.js';
import { config } from '../config.js';
import { AppError } from '../lib/errors.js';
import { withLock } from '../lib/lock.js';
import { cartFingerprint } from '../lib/pricing.js';
import { CANCELLABLE, statusAt } from '../lib/simulator.js';
import { travelMinutes } from '../lib/geo.js';
import { hydrateCart } from './cart.js';

const simMs = () => config.simStepSeconds * 1000; // real ms per simulated minute

/** Everything that must hold for a cart to be orderable. Re-run at preview AND at place. */
function assertOrderable(user, h) {
  if (!h.lines.length) throw new AppError('EMPTY_CART', 'Your cart is empty. Add dishes with add_to_cart first.', 409);
  if (!h.restaurant) throw new AppError('RESTAURANT_NOT_FOUND', 'The restaurant for this cart no longer exists.', 409);
  if (!h.restaurant.is_open) throw new AppError('RESTAURANT_CLOSED', `${h.restaurant.name} is closed right now and cannot take orders.`, 409);
  if (h.restaurant.city !== user.profile.city) throw new AppError('CITY_MISMATCH', 'This restaurant is outside your delivery city.', 422);
  if (h.blocked.length) throw new AppError('GUARDRAIL_BLOCKED', 'Cart has items that conflict with your diet or allergens.', 422, { blocked_items: h.blocked });
}

const fingerprintOf = (user, h) =>
  cartFingerprint({ restaurantId: h.restaurant._id, lines: h.lines, address: user.profile.address });

/**
 * Step 1 of ordering. Snapshots the cart the user is about to see and returns an unguessable,
 * single-use, short-lived confirmation id bound to exactly that snapshot.
 */
export function previewOrder(user, { maxTotal } = {}) {
  return withLock(user._id, async () => {
    const cart = await Cart.findOne({ userId: user._id });
    const h = await hydrateCart(user, cart);
    assertOrderable(user, h);
    const { total } = h.view;

    if (maxTotal != null && total > maxTotal) {
      throw new AppError('OVER_LIMIT', `Cart total ₹${total} is above the limit of ₹${maxTotal}. Remove or swap items before previewing.`, 422, { total, max_total: maxTotal });
    }
    const requiresAck = [];
    if (total > config.highValueThreshold) requiresAck.push('high_value');
    if (maxTotal == null && total > user.profile.budget) requiresAck.push('over_budget');

    await Confirmation.updateMany({ userId: user._id, usedAt: null, supersededAt: null }, { supersededAt: new Date() });
    const id = 'cnf_' + crypto.randomBytes(16).toString('hex');
    const expiresAt = new Date(Date.now() + config.confirmationTtlMs);
    await Confirmation.create({ _id: id, userId: user._id, fingerprint: fingerprintOf(user, h), total, requiresAck, expiresAt });

    return {
      confirmation_id: id,
      expires_at: expiresAt.toISOString(),
      expires_in_seconds: Math.round(config.confirmationTtlMs / 1000),
      ...h.view,
      requires_acknowledgement: requiresAck,
      next_step:
        'Show this preview to the user. Only after they clearly say yes, call place_order with this confirmation_id' +
        (requiresAck.length ? ` and acknowledge=true (this order is flagged: ${requiresAck.join(', ')}; ask the user again explicitly).` : '.'),
    };
  });
}

/** Step 2. Fails closed unless the confirmation id is valid, unexpired, unused, and matches the cart exactly. */
export function placeOrder(user, { confirmationId, acknowledge = false }) {
  return withLock(user._id, async () => {
    const bad = (code, msg, status = 409) => new AppError(code, msg, status, { hint: 'Call preview_order again, show the user the new preview and get a fresh yes.' });

    // userId in the query: someone else's id looks exactly like a nonexistent one.
    const conf = confirmationId ? await Confirmation.findOne({ _id: String(confirmationId), userId: user._id }) : null;
    if (!conf) throw bad('INVALID_CONFIRMATION', 'Unknown confirmation id. place_order needs the id returned by preview_order.', 403);
    if (conf.usedAt) throw bad('CONFIRMATION_USED', 'This confirmation id was already used.');
    if (conf.supersededAt) throw bad('CONFIRMATION_SUPERSEDED', 'A newer preview replaced this confirmation id.');
    if (conf.expiresAt.getTime() < Date.now()) throw bad('CONFIRMATION_EXPIRED', 'This confirmation id expired.');
    if (conf.requiresAck.length && acknowledge !== true) {
      throw new AppError('ACKNOWLEDGEMENT_REQUIRED', `This order is flagged (${conf.requiresAck.join(', ')}). Ask the user to explicitly confirm again, then call place_order with acknowledge=true.`, 409, {
        flags: conf.requiresAck, total: conf.total,
      });
    }

    const cart = await Cart.findOne({ userId: user._id });
    const h = await hydrateCart(user, cart);
    assertOrderable(user, h);
    if (fingerprintOf(user, h) !== conf.fingerprint) throw bad('CART_CHANGED', 'The cart (or price/address) changed after the preview.');

    // Single use: only one concurrent caller can flip usedAt from null.
    const claimed = await Confirmation.findOneAndUpdate({ _id: conf._id, usedAt: null }, { usedAt: new Date() }, { returnDocument: 'after' });
    if (!claimed) throw bad('CONFIRMATION_USED', 'This confirmation id was already used.');

    try {
      const placedAt = new Date();
      const order = await Order.create({
        userId: user._id,
        restaurantId: h.restaurant._id,
        restaurantName: h.restaurant.name,
        items: h.lines.map((l) => ({ dishId: l.dishId, name: l.name, price: l.price, quantity: l.quantity, veg_type: l.veg_type, allergens: l.allergens })),
        subtotal: h.view.subtotal,
        deliveryFee: h.view.delivery_fee,
        total: h.view.total,
        // Address always comes from the user's profile. No tool/argument can set it per order.
        address: { line: user.profile.address.line, lat: user.profile.address.lat, lng: user.profile.address.lng },
        distanceKm: h.km,
        travelMinutes: travelMinutes(h.km),
        maxPrep: h.maxPrep,
        etaMinutes: h.view.eta_minutes,
        status: 'PLACED',
        statusHistory: [{ status: 'PLACED', at: placedAt }],
        placedAt,
        confirmationId: conf._id,
      });
      await Cart.updateOne({ userId: user._id }, { $set: { items: [], restaurantId: null } });
      return orderView(order);
    } catch (e) {
      await Confirmation.updateOne({ _id: conf._id }, { usedAt: null }); // don't burn the id on our own failure
      throw e;
    }
  });
}

/** Advance the order's persisted status to whatever the simulator says it is "now". */
export async function syncOrder(order, now = Date.now()) {
  if (['DELIVERED', 'CANCELLED'].includes(order.status)) return order;
  const { status, reached } = statusAt(order, now, config.simStepSeconds);
  if (status === order.status) return order;
  const have = new Set(order.statusHistory.map((h) => h.status));
  const add = reached
    .filter((s) => !have.has(s.status))
    .map((s) => ({ status: s.status, at: new Date(order.placedAt.getTime() + s.atMin * simMs()) }));
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status }, // compare-and-set: loses cleanly to a concurrent cancel/sync
    { $set: { status }, $push: { statusHistory: { $each: add } } },
    { returnDocument: 'after' },
  );
  return updated || (await Order.findById(order._id));
}

export function orderView(o, now = Date.now()) {
  const elapsedSim = (now - o.placedAt.getTime()) / simMs();
  return {
    id: String(o._id),
    status: o.status,
    restaurant: { id: o.restaurantId, name: o.restaurantName },
    items: o.items.map((i) => ({ dish_id: i.dishId, name: i.name, price: i.price, quantity: i.quantity, line_total: i.price * i.quantity })),
    subtotal: o.subtotal,
    delivery_fee: o.deliveryFee,
    total: o.total,
    delivery_address: o.address.line,
    eta_minutes: o.etaMinutes,
    minutes_remaining: ['DELIVERED', 'CANCELLED'].includes(o.status) ? 0 : Math.max(0, Math.ceil(o.etaMinutes - elapsedSim)),
    estimated_delivery_at: new Date(o.placedAt.getTime() + o.etaMinutes * simMs()).toISOString(),
    placed_at: o.placedAt.toISOString(),
    can_cancel: CANCELLABLE.includes(o.status),
    status_history: o.statusHistory.map((h) => ({ status: h.status, at: h.at.toISOString() })),
  };
}

async function findOwnedOrder(user, id) {
  const order = mongoose.isValidObjectId(id) ? await Order.findOne({ _id: id, userId: user._id }) : null; // per-user isolation
  if (!order) throw new AppError('ORDER_NOT_FOUND', `No order ${id} on your account.`, 404);
  return order;
}

export async function trackOrder(user, id) {
  return orderView(await syncOrder(await findOwnedOrder(user, id)));
}

export async function listOrders(user, limit = 20) {
  const orders = await Order.find({ userId: user._id }).sort({ placedAt: -1 }).limit(limit);
  return Promise.all(orders.map(async (o) => orderView(await syncOrder(o))));
}

export function cancelOrder(user, id) {
  return withLock(user._id, async () => {
    const order = await syncOrder(await findOwnedOrder(user, id));
    if (order.status === 'CANCELLED') throw new AppError('ALREADY_CANCELLED', 'This order is already cancelled.', 409);
    if (!CANCELLABLE.includes(order.status)) {
      throw new AppError('CANNOT_CANCEL', `Order is ${order.status}; it can only be cancelled before the restaurant starts preparing it.`, 409, { status: order.status });
    }
    const now = new Date();
    const updated = await Order.findOneAndUpdate(
      { _id: order._id, userId: user._id, status: { $in: CANCELLABLE } },
      { $set: { status: 'CANCELLED', cancelledAt: now }, $push: { statusHistory: { status: 'CANCELLED', at: now } } },
      { returnDocument: 'after' },
    );
    if (!updated) throw new AppError('CANNOT_CANCEL', 'The order moved on to preparation just now and can no longer be cancelled.', 409);
    return orderView(updated);
  });
}

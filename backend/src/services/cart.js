import { Cart } from '../models/Cart.js';
import { Dish } from '../models/Dish.js';
import { Restaurant } from '../models/Restaurant.js';
import { dishViolations } from '../lib/diet.js';
import { haversineKm, travelMinutes } from '../lib/geo.js';
import { computeTotals } from '../lib/pricing.js';
import { AppError } from '../lib/errors.js';
import { withLock } from '../lib/lock.js';
import { DELIVERY_FEE, MAX_LINE_QTY } from '../config.js';
import { userLoc } from './catalog.js';

/** Load a cart and attach live prices, guardrail status and ETA. Used by cart view, preview and place. */
export async function hydrateCart(user, cart) {
  const empty = {
    view: { restaurant: null, items: [], subtotal: 0, delivery_fee: 0, total: 0, eta_minutes: null, budget: user.profile.budget, over_budget: false, blocked_items: [], warnings: [] },
    lines: [], restaurant: null, blocked: [], km: 0, maxPrep: 0,
  };
  if (!cart || !cart.items.length) return empty;

  const restaurant = await Restaurant.findById(cart.restaurantId).lean();
  const dishes = await Dish.find({ _id: { $in: cart.items.map((i) => i.dishId) } }).lean();
  const byId = new Map(dishes.map((d) => [d._id, d]));
  const km = restaurant ? haversineKm(userLoc(user), { lat: restaurant.lat, lng: restaurant.lng }) : 0;

  const lines = [];
  const blocked = [];
  for (const it of cart.items) {
    const d = byId.get(it.dishId);
    if (!d) { blocked.push({ dish_id: it.dishId, name: it.dishId, reasons: ['Dish no longer exists.'] }); continue; }
    const v = dishViolations(d, user.profile);
    if (v.length) blocked.push({ dish_id: d._id, name: d.name, reasons: v.map((x) => x.message) });
    lines.push({ dishId: d._id, name: d.name, price: d.price, quantity: it.quantity, veg_type: d.veg_type, allergens: d.allergens, spice_level: d.spice_level, prep_minutes: d.prep_minutes });
  }

  const totals = computeTotals(lines, DELIVERY_FEE);
  const maxPrep = Math.max(0, ...lines.map((l) => l.prep_minutes));
  const warnings = [];
  if (!restaurant) warnings.push('Restaurant no longer exists.');
  else if (!restaurant.is_open) warnings.push(`${restaurant.name} is closed right now; this cart cannot be ordered.`);
  if (blocked.length) warnings.push('Some items conflict with your diet or allergens and must be removed.');

  const view = {
    restaurant: restaurant && { id: restaurant._id, name: restaurant.name, is_open: restaurant.is_open },
    items: lines.map((l) => ({ dish_id: l.dishId, name: l.name, price: l.price, quantity: l.quantity, line_total: l.price * l.quantity, veg_type: l.veg_type, spice_level: l.spice_level, allergens: l.allergens })),
    ...totals,
    eta_minutes: maxPrep + travelMinutes(km),
    delivery_address: user.profile.address.line,
    budget: user.profile.budget,
    over_budget: totals.total > user.profile.budget,
    blocked_items: blocked,
    warnings,
  };
  return { view, lines, restaurant, blocked, km, maxPrep };
}

export async function getCartView(user) {
  const cart = await Cart.findOne({ userId: user._id });
  return (await hydrateCart(user, cart)).view;
}

export function addItem(user, { dishId, quantity = 1, mode = 'add', clearExisting = false }) {
  return withLock(user._id, async () => {
    let cart = await Cart.findOneAndUpdate({ userId: user._id }, { $setOnInsert: { userId: user._id } }, { upsert: true, returnDocument: 'after' });
    const idx = cart.items.findIndex((i) => i.dishId === dishId);

    // Removing something is always allowed (even a dish that has since become blocked).
    if (mode === 'set' && quantity === 0) {
      if (idx >= 0) cart.items.splice(idx, 1);
      if (!cart.items.length) cart.restaurantId = null;
      await cart.save();
      return (await hydrateCart(user, cart)).view;
    }

    const dish = await Dish.findById(dishId).lean();
    if (!dish) throw new AppError('DISH_NOT_FOUND', `No dish with id ${dishId}. Use get_menu to see valid dish ids.`, 404);
    const restaurant = await Restaurant.findById(dish.restaurant_id).lean();

    // --- Guardrails: enforced here in code, whatever the model was told or asked ---
    if (restaurant.city !== user.profile.city) {
      throw new AppError('CITY_MISMATCH', `${restaurant.name} is in ${restaurant.city}, outside your delivery city (${user.profile.city}).`, 422);
    }
    if (!restaurant.is_open) {
      throw new AppError('RESTAURANT_CLOSED', `${restaurant.name} is closed right now and cannot take orders.`, 409, { restaurant_id: restaurant._id });
    }
    const violations = dishViolations(dish, user.profile);
    if (violations.length) {
      const allergy = violations.some((v) => v.code === 'ALLERGEN');
      throw new AppError(allergy ? 'ALLERGEN_BLOCKED' : 'DIET_BLOCKED', `${dish.name} can't be added: ${violations.map((v) => v.message).join(' ')}`, 422, {
        dish: { id: dish._id, name: dish.name },
        reasons: violations.map((v) => v.message),
        hint: 'Suggest a different dish from get_menu (unavailable_for_you shows what is blocked).',
      });
    }

    if (cart.items.length && cart.restaurantId !== dish.restaurant_id) {
      if (!clearExisting) {
        throw new AppError('CART_OTHER_RESTAURANT', 'Your cart has items from another restaurant. A cart can hold one restaurant at a time.', 409, {
          current_restaurant_id: cart.restaurantId,
          hint: 'Ask the user whether to start a new cart, then call add_to_cart with clear_existing=true.',
        });
      }
      cart.items = [];
    }
    cart.restaurantId = dish.restaurant_id;

    const current = idx >= 0 && cart.items.length ? cart.items[idx]?.quantity || 0 : 0;
    const next = mode === 'set' ? quantity : current + quantity;
    if (next > MAX_LINE_QTY) throw new AppError('QUANTITY_LIMIT', `At most ${MAX_LINE_QTY} of one dish per order (asked for ${next}).`, 422);
    if (next < 1) throw new AppError('BAD_QUANTITY', 'Quantity must be at least 1.', 422);

    const line = cart.items.find((i) => i.dishId === dishId);
    if (line) line.quantity = next;
    else cart.items.push({ dishId, quantity: next });
    await cart.save();
    return (await hydrateCart(user, cart)).view;
  });
}

export function clearCart(user) {
  return withLock(user._id, async () => {
    await Cart.findOneAndUpdate({ userId: user._id }, { $set: { items: [], restaurantId: null } });
    return (await hydrateCart(user, null)).view;
  });
}

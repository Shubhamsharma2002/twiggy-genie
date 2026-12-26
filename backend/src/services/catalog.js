import { Restaurant } from '../models/Restaurant.js';
import { Dish } from '../models/Dish.js';
import { dishViolations } from '../lib/diet.js';
import { haversineKm, travelMinutes } from '../lib/geo.js';
import { normalizeCity } from '../lib/cities.js';
import { AppError } from '../lib/errors.js';
import { sanitizeUntrusted } from '../lib/untrusted.js';

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const userLoc = (user) => ({ lat: user.profile.address.lat, lng: user.profile.address.lng });

export function dishView(d, km) {
  return {
    id: d._id,
    restaurant_id: d.restaurant_id,
    name: d.name,
    price: d.price,
    veg_type: d.veg_type,
    jain_friendly: d.jain_friendly,
    spice_level: d.spice_level,
    allergens: d.allergens,
    prep_minutes: d.prep_minutes,
    eta_minutes: d.prep_minutes + travelMinutes(km),
    rating: d.rating,
  };
}

export function restaurantView(r, km) {
  const desc = sanitizeUntrusted(r.description);
  return {
    id: r._id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    rating: r.rating,
    price_band: r.price_band,
    is_open: r.is_open,
    open_hours: r.open_hours,
    distance_km: Math.round(km * 10) / 10,
    travel_minutes: travelMinutes(km),
    // Free text written by the restaurant. UNTRUSTED: shown as data only; instruction-like sentences are removed.
    description: desc.text,
    description_flagged: desc.flagged,
  };
}

function assertSameCity(user, city) {
  if (city && normalizeCity(city) !== user.profile.city) {
    throw new AppError('CITY_MISMATCH', `Twiggy delivers within your address city (${user.profile.city}). Update your profile city to order from ${city}.`, 422);
  }
}

/**
 * Restaurants in the user's city. Dish-level filters (price, spice, ETA, dish name) decide which
 * restaurants qualify; every dish is also filtered through the diet/allergen guardrail, so the
 * result never offers something the user can't eat.
 */
async function coreSearch(user, f = {}) {
  const profile = user.profile;
  assertSameCity(user, f.city);

  const rq = { city: profile.city };
  if (f.cuisine) rq.cuisine = new RegExp(esc(f.cuisine), 'i');
  if (f.q) rq.name = new RegExp(esc(f.q), 'i');
  if (f.min_rating != null) rq.rating = { $gte: f.min_rating };
  if (f.open_only !== false) rq.is_open = true;
  const restaurants = await Restaurant.find(rq).lean();

  const loc = userLoc(user);
  const km = new Map(restaurants.map((r) => [r._id, haversineKm(loc, { lat: r.lat, lng: r.lng })]));

  const dq = { restaurant_id: { $in: restaurants.map((r) => r._id) } };
  if (f.max_price != null) dq.price = { $lte: f.max_price };
  if (f.min_spice != null || f.max_spice != null) {
    dq.spice_level = {};
    if (f.min_spice != null) dq.spice_level.$gte = f.min_spice;
    if (f.max_spice != null) dq.spice_level.$lte = f.max_spice;
  }
  if (f.dish_query) dq.name = new RegExp(esc(f.dish_query).replace(/\s+/g, '.*'), 'i');
  if (f.veg) dq.veg_type = 'veg';
  const dishes = await Dish.find(dq).lean();

  const byRestaurant = new Map();
  for (const d of dishes) {
    if (dishViolations(d, profile).length) continue; // guardrail: never surface unsafe dishes
    const view = dishView(d, km.get(d.restaurant_id));
    if (f.max_eta != null && view.eta_minutes > f.max_eta) continue;
    if (!byRestaurant.has(d.restaurant_id)) byRestaurant.set(d.restaurant_id, []);
    byRestaurant.get(d.restaurant_id).push(view);
  }

  let out = restaurants
    .filter((r) => byRestaurant.has(r._id))
    .map((r) => {
      const ds = byRestaurant.get(r._id).sort((a, b) => b.rating - a.rating || a.price - b.price);
      return {
        ...restaurantView(r, km.get(r._id)),
        min_eta_minutes: Math.min(...ds.map((x) => x.eta_minutes)),
        matching_dish_count: ds.length,
        matching_dishes: ds.slice(0, 5),
      };
    });

  const sorters = {
    rating: (a, b) => b.rating - a.rating || a.min_eta_minutes - b.min_eta_minutes,
    eta: (a, b) => a.min_eta_minutes - b.min_eta_minutes || b.rating - a.rating,
    distance: (a, b) => a.distance_km - b.distance_km,
  };
  out.sort(sorters[f.sort] || sorters.rating);
  const total = out.length;
  out = out.slice(0, Math.min(f.limit ?? 10, 25));

  return {
    count: out.length,
    total_matching: total,
    restaurants: out,
    note: `Only dishes that fit your diet (${profile.diet}) and avoid your allergens (${profile.allergens.join(', ') || 'none'}) are shown.`,
  };
}

export async function getMenu(user, restaurantId, f = {}) {
  const r = await Restaurant.findById(restaurantId).lean();
  if (!r) throw new AppError('RESTAURANT_NOT_FOUND', `No restaurant with id ${restaurantId}.`, 404);
  const km = haversineKm(userLoc(user), { lat: r.lat, lng: r.lng });
  const all = await Dish.find({ restaurant_id: r._id }).lean();

  const allowed = [];
  const unavailable = [];
  for (const d of all) {
    const v = dishViolations(d, user.profile);
    if (v.length) unavailable.push({ id: d._id, name: d.name, reasons: v.map((x) => x.message) });
    else allowed.push(dishView(d, km));
  }
  const q = f.q ? new RegExp(esc(f.q).replace(/\s+/g, '.*'), 'i') : null;
  const dishes = allowed
    .filter((d) => f.max_price == null || d.price <= f.max_price)
    .filter((d) => f.min_spice == null || d.spice_level >= f.min_spice)
    .filter((d) => f.max_spice == null || d.spice_level <= f.max_spice)
    .filter((d) => !f.veg || d.veg_type === 'veg')
    .filter((d) => f.max_eta == null || d.eta_minutes <= f.max_eta)
    .filter((d) => !q || q.test(d.name));

  return {
    restaurant: restaurantView(r, km),
    deliverable: r.city === user.profile.city && r.is_open,
    dishes,
    unavailable_for_you: unavailable,
    note: 'unavailable_for_you lists dishes blocked by your diet or allergens; they cannot be added to the cart.',
  };
}

const RELAXABLE = ['dish_query', 'cuisine', 'max_price', 'max_eta', 'min_spice', 'max_spice', 'veg', 'min_rating', 'q'];

// When nothing matches, say WHY and what the nearest real options are, so the agent can answer in one step
// instead of trying search after search.
async function explainEmpty(user, f) {
  const variants = [];
  for (const k of RELAXABLE) {
    if (f[k] == null || f[k] === '' || f[k] === false) continue;
    if (k === 'dish_query') {
      const words = String(f.dish_query).split(/\s+/).filter((w) => w.length > 2);
      if (words.length > 1) for (const w of words) variants.push({ change: `dish_query only "${w}"`, f: { ...f, dish_query: w } });
    }
    variants.push({ change: `without ${k}`, f: { ...f, [k]: undefined } });
  }
  const found = [];
  for (const v of variants) {
    const r = await coreSearch(user, { ...v.f, limit: 3 });
    if (!r.total_matching) continue;
    const examples = r.restaurants.flatMap((rest) => rest.matching_dishes.slice(0, 2).map((d) => ({ dish_id: d.id, name: d.name, price: d.price, restaurant_id: rest.id, restaurant_name: rest.name }))).slice(0, 3);
    found.push({ change: v.change, total_matching: r.total_matching, examples });
    if (found.length >= 4) break;
  }
  return {
    message: found.length
      ? 'Nothing matches ALL the filters. Do not keep searching with similar filters. Tell the user plainly that it is not available, then offer one of these closest real options (or ask which condition to relax).'
      : 'Nothing is available in the user\'s city for this, with their diet and allergens, even with the filters relaxed. Tell the user honestly and ask what else they would like.',
    if_you_relax: found,
  };
}

export async function searchRestaurants(user, f = {}) {
  const res = await coreSearch(user, f);
  if (res.total_matching === 0) res.empty_reason = await explainEmpty(user, f);
  return res;
}
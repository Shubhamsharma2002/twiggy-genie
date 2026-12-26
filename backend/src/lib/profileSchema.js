import { z } from 'zod';
import { DIETS, normalizeDiet, normalizeAllergens } from './diet.js';
import { CITIES, CITY_CENTERS, normalizeCity } from './cities.js';

const diet = z.string().transform((v, ctx) => {
  const d = normalizeDiet(v);
  if (!d) ctx.addIssue({ code: 'custom', message: `diet must be one of ${DIETS.join(', ')}` });
  return d;
});
const city = z.string().transform((v, ctx) => {
  const c = normalizeCity(v);
  if (!c) ctx.addIssue({ code: 'custom', message: `city must be one of ${CITIES.join(', ')}` });
  return c;
});
const allergens = z.array(z.string().min(1).max(40)).max(20).transform(normalizeAllergens);
const address = z.object({ line: z.string().max(200).optional(), lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() });

export const profileInput = z.object({
  diet: diet.default('veg'),
  allergens: allergens.default([]),
  city,
  budget: z.number().positive().max(100000).default(500),
  address: address.optional(),
});
export const profilePatch = profileInput.partial();

// Fill in address lat/lng from the city centre when the user gave only a city/line.
export function withAddressDefaults(profile) {
  const c = CITY_CENTERS[profile.city];
  const a = profile.address || {};
  return { ...profile, address: { line: a.line || `${profile.city} (city centre)`, lat: a.lat ?? c.lat, lng: a.lng ?? c.lng } };
}

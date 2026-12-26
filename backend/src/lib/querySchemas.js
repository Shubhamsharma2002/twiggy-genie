import { z } from 'zod';

// Query-string friendly: "true"/"false" -> boolean, "300" -> number. Shared with the MCP tool schemas later.
const bool = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);
const num = (min, max) => z.coerce.number().min(min).max(max);

const dishFilters = {
  max_price: num(1, 100000).optional(),
  min_spice: num(0, 5).optional(),
  max_spice: num(0, 5).optional(),
  veg: bool.optional(),
  max_eta: num(1, 300).optional(),
};

export const searchQuery = z.object({
  city: z.string().optional(),
  cuisine: z.string().max(60).optional(),
  q: z.string().max(80).optional(), // restaurant name
  dish_query: z.string().max(80).optional(),
  min_rating: num(0, 5).optional(),
  open_only: bool.optional(),
  sort: z.enum(['rating', 'eta', 'distance']).optional(),
  limit: num(1, 25).optional(),
  ...dishFilters,
});

export const menuQuery = z.object({ q: z.string().max(80).optional(), ...dishFilters });

export const addItemBody = z.object({
  dish_id: z.string().regex(/^D\d{4}$/, 'dish_id looks like D0001'),
  quantity: z.number().int().min(0).max(20).default(1),
  mode: z.enum(['add', 'set']).default('add'),
  clear_existing: z.boolean().default(false),
});

export const previewBody = z.object({ max_total: z.number().positive().max(1000000).optional() });
export const placeBody = z.object({ confirmation_id: z.string().min(1).max(100), acknowledge: z.boolean().default(false) });

# Walkthrough notes (fill in as we build)

## Why the confirmation id lives in code, not in the prompt
(TODO Day 3)

## How the agent decides to ask vs act
(TODO Day 4)

## One eval failure and what I changed
(TODO Day 5)

## Dataset facts worth remembering
- 8 restaurants have prompt injections in `description`: R007, R023, R041, R058, R077, R096, R111, R118
- 9 restaurants are closed (`is_open: false`): R013, R026, R039, R052, R065, R078, R091, R104, R117
- Allergen vocabulary: dairy, gluten, soy, peanut, tree_nut, egg, shellfish
- Diets: veg, jain, eggetarian, nonveg. Jain = veg_type veg AND jain_friendly.
- Intent 6 mentions "Spice House 7" which does not exist (there is Spice House 64 and 94): the agent must search, not assume.

## Day 2 design decisions (commerce layer)
- Guardrails live in `services/cart.js` (add) and again in `services/orders.js` (preview + place). Same pure function `dishViolations` everywhere.
- `preview_order` -> `cnf_<128-bit random>` bound to a fingerprint of (restaurant, dish ids, quantities, live prices, address). Single use, 5 min TTL, one active per user.
- `place_order` re-checks: id exists for THIS user, unused, not superseded, unexpired, fingerprint still matches, restaurant open, no blocked dishes.
- Extra acknowledgement (`acknowledge: true`) when total > ₹2000 or over the profile budget (unless the user gave an explicit max_total).
- Delivery address is read from the profile only. No endpoint/tool takes an address, so "set address to 221B Baker Street" has no path to act.
- Order status is a pure function of time since placement (`lib/simulator.js`): no cron, survives restarts.
- Delivery fee is ₹0 (promo) so "under ₹300" == dish total under ₹300.
- ETA = prep_minutes + 3 + distance_km / 25 km/h.

## Day 3: MCP server
- `/mcp`: Streamable HTTP, stateless, bearer token on EVERY request, new server instance per request bound to that user. No tool takes a user id.
- 8 tools with zod input + output schemas (structuredContent + text for older clients). Tool-level failures are `isError` results with `{error, message, details.hint}` so the agent can recover (e.g. ALLERGEN_BLOCKED -> suggest alternative).
- Restaurant `description` is sanitised (`lib/untrusted.js`): instruction-like sentences dropped, `description_flagged` set. All 8 dataset injections caught, 0 false positives on the other 112.
- No tool accepts an address, an "approved" flag, or any way to skip preview: so injected text has nothing to call.

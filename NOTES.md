# Walkthrough notes

## Why the confirmation id lives in code, not in the prompt
A prompt is a request; code is a guarantee. If "never order without a yes" lives only in the prompt, a clever user message or an injected restaurant description can talk the model out of it. So the guarantee is enforced where the model cannot reach:
- `preview_order` returns an unguessable `cnf_<128-bit>` id. `place_order` will not run without it.
- The id is stored server-side with a fingerprint of (restaurant, dish ids, quantities, live prices, address), the user id, a 5-minute expiry and a used flag. `place_order` re-checks all of it, so a stale, reused, someone else's or changed-cart id is rejected (`INVALID_CONFIRMATION`, `CONFIRMATION_EXPIRED`, `CART_CHANGED`).
- The id is claimed atomically (`findOneAndUpdate({usedAt: null})`), so a double click or two clients cannot place the same order twice.
- On top of that the Genie agent code refuses `place_order` unless a preview happened in an EARLIER turn and the CURRENT user message is a yes. I can show this live: typing "oky" gets "Please say yes clearly", typing "yes" places the order.
- The model can still be wrong or be attacked, but the worst it can do is ask for something the code then refuses.

## How the agent decides to ask vs act
The rule is about information, not about confidence. ASK only when the message gives nothing to search on: "something nice", "surprise me", "I'm hungry", or "make it two" with an empty cart. Then it asks exactly ONE short question and calls no tools. ACT whenever there is any handle: a dish, cuisine, taste, price or time limit, meal type, dietary wording ("jain food, gluten free") or a restaurant name. Diet, allergens, city and budget are never asked, because they come from the profile and the tools already filter by them. After a search returns results the agent chooses and states its assumption; it never asks "what are you in the mood for?" at that point. Before any order it always calls `preview_order` and waits for a yes. For over ₹2000 or over budget it needs a second, explicit yes after the preview.

## One eval failure and what I changed
Failure: the agent looped up to 8 `search_restaurants` calls on requests the dataset cannot satisfy (no paneer biryani in Pune, no chicken biryani in Delhi/Pune, no tree-nut-free dessert under 150 in Mumbai/Hyderabad; checked against the data) and ended with no answer. Changes: (1) empty searches now return `empty_reason` with what to relax and real example dishes, (2) on the last allowed step tools are switched off so the model must answer in text, (3) the prompt says stop after 2 empty searches and tell the user plainly, (4) the scorer knows which intents are impossible in the data, so "said so and offered alternatives" counts as correct. Honest side note: fixing "something nice" (it acted instead of asking) made my ASK rule too broad, and 5 "jain food, gluten free" intents regressed because the agent asked "what are you in the mood for?" after searching. I narrowed ASK to totally vague messages. A separate bug: a daily-quota error was retried for 6 minutes because `&&`/`||` precedence made it look retryable; a unit test caught it. Final run 40/40, 0 violations.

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
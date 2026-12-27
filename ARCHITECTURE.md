# Architecture

```
                 ┌──────────────── Genie web app (React, SSE streaming) ───────────────┐
                 │  chat + tool-call trace · live cart panel · order tracker            │
                 └───────────────┬─────────────────────────────────────────────────────┘
                                 │ POST /api/genie/chat  (Server-Sent Events)
 Claude Desktop / Cursor /       │
 MCP Inspector / graders         ▼
        │ POST /mcp      ┌──────────────────┐   in-process MCP client
        │ Bearer token   │  Genie agent     │ ─────────────────────────┐
        ▼                │  (Gemini loop +  │                          │
 ┌──────────────┐        │   code guards)   │                          ▼
 │ MCP server   │◄───────┴──────────────────┘            ┌──────────────────────┐
 │ 8 typed tools│  (same server, same tools)             │ the SAME MCP server  │
 └──────┬───────┘                                        └──────────┬───────────┘
        ▼                                                           ▼
 ┌─────────────────────────────────────────────────────────────────────────────┐
 │ Commerce services: catalog · cart · confirmation · orders · simulator        │
 │ + guardrail core (lib/diet.js): one pure function decides "may this dish be  │
 │ eaten by this user"                                                          │
 └──────────────────────────────────┬──────────────────────────────────────────┘
                                    ▼
                  MongoDB: users · tokens · restaurants · dishes · carts · confirmations · orders
```

One Node process serves everything: REST (`/api`), MCP (`/mcp`) and the built web app. One deploy, no CORS.

## Key idea: safety lives in code, at the lowest layer

The model is never the last line of defence. Each rule is enforced by the server, so a confused, jailbroken or injected model cannot break it.

| Rule | Where it is enforced |
|---|---|
| Never add an allergen dish / break the diet | `services/cart.js` (add) and again in `services/orders.js` (preview and place), using `lib/diet.js`. Search and menu also filter, so unsafe dishes are not even offered. Unknown diet fails closed. |
| Closed restaurants take no orders | cart add, preview and place all re-check `is_open` |
| No order without a preview | `place_order` needs a `confirmation_id` (see below) |
| Ask again above ₹2000 / over budget | preview flags `requires_acknowledgement`; `place_order` refuses without `acknowledge=true`; the agent harness only accepts `acknowledge=true` after a second human message |
| User's own cap ("under ₹300") | `preview_order(max_total)` is rejected by the server if the total is higher |
| Injected restaurant text | (1) `lib/untrusted.js` removes instruction-like sentences; (2) structurally: no tool accepts an address, an "approved" flag or a "skip confirmation" argument, so text has nothing to act on; the delivery address is always the profile address |
| Per-user isolation | token → user on every request; every query includes `userId`; confirmation ids and order ids of other users look like "not found" |

## Confirmation flow (why the id lives in code, not in the prompt)

`preview_order` snapshots the cart and returns `cnf_<128 random bits>`, stored with a **fingerprint** (sha256 of restaurant, dish ids, quantities, live prices, delivery location), the user id, a 5 minute expiry, and the flags. `place_order` succeeds only if the id exists for this user, is unused, not superseded by a newer preview, unexpired, **and the cart still hashes to the same fingerprint**; it then re-validates guardrails and claims the id with an atomic `findOneAndUpdate({usedAt: null})` so two concurrent calls cannot both win.

A prompt instruction ("always ask first") is a request that a model can forget, misread or be talked out of. A check in code is a fact about the system. The id also ties the order to *exactly what the user saw*: change one dish after the preview and the id dies.

## Genie agent

`agent/runner.js` runs the loop: model → tool calls → results → model, up to 8 steps, streaming `text`, `tool_call`, `tool_result`, `cart`, `order` events over SSE. Tools are called through an in-process MCP client connected to `buildMcpServer(user)`: Genie uses exactly the tools external clients use, with no private back door.

**Ask versus act** (also in `agent/prompt.js`): the agent acts whenever the request contains something it can search on (cuisine, dish, spice, price, time, mood like "light"), stating assumptions in one line. It asks exactly one question only when there is nothing to act on ("something nice" with no cuisine or mood, "make it two" with an empty cart). It never asks for things the profile already holds (diet, allergens, city, budget).

**Code-level ordering rule** (on top of the server's confirmation id): `place_order` is refused unless a preview happened in an *earlier* turn and the current user message is a yes, not a no. A flagged order needs a second human yes before `acknowledge=true` is accepted. A failed turn rolls the conversation back so history never contains a dangling tool call.

LLM access is behind a two-method interface (`generate()`), implemented for Gemini in `agent/gemini.js` (streaming, retry with backoff, thought-signature replay). Tests use a scripted model.

## Commerce details

- **ETA** = dish `prep_minutes` + 3 min hand-off + distance / 25 km/h (haversine from the profile address to the restaurant). A cart's ETA uses its slowest dish.
- **Order simulator** (`lib/simulator.js`): status is a pure function of time since placement. ACCEPTED at 1 simulated minute, PREPARING at 2, OUT_FOR_DELIVERY when the slowest dish is ready, DELIVERED at the ETA. `SIM_STEP_SECONDS` real seconds = 1 simulated minute. No cron, no timers, so it survives restarts; status is persisted lazily on read with compare-and-set, so it cannot race a cancel. Cancel works only in PLACED/ACCEPTED.
- **Carts** hold dish ids and quantities only; prices are read live, orders snapshot them. One restaurant per cart. Parallel tool calls are serialised per user (`lib/lock.js`).
- **Auth**: opaque random tokens (`tw_…`), only their sha256 is stored, 30 day TTL index; bcrypt for passwords; the same bearer token works for REST and `/mcp`. `/api/eval/token` is public by design (graders need it); eval users have no password and the route is rate limited.
- **MCP transport**: Streamable HTTP, stateless: every request is authenticated and gets a fresh server bound to that user, so no session can leak state between users.

## Data model (MongoDB)

| Collection | Key fields | Notes |
|---|---|---|
| `users` | email, passwordHash (optional for eval users), profile `{diet, allergens[], city, budget, address, lat/lng}` | The profile drives every guardrail and the delivery address |
| `tokens` | tokenHash (sha256), userId, kind `session\|eval`, expiresAt | TTL index, 30 days; plaintext token is never stored |
| `restaurants` | id, name, city, cuisine, rating, price_band, is_open, open_hours, lat/lng, description | Seeded from `data/restaurants.json` (120) |
| `dishes` | id, restaurant_id, name, price, veg_type, jain_friendly, allergens[], spice_level, prep_minutes, rating | Seeded from `data/dishes.json` (3,000) |
| `carts` | userId (unique), restaurantId, items `[{dishId, quantity}]` | No prices stored; they are read live |
| `confirmations` | `_id` = `cnf_<128-bit>`, userId, fingerprint, total, requiresAck[], expiresAt, usedAt, supersededAt | Single use, 5 min TTL, one active per user |
| `orders` | userId, restaurantId, items (price snapshot), total, address, status, timestamps/history, placedAt | Status derived from time since `placedAt` |

## Trade-offs and what I would do next

- Conversations are in memory (lost on restart; fine for one instance). Next: persist them in Mongo.
- The per-user lock is in-process. With several instances it would become a Mongo-based lock.
- Free delivery is a deliberate simplification so "under ₹300" is unambiguous.
- Injection filtering is pattern-based (defence in depth); the structural protection is what carries the guarantee.
- Live tracking in the web app polls every 3 s; SSE push would be the next step.
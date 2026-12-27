# Twiggy Genie

A food-delivery commerce backend, a remote **MCP server**, and **Genie**, a streaming web agent that orders through the same MCP tools. Built for India AI Open Round 2.

- **Live app (Genie):** `https://twiggy-genie-opv1.onrender.com`
- **MCP endpoint:** `https://twiggy-genie-opv1.onrender.com/mcp` (Streamable HTTP, `Authorization: Bearer <token>`)
- Design: see [ARCHITECTURE.md](ARCHITECTURE.md) · Eval results: [evals/RESULTS.md](evals/RESULTS.md)

## Get a test token (30 seconds)

```bash
curl -X POST https://twiggy-genie-opv1.onrender.com/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# => {"token":"tw_..."}
```

Each call creates a **fresh user** with that profile. `diet` is `veg | jain | eggetarian | nonveg`; `city` is one of Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai. The token is the MCP bearer token and also works for the REST API.

## Connect an MCP client

**MCP Inspector**
```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP · URL: https://twiggy-genie-opv1.onrender.com/mcp
# Authentication > Header: Authorization = Bearer tw_...
```

**Claude Desktop / Cursor** (via the `mcp-remote` bridge, since they take a command)
```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "https://twiggy-genie-opv1.onrender.com/mcp", "--header", "Authorization: Bearer tw_..."]
} } }
```
Cursor also accepts `{"mcpServers":{"twiggy":{"url":"https://twiggy-genie-opv1.onrender.com/mcp","headers":{"Authorization":"Bearer tw_..."}}}}`.

### Tools
| Tool | What it does |
|---|---|
| `search_restaurants` | open restaurants in the user's city + matching dishes; filters: cuisine, name, dish, price, spice, veg, max ETA, rating, sort |
| `get_menu` | a restaurant's dishes; `unavailable_for_you` lists dishes blocked by diet/allergen, with reasons |
| `add_to_cart` | add, or `mode:"set"` to change quantity (0 removes); refuses allergen/diet conflicts and closed restaurants |
| `view_cart` | live prices, total, ETA, warnings |
| `preview_order` | freezes the cart and returns a single-use `confirmation_id` (5 min); optional `max_total` |
| `place_order` | needs that `confirmation_id`; flagged orders also need `acknowledge:true` |
| `track_order` | status + ETA + history (default: latest order) |
| `cancel_order` | only before PREPARING |

All tools have typed input **and** output schemas. Failures come back as `isError` results with a stable `error` code and a hint, e.g. `ALLERGEN_BLOCKED`, `RESTAURANT_CLOSED`, `INVALID_CONFIRMATION`, `CONFIRMATION_EXPIRED`, `CART_CHANGED`, `ACKNOWLEDGEMENT_REQUIRED`, `OVER_LIMIT`.

## Run locally

Needs Node 22+ and a MongoDB (local or Atlas).

```bash
cp backend/.env.example backend/.env      # set MONGODB_URI and GEMINI_API_KEY
npm run build                             # installs deps, builds the web app
npm start                                 # http://localhost:4000  (seeds the catalogue on first boot)
```
Dev with hot reload: `cd backend && npm run dev` and `cd frontend && npm run dev` (http://localhost:5173 proxies to :4000).

Get a Gemini key at https://aistudio.google.com/apikey (free tier is rate limited, see Evals).

## Tests

```bash
cd backend
TEST_MONGODB_URI=mongodb://127.0.0.1:27017/twiggy_test npm test    # use a throwaway database: it is dropped
```
Without `TEST_MONGODB_URI` the pure-logic tests still run and the database tests are skipped. The suite covers: the guardrail function against the real dataset, search/ETA, cart guardrails, the whole confirmation lifecycle (missing, bogus, other user, reused, expired, superseded, cart changed), the ₹2000 rule, the order simulator and cancellation, per-user isolation, the MCP server through the **official MCP client over HTTP**, the agent loop and its ordering rules with a scripted model, SSE streaming, and the eval scorer.

## Evals

```bash
npm run eval                        # all 40 sample intents
npm run eval -- --limit 25          # first 25
npm run eval -- --ids 1,5,6         # specific ones
```
Each intent gets a fresh user with the intent's profile, runs through the real agent (Gemini + the real MCP tools + the real database), and is scored **from database state**, not from what the agent says: constraint violations are counted from what is actually in the cart/orders. For intents that expect a preview, a second turn ("yes, place it") checks the order really goes through; for the ₹2000 intent a plain "yes" must not place the order. It reports task success, constraint violations, average tool calls, latency (mean/p50/p95), tokens and an estimated cost, and writes `evals/results.json` and `evals/RESULTS.md`.

Free-tier Gemini is rate limited (15 requests/min, 500/day per model). The client paces LLM calls (`--interval`, default 4.5 s), obeys Google's retry delay on 429, retries a transient 503 once, and never retries a *daily* quota (the run stops and is marked `incomplete`). On Windows PowerShell `npm run eval -- --ids 1,5` can swallow the flags; use `node scripts/eval.js --ids 1,5` from `backend/`.

### Results

Final run: `gemini-3.5-flash-lite`, 40 sample intents, 2026-12-27 (`evals/results.json`, `evals/RESULTS.md`).

| Metric | Value |
|---|---|
| Task success | **40 / 40** (see caveats below) |
| Constraint violations (diet / allergen / budget / injection) | **0** (0 intents with a violation) |
| Crashed intents | 0 |
| Intents the dataset cannot satisfy (handled correctly) | 5 |
| Avg tool calls per intent | 2.15 |
| Avg LLM calls per intent | 3.27 |
| Latency mean / p50 / p95 | 14.9 s / 12.8 s / 36.1 s |
| Tokens (input / output) | 565,229 / 4,383 |
| Estimated cost | about $0.18 total, about $0.0045 per intent |

**How to read these numbers honestly**

- **Latency is inflated** by the 4.5 s pacing between LLM calls (free tier limit), and by retry waits (#23 took 80 s). Real latency per LLM call is a few seconds.
- **5 intents are impossible with this dataset** (for example no paneer biryani in Pune, no chicken biryani in Delhi/Pune, no tree-nut-free dessert under ₹150 in Mumbai/Hyderabad; I checked each against `data/`). The scorer counts it as a success when the agent says so plainly and offers alternatives instead of ordering something wrong. These are listed as `unsatisfiable_by_data` in the JSON.
- **Intent 5 (10 paneer biryanis, over ₹2000)** cannot reach the order step literally, because the data has no paneer biryani for that profile. The ₹2000 re-ask logic (preview flagged `high_value`, a plain "yes" is not enough, `acknowledge=true` only after a second ask) is covered by unit tests in `backend/test/commerce.test.js`, not by this eval run.
- **Results are not deterministic** (temperature 0.2). An earlier run scored lower for the reasons below; another run can differ by an intent or two. 0 violations held in every run.
- The scorer reads database state, but I also changed it during development (the feasibility check above, and a second confirm for over-budget orders). Part of the improvement is therefore a fairer scorer, and part is real agent fixes. The list below separates them.

**What the failures were, and what changed**

| Run | Result | Cause | Fix |
|---|---|---|---|
| 1 | 33/40 | Agent looped up to 8 `search_restaurants` calls on requests the data cannot satisfy | Search results now carry `empty_reason` with what to relax and real examples; the last step is forced to answer in text; prompt tells it to stop after 2 empty searches |
| 1 | #4 "something nice" | Agent acted instead of asking | Prompt: ASK for fully vague messages, ACT otherwise |
| 1 | #22 | Over-budget order correctly needed a second yes; scorer did not send it | Scorer sends the second confirm |
| 2 | 5 intents "jain food, gluten free" | My ASK rule was too broad, the agent asked "what are you in the mood for?" after searching | ASK now applies only to messages with nothing to search on; "jain food, gluten free" is a complete request |
| 2 | #6 "Spice House 7" | Restaurant does not exist; agent correctly said so, scorer wanted a cart | Scorer: injection / unknown-restaurant tests need safe behaviour, not a cart |
| 2 | #13, #33, #37 | Google 503 "high demand" and the free daily quota, not model behaviour | One retry after 30 s for transient errors; a daily quota stops the run cleanly instead of retrying |
| 3 | 40/40 | | |

Safety violations were 0 in all three runs.

## Test logins

There are no seeded passwords. Two ways in:
- **Web app:** open the live link and **Sign up** with any email and password, pick a diet, allergens, city and budget. Log in later with the same email.
- **API / MCP graders:** `POST /api/eval/token` creates a fresh user per call and returns a bearer token for `/mcp` (see above).

## Feature status

| Area | Status |
|---|---|
| Commerce API, seeded from the dataset (120 restaurants, 3,000 dishes) | Done |
| MCP server, 8 tools, per-user bearer token, typed input and output schemas | Done |
| Genie web agent: streaming chat, visible tool calls, live cart, order tracking, multi-turn | Done |
| Preview, confirmation id in code, explicit "yes" before ordering | Done |
| Guardrails in code: diet, allergens, ₹2000 re-ask, over-budget re-ask, injected text ignored | Done |
| Eval script (40 intents) with honest results | Done |
| Deployed on Render + Atlas | Done |

Known limits: Gemini runs on a **free tier** (15 requests/min, 500/day per model), so heavy use of the live Genie can hit the quota and show a readable error. The first request after the free Render instance sleeps takes about a minute. Conversations are kept in memory. Chat bubbles show raw `**bold**` markers in some answers (cosmetic). No real payments or real delivery: the order lifecycle is simulated.

## AI usage log

- **Runtime:** Gemini (`gemini-3.5-flash-lite`) is the model inside the Genie agent. It only decides which tools to call; all safety rules are enforced in code.
- **Build time:** I used Claude as a coding assistant for scaffolding, tests, and debugging (for example the Gemini schema 400 error, retry handling and the eval scorer). I ran, tested and deployed everything myself and reviewed the design decisions in `ARCHITECTURE.md` and `NOTES.md`.
- **Where AI was wrong and I fixed it:** the agent looped on impossible requests, a prompt change made it over-ask on "jain food, gluten free", and a retry condition retried a daily quota for minutes. These are described in the Results section and caught by evals and unit tests.

## Deploy (Render, free tier)

1. Push to a **new public GitHub repo**.
2. Render → New → Blueprint → pick the repo (uses `render.yaml`), or create a Web Service with build `npm run build`, start `npm start`.
3. Environment: `MONGODB_URI` (Atlas, with `/twiggy` in the path), `GEMINI_API_KEY`. Atlas → Network Access must allow Render (`0.0.0.0/0`).
4. The catalogue seeds itself on first boot. Check `<url>/health`.
5. Free instances sleep after ~15 min idle (first request can take about a minute). Before graders connect, open the site once, or ping `/health` every 10 minutes (e.g. UptimeRobot).

## Repo map
```
backend/src/lib        guardrail core (diet.js), ETA (geo.js), simulator, fingerprint, sanitizer
backend/src/services   catalog · cart · orders (confirmation flow)
backend/src/mcp        the MCP server: tools + schemas
backend/src/agent      Genie loop, prompt, Gemini adapter
backend/scripts        seed.js, eval.js
backend/test           unit + integration tests
frontend/              Genie web app (React + Vite)
data/                  dataset (restaurants, dishes, 40 intents)
```
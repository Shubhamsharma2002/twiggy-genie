# Twiggy Genie

A food-delivery commerce backend, a remote **MCP server**, and **Genie**, a streaming web agent that orders through the same MCP tools. Built for India AI Open Round 2.

- **Live app (Genie):** `<your-render-url>`
- **MCP endpoint:** `<your-render-url>/mcp` (Streamable HTTP, `Authorization: Bearer <token>`)
- Design: see [ARCHITECTURE.md](ARCHITECTURE.md) · Eval results: [evals/RESULTS.md](evals/RESULTS.md)

## Get a test token (30 seconds)

```bash
curl -X POST <your-render-url>/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# => {"token":"tw_..."}
```

Each call creates a **fresh user** with that profile. `diet` is `veg | jain | eggetarian | nonveg`; `city` is one of Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai. The token is the MCP bearer token and also works for the REST API.

## Connect an MCP client

**MCP Inspector**
```bash
npx @modelcontextprotocol/inspector
# Transport: Streamable HTTP · URL: <your-render-url>/mcp
# Authentication > Header: Authorization = Bearer tw_...
```

**Claude Desktop / Cursor** (via the `mcp-remote` bridge, since they take a command)
```json
{ "mcpServers": { "twiggy": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "<your-render-url>/mcp", "--header", "Authorization: Bearer tw_..."]
} } }
```
Cursor also accepts `{"mcpServers":{"twiggy":{"url":"<your-render-url>/mcp","headers":{"Authorization":"Bearer tw_..."}}}}`.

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

Free-tier Gemini is rate limited; the script waits 2 s between intents (`--delay <ms>`) and the client retries 429/503 with backoff.

### Results
> Paste the table from `evals/RESULTS.md` here after running `npm run eval`, including the failures.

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

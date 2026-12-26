# Krikbuzz Live: a live cricket match centre with AI

A mobile-first, real-time cricket match centre powered by **WebSockets**, **Groq AI**, and **SQLite** — featuring an always-live looping demo match, gap-free reconnect replay (`since=<seq>`), over predictions & live leaderboard, rate-limited & AI-moderated fan chat, grounded **Ask the Match** Q&A, Redis Pub/Sub multi-instance scaling, and optional live **Fixtures** via Sportmonks Cricket API v2.0.

> See **[ARCHITECTURE.md](ARCHITECTURE.md)** for system & sequence diagrams, full ER data model, engineering trade-offs, and the 100k-fan scaling blueprint.

---

## Setup

### Prerequisites
- **Node.js** `>= 22.5.0` (built-in `node:sqlite` — verified on `v24.12.0`)
- **npm** `>= 10`
- *(Optional)* **Docker** for running the 2-instance Redis Pub/Sub cluster

### 1. Install Dependencies
```bash
npm run install:all
```

### 2. Create `.env` from `.env.example`
```bash
cp .env.example .env
```
> **Zero-config mode:** Without `GROQ_API_KEY`, the built-in deterministic zero-hallucination engine runs automatically so local development and automated tests work out of the box.

### 3. Seed & Run
```bash
# Optional: seed accounts manually (also auto-runs on server boot)
npm run seed

# Development (Express + WS on :4000, Vite client on :5173 with /api & /ws proxy)
npm run dev
```

### 4. Production Build & Start
```bash
npm run build
npm start
# Open http://localhost:4000
```

> **Mobile testing over Windows Hotspot:** Open `http://<hotspot-ip>:4000` (typically `http://192.168.137.1:4000`). Note that Service Worker offline caching, browser notifications, and Voice input require `localhost` or HTTPS.

### 5. Run Automated Tests
```bash
npm test           # Single-node unit + REST + WS contract tests (12 tests)
npm run test:cluster # G1: 2-instance Redis Pub/Sub fan-out tests (3 tests)
npm run test:all   # Full suite (15 tests)
```

### 6. Multi-Instance Cluster with Redis Pub/Sub (G1)
```bash
docker compose up --build
# node-1 (Primary + Simulator): http://localhost:4000
# node-2 (WS Replica):          http://localhost:4001
# Redis Pub/Sub Broker:         redis://localhost:6379
```
Or locally on Windows against an existing Redis server:
```powershell
npm run cluster
```

---

## `.env.example`

Reference template shipped at [.env.example](.env.example):

```env
# Server Configuration
PORT=4000
JWT_SECRET=change-this-to-a-strong-random-secret-in-production
DB_PATH=./server/data/krikbuzz.db

# Ball Simulator (milliseconds between balls on the always-live demo match)
SIM_INTERVAL_MS=2800
DEMO_OVERS_PER_INNINGS=6

# Optional Groq LLM API for grounded AI commentary, Ask the Match, moderation & summaries.
# If empty, a deterministic zero-hallucination engine runs automatically.
GROQ_API_KEY=
GROQ_MODEL=openai/gpt-oss-20b

# Optional Redis URL for multi-instance WebSocket fan-out (Pub/Sub)
REDIS_URL=

# Optional Sportmonks Cricket API v2.0 key for real live scores, fixtures & scorecards
CRICKET_API_KEY=
CRICKET_API_BASE_URL=https://cricket.sportmonks.com/api/v2.0
```

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `PORT` | No | `4000` | HTTP & WebSocket server port |
| `JWT_SECRET` | Prod | dev fallback | HMAC-SHA256 signing secret for Bearer JWTs |
| `DB_PATH` | No | `./server/data/krikbuzz.db` | SQLite database file path |
| `SIM_INTERVAL_MS` | No | `2800` | Delay (ms) between simulated balls on `demo` |
| `DEMO_OVERS_PER_INNINGS` | No | `6` | Overs per innings before break & match loop |
| `DISABLE_SIMULATOR` | No | `false` | Set `true` on replica nodes in a cluster |
| `INSTANCE_ID` | No | auto | Reported in `GET /api/health` (`ws.instanceId`) |
| `GROQ_API_KEY` | No | *(empty)* | Enables live Groq LLM features |
| `GROQ_MODEL` | No | `openai/gpt-oss-20b` | Groq chat model name |
| `REDIS_URL` | No | *(empty)* | Enables Redis Pub/Sub cross-instance WS fan-out |
| `CRICKET_API_KEY` | No | *(empty)* | Enables cached Sportmonks **Fixtures** drawer |
| `CRICKET_API_BASE_URL` | No | Sportmonks v2.0 URL | Sportmonks API base URL |

> Never commit `.env` or `server/data/*.db*` — both are excluded in `.gitignore`.

---

## Test Logins

Auto-seeded on server startup via [seed.js](server/src/seed.js):

| Role | Email | Password | Permissions |
|---|---|---|---|
| **Admin** | `admin@krikbuzz.live` | `Password123!` | All fan features + `POST /api/matches/:id/simulate` & Director Console |
| **Fan** | `fan@krikbuzz.live` | `Password123!` | Predictions, leaderboard, fan chat, Ask the Match |

- Sign Up (`POST /api/auth/signup`) **always** assigns `role: "fan"` server-side regardless of request body.
- No credentials are hardcoded in the frontend bundle.

---

## Feature Status

### Mandatory Requirements
| ID | Requirement | Status | Notes |
|---|---|---|---|
| **M1** | Auth & roles (`fan` / `admin` enforced on server) | Done | `scrypt` salted hashes, HS256 JWT, `401` unauth / `403` fan on `/simulate`. |
| **M2** | Live feed with monotonic `seq` & exact scoreboard | Done | SQLite `balls` with `UNIQUE (match_id, seq)`; wides/no-balls excluded from legal ball count & overs; exact CRR/RRR. |
| **M3** | Realtime WS (`<1s` fan-out) & `since=<seq>` replay | Done | **50 concurrent WS clients** received live ball in `~81ms`; buffer-then-drain replay with zero gaps/duplicates. |
| **M4** | Predictions (`0-5`, `6-10`, `11+`), lock, scoring, leaderboard | Done | Server locks over on first ball (`409`), DB `UNIQUE` prevents duplicates (`409`), auto-scores `+10` / `+3` / `0`. |
| **M5** | Fan chat (realtime, `5/10s` rate limit, moderation `422`) | Done | Sliding-window `429`, rule + Groq abuse moderation `422`, WS `"type": "chat"` broadcast. |
| **M6** | Non-blocking AI commentary & grounded *Ask the Match* | Done | Commentary runs async after WS ball emit; Q&A uses only DB-derived JSON stats and refuses unsupported questions. |
| **M7** | Product quality (mobile UI, states, a11y) | Done | Responsive mobile bottom nav + desktop 3-col layout, skeletons, empty/error/offline, ErrorBoundary, skip link, `:focus-visible`, ARIA roles/`aria-live`. |

### Good to Have
| ID | Requirement | Status | Notes |
|---|---|---|---|
| **G1** | 2-instance WebSocket hub with Redis Pub/Sub | Done | `redis` v6 adapter in [wsHub.js](server/src/wsHub.js), `docker-compose.yml`, `npm run cluster`, and `cluster.test.js` (**3/3 passing** via embedded RESP3 broker locally; connects to real `redis:7-alpine` via `REDIS_URL` / Docker). |
| **G2** | AI innings summary (3 highlights at innings end) | Done | Auto-generated, stored in `innings_summaries`, broadcast via `"type": "innings_summary"`, collapsible card in timeline. |

### Bonus Features
| Feature | Status | Notes |
|---|---|---|
| Wicket notifications | Done | Opt-in browser Notification API via `ServiceWorkerRegistration.showNotification()` (tested live on `localhost`; open-tab alerts, not VAPID closed-tab background push). |
| Offline PWA scorecard | Done | `manifest.json`, `sw.js` (`krikbuzz-live-v7`), and `localStorage` fallback snapshot (requires `localhost` or HTTPS). |
| Voice "Ask the Match" | Done | Web Speech API mic input with browser fallback (requires `localhost` or HTTPS). |

### Additional Enhancements
| Feature | Status | Notes |
|---|---|---|
| Live & Upcoming **Fixtures** (optional) | Done | Server-side cached Sportmonks Cricket API v2.0 drawer (`CRICKET_API_KEY`); never exposes key to clients. |

---

## AI Usage Log

This log documents both **runtime AI features** inside the product and **AI-assisted development/verification** used while building the project.

### A. Runtime AI Inside the App (`server/src/aiService.js`)
| Feature | Model / Fallback | Guardrail |
|---|---|---|
| **1-line ball commentary** | Groq `openai/gpt-oss-20b` (`reasoning_effort: "low"`, async non-blocking) → deterministic template fallback | Receives ONLY that single ball's structured JSON; prompt forbids inventing players, speeds, or extra numbers; never blocks live WS feed. |
| **Ask the Match Q&A** | Groq `openai/gpt-oss-20b` → deterministic stats engine fallback | Receives ONLY exact JSON computed from persisted `balls` for the current `match_epoch`; instructed to answer in plain English, quote exact numbers, and refuse unsupported questions (`refused: true`). |
| **Chat abuse moderation** | Deterministic profanity/toxicity/spam regex filter + optional Groq check | Blocks abusive/harassing messages with HTTP `422` before saving or broadcasting; allows normal cricket banter. |
| **AI innings summary** | Groq `openai/gpt-oss-20b` → deterministic 3-highlight summary fallback | Summarizes only completed innings stats into exactly 3 grounded bullet highlights. |

### B. AI-Assisted Development Log
| Date | Area | Tool / Purpose | Outcome & Verification |
|---|---|---|---|
| `2026-12-26` | Scaffolding & full-stack build | Antigravity (`Gemini Helium`) — generated initial Express/`ws`/`node:sqlite` backend, React/TS/Tailwind PWA frontend, seed script, and contract tests | Verified with `npm test` (`12/12` passing) and `npm run build`. |
| `2026-12-26` | Blank-screen bug fix | Root-caused missing `strikeRate: 0` on newly entering batters after wickets in `cricketEngine.js` | Fixed backend + `.toFixed()` guards + added `ErrorBoundary.tsx`; added unit assertion in `contract.test.js`. |
| `2026-12-26` | Sportmonks & Groq integration | Built cached `sportmonksService.js`, fixed `fx.live` status classification, queried active Groq models (`openai/gpt-oss-20b`), tuned `reasoning_effort` & plain-English prompt | Verified live `Fixtures` (`live/recent/upcoming` + scorecards), live Groq commentary, and grounded Q&A refusal. |
| `2026-12-26` | Mobile & notification fixes | Adjusted mobile `Ask AI`/`Chat` to fill `100dvh` above bottom nav; switched wicket alerts to `ServiceWorkerRegistration.showNotification()` | Rebuilt client (`v7`), confirmed wicket alerts working live on `localhost`. |
| `2026-12-26` | G1 Redis Pub/Sub cluster | Hardened `wsHub.js` with `redis` v6, added `Dockerfile`, `docker-compose.yml`, `start-cluster.ps1`, and `cluster.test.js` | Verified `npm run test:all` (`15/15` passing). |
| `2026-12-26` | E2E audit, cleanup & docs | Ran browser subagent walkthrough (`1440×900` + `390×844`), fixed latency badge breakpoint/batter wrapping/auto-scroll/input `id`+`name`, removed dev jargon & hardcoded frontend demo login buttons & unused Gemini code, authored `ARCHITECTURE.md` and `README.md` | Verified `15/15` tests green, clean Vite build, zero uncaught JS/React errors. |

---

## API & WebSocket Contract

| Method & Path | Auth | Contract |
|---|---|---|
| `GET /api/health` | Public | `{ "status": "ok", "ws": { instanceId, totalClients, byMatch, redisEnabled } }` |
| `POST /api/auth/signup` | Public | `{ email, password, name }` → `201 { token, user }` (role forced to `"fan"`) |
| `POST /api/auth/login` | Public | `{ email, password }` → `200 { token, user }` |
| `GET /api/matches` | Public | `{ matches: [...] }` (includes always-live `id: "demo"`) |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{ balls: [...] }` strictly after `seq`, ascending |
| `POST /api/matches/:id/predictions` | Bearer | `{ innings, over, bucket }` (`"0-5" \| "6-10" \| "11+"`); `409` locked/duplicate |
| `GET /api/matches/:id/leaderboard` | Public | `{ leaderboard: [...] }` ranked by total points |
| `POST /api/matches/:id/chat` | Bearer | `{ text }` → `201` approved, `422` moderated, `429` rate limited |
| `POST /api/matches/:id/ask` | Public | `{ question }` → `{ answer, grounded, refused, asOfSeq }` |
| `POST /api/matches/:id/simulate` | Admin | `401` unauth, `403` fan, `200` with generated ball |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Broadcasts `"type": "ball"` with monotonic `"seq"`, plus `"commentary"`, `"chat"`, `"prediction_scored"`, `"innings_summary"`, `"sync_complete"`, `"match_state"`, `"match_reset"` |

*(Additional client-support routes: `GET /api/auth/me`, `/api/matches/:id`, `/api/matches/:id/predictions`, `/api/matches/:id/chat`, `/api/matches/:id/summary`, and optional `/api/live-cricket/fixtures[/:fixtureId]`.)*

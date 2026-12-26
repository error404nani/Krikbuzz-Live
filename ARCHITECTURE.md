# Krikbuzz Live — Architecture

This document describes the system architecture, realtime delivery and replay protocol, data model, key design trade-offs, and the path to scaling **Krikbuzz Live** to 100,000 concurrent fans.

---

## 1. System Architecture Diagram

```mermaid
flowchart LR
    subgraph Clients["Clients (Mobile-First PWA)"]
        Browser["React 18 + TS + Tailwind<br/>(Service Worker + localStorage Cache)"]
        WSClient["useMatchSocket<br/>(lastSeq + Exponential Backoff)"]
    end

    subgraph Primary["Instance 1 (node-1 :4000)"]
        Express1["Express 4 REST API<br/>(Auth, Matches, Predict, Chat, Ask)"]
        Hub1["WsHub<br/>(/ws replay + live fan-out)"]
        Sim["MatchSimulator<br/>(2.8s loop for match id: demo)"]
        Engine["cricketEngine.js<br/>(Exact Scoreboard & Stats)"]
        AI["aiService.js<br/>(Groq LLM + Deterministic Fallback)"]
        SM["sportmonksService.js<br/>(TTL-Cached Proxy)"]
    end

    subgraph Replica["Instance 2 (node-2 :4001, DISABLE_SIMULATOR=true)"]
        Express2["Express 4 REST API"]
        Hub2["WsHub"]
    end

    subgraph Data["Persistence & Messaging"]
        DB[("SQLite (node:sqlite WAL)<br/>users · matches · balls<br/>predictions · chat · summaries")]
        Redis(("Redis Pub/Sub<br/>channel: krikbuzz:events"))
    end

    subgraph External["External APIs (Optional)"]
        Groq["Groq API<br/>(openai/gpt-oss-20b)"]
        Sportmonks["Sportmonks Cricket v2.0"]
    end

    Browser -->|HTTP + Bearer JWT| Express1
    Browser <-->|WS /ws?matchId=demo&since=seq| WSClient
    WSClient <--> Hub1
    WSClient -.->|Load-balanced replica| Hub2

    Sim -->|deliverNextBall| Engine
    Sim -->|BEGIN IMMEDIATE write| DB
    Sim -->|1. Immediate broadcast| Hub1
    Sim -.->|2. Async non-blocking| AI

    Express1 --> DB
    Express1 --> Engine
    Express1 --> AI
    Express1 --> SM
    Express2 --> DB

    AI -.->|If GROQ_API_KEY set| Groq
    SM -.->|If CRICKET_API_KEY set| Sportmonks

    Hub1 <-->|Publish / Subscribe<br/>origin dedup| Redis
    Hub2 <-->|Publish / Subscribe<br/>origin dedup| Redis
```

### Component Responsibilities
| Module | Responsibility |
|---|---|
| [index.js](file:///c:/Users/kasuk/Desktop/Accio/server/src/index.js) | Boots SQLite, seeds default accounts, wires Express + `WsHub` + `MatchSimulator`, and serves built SPA assets (`client/dist`). |
| [db.js](file:///c:/Users/kasuk/Desktop/Accio/server/src/db.js) | Initializes `node:sqlite` in `WAL` mode with `foreign_keys = ON`, schema DDL, indexes, and row mappers. |
| [auth.js](file:///c:/Users/kasuk/Desktop/Accio/server/src/auth.js) | Salted `scryptSync` password hashing, `timingSafeEqual` verification, HS256 JWT signing/verification, and `requireAuth` / `requireRole` middleware. |
| [cricketEngine.js](file:///c:/Users/kasuk/Desktop/Accio/server/src/cricketEngine.js) | Single source of truth for cricket math: legal balls vs extras, overs, CRR/RRR, strike rotation, batting/bowling cards, partnerships, fall of wickets, and prediction bucket scoring. |
| [simulator.js](file:///c:/Users/kasuk/Desktop/Accio/server/src/simulator.js) | Drives `demo` continuously inside atomic transactions, scores predictions at over completion, advances innings/match epochs, and fires non-blocking AI tasks. |
| [wsHub.js](file:///c:/Users/kasuk/Desktop/Accio/server/src/wsHub.js) | Manages per-match socket rooms, heartbeat ping/pong, atomic `since=<seq>` replay-then-live transition, and optional Redis Pub/Sub cross-instance fan-out. |
| [aiService.js](file:///c:/Users/kasuk/Desktop/Accio/server/src/aiService.js) | Non-blocking 1-line commentary, abuse moderation, grounded *Ask the Match* Q&A, and 3-highlight innings summaries — Groq (`openai/gpt-oss-20b`) with deterministic zero-hallucination fallback. |
| [sportmonksService.js](file:///c:/Users/kasuk/Desktop/Accio/server/src/sportmonksService.js) | Optional cached server-side proxy for real T20I/BBL/T20C fixtures & scorecards; API key never leaves the server. |
| [routes.js](file:///c:/Users/kasuk/Desktop/Accio/server/src/routes.js) | REST contract endpoints, sliding-window chat rate limiter (`5 msgs / 10s`), validation, and RBAC enforcement. |

---

## 2. Core Runtime Flows

### A. Zero-Gap Reconnect Replay (`WS /ws?matchId=demo&since=<seq>`)

```mermaid
sequenceDiagram
    participant C as Client (lastSeq = 10)
    participant H as WsHub
    participant DB as SQLite
    participant S as MatchSimulator

    C->>H: Connect /ws?matchId=demo&since=10
    Note over H: Synchronously add socket to room<br/>with replaying = true & buffer = []
    H->>DB: SELECT * FROM balls<br/>WHERE match_id='demo' AND seq > 10 ORDER BY seq ASC
    DB-->>H: Missed balls [11, 12]

    par Concurrent live ball during replay
        S->>H: broadcast("demo", { type: "ball", seq: 13 })
        Note over H: Client is replaying=true<br/>so seq 13 is pushed to client.buffer
    and Stream missed history
        H-->>C: { type: "connected", latestSeq: 12, replayingCount: 2 }
        H-->>C: { type: "ball", seq: 11, replayed: true }
        H-->>C: { type: "ball", seq: 12, replayed: true }
    end

    Note over H: Drain buffer deduping by seq > lastSentSeq (12)
    H-->>C: { type: "ball", seq: 13 }
    Note over H: Set replaying = false (live mode)
    H-->>C: { type: "sync_complete", syncedBalls: 2, lastSeq: 13 }
```

**Why zero balls are dropped or duplicated:** registering the client in the room with `replaying = true` happens synchronously *before* querying SQLite, so no live event can slip between the query snapshot and live subscription. Every event checks `seq > client.lastSentSeq` before sending.

### B. Non-Blocking Live Ball + Async AI Pipeline

```mermaid
sequenceDiagram
    participant S as MatchSimulator
    participant DB as SQLite
    participant H as WsHub (+ Redis)
    participant C as All Connected Clients
    participant AI as Groq / Fallback AI

    S->>DB: BEGIN IMMEDIATE; INSERT ball(seq=N); UPDATE matches.next_seq=N+1; COMMIT
    opt Over just completed (isLegal && ballInOver == 6)
        S->>DB: Score pending predictions (+10 / +3 / 0)
    end
    S->>H: broadcast({ type: "ball", seq: N, scoreboard, commentary: "" })
    H-->>C: Immediate fan-out (<100ms for 50 clients)
    opt Over predictions scored
        S->>H: broadcast({ type: "prediction_scored", results, leaderboard })
    end
    S->>AI: Async generateBallCommentary(ballDataOnly)
    AI-->>S: 1-line commentary
    S->>DB: UPDATE balls SET commentary=? WHERE seq=N
    S->>H: broadcast({ type: "commentary", seq: N, commentary })
    H-->>C: Patch ball row in place (never blocks live feed)
    opt Innings concluded
        S->>AI: Async generateInningsSummary(innStats)
        AI-->>S: 3 grounded highlights
        S->>DB: INSERT OR REPLACE innings_summaries
        S->>H: broadcast({ type: "innings_summary", summary })
    end
```

### C. Grounded "Ask the Match" Flow
1. Client posts `{ question }` to `POST /api/matches/:id/ask`.
2. Server reads all `balls` for the current `match_epoch` from SQLite and runs `buildMatchSnapshot()` via `cricketEngine.js`.
3. Only that computed JSON summary (batting card, bowling figures, extras, partnerships, fall of wickets, over summaries, target/RRR) is passed to Groq with strict instructions to quote exact numbers and refuse anything unsupported.
4. Response includes `{ answer, grounded, refused, asOfSeq }`. If Groq errors or times out (9s abort), the deterministic Q&A engine answers strictly from the same snapshot.

---

## 3. Data Model

```mermaid
erDiagram
    USERS ||--o{ PREDICTIONS : submits
    USERS ||--o{ CHAT_MESSAGES : sends
    MATCHES ||--o{ BALLS : contains
    MATCHES ||--o{ PREDICTIONS : scopes
    MATCHES ||--o{ CHAT_MESSAGES : hosts
    MATCHES ||--o{ INNINGS_SUMMARIES : summarizes

    USERS {
        INTEGER id PK
        TEXT email UK "COLLATE NOCASE"
        TEXT password_hash "salt:scrypt64Hex"
        TEXT name
        TEXT role "CHECK ('fan','admin')"
        TEXT created_at
    }

    MATCHES {
        TEXT id PK "e.g. 'demo'"
        TEXT title
        TEXT format "default 'T6 Blitz'"
        TEXT venue
        TEXT team_a
        TEXT team_a_short
        TEXT team_a_color
        TEXT team_b
        TEXT team_b_short
        TEXT team_b_color
        INTEGER overs_per_innings "default 6"
        TEXT status "live | innings_break | completed"
        INTEGER current_innings "1 | 2"
        INTEGER match_epoch "increments on loop"
        INTEGER target "nullable"
        TEXT toss_text
        TEXT result_text "nullable"
        INTEGER next_seq "monotonic, never resets"
        TEXT updated_at
    }

    BALLS {
        INTEGER id PK
        TEXT match_id FK
        INTEGER seq "UNIQUE(match_id, seq)"
        INTEGER match_epoch
        INTEGER innings "1 | 2"
        INTEGER over_num "1-indexed"
        INTEGER ball_in_over "0..6 (legal count)"
        INTEGER runs "batter runs"
        INTEGER extras
        TEXT extra_type "wide | noball | null"
        INTEGER total_runs "runs + extras"
        INTEGER is_legal "0 | 1"
        INTEGER wicket "0 | 1"
        TEXT wicket_type "nullable"
        TEXT dismissed_batter "nullable"
        TEXT batsman
        TEXT non_striker
        TEXT bowler
        TEXT commentary "filled async"
        TEXT timestamp
    }

    PREDICTIONS {
        INTEGER id PK
        TEXT match_id FK
        INTEGER match_epoch
        INTEGER user_id FK
        INTEGER innings "1 | 2"
        INTEGER over_num "1-indexed"
        TEXT bucket "0-5 | 6-10 | 11+"
        INTEGER actual_runs "nullable"
        INTEGER points_awarded "10 | 3 | 0 | null"
        TEXT status "pending | scored"
        TEXT created_at
    }

    CHAT_MESSAGES {
        INTEGER id PK
        TEXT match_id FK
        INTEGER user_id FK
        TEXT user_name
        TEXT user_role
        TEXT text
        TEXT created_at
    }

    INNINGS_SUMMARIES {
        INTEGER id PK
        TEXT match_id FK
        INTEGER match_epoch
        INTEGER innings "1 | 2"
        TEXT batting_team
        TEXT score_line
        TEXT highlights_json "JSON array of 3 strings"
        TEXT created_at
    }
```

### Constraints & Indexes
| Table | Unique / Integrity Constraints | Indexes |
|---|---|---|
| `users` | `email UNIQUE COLLATE NOCASE`, `role CHECK ('fan', 'admin')` | PK + unique index on `email` |
| `matches` | `status CHECK ('live', 'innings_break', 'completed')` | PK on `id` |
| `balls` | `UNIQUE (match_id, seq)`, FK → `matches` (`ON DELETE CASCADE`) | `idx_balls_match_seq (match_id, seq)` (powers `since=<seq>` replay), `idx_balls_match_epoch_innings (match_id, match_epoch, innings, seq)` |
| `predictions` | `UNIQUE (match_id, match_epoch, user_id, innings, over_num)` (enforces 1 pick per fan per over), `bucket CHECK ('0-5', '6-10', '11+')`, FK → `matches`, `users` | `idx_predictions_lookup (match_id, match_epoch, innings, over_num)` |
| `chat_messages` | FK → `matches`, `users` (`ON DELETE CASCADE`) | `idx_chat_match_id (match_id, id)` |
| `innings_summaries` | `UNIQUE (match_id, match_epoch, innings)`, FK → `matches` | PK + unique constraint |

### Key Data Invariants
- **`next_seq` never resets across loops:** When `demo` finishes and restarts, `match_epoch` increments (`1 → 2 → 3`), `balls` for the old epoch stay stored, and `next_seq` keeps climbing monotonically. Any client holding `since=<seq>` replays smoothly without collisions or regression.
- **Event-sourced scoreboard:** Scoreboard state (`runs`, `wickets`, `overs`, `crr`, `target`, `rrr`, batting/bowling cards, partnerships, fall of wickets) is always derived deterministically from persisted `balls` for the current `match_epoch` — there is no mutable counter to drift out of sync.
- **Legal-balls-only overs:** `is_legal = 0` on wides and no-balls; they add to `total_runs` and `extras` without incrementing `legalBalls` or `ball_in_over`.
- **Server-enforced prediction locking:** A prediction is rejected with `409` if *any* ball row exists for `(match_id, match_epoch, innings, over_num)` (including a wide or no-ball before legal ball 1).

---

## 4. Key Trade-Offs

| Decision | What We Chose | Benefit | Cost / Limitation | Production Upgrade |
|---|---|---|---|---|
| **Database** | Built-in `node:sqlite` (`WAL` mode) | Zero external services or native C++ build; single-file persistence; `BEGIN IMMEDIATE` transactions. | Single-writer lock; not suitable for multi-host write scaling; `node:sqlite` emits an experimental warning. | PostgreSQL (primary + read replicas) with pooled connections. |
| **Auth & Crypto** | Custom HS256 JWT + `node:crypto` `scryptSync` | Zero auth dependencies; full server-side role control; safe `timingSafeEqual` verification. | No refresh-token rotation or server-side revocation list; dev secret fallback must be overridden in production. | Short-lived access tokens + refresh tokens / revocation store in Redis. |
| **WebSocket Transport** | Native `ws` | Tiny overhead, explicit control over `replaying`/`buffer` state and heartbeat ping/pong. | No built-in HTTP long-polling fallback or automatic rooms/acks like Socket.IO. | Keep `ws` behind L7 LB with tuned keepalives, or uWebSockets.js for massive fan-out. |
| **Multi-Instance Sync** | Redis Pub/Sub (`krikbuzz:events`) | Simple, low-latency cross-instance fan-out; origin ID prevents self-echo. | Fire-and-forget (missed Pub/Sub messages while a node is down aren't replayed by Redis alone — DB `since=<seq>` recovers clients). | Redis Streams or NATS JetStream for durable inter-node delivery. |
| **Rate Limiting** | In-memory sliding window (`5 msgs / 10s`) | Zero latency and zero external dependency for single-node runs. | Resets on restart and isn't shared across multiple API replicas. | Redis sliding-window Lua script keyed by `userId`. |
| **AI Commentary Timing** | Async after ball broadcast | Live feed latency stays `<100ms` even if the LLM takes seconds or fails. | Brief window where a fresh ball renders before its 1-line commentary patches in. | Pre-warmed fast model + background worker queue deduped by `(matchId, seq)`. |
| **AI Provider Strategy** | Groq (`openai/gpt-oss-20b`) + deterministic fallback | Fast responses with zero-downtime local/CI reliability and strict grounding even with no API key. | Deterministic fallback is less expressive than a live LLM; rule-based abuse filter runs before the LLM check. | Dedicated moderation classifier + structured JSON schema enforcement on LLM output. |
| **Wicket Alerts** | Client-side Notification API via SW `showNotification` | Works instantly on `localhost`/HTTPS with zero VAPID/push-server setup. | Only fires while a tab/PWA window is open (not closed-tab background push). | Web Push protocol with VAPID keys, push subscription table, and server dispatch on wickets. |
| **Offline Scorecard** | Service Worker (`sw.js`) + `localStorage` snapshot | Instant offline view of the last synced score and balls; zero-dependency caching. | `localStorage` is synchronous and size-limited; disabled on plain HTTP LAN IPs. | IndexedDB for larger match archives + background sync. |
| **Single-Writer Simulator** | `DISABLE_SIMULATOR=true` on replica nodes | Avoids duplicate ball generation when running 2+ instances behind Redis Pub/Sub. | Single point of failure for the demo loop if `node-1` dies. | Leader election (Redis lock / advisory lock) so a replica promotes automatically. |
| **Live Fixtures** | Cached Sportmonks v2.0 server proxy | Real T20I/BBL/T20C scorecards without exposing `CRICKET_API_KEY` to browsers. | Extra surface area outside core demo simulator; tied to third-party plan limits. | Separate microservice/cache layer with circuit breaker. |

---

## 5. Scaling to 100,000 Concurrent Fans

### What Breaks First
1. **Single-process WS broadcast loop:** Calling `ws.send()` and JSON-serializing 100,000 times inside one Node.js event loop stalls ticks, inflates tail latency past 1s, and saturates single-core TLS/CPU.
2. **Reconnect thundering herd against SQLite:** A brief carrier outage sends tens of thousands of `since=<seq>` replay queries simultaneously, saturating SQLite's disk I/O and read concurrency.
3. **In-memory chat rate limiter & single DB writer:** Multi-instance replicas diverge on rate limits and contend on SQLite's file write lock.
4. **LLM fan-out / rate limits:** Never call Groq per viewer — a single match update must trigger exactly *one* LLM job.

### Target Scaled Topology
- **Stateless WS Gateways:** Run 10–15 Node.js `ws` pods (~8–10k sockets each) behind an L7 load balancer. Serialize each ball payload *once* before looping over local sockets.
- **Pub/Sub Backbone:** Broadcast from the match ingestion/writer service to all WS gateways via **Redis Pub/Sub** (already implemented in `wsHub.js`) or **NATS**.
- **Hot Replay Cache:** Mirror the latest 500 balls per match into a **Redis Sorted Set** (`ZRANGEBYSCORE match:demo:balls (since +inf`) so 99% of `since=<seq>` reconnects never touch the primary database.
- **Primary Database:** Migrate from `node:sqlite` to **PostgreSQL** with read replicas and partitioned `balls` by `(match_id, match_epoch)`.
- **Shared Rate Limiting & Auth Revocation:** Back the `5/10s` chat limiter and JWT blocklist with Redis.
- **Async AI Worker Queue:** Consume ball events from a queue with idempotency key `(match_id, seq)` so commentary and innings summaries are generated exactly once per event and published back through Redis.
- **Edge Protection:** Keep jittered exponential backoff on `useMatchSocket` (already implemented) to spread reconnect bursts smoothly.

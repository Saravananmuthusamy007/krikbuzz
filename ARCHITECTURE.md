# Krikbuzz Live — System Architecture

## 1. High-Level System Architecture

```mermaid
flowchart LR
    subgraph Client["Frontend (React + Vite + Vercel)"]
        UI["Match Centre UI"]
        WSClient["Native WebSocket Client\n(since=<lastSeq> replay)"]
        API["Axios REST Client\n(JWT Bearer)"]
    end

    subgraph Backend["Backend (Node.js + Express + ws on Render/Railway)"]
        REST["REST API & Middleware\n(Helmet, CORS, Zod, JWT, RBAC)"]
        Sim["Always-Live Demo Simulator\n(3s interval loop)"]
        WSHub["Native WS Hub\n(Buffering Subscriber)"]
        Pred["Prediction Scoring Service\n(Transactional)"]
        Mod["Chat Moderation Service\n(Rules + Gemini + Fallback)"]
        CommW["Async Commentary Worker\n(Non-blocking queue)"]
        Ask["Grounded Ask-the-Match\n(Controlled SQL Facts)"]
    end

    subgraph Data["Persistence & Scaling"]
        PG[("PostgreSQL (Neon / Local)\nSource of Truth")]
        Redis[("Optional Redis Pub/Sub\n(Upstash)")]
        Gemini["Google Gemini API\n(@google/genai)"]
    end

    API --> REST
    WSClient <-->|"WSS /ws?matchId=demo&since=<seq>"| WSHub
    REST --> PG
    REST --> Mod
    REST --> Ask
    Sim -->|"1. Persist Ball (TX)"| PG
    Sim -->|"2. Immediate Broadcast"| WSHub
    Sim -->|"3. Enqueue Job"| CommW
    Sim -->|"4. Score Completed Over"| Pred
    Pred --> PG
    Pred --> WSHub
    CommW --> Gemini
    CommW --> PG
    CommW --> WSHub
    Mod --> Gemini
    Ask --> Gemini
    WSHub <--> Redis
```

---

## 2. Database Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ PREDICTIONS : submits
    USERS ||--o{ CHAT_MESSAGES : sends
    USERS ||--o{ MODERATION_EVENTS : triggers
    MATCHES ||--o{ BALLS : records
    MATCHES ||--o{ PREDICTIONS : receives
    MATCHES ||--o{ PREDICTION_RESULTS : scores
    MATCHES ||--o{ CHAT_MESSAGES : hosts
    MATCHES ||--o{ INNINGS_SUMMARIES : summarizes

    USERS {
        uuid id PK
        varchar name
        varchar email UK
        text password_hash
        varchar role
        timestamptz created_at
    }

    MATCHES {
        varchar id PK "demo"
        varchar home_team
        varchar away_team
        varchar status
        int current_innings
        varchar current_over
        int total_runs
        int total_wickets
        int legal_balls
        int match_cycle
    }

    BALLS {
        uuid id PK
        varchar match_id FK
        bigint seq "UNIQUE(match_id, seq)"
        int match_cycle
        int innings
        int over_number
        int ball_number
        varchar batsman
        varchar bowler
        int batter_runs
        int extra_runs
        varchar extra_type
        int total_runs
        boolean is_wicket
        boolean is_legal
        text commentary
    }

    PREDICTIONS {
        uuid id PK
        uuid user_id FK
        varchar match_id FK
        int match_cycle
        int innings
        int over_number
        varchar bucket "0-5 | 6-10 | 11+"
        int points
        boolean is_scored
    }

    PREDICTION_RESULTS {
        uuid id PK
        varchar match_id FK
        int match_cycle
        int innings
        int over_number
        int total_runs
        varchar actual_bucket
    }

    CHAT_MESSAGES {
        uuid id PK
        uuid user_id FK
        varchar match_id FK
        text message
        varchar moderation_status
        timestamptz created_at
    }
```

### Continuous Looping Without Overwriting History
The `demo` match uses an incrementing `match_cycle` integer. Every delivery ever bowled keeps an ever-increasing `seq` (`UNIQUE(match_id, seq)`) and is never deleted or overwritten. Scoreboards calculate stats from `balls` filtered to the current `match_cycle`.

---

## 3. WebSocket Reconnection & Race-Free Replay Flow

A naive implementation queries missed balls from PostgreSQL *first* and subscribes to live broadcasts *second*. Any ball generated during that async gap disappears permanently.

Krikbuzz Live eliminates this race condition using a **buffering subscriber**:

```mermaid
sequenceDiagram
    participant C as Client (lastSeq=6)
    participant H as MatchWebSocketHub
    participant DB as PostgreSQL

    C->>H: Connect /ws?matchId=demo&since=6
    H->>H: 1. Register client (mode="buffering")
    Note over H: Live balls #10, #11 arrive now<br/>and go into client.buffer
    H->>DB: 2. SELECT * FROM balls WHERE match_id='demo' AND seq > 6 ORDER BY seq ASC
    DB-->>H: Balls [#7, #8, #9, #10]
    H->>C: 3. Send historical [#7, #8, #9, #10] (replay=true)
    H->>H: 4. Sort & drain client.buffer, skip seq already in deliveredSeqs
    H->>C: 5. Send live [#11] (deduplicated)
    H->>H: 6. Switch client mode="live"
    H->>C: replay_complete { lastSeq: 11 }
```

---

## 4. Prediction Locking & Transactional Scoring Workflow

```mermaid
flowchart TD
    A["Fan submits POST /api/matches/:id/predictions"] --> B{"Valid innings, over & bucket?"}
    B -->|No| E1["400 Bad Request"]
    B -->|Yes| C{"Any ball bowled in over\nor result already recorded?"}
    C -->|Yes| E2["409 Over Locked"]
    C -->|No| D{"Already predicted this\nuser/cycle/innings/over?"}
    D -->|Yes| E3["409 Duplicate Prediction"]
    D -->|No| F["Insert prediction (points=0, is_scored=false)"]
    F --> G["When 6th legal ball completes over"]
    G --> H["BEGIN TX: INSERT prediction_results ON CONFLICT DO NOTHING"]
    H --> I{"Inserted new result row?"}
    I -->|No| J["Already scored — exit safely (idempotent)"]
    I -->|Yes| K["Score pending predictions: Exact +10, Adjacent +3, Miss 0"]
    K --> L["COMMIT TX & broadcast leaderboard_update over WS"]
```

---

## 5. Fan Chat Moderation Pipeline

```mermaid
flowchart LR
    M["POST /api/matches/:id/chat"] --> RL{"Sliding window\n<= 5 msg / 10s?"}
    RL -->|No| R429["HTTP 429"]
    RL -->|Yes| R1{"Rule-based prefilter\n(abuse, hate, threats, spam)"}
    R1 -->|Blocked| B422["Audit to moderation_events\nHTTP 422 (Never broadcast)"]
    R1 -->|Pass| AI{"Gemini configured?"}
    AI -->|Yes| G["Contextual AI Classification"]
    G -->|Blocked| B422
    G -->|Allowed| OK["Persist to chat_messages\nBroadcast over WS\nHTTP 201"]
    G -->|Error| FB{"Safe fallback filter"}
    AI -->|No| FB
    FB -->|Blocked| B422
    FB -->|Pass| OK
```

---

## 6. Asynchronous AI Commentary Architecture

```text
Ball Simulation Tick
  │
  ├─► PostgreSQL INSERT (committed)
  ├─► Immediate WebSocket broadcast ({ type: "ball", seq, ball })
  └─► Enqueue ball to CommentaryWorker (non-blocking setImmediate)
        │
        ├─► Google Gemini (@google/genai) OR deterministic fallback
        ├─► UPDATE balls SET commentary=..., commentary_source=...
        └─► WebSocket broadcast ({ type: "commentary", seq, commentary })
```

---

## 7. Grounded "Ask the Match" Assistant

1. **Intent Classification**: Maps the user question to a fixed safe intent (`top_scorer`, `top_bowler`, `wickets`, `run_rate`, `sixes`, `fours`, `extras`, `previous_over`, `current_score`, `player_runs`, or `unsupported`). **The LLM never writes or executes SQL.**
2. **Controlled Data Retrieval**: Fetches cycle balls via parameterized SQL and aggregates verified statistics via `scoreService.js`.
3. **Deterministic + Optional Gemini Phrasing**: Pure numerical queries return exact deterministic facts. Narrative queries may be phrased by Gemini with a strict fact-only system prompt.
4. **Numeric Fact Validation**: Extracts every number from the LLM response and verifies it exists in the retrieved facts JSON. Any mismatch immediately falls back to the verified deterministic answer.
5. **Strict Refusal**: Out-of-scope or missing-data questions return `"I don't have enough match data to answer that question."`

---

## 8. Security Decisions

- **Public signup privilege lock**: `role: 'fan'` is hardcoded in `authController.signup`; any `role` field in the request body is ignored.
- **No long-lived JWT in WS query strings**: Clients request a 60-second signed ticket via `POST /api/auth/ws-ticket` (`purpose: 'ws-ticket'`).
- **Parameterized SQL everywhere**: Prevents SQL injection across all repositories.
- **Secrets isolation**: `GEMINI_API_KEY`, `JWT_SECRET`, and `DATABASE_URL` exist strictly on the backend.
- **Blocked chat isolation**: Rejected messages go to `moderation_events` (admin audit only), never `chat_messages`.
- **Hardening middleware**: Helmet security headers, strict CORS allow-list, JSON payload limit (`64kb`), Express rate limiting.

---

## 9. Scaling Roadmap

### 50 Simultaneous Clients (Current Verified Single Instance)
- Single Node.js process with `pg` connection pool (`max: 20`) and in-memory per-match WS rooms.
- Verified fan-out latency in automated tests is well under 1 second with zero dropped or duplicate deliveries.

### 1,000 Simultaneous Clients
- Enable **Upstash Redis Pub/Sub** (`REDIS_URL`) to run 2–4 horizontal backend instances behind a sticky-free load balancer.
- Move chat sliding-window rate limiting to Redis (`ZSET` or atomic Lua script).
- Run a single leader-elected simulator worker (e.g., Redis distributed lock) so only one instance bowls deliveries while all instances fan out to local WS clients.
- Use read replicas / short-lived in-memory snapshot caching (1–2s TTL) for `GET /api/matches/:id`.

### 100,000 Simultaneous Clients
- Dedicated stateless WebSocket gateway tier (horizontally autoscaled behind an L7 ALB with high `ulimit -n`).
- Partition match fan-out across sharded Redis Streams / NATS / Kafka topics.
- Separate background AI commentary workers consuming from a durable queue (SQS/BullMQ) with token-bucket Gemini rate control.
- PgBouncer transaction pooling in front of PostgreSQL + CDN edge caching for match detail snapshots.
- *Note: 100,000 concurrent connections have not been load-tested in this single-instance development deployment.*

---

## 10. Key Technical Trade-offs

- **Native `ws` vs Socket.IO**: Evaluators require `/ws?matchId=demo&since=<seq>` compatible with standard WebSocket clients. Native `ws` provides lower framing overhead, full control over buffering replay, and direct protocol compliance.
- **Append-only `balls` with `match_cycle` vs truncating tables**: Preserves immutable audit history and monotonically increasing `seq` while allowing the demo match to loop endlessly.
- **Deterministic Q&A core + validated LLM phrasing**: Trades a little conversational looseness for guaranteed numeric accuracy and zero hallucinated match statistics.

# Krikbuzz Live

**Krikbuzz Live** is a production-ready, real-time cricket match centre featuring an always-live server-side match simulator, native WebSocket streaming with race-free missed-ball replay, transactional over predictions and leaderboards, AI-moderated fan chat, asynchronous ball-by-ball commentary, and a strictly grounded **Ask the Match** AI assistant.

---

## Features

- **Authentication & RBAC (M1)**: `bcryptjs` password hashing, JWT authentication, Zod validation, forced `fan` role on public signup, seeded `admin` account, protected admin-only simulation & operations routes.
- **Always-Live Demo Simulator (M2)**: Independent server-side loop generating deliveries every 3 seconds for match ID `demo` even with zero browsers connected. Persists every ball before broadcasting, handles legal/illegal deliveries (`wide`, `no_ball`, `bye`, `leg_bye`), wickets, strike rotation, innings transitions, and continuous match cycling without deleting ball history.
- **Native WebSocket Real-Time & Replay (M3)**: Built with `ws` (no Socket.IO) at `/ws?matchId=<id>&since=<seq>`. Implements the **buffering-subscriber pattern** to prevent missed-ball race conditions during reconnect replay, sequence deduplication, ping/pong heartbeat, backpressure limits, graceful shutdown, and optional Redis Pub/Sub horizontal scaling.
- **Over Prediction Engine & Leaderboard (M4)**: Fans predict `0-5`, `6-10`, or `11+` runs (including extras) before an over starts. Automatic over lock, unique prediction constraint, transactional once-per-over scoring (`10` exact / `3` adjacent / `0` miss), and live WebSocket leaderboard updates.
- **Fan Chat & AI Moderation (M5)**: Persistent match-specific chat room, sliding-window server-side rate limiter (`5 messages / 10 seconds / user`), rule-based prefilter + Google Gemini contextual moderation + safe fallback. Blocked messages return **HTTP 422**, are never broadcast, and are never stored as approved messages.
- **AI Ball-by-Ball Commentary & Grounded Q&A (M6)**:
  - Non-blocking background queue generates one-line delivery commentary via `@google/genai` (with deterministic fallback) and pushes separate `commentary` WebSocket updates.
  - **Ask the Match** classifies questions, queries controlled PostgreSQL data, optionally formats with Gemini, and validates every numeric claim against retrieved facts before replying. Unsupported questions strictly return: `"I don't have enough match data to answer that question."`
- **Responsive Broadcast UI**: Dark navy/charcoal & cricket-green theme built with React, Vite, Tailwind CSS, Recharts, Lucide React, and React Hot Toast.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, Vite, JavaScript (ES6+), Tailwind CSS, React Router DOM, Axios, Recharts, Lucide React, React Hot Toast, Native Browser WebSocket API |
| **Backend** | Node.js 20+, Express.js (ES Modules), `ws`, PostgreSQL (`pg`), `jsonwebtoken`, `bcryptjs`, `zod`, `helmet`, `express-rate-limit`, `cors`, `dotenv`, `redis` (optional) |
| **AI** | Google Gemini via official `@google/genai` SDK (backend-only with safe deterministic fallbacks) |
| **Testing** | Jest + Supertest + native `ws` integration clients |
| **Deployment** | Frontend: Vercel (`frontend/vercel.json`) • Backend: Render/Railway (`render.yaml`) • DB: Neon / local PostgreSQL • Optional Redis: Upstash |

---

## Project Structure

```text
krikbuzz-live/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── common/          # Navbar, ProtectedRoute, ConnectionBadge, States
│   │   │   ├── scoreboard/      # ScoreboardPanel, MatchStatsCharts (Recharts)
│   │   │   ├── commentary/      # CommentaryFeed, innings summaries
│   │   │   ├── predictions/     # PredictionPanel
│   │   │   ├── leaderboard/     # LeaderboardPanel
│   │   │   ├── chat/            # ChatPanel
│   │   │   └── assistant/       # AskMatchPanel
│   │   ├── pages/               # HomePage, MatchCentrePage, FeaturePages, AuthPages, AdminDashboardPage
│   │   ├── hooks/               # useLiveMatch
│   │   ├── context/             # AuthContext
│   │   ├── services/            # Axios API client & auth token storage
│   │   ├── websocket/           # Native MatchWebSocketClient with replay & backoff
│   │   ├── utils/               # Formatters & badge helpers
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env.example
│   ├── vercel.json
│   └── package.json
├── backend/
│   ├── migrations/
│   │   └── 001_initial_schema.sql
│   ├── src/
│   │   ├── config/              # env.js
│   │   ├── database/            # pool.js, migrate.js, seed.js
│   │   ├── middleware/          # auth.js, rateLimit.js, errorHandler.js
│   │   ├── validators/          # schemas.js (Zod)
│   │   ├── repositories/        # user, match, ball, prediction, chat
│   │   ├── services/            # scoreService.js, predictionService.js
│   │   ├── simulator/           # roster.js, simulatorService.js
│   │   ├── websocket/           # wsHub.js, redisAdapter.js
│   │   ├── ai/                  # geminiClient.js, commentaryService.js, moderationService.js, askMatchService.js
│   │   ├── controllers/         # auth, match, chat, admin
│   │   ├── routes/              # authRoutes, matchRoutes, adminRoutes
│   │   ├── utils/               # logger.js, errors.js
│   │   ├── app.js
│   │   └── server.js
│   ├── tests/                   # scoreAndSimulator, websocketReplay, aiAndModeration, apiAndAuth
│   ├── .env.example
│   ├── jest.config.js
│   └── package.json
├── ARCHITECTURE.md
├── README.md
├── render.yaml
└── package.json
```

---

## Local Setup & Quick Start

### 1. Install Dependencies

```bash
npm run install:all
```

### 2. Configure Environment Variables

Copy the example files and fill in your credentials (never commit `.env`):

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Minimum required backend env vars:
- `DATABASE_URL` — PostgreSQL connection string (local PostgreSQL or Neon)
- `JWT_SECRET` — Random secret (32+ characters in production)
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` — Admin seed credentials

Optional backend env vars:
- `GEMINI_API_KEY` — Enables Google Gemini commentary, moderation, and Q&A phrasing (safe deterministic fallbacks are used when omitted)
- `CRICKET_API_KEY` — Enables real-world matches from CricketData.org (`https://api.cricapi.com/v1`), backend-only with caching & quota protection (free plan: 100 hits/day)
- `REDIS_URL` — Enables multi-instance Redis Pub/Sub scaling (e.g., Upstash Redis)

### 3. Database Setup (Migrations & Seed)

Create the PostgreSQL database (e.g., `krikbuzz_live`), then run:

```bash
npm run migrate
npm run seed
```

Note: `server.js` also runs migrations and idempotent seeding automatically on startup.

### 4. Run Backend & Frontend

Terminal 1 (Backend on `http://localhost:5000`, WS at `ws://localhost:5000/ws?matchId=demo&since=<seq>`):
```bash
npm run dev:backend
```

Terminal 2 (Frontend on `http://localhost:5173`):
```bash
npm run dev:frontend
```

### Default Seeded Demo Accounts

Configured via `backend/.env` (override in production!):
- **Fan**: `fan@example.com` / `password123`
- **Admin**: `admin@krikbuzz.live` / `ChangeMeAdmin123!`

---

## API Contract

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Returns `{ "status": "ok" }` |
| `POST` | `/api/auth/signup` | Public | Creates a `fan` user, returns `{ token, user }` |
| `POST` | `/api/auth/login` | Public | Logs in, returns `{ token, user }` |
| `GET` | `/api/auth/me` | Bearer | Current user profile |
| `POST` | `/api/auth/ws-ticket` | Bearer | Mints short-lived 60s WS ticket |
| `GET` | `/api/matches` | Public | Lists matches including `demo` |
| `GET` | `/api/matches/:id` | Public | Full computed scorecard, stats & summaries |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ "balls": [...] }` in ascending `seq` order |
| `GET` | `/api/matches/:id/leaderboard` | Public | Sorted prediction leaderboard |
| `POST` | `/api/matches/:id/predictions` | Bearer | Submit prediction (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/predictions/me` | Bearer | Authenticated user's predictions |
| `GET` | `/api/matches/:id/chat` | Public | Approved chat history |
| `POST` | `/api/matches/:id/chat` | Bearer | Post chat message (rate-limited; HTTP `422` if blocked) |
| `POST` | `/api/matches/:id/ask` | Public | Grounded Q&A returning `{ "answer": "..." }` |
| `POST` | `/api/matches/:id/simulate` | Admin | Control simulator (`start`, `stop`, `restart`, `tick`, `status`) |
| `GET` | `/api/admin/overview` | Admin | Admin users, WS stats, simulator & moderation audit |
| `GET` | `/api/real-matches/status` | Public | CricketData.org config, quota & active tracker status (never leaks key) |
| `GET` | `/api/real-matches` | Public | Cached current matches from CricketData.org (`currentMatches`) |
| `GET` | `/api/real-matches/:externalId/info` | Public | Fetch/sync real match info (`match_info`) into DB as `cric_<id>` |
| `GET` | `/api/real-matches/:externalId/scorecard` | Public | Official normalized scorecard (`match_scorecard`) |
| `GET` | `/api/real-matches/:externalId/bbb` | Public | Official ball-by-ball (`match_bbb`) when enabled by plan |
| `POST` | `/api/real-matches/:externalId/sync` | Public/Admin | Manual sync (respects TTL cache; admins may pass `{ force: true }`) |
| `POST` | `/api/real-matches/:externalId/track` | Admin | Start/stop controlled background polling (`>= 30s`, default `120s`) |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public/Ticket | Native WebSocket stream with buffering replay |

---

## Running Tests

```bash
npm test
```

Build frontend for production:
```bash
npm run build:frontend
```

---

## Deployment Guide

### Database (Neon PostgreSQL)
1. Create a Neon project and copy the connection string.
2. Set `DATABASE_URL` and `DB_SSL=true` in your backend host environment.

### Backend (Render or Railway)
1. Use the included [render.yaml](./render.yaml) (or configure Railway with root dir `backend`, start command `npm run migrate && npm run seed && npm start`).
2. Use a persistent always-on plan (do **not** deploy the backend simulator to serverless functions like Vercel Functions).
3. Configure `CORS_ORIGIN` to your exact Vercel frontend URL.
4. Set `JWT_SECRET`, `WS_TICKET_SECRET`, `GEMINI_API_KEY`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.

### Frontend (Vercel)
1. Import the repo with root directory `frontend`.
2. Set environment variables:
   - `VITE_API_URL=https://your-backend.onrender.com`
   - `VITE_WS_URL=wss://your-backend.onrender.com`
3. Deploy. `frontend/vercel.json` handles SPA rewrites and security headers.

---

## Feature Status & Known Limitations

- **Implemented**: Auth/RBAC, PostgreSQL schema & migrations, always-live `demo` simulator, legal/illegal ball scoring engine, native WebSocket hub with race-free buffering replay, optional Redis Pub/Sub adapter, predictions with locking & transactional once-per-over scoring, leaderboard, rate-limited moderated fan chat, async commentary queue, grounded Ask the Match assistant, responsive React UI, Admin Dashboard, Jest/Supertest suite, deployment configs.
- **Known Limitations**:
  - In-memory sliding-window chat rate limiter is single-instance; swap to Redis `INCR`/`ZSET` when running multiple backend instances horizontally.
  - 100,000+ concurrent WebSocket connections require horizontal clustering behind an L7 load balancer with Redis Pub/Sub and tuned OS file descriptor limits (only 50 simultaneous local clients are benchmarked in automated tests).
  - Live AI responses require setting `GEMINI_API_KEY`; without it, deterministic fallback commentary, rule-based/safe moderation, and deterministic grounded Q&A keep all features functional.

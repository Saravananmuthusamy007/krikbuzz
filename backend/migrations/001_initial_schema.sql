-- 001_initial_schema.sql
-- Krikbuzz Live relational schema for PostgreSQL

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Users table
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);

-- Matches table (demo match MUST have exact id = 'demo')
CREATE TABLE IF NOT EXISTS matches (
  id VARCHAR(64) PRIMARY KEY,
  home_team VARCHAR(100) NOT NULL,
  away_team VARCHAR(100) NOT NULL,
  home_short VARCHAR(10) NOT NULL DEFAULT 'HOM',
  away_short VARCHAR(10) NOT NULL DEFAULT 'AWY',
  venue VARCHAR(160) NOT NULL,
  format VARCHAR(32) NOT NULL DEFAULT 'T20',
  overs_per_innings INT NOT NULL DEFAULT 20,
  status VARCHAR(24) NOT NULL DEFAULT 'live' CHECK (status IN ('scheduled', 'live', 'innings_break', 'completed')),
  batting_team VARCHAR(100) NOT NULL,
  bowling_team VARCHAR(100) NOT NULL,
  current_innings INT NOT NULL DEFAULT 1,
  current_over VARCHAR(16) NOT NULL DEFAULT '0.0',
  total_runs INT NOT NULL DEFAULT 0,
  total_wickets INT NOT NULL DEFAULT 0,
  legal_balls INT NOT NULL DEFAULT 0,
  target_runs INT,
  first_innings_runs INT,
  first_innings_wickets INT,
  first_innings_overs VARCHAR(16),
  result_text TEXT,
  match_cycle INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Balls table (append-only during normal play, seq strictly increasing per match)
CREATE TABLE IF NOT EXISTS balls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq BIGINT NOT NULL,
  match_cycle INT NOT NULL DEFAULT 1,
  innings INT NOT NULL CHECK (innings IN (1, 2)),
  over_number INT NOT NULL CHECK (over_number >= 1),
  ball_number INT NOT NULL CHECK (ball_number >= 0),
  batting_team VARCHAR(100) NOT NULL,
  bowling_team VARCHAR(100) NOT NULL,
  batsman VARCHAR(100) NOT NULL,
  non_striker VARCHAR(100),
  bowler VARCHAR(100) NOT NULL,
  batter_runs INT NOT NULL DEFAULT 0 CHECK (batter_runs >= 0),
  extra_runs INT NOT NULL DEFAULT 0 CHECK (extra_runs >= 0),
  extra_type VARCHAR(20) CHECK (extra_type IN ('wide', 'no_ball', 'bye', 'leg_bye') OR extra_type IS NULL),
  total_runs INT NOT NULL DEFAULT 0 CHECK (total_runs >= 0),
  is_wicket BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type VARCHAR(40),
  dismissed_batter VARCHAR(100),
  is_legal BOOLEAN NOT NULL DEFAULT TRUE,
  commentary TEXT,
  commentary_source VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (commentary_source IN ('pending', 'gemini', 'fallback')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_balls_match_seq UNIQUE (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls (match_id, seq);
CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings_over ON balls (match_id, match_cycle, innings, over_number);

-- Predictions table
CREATE TABLE IF NOT EXISTS predictions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  match_cycle INT NOT NULL DEFAULT 1,
  innings INT NOT NULL CHECK (innings IN (1, 2)),
  over_number INT NOT NULL CHECK (over_number >= 1),
  bucket VARCHAR(10) NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points INT NOT NULL DEFAULT 0,
  is_scored BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_predictions_user_match_cycle_innings_over UNIQUE (user_id, match_id, match_cycle, innings, over_number)
);

CREATE INDEX IF NOT EXISTS idx_predictions_match_innings_over ON predictions (match_id, innings, over_number);
CREATE INDEX IF NOT EXISTS idx_predictions_match_cycle_lookup ON predictions (match_id, match_cycle, innings, over_number);
CREATE INDEX IF NOT EXISTS idx_predictions_user ON predictions (user_id, match_id);

-- Prediction results (prevents duplicate scoring per over, even across restarts)
CREATE TABLE IF NOT EXISTS prediction_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  match_cycle INT NOT NULL DEFAULT 1,
  innings INT NOT NULL CHECK (innings IN (1, 2)),
  over_number INT NOT NULL CHECK (over_number >= 1),
  total_runs INT NOT NULL CHECK (total_runs >= 0),
  actual_bucket VARCHAR(10) NOT NULL CHECK (actual_bucket IN ('0-5', '6-10', '11+')),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_prediction_results_match_cycle_innings_over UNIQUE (match_id, match_cycle, innings, over_number)
);

-- Approved fan chat messages
CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  moderation_status VARCHAR(20) NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('approved', 'flagged', 'blocked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_match_created ON chat_messages (match_id, created_at);

-- Moderation audit events (separate from approved chat so blocked messages never leak)
CREATE TABLE IF NOT EXISTS moderation_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  reason VARCHAR(200) NOT NULL,
  source VARCHAR(24) NOT NULL DEFAULT 'rule' CHECK (source IN ('rule', 'gemini', 'fallback')),
  snippet VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_moderation_events_match_created ON moderation_events (match_id, created_at DESC);

-- Optional innings summaries
CREATE TABLE IF NOT EXISTS innings_summaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id VARCHAR(64) NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  match_cycle INT NOT NULL DEFAULT 1,
  innings INT NOT NULL CHECK (innings IN (1, 2)),
  summary_text TEXT NOT NULL,
  source VARCHAR(20) NOT NULL DEFAULT 'fallback' CHECK (source IN ('gemini', 'fallback')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_innings_summary UNIQUE (match_id, match_cycle, innings)
);

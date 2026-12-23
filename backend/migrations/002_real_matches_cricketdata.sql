-- 002_real_matches_cricketdata.sql
-- Additive migration for CricketData.org (CricAPI) real-world matches.
-- Keeps the existing 'demo' match and all its ball history completely untouched.

ALTER TABLE matches
  ADD COLUMN IF NOT EXISTS source VARCHAR(24) NOT NULL DEFAULT 'demo'
    CHECK (source IN ('demo', 'cricketdata')),
  ADD COLUMN IF NOT EXISTS external_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS external_status TEXT,
  ADD COLUMN IF NOT EXISTS match_started BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS match_ended BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS bbb_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS fantasy_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS date_time_gmt TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS home_logo TEXT,
  ADD COLUMN IF NOT EXISTS away_logo TEXT,
  ADD COLUMN IF NOT EXISTS external_score_json JSONB,
  ADD COLUMN IF NOT EXISTS external_scorecard_json JSONB,
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_matches_external_id
  ON matches (source, external_id)
  WHERE external_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_matches_source ON matches (source);

-- Ensure demo match is explicitly marked as demo without modifying any scores/history
UPDATE matches
SET source = 'demo',
    bbb_enabled = TRUE
WHERE id = 'demo';

-- Deduplication key for real-world ball-by-ball deliveries from external APIs
ALTER TABLE balls
  ADD COLUMN IF NOT EXISTS external_ball_key VARCHAR(160);

CREATE UNIQUE INDEX IF NOT EXISTS uq_balls_match_external_key
  ON balls (match_id, external_ball_key)
  WHERE external_ball_key IS NOT NULL;

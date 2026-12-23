import { query } from '../database/pool.js';

export const matchRepository = {
  async findAll() {
    const res = await query(
      `SELECT * FROM matches
       ORDER BY CASE WHEN id = 'demo' THEN 0 ELSE 1 END, updated_at DESC`
    );
    return res.rows;
  },

  async findBySource(source) {
    const res = await query(
      `SELECT * FROM matches
       WHERE source = $1
       ORDER BY CASE WHEN status = 'live' THEN 0 WHEN status = 'innings_break' THEN 1 WHEN status = 'scheduled' THEN 2 ELSE 3 END,
                updated_at DESC`,
      [source]
    );
    return res.rows;
  },

  async upsertExternalMatch(match) {
    const res = await query(
      `INSERT INTO matches (
         id, source, external_id, home_team, away_team, home_short, away_short,
         home_logo, away_logo, venue, format, overs_per_innings, status,
         external_status, match_started, match_ended, bbb_enabled, fantasy_enabled,
         date_time_gmt, batting_team, bowling_team, current_innings, current_over,
         total_runs, total_wickets, legal_balls, target_runs,
         first_innings_runs, first_innings_wickets, first_innings_overs,
         result_text, external_score_json, external_scorecard_json, last_synced_at,
         match_cycle, updated_at
       )
       VALUES (
         $1, 'cricketdata', $2, $3, $4, $5, $6,
         $7, $8, $9, $10, $11, $12,
         $13, $14, $15, $16, $17,
         $18, $19, $20, $21, $22,
         $23, $24, $25, $26,
         $27, $28, $29,
         $30, $31::jsonb, $32::jsonb, NOW(),
         1, NOW()
       )
       ON CONFLICT (id) DO UPDATE
       SET home_team = EXCLUDED.home_team,
           away_team = EXCLUDED.away_team,
           home_short = EXCLUDED.home_short,
           away_short = EXCLUDED.away_short,
           home_logo = COALESCE(EXCLUDED.home_logo, matches.home_logo),
           away_logo = COALESCE(EXCLUDED.away_logo, matches.away_logo),
           venue = EXCLUDED.venue,
           format = EXCLUDED.format,
           overs_per_innings = EXCLUDED.overs_per_innings,
           status = EXCLUDED.status,
           external_status = EXCLUDED.external_status,
           match_started = EXCLUDED.match_started,
           match_ended = EXCLUDED.match_ended,
           bbb_enabled = EXCLUDED.bbb_enabled,
           fantasy_enabled = EXCLUDED.fantasy_enabled,
           date_time_gmt = COALESCE(EXCLUDED.date_time_gmt, matches.date_time_gmt),
           batting_team = EXCLUDED.batting_team,
           bowling_team = EXCLUDED.bowling_team,
           current_innings = EXCLUDED.current_innings,
           current_over = EXCLUDED.current_over,
           total_runs = EXCLUDED.total_runs,
           total_wickets = EXCLUDED.total_wickets,
           legal_balls = EXCLUDED.legal_balls,
           target_runs = EXCLUDED.target_runs,
           first_innings_runs = EXCLUDED.first_innings_runs,
           first_innings_wickets = EXCLUDED.first_innings_wickets,
           first_innings_overs = EXCLUDED.first_innings_overs,
           result_text = EXCLUDED.result_text,
           external_score_json = COALESCE(EXCLUDED.external_score_json, matches.external_score_json),
           external_scorecard_json = COALESCE(EXCLUDED.external_scorecard_json, matches.external_scorecard_json),
           last_synced_at = NOW(),
           updated_at = NOW()
       WHERE matches.source = 'cricketdata'
       RETURNING *`,
      [
        match.id,
        match.externalId,
        match.homeTeam,
        match.awayTeam,
        match.homeShort,
        match.awayShort,
        match.homeLogo ?? null,
        match.awayLogo ?? null,
        match.venue,
        match.format,
        match.oversPerInnings,
        match.status,
        match.externalStatus ?? null,
        Boolean(match.matchStarted),
        Boolean(match.matchEnded),
        Boolean(match.bbbEnabled),
        Boolean(match.fantasyEnabled),
        match.dateTimeGMT ?? null,
        match.battingTeam,
        match.bowlingTeam,
        match.currentInnings,
        match.currentOver,
        match.totalRuns,
        match.totalWickets,
        match.legalBalls,
        match.targetRuns ?? null,
        match.firstInningsRuns ?? null,
        match.firstInningsWickets ?? null,
        match.firstInningsOvers ?? null,
        match.resultText ?? null,
        match.externalScoreJson ? JSON.stringify(match.externalScoreJson) : null,
        match.externalScorecardJson ? JSON.stringify(match.externalScorecardJson) : null,
      ]
    );
    return res.rows[0] || null;
  },

  async saveExternalScorecard(id, scorecardJson) {
    const res = await query(
      `UPDATE matches
       SET external_scorecard_json = $2::jsonb,
           last_synced_at = NOW(),
           updated_at = NOW()
       WHERE id = $1 AND source = 'cricketdata'
       RETURNING *`,
      [id, JSON.stringify(scorecardJson)]
    );
    return res.rows[0] || null;
  },

  async findById(id, client = null) {
    const runner = client || { query };
    const res = await runner.query('SELECT * FROM matches WHERE id = $1 LIMIT 1', [id]);
    return res.rows[0] || null;
  },

  async findByIdForUpdate(id, client) {
    const res = await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [id]);
    return res.rows[0] || null;
  },

  async updateState(id, updates, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `UPDATE matches
       SET status = $2,
           batting_team = $3,
           bowling_team = $4,
           current_innings = $5,
           current_over = $6,
           total_runs = $7,
           total_wickets = $8,
           legal_balls = $9,
           target_runs = $10,
           first_innings_runs = $11,
           first_innings_wickets = $12,
           first_innings_overs = $13,
           result_text = $14,
           match_cycle = $15,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        updates.status,
        updates.battingTeam,
        updates.bowlingTeam,
        updates.currentInnings,
        updates.currentOver,
        updates.totalRuns,
        updates.totalWickets,
        updates.legalBalls,
        updates.targetRuns ?? null,
        updates.firstInningsRuns ?? null,
        updates.firstInningsWickets ?? null,
        updates.firstInningsOvers ?? null,
        updates.resultText ?? null,
        updates.matchCycle,
      ]
    );
    return res.rows[0];
  },

  async saveInningsSummary({ matchId, matchCycle, innings, summaryText, source }) {
    const res = await query(
      `INSERT INTO innings_summaries (match_id, match_cycle, innings, summary_text, source)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (match_id, match_cycle, innings)
       DO UPDATE SET summary_text = EXCLUDED.summary_text, source = EXCLUDED.source
       RETURNING *`,
      [matchId, matchCycle, innings, summaryText, source]
    );
    return res.rows[0];
  },

  async getInningsSummaries(matchId, matchCycle) {
    const res = await query(
      `SELECT innings, summary_text, source, created_at
       FROM innings_summaries
       WHERE match_id = $1 AND match_cycle = $2
       ORDER BY innings ASC`,
      [matchId, matchCycle]
    );
    return res.rows;
  },
};

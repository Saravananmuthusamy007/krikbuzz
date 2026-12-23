import { query } from '../database/pool.js';

export function formatBallRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    matchId: row.match_id,
    seq: Number(row.seq),
    matchCycle: Number(row.match_cycle),
    innings: Number(row.innings),
    over: Number(row.over_number),
    overNumber: Number(row.over_number),
    ball: Number(row.ball_number),
    ballNumber: Number(row.ball_number),
    battingTeam: row.batting_team,
    bowlingTeam: row.bowling_team,
    batsman: row.batsman,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    batterRuns: Number(row.batter_runs),
    extraRuns: Number(row.extra_runs),
    extraType: row.extra_type,
    totalRuns: Number(row.total_runs),
    isWicket: Boolean(row.is_wicket),
    wicketType: row.wicket_type,
    dismissedBatter: row.dismissed_batter,
    isLegal: Boolean(row.is_legal),
    commentary: row.commentary,
    commentarySource: row.commentary_source,
    externalBallKey: row.external_ball_key || null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

export const ballRepository = {
  async getLastSeq(matchId, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      'SELECT COALESCE(MAX(seq), 0)::bigint AS last_seq FROM balls WHERE match_id = $1',
      [matchId]
    );
    return Number(res.rows[0].last_seq);
  },

  async insert(ball, client) {
    const res = await client.query(
      `INSERT INTO balls (
         match_id, seq, match_cycle, innings, over_number, ball_number,
         batting_team, bowling_team, batsman, non_striker, bowler,
         batter_runs, extra_runs, extra_type, total_runs,
         is_wicket, wicket_type, dismissed_batter, is_legal,
         commentary, commentary_source
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       RETURNING *`,
      [
        ball.matchId,
        ball.seq,
        ball.matchCycle,
        ball.innings,
        ball.overNumber,
        ball.ballNumber,
        ball.battingTeam,
        ball.bowlingTeam,
        ball.batsman,
        ball.nonStriker,
        ball.bowler,
        ball.batterRuns,
        ball.extraRuns,
        ball.extraType ?? null,
        ball.totalRuns,
        Boolean(ball.isWicket),
        ball.wicketType ?? null,
        ball.dismissedBatter ?? null,
        Boolean(ball.isLegal),
        ball.commentary ?? null,
        ball.commentarySource || 'pending',
      ]
    );
    return formatBallRow(res.rows[0]);
  },

  async insertExternalBallIfNew(ball, client) {
    const res = await client.query(
      `INSERT INTO balls (
         match_id, seq, match_cycle, innings, over_number, ball_number,
         batting_team, bowling_team, batsman, non_striker, bowler,
         batter_runs, extra_runs, extra_type, total_runs,
         is_wicket, wicket_type, dismissed_batter, is_legal,
         commentary, commentary_source, external_ball_key
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
       ON CONFLICT (match_id, external_ball_key) WHERE external_ball_key IS NOT NULL DO NOTHING
       RETURNING *`,
      [
        ball.matchId,
        ball.seq,
        ball.matchCycle || 1,
        ball.innings,
        ball.overNumber,
        ball.ballNumber,
        ball.battingTeam,
        ball.bowlingTeam,
        ball.batsman,
        ball.nonStriker ?? null,
        ball.bowler,
        ball.batterRuns,
        ball.extraRuns,
        ball.extraType ?? null,
        ball.totalRuns,
        Boolean(ball.isWicket),
        ball.wicketType ?? null,
        ball.dismissedBatter ?? null,
        Boolean(ball.isLegal),
        ball.commentary ?? null,
        ball.commentarySource || 'fallback',
        ball.externalBallKey,
      ]
    );
    return res.rows[0] ? formatBallRow(res.rows[0]) : null;
  },

  async findSince(matchId, sinceSeq = 0, limit = 500) {
    const res = await query(
      `SELECT *
       FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC
       LIMIT $3`,
      [matchId, sinceSeq, limit]
    );
    return res.rows.map(formatBallRow);
  },

  async findByCycleAndInnings(matchId, matchCycle, innings, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT *
       FROM balls
       WHERE match_id = $1 AND match_cycle = $2 AND innings = $3
       ORDER BY seq ASC`,
      [matchId, matchCycle, innings]
    );
    return res.rows.map(formatBallRow);
  },

  async findByCycle(matchId, matchCycle, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT *
       FROM balls
       WHERE match_id = $1 AND match_cycle = $2
       ORDER BY seq ASC`,
      [matchId, matchCycle]
    );
    return res.rows.map(formatBallRow);
  },

  async findOverBalls(matchId, matchCycle, innings, overNumber, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT *
       FROM balls
       WHERE match_id = $1 AND match_cycle = $2 AND innings = $3 AND over_number = $4
       ORDER BY seq ASC`,
      [matchId, matchCycle, innings, overNumber]
    );
    return res.rows.map(formatBallRow);
  },

  async countOverBalls(matchId, matchCycle, innings, overNumber, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE is_legal)::int AS legal_count,
              COALESCE(SUM(total_runs), 0)::int AS total_runs
       FROM balls
       WHERE match_id = $1 AND match_cycle = $2 AND innings = $3 AND over_number = $4`,
      [matchId, matchCycle, innings, overNumber]
    );
    return res.rows[0];
  },

  async updateCommentary(ballId, commentary, source) {
    const res = await query(
      `UPDATE balls
       SET commentary = $2, commentary_source = $3
       WHERE id = $1
       RETURNING *`,
      [ballId, commentary, source]
    );
    return formatBallRow(res.rows[0]);
  },

  async getRecentBalls(matchId, matchCycle, limit = 12) {
    const res = await query(
      `SELECT *
       FROM balls
       WHERE match_id = $1 AND match_cycle = $2
       ORDER BY seq DESC
       LIMIT $3`,
      [matchId, matchCycle, limit]
    );
    return res.rows.map(formatBallRow).reverse();
  },
};

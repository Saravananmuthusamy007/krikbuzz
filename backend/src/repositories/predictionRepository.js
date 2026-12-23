import { query } from '../database/pool.js';

export const predictionRepository = {
  async create({ userId, matchId, matchCycle, innings, overNumber, bucket }) {
    const res = await query(
      `INSERT INTO predictions (user_id, match_id, match_cycle, innings, over_number, bucket)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [userId, matchId, matchCycle, innings, overNumber, bucket]
    );
    return res.rows[0];
  },

  async findUserPredictions(userId, matchId, limit = 50) {
    const res = await query(
      `SELECT p.*,
              pr.total_runs AS actual_runs,
              pr.actual_bucket
       FROM predictions p
       LEFT JOIN prediction_results pr
         ON pr.match_id = p.match_id
        AND pr.match_cycle = p.match_cycle
        AND pr.innings = p.innings
        AND pr.over_number = p.over_number
       WHERE p.user_id = $1 AND p.match_id = $2
       ORDER BY p.created_at DESC
       LIMIT $3`,
      [userId, matchId, limit]
    );
    return res.rows;
  },

  async findResult(matchId, matchCycle, innings, overNumber, client = null) {
    const runner = client || { query };
    const res = await runner.query(
      `SELECT * FROM prediction_results
       WHERE match_id = $1 AND match_cycle = $2 AND innings = $3 AND over_number = $4
       LIMIT 1`,
      [matchId, matchCycle, innings, overNumber]
    );
    return res.rows[0] || null;
  },

  async recordResult({ matchId, matchCycle, innings, overNumber, totalRuns, actualBucket }, client) {
    const res = await client.query(
      `INSERT INTO prediction_results (match_id, match_cycle, innings, over_number, total_runs, actual_bucket)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (match_id, match_cycle, innings, over_number) DO NOTHING
       RETURNING *`,
      [matchId, matchCycle, innings, overNumber, totalRuns, actualBucket]
    );
    return res.rows[0] || null;
  },

  async getPredictionsForOver(matchId, matchCycle, innings, overNumber, client) {
    const res = await client.query(
      `SELECT * FROM predictions
       WHERE match_id = $1 AND match_cycle = $2 AND innings = $3 AND over_number = $4
         AND is_scored = FALSE
       FOR UPDATE`,
      [matchId, matchCycle, innings, overNumber]
    );
    return res.rows;
  },

  async scorePrediction(id, points, client) {
    const res = await client.query(
      `UPDATE predictions
       SET points = $2, is_scored = TRUE
       WHERE id = $1
       RETURNING *`,
      [id, points]
    );
    return res.rows[0];
  },

  async getLeaderboard(matchId, limit = 50) {
    const res = await query(
      `SELECT
         u.id AS user_id,
         u.name AS user_name,
         COALESCE(SUM(p.points), 0)::int AS total_points,
         COUNT(p.id) FILTER (WHERE p.is_scored AND p.points = 10)::int AS correct_predictions,
         COUNT(p.id) FILTER (WHERE p.is_scored AND p.points = 3)::int AS close_predictions,
         COUNT(p.id)::int AS total_predictions
       FROM predictions p
       INNER JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1
       GROUP BY u.id, u.name
       ORDER BY total_points DESC, correct_predictions DESC, total_predictions ASC, u.name ASC
       LIMIT $2`,
      [matchId, limit]
    );

    return res.rows.map((row, index) => ({
      rank: index + 1,
      userId: row.user_id,
      name: row.user_name,
      userName: row.user_name,
      totalPoints: row.total_points,
      correctPredictions: row.correct_predictions,
      closePredictions: row.close_predictions,
      totalPredictions: row.total_predictions,
    }));
  },

  async getCompletedResults(matchId, matchCycle) {
    const res = await query(
      `SELECT innings, over_number, total_runs, actual_bucket, completed_at
       FROM prediction_results
       WHERE match_id = $1 AND match_cycle = $2
       ORDER BY innings DESC, over_number DESC
       LIMIT 20`,
      [matchId, matchCycle]
    );
    return res.rows;
  },
};

import { withTransaction } from '../database/pool.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { predictionRepository } from '../repositories/predictionRepository.js';
import { getBucketForRuns, scoreBucketPrediction } from './scoreService.js';
import { AppError } from '../utils/errors.js';

export const predictionService = {
  async submitPrediction({ userId, matchId, innings, over, bucket }) {
    const match = await matchRepository.findById(matchId);
    if (!match) {
      throw new AppError(`Match "${matchId}" not found.`, 404, 'MATCH_NOT_FOUND');
    }

    if (match.status === 'completed') {
      throw new AppError('Predictions are closed because this match has completed.', 400, 'MATCH_COMPLETED');
    }

    const matchCycle = Number(match.match_cycle || 1);
    const currentInnings = Number(match.current_innings || 1);
    const oversPerInnings = Number(match.overs_per_innings || 20);

    if (over > oversPerInnings) {
      throw new AppError(
        `Invalid over number. This match has ${oversPerInnings} overs per innings.`,
        400,
        'INVALID_OVER'
      );
    }

    if (innings < currentInnings) {
      throw new AppError(
        `Innings ${innings} is already completed. Submit predictions for innings ${currentInnings}.`,
        409,
        'INNINGS_COMPLETED'
      );
    }

    // Lock check: once ANY delivery of that over has started (or result recorded), reject!
    const existingResult = await predictionRepository.findResult(matchId, matchCycle, innings, over);
    if (existingResult) {
      throw new AppError(
        `Over ${over} of innings ${innings} is already completed.`,
        409,
        'OVER_LOCKED'
      );
    }

    const overStats = await ballRepository.countOverBalls(matchId, matchCycle, innings, over);
    if (overStats.count > 0) {
      throw new AppError(
        `Predictions for innings ${innings}, over ${over} are locked because the over has already begun.`,
        409,
        'OVER_LOCKED'
      );
    }

    try {
      const created = await predictionRepository.create({
        userId,
        matchId,
        matchCycle,
        innings,
        overNumber: over,
        bucket,
      });

      return {
        id: created.id,
        userId: created.user_id,
        matchId: created.match_id,
        matchCycle: created.match_cycle,
        innings: created.innings,
        over: created.over_number,
        bucket: created.bucket,
        points: created.points,
        isScored: created.is_scored,
        createdAt: created.created_at,
      };
    } catch (err) {
      if (err.code === '23505') {
        throw new AppError(
          `You have already submitted a prediction for innings ${innings}, over ${over}.`,
          409,
          'DUPLICATE_PREDICTION'
        );
      }
      throw err;
    }
  },

  /**
   * Transactional once-per-over scoring.
   * Safe against duplicate triggers and server restarts via UNIQUE constraint
   * on prediction_results(match_id, match_cycle, innings, over_number).
   */
  async scoreCompletedOver(matchId, matchCycle, innings, overNumber) {
    const scoredResult = await withTransaction(async (client) => {
      const overStats = await ballRepository.countOverBalls(
        matchId,
        matchCycle,
        innings,
        overNumber,
        client
      );
      if (overStats.count === 0) return null;

      const totalRuns = Number(overStats.total_runs);
      const actualBucket = getBucketForRuns(totalRuns);

      // Idempotent guard: returns null if this over was already scored
      const resultRow = await predictionRepository.recordResult(
        { matchId, matchCycle, innings, overNumber, totalRuns, actualBucket },
        client
      );
      if (!resultRow) {
        return null;
      }

      const pendingPredictions = await predictionRepository.getPredictionsForOver(
        matchId,
        matchCycle,
        innings,
        overNumber,
        client
      );

      let scoredCount = 0;
      for (const pred of pendingPredictions) {
        const points = scoreBucketPrediction(pred.bucket, actualBucket);
        await predictionRepository.scorePrediction(pred.id, points, client);
        scoredCount += 1;
      }

      return {
        matchId,
        matchCycle,
        innings,
        over: overNumber,
        totalRuns,
        actualBucket,
        scoredCount,
      };
    });

    return scoredResult;
  },

  async getLeaderboard(matchId) {
    const match = await matchRepository.findById(matchId);
    if (!match) {
      throw new AppError(`Match "${matchId}" not found.`, 404, 'MATCH_NOT_FOUND');
    }
    return predictionRepository.getLeaderboard(matchId);
  },

  async getUserPredictions(userId, matchId) {
    const rows = await predictionRepository.findUserPredictions(userId, matchId);
    return rows.map((r) => ({
      id: r.id,
      innings: r.innings,
      over: r.over_number,
      bucket: r.bucket,
      points: r.points,
      isScored: r.is_scored,
      actualRuns: r.actual_runs,
      actualBucket: r.actual_bucket,
      createdAt: r.created_at,
    }));
  },
};

import { withTransaction } from '../database/pool.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { predictionService } from './predictionService.js';
import {
  cricketApiService as defaultApiService,
  toInternalMatchId,
  toExternalMatchId,
} from './cricketApiService.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Synchronizes selected real-world CricketData.org matches into PostgreSQL
 * and broadcasts ONLY newly detected real deliveries over the existing WebSocket hub.
 *
 * Guarantees:
 * - Never touches or overwrites the 'demo' match.
 * - Never generates fake deliveries for real-world matches.
 * - Deduplicates real deliveries via UNIQUE(match_id, external_ball_key) + incrementing seq.
 * - Respects CricketData.org free-tier quota (polls only actively tracked matches at >= 30s).
 */
export class RealMatchSyncService {
  constructor({
    apiService = defaultApiService,
    wsHub = null,
    pollIntervalMs = env.cricketApiPollIntervalMs,
  } = {}) {
    this.apiService = apiService;
    this.wsHub = wsHub;
    this.pollIntervalMs = Math.max(30000, Number(pollIntervalMs) || 120000);
    /** @type {Map<string, { timer: NodeJS.Timeout, externalId: string, internalId: string, lastSyncedAt: string | null, lastError: string | null }>} */
    this.trackers = new Map();
    this.inFlight = new Set();
  }

  async syncMatch(externalId, { includeScorecard = true, includeBbb = true, bypassCache = false } = {}) {
    const cleanExternalId = toExternalMatchId(externalId);
    const internalId = toInternalMatchId(cleanExternalId);

    if (this.inFlight.has(internalId)) {
      return { skipped: true, reason: 'Sync already in progress for this match.' };
    }

    this.inFlight.add(internalId);
    try {
      const infoRes = await this.apiService.getMatchInfo(cleanExternalId, { bypassCache });
      const normalizedMatch = infoRes.match;

      let scorecardJson = null;
      let warning = infoRes.warning || null;

      if (includeScorecard) {
        try {
          const scRes = await this.apiService.getMatchScorecard(cleanExternalId, { bypassCache });
          scorecardJson = scRes.scorecard;
          if (scRes.warning) warning = scRes.warning;
        } catch (err) {
          warning = warning || err.message;
          logger.warn(`Scorecard fetch warning for ${internalId}: ${err.message}`);
        }
      }

      const savedMatch = await matchRepository.upsertExternalMatch({
        ...normalizedMatch,
        externalScorecardJson: scorecardJson,
      });

      let bbbResult = { available: false, reason: 'Skipped ball-by-ball fetch.', newBalls: [] };

      if (includeBbb && normalizedMatch.bbbEnabled) {
        const fetched = await this.apiService.getMatchBallByBall(cleanExternalId, normalizedMatch, {
          bypassCache,
        });
        if (fetched.warning) warning = warning || fetched.warning;

        if (fetched.available && fetched.balls.length > 0) {
          const insertedBalls = await this.ingestRealBalls(internalId, fetched.balls);
          bbbResult = {
            available: true,
            reason: null,
            totalFetched: fetched.balls.length,
            newBalls: insertedBalls,
          };

          // Broadcast ONLY newly inserted real deliveries via existing WebSocket hub
          if (this.wsHub && insertedBalls.length > 0) {
            for (const ball of insertedBalls) {
              this.wsHub.broadcastBall(internalId, ball);
            }
          }

          // Score any newly completed overs
          const completedOvers = new Set();
          for (const ball of insertedBalls) {
            if (ball.isLegal && ball.ballNumber >= 6) {
              completedOvers.add(`${ball.innings}:${ball.overNumber}`);
            }
          }
          for (const key of completedOvers) {
            const [innStr, overStr] = key.split(':');
            const scoring = await predictionService.scoreCompletedOver(
              internalId,
              1,
              Number(innStr),
              Number(overStr)
            );
            if (scoring && this.wsHub) {
              const leaderboard = await predictionService.getLeaderboard(internalId);
              this.wsHub.broadcastEvent(internalId, {
                type: 'prediction_scored',
                matchId: internalId,
                result: scoring,
              });
              this.wsHub.broadcastEvent(internalId, {
                type: 'leaderboard_update',
                matchId: internalId,
                leaderboard,
              });
            }
          }
        } else {
          bbbResult = {
            available: false,
            reason: fetched.reason,
            newBalls: [],
          };
        }
      } else if (!normalizedMatch.bbbEnabled) {
        bbbResult = {
          available: false,
          reason: 'Ball-by-ball feed (bbbEnabled) is false for this match on CricketData.org.',
          newBalls: [],
        };
      }

      // Broadcast score snapshot update so real-match viewers refresh cleanly
      if (this.wsHub) {
        this.wsHub.broadcastEvent(internalId, {
          type: 'score_update',
          matchId: internalId,
          status: savedMatch.status,
          innings: savedMatch.current_innings,
          battingTeam: savedMatch.batting_team,
          bowlingTeam: savedMatch.bowling_team,
          totalRuns: Number(savedMatch.total_runs),
          totalWickets: Number(savedMatch.total_wickets),
          overs: savedMatch.current_over,
          runRate:
            savedMatch.legal_balls > 0
              ? Number((savedMatch.total_runs / (savedMatch.legal_balls / 6)).toFixed(2))
              : 0,
          legalBalls: Number(savedMatch.legal_balls),
          targetRuns: savedMatch.target_runs,
          resultText: savedMatch.result_text,
          source: 'cricketdata',
          externalStatus: savedMatch.external_status,
        });
      }

      const tracker = this.trackers.get(internalId);
      if (tracker) {
        tracker.lastSyncedAt = new Date().toISOString();
        tracker.lastError = warning;
        if (savedMatch.match_ended) {
          this.stopTracking(internalId);
        }
      }

      return {
        skipped: false,
        match: savedMatch,
        scorecardAvailable: Boolean(scorecardJson),
        bbb: bbbResult,
        cached: infoRes.cached,
        stale: infoRes.stale,
        warning,
        quota: this.apiService.getQuotaStatus(),
      };
    } catch (err) {
      const tracker = this.trackers.get(internalId);
      if (tracker) {
        tracker.lastError = err.message;
        if (err.code === 'CRICKET_API_QUOTA_EXHAUSTED' || err.code === 'CRICKET_API_NOT_CONFIGURED') {
          this.stopTracking(internalId);
        }
      }
      throw err;
    } finally {
      this.inFlight.delete(internalId);
    }
  }

  async ingestRealBalls(internalMatchId, normalizedBalls) {
    return withTransaction(async (client) => {
      await matchRepository.findByIdForUpdate(internalMatchId, client);
      let lastSeq = await ballRepository.getLastSeq(internalMatchId, client);
      const inserted = [];

      for (const ball of normalizedBalls) {
        const candidateSeq = lastSeq + 1;
        const row = await ballRepository.insertExternalBallIfNew(
          {
            ...ball,
            matchId: internalMatchId,
            seq: candidateSeq,
          },
          client
        );
        if (row) {
          lastSeq = candidateSeq;
          inserted.push(row);
        }
      }

      return inserted;
    });
  }

  startTracking(externalId, intervalMs = this.pollIntervalMs) {
    const cleanExternalId = toExternalMatchId(externalId);
    const internalId = toInternalMatchId(cleanExternalId);

    if (this.trackers.has(internalId)) {
      return this.getTrackerStatus(internalId);
    }

    const safeInterval = Math.max(30000, Number(intervalMs) || this.pollIntervalMs);
    const timer = setInterval(() => {
      this.syncMatch(cleanExternalId, { includeScorecard: true, includeBbb: true }).catch((err) => {
        logger.warn(`Real-match poll failed for ${internalId}: ${err.message}`);
      });
    }, safeInterval);

    if (timer.unref) timer.unref();

    this.trackers.set(internalId, {
      timer,
      externalId: cleanExternalId,
      internalId,
      intervalMs: safeInterval,
      lastSyncedAt: null,
      lastError: null,
    });

    logger.info(`Started CricketData.org polling for ${internalId} every ${safeInterval}ms.`);
    return this.getTrackerStatus(internalId);
  }

  stopTracking(internalOrExternalId) {
    const internalId = toInternalMatchId(internalOrExternalId);
    const entry = this.trackers.get(internalId);
    if (!entry) return false;
    clearInterval(entry.timer);
    this.trackers.delete(internalId);
    logger.info(`Stopped CricketData.org polling for ${internalId}.`);
    return true;
  }

  stopAll() {
    for (const id of Array.from(this.trackers.keys())) {
      this.stopTracking(id);
    }
  }

  getTrackerStatus(internalOrExternalId) {
    const internalId = toInternalMatchId(internalOrExternalId);
    const entry = this.trackers.get(internalId);
    if (!entry) return null;
    return {
      matchId: entry.internalId,
      externalId: entry.externalId,
      intervalMs: entry.intervalMs,
      lastSyncedAt: entry.lastSyncedAt,
      lastError: entry.lastError,
    };
  }

  getAllTrackers() {
    return Array.from(this.trackers.values()).map((entry) => ({
      matchId: entry.internalId,
      externalId: entry.externalId,
      intervalMs: entry.intervalMs,
      lastSyncedAt: entry.lastSyncedAt,
      lastError: entry.lastError,
    }));
  }
}

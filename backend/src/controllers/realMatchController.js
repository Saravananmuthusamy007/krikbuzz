import { cricketApiService, toInternalMatchId } from '../services/cricketApiService.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { AppError } from '../utils/errors.js';

export function createRealMatchController({ apiService = cricketApiService, syncService }) {
  return {
    async getStatus(_req, res) {
      return res.status(200).json({
        quota: apiService.getQuotaStatus(),
        trackers: syncService ? syncService.getAllTrackers() : [],
        pollIntervalMs: syncService?.pollIntervalMs || 120000,
      });
    },

    async listCurrentMatches(req, res) {
      const offset = Math.max(0, Number(req.query.offset || 0) || 0);
      const bypassCache = req.query.refresh === 'true' && req.user?.role === 'admin';
      const result = await apiService.getCurrentMatches({ offset, bypassCache });
      return res.status(200).json(result);
    },

    async getMatchInfo(req, res) {
      const { externalId } = req.params;
      if (!externalId) {
        throw new AppError('externalId is required.', 400, 'INVALID_MATCH_ID');
      }

      if (syncService) {
        const synced = await syncService.syncMatch(externalId, {
          includeScorecard: true,
          includeBbb: true,
        });
        return res.status(200).json({
          matchId: toInternalMatchId(externalId),
          ...synced,
        });
      }

      const info = await apiService.getMatchInfo(externalId);
      return res.status(200).json(info);
    },

    async getMatchScorecard(req, res) {
      const { externalId } = req.params;
      const result = await apiService.getMatchScorecard(externalId);
      const internalId = toInternalMatchId(externalId);
      const existing = await matchRepository.findById(internalId);
      if (existing && existing.source === 'cricketdata') {
        await matchRepository.saveExternalScorecard(internalId, result.scorecard);
      }
      return res.status(200).json(result);
    },

    async getMatchBallByBall(req, res) {
      const { externalId } = req.params;
      const internalId = toInternalMatchId(externalId);
      const existing = await matchRepository.findById(internalId);
      const matchCtx = existing
        ? {
            id: existing.id,
            battingTeam: existing.batting_team,
            bowlingTeam: existing.bowling_team,
            currentInnings: Number(existing.current_innings || 1),
          }
        : null;

      const result = await apiService.getMatchBallByBall(externalId, matchCtx);
      return res.status(200).json(result);
    },

    async syncMatchNow(req, res) {
      const { externalId } = req.params;
      if (!syncService) {
        throw new AppError('Real-match sync service is not enabled.', 503, 'SYNC_UNAVAILABLE');
      }
      const bypassCache = req.user?.role === 'admin' && req.body?.force === true;
      const result = await syncService.syncMatch(externalId, {
        includeScorecard: true,
        includeBbb: true,
        bypassCache,
      });
      return res.status(200).json({
        matchId: toInternalMatchId(externalId),
        ...result,
      });
    },

    async controlTracking(req, res) {
      const { externalId } = req.params;
      if (!syncService) {
        throw new AppError('Real-match sync service is not enabled.', 503, 'SYNC_UNAVAILABLE');
      }
      const action = req.body?.action || 'start';
      const intervalMs = req.body?.intervalMs;

      if (action === 'stop') {
        const stopped = syncService.stopTracking(externalId);
        return res.status(200).json({ stopped, trackers: syncService.getAllTrackers() });
      }

      // Perform immediate sync first, then start controlled background polling
      const synced = await syncService.syncMatch(externalId, {
        includeScorecard: true,
        includeBbb: true,
      });
      const tracker = syncService.startTracking(externalId, intervalMs);
      return res.status(200).json({
        tracker,
        matchId: toInternalMatchId(externalId),
        warning: synced.warning || null,
        quota: synced.quota,
      });
    },
  };
}

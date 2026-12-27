import { matchRepository } from '../repositories/matchRepository.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { predictionRepository } from '../repositories/predictionRepository.js';
import { predictionService } from '../services/predictionService.js';
import { buildMatchScorecard } from '../services/scoreService.js';
import { chatWithMatchAssistant } from '../ai/askMatchService.js';
import { AppError } from '../utils/errors.js';

export function createMatchController({ getSimulator, getWsHub }) {
  return {
    async listMatches(_req, res) {
      const rows = await matchRepository.findAll();
      const matches = await Promise.all(
        rows.map(async (row) => {
          const recentBalls = await ballRepository.getRecentBalls(
            row.id,
            Number(row.match_cycle || 1),
            8
          );
          const simulator = getSimulator(row.id);
          return {
            id: row.id,
            homeTeam: row.home_team,
            awayTeam: row.away_team,
            homeShort: row.home_short,
            awayShort: row.away_short,
            venue: row.venue,
            format: row.format,
            oversPerInnings: Number(row.overs_per_innings),
            status: row.status,
            battingTeam: row.batting_team,
            bowlingTeam: row.bowling_team,
            currentInnings: Number(row.current_innings),
            currentOver: row.current_over,
            totalRuns: Number(row.total_runs),
            totalWickets: Number(row.total_wickets),
            legalBalls: Number(row.legal_balls || 0),
            targetRuns: row.target_runs ? Number(row.target_runs) : null,
            firstInningsRuns: row.first_innings_runs,
            firstInningsWickets: row.first_innings_wickets,
            firstInningsOvers: row.first_innings_overs,
            resultText: row.result_text,
            matchCycle: Number(row.match_cycle || 1),
            source: row.source || 'demo',
            externalId: row.external_id || null,
            externalStatus: row.external_status || null,
            matchStarted: row.match_started !== undefined ? Boolean(row.match_started) : true,
            matchEnded: Boolean(row.match_ended),
            bbbEnabled: Boolean(row.bbb_enabled),
            homeLogo: row.home_logo || null,
            awayLogo: row.away_logo || null,
            lastSyncedAt: row.last_synced_at || null,
            recentBalls,
            simulatorRunning: Boolean(simulator?.getStatus().running),
            updatedAt: row.updated_at,
          };
        })
      );

      return res.status(200).json({ matches });
    },

    async getMatchDetail(req, res) {
      const { id } = req.params;
      const match = await matchRepository.findById(id);
      if (!match) {
        throw new AppError(`Match "${id}" not found.`, 404, 'MATCH_NOT_FOUND');
      }

      const cycleBalls = await ballRepository.findByCycle(id, Number(match.match_cycle || 1));
      const scorecard = buildMatchScorecard(match, cycleBalls);

      // Attach real-match metadata cleanly without modifying demo behavior
      scorecard.match.source = match.source || 'demo';
      scorecard.match.externalId = match.external_id || null;
      scorecard.match.externalStatus = match.external_status || null;
      scorecard.match.matchStarted = match.match_started !== undefined ? Boolean(match.match_started) : true;
      scorecard.match.matchEnded = Boolean(match.match_ended);
      scorecard.match.bbbEnabled = match.source === 'demo' ? true : Boolean(match.bbb_enabled);
      scorecard.match.homeLogo = match.home_logo || null;
      scorecard.match.awayLogo = match.away_logo || null;
      scorecard.match.lastSyncedAt = match.last_synced_at || null;

      // For real-world matches where ball-by-ball isn't available, merge official CricketData scorecard
      if (match.source === 'cricketdata' && cycleBalls.length === 0) {
        const extCard = match.external_scorecard_json;
        const legalBalls = Number(match.legal_balls || 0);
        const totalRuns = Number(match.total_runs || 0);
        const totalWickets = Number(match.total_wickets || 0);

        scorecard.match.totalRuns = totalRuns;
        scorecard.match.totalWickets = totalWickets;
        scorecard.match.legalBalls = legalBalls;
        scorecard.match.currentOver = match.current_over || '0.0';
        scorecard.match.runRate =
          legalBalls > 0 ? Number((totalRuns / (legalBalls / 6)).toFixed(2)) : 0;

        if (extCard?.innings) {
          scorecard.innings = {
            1: extCard.innings[1] || scorecard.innings[1],
            2: extCard.innings[2] || scorecard.innings[2],
          };
          const activeInn = Number(match.current_innings || 1);
          if (extCard.innings[activeInn]) {
            scorecard.current = extCard.innings[activeInn];
          }
        }
      }

      const summaries = await matchRepository.getInningsSummaries(id, Number(match.match_cycle || 1));
      const completedResults = await predictionRepository.getCompletedResults(
        id,
        Number(match.match_cycle || 1)
      );

      return res.status(200).json({
        ...scorecard,
        summaries,
        predictionResults: completedResults,
        simulator: getSimulator(id)?.getStatus() || null,
      });
    },

    async getMatchBalls(req, res) {
      const { id } = req.params;
      const match = await matchRepository.findById(id);
      if (!match) {
        throw new AppError(`Match "${id}" not found.`, 404, 'MATCH_NOT_FOUND');
      }

      const sinceParam = req.query.since;
      let sinceSeq = 0;
      if (sinceParam !== undefined && sinceParam !== '') {
        const parsed = Number(sinceParam);
        if (!Number.isFinite(parsed) || parsed < 0) {
          throw new AppError('Query parameter "since" must be a non-negative integer.', 400, 'INVALID_SINCE');
        }
        sinceSeq = Math.floor(parsed);
      }

      const limitParam = req.query.limit ? Number(req.query.limit) : 500;
      const limit = Number.isFinite(limitParam) ? Math.min(Math.max(1, limitParam), 1000) : 500;

      const balls = await ballRepository.findSince(id, sinceSeq, limit);
      return res.status(200).json({ balls });
    },

    async getLeaderboard(req, res) {
      const { id } = req.params;
      const leaderboard = await predictionService.getLeaderboard(id);
      return res.status(200).json({ leaderboard });
    },

    async submitPrediction(req, res) {
      const { id } = req.params;
      const { innings, over, bucket } = req.body;

      const prediction = await predictionService.submitPrediction({
        userId: req.user.id,
        matchId: id,
        innings,
        over,
        bucket,
      });

      return res.status(201).json({
        message: 'Prediction submitted successfully.',
        prediction,
      });
    },

    async getMyPredictions(req, res) {
      const { id } = req.params;
      const predictions = await predictionService.getUserPredictions(req.user.id, id);
      return res.status(200).json({ predictions });
    },

    async askMatch(req, res) {
      const { id } = req.params;
      const { question, conversationId } = req.body;

      const match = await matchRepository.findById(id);
      if (!match) {
        throw new AppError(`Match "${id}" not found.`, 404, 'MATCH_NOT_FOUND');
      }

      const cycleBalls = await ballRepository.findByCycle(id, Number(match.match_cycle || 1));
      const result = await chatWithMatchAssistant({
        match,
        cycleBalls,
        message: question,
        conversationId,
      });

      return res.status(200).json({
        answer: result.answer,
        intent: result.intent,
        grounded: result.grounded,
        source: result.source,
        conversationId: result.conversationId,
        contextType: result.contextType,
        timestamp: new Date().toISOString(),
      });
    },

    async getSummaries(req, res) {
      const { id } = req.params;
      const match = await matchRepository.findById(id);
      if (!match) {
        throw new AppError(`Match "${id}" not found.`, 404, 'MATCH_NOT_FOUND');
      }
      const summaries = await matchRepository.getInningsSummaries(id, Number(match.match_cycle || 1));
      return res.status(200).json({ summaries });
    },

    async controlSimulator(req, res) {
      const { id } = req.params;
      const match = await matchRepository.findById(id);
      if (!match) {
        throw new AppError(`Match "${id}" not found.`, 404, 'MATCH_NOT_FOUND');
      }

      const simulator = getSimulator(id);
      if (!simulator) {
        throw new AppError(`No simulator configured for match "${id}".`, 400, 'SIMULATOR_UNAVAILABLE');
      }

      const { action = 'tick', intervalMs } = req.body || {};

      if (action === 'start') {
        const status = simulator.start();
        return res.status(200).json({ status, ws: getWsHub()?.getStats() || null });
      }
      if (action === 'stop') {
        const status = simulator.stop();
        return res.status(200).json({ status, ws: getWsHub()?.getStats() || null });
      }
      if (action === 'restart') {
        const status = simulator.restart(intervalMs);
        return res.status(200).json({ status, ws: getWsHub()?.getStats() || null });
      }
      if (action === 'status') {
        return res.status(200).json({
          status: simulator.getStatus(),
          ws: getWsHub()?.getStats() || null,
        });
      }

      // Default: generate a single delivery immediately
      const outcome = await simulator.tick();
      return res.status(200).json({
        message: outcome ? 'Simulated one delivery.' : 'Simulator tick skipped (cooldown or in flight).',
        ball: outcome?.ball || null,
        status: simulator.getStatus(),
      });
    },
  };
}

import { withTransaction } from '../database/pool.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { matchRepository } from '../repositories/matchRepository.js';
import { calculateInningsScore, formatOvers } from '../services/scoreService.js';
import { predictionService } from '../services/predictionService.js';
import { generateInningsSummary } from '../ai/commentaryService.js';
import { getRosterForTeam } from './roster.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

const WICKET_TYPES = ['bowled', 'caught', 'lbw', 'caught behind', 'run out'];

/**
 * Pure delivery generator — easy to unit test deterministically by injecting `rng`.
 */
export function generateDeliveryOutcome(rng = Math.random) {
  const roll = rng();

  if (roll < 0.27) {
    return { batterRuns: 0, extraRuns: 0, extraType: null, isWicket: false, wicketType: null, isLegal: true };
  }
  if (roll < 0.54) {
    return { batterRuns: 1, extraRuns: 0, extraType: null, isWicket: false, wicketType: null, isLegal: true };
  }
  if (roll < 0.67) {
    return { batterRuns: 2, extraRuns: 0, extraType: null, isWicket: false, wicketType: null, isLegal: true };
  }
  if (roll < 0.70) {
    return { batterRuns: 3, extraRuns: 0, extraType: null, isWicket: false, wicketType: null, isLegal: true };
  }
  if (roll < 0.81) {
    return { batterRuns: 4, extraRuns: 0, extraType: null, isWicket: false, wicketType: null, isLegal: true };
  }
  if (roll < 0.87) {
    return { batterRuns: 6, extraRuns: 0, extraType: null, isWicket: false, wicketType: null, isLegal: true };
  }
  if (roll < 0.915) {
    // Wide — illegal delivery, 1 extra run (occasionally 2)
    return {
      batterRuns: 0,
      extraRuns: rng() < 0.15 ? 2 : 1,
      extraType: 'wide',
      isWicket: false,
      wicketType: null,
      isLegal: false,
    };
  }
  if (roll < 0.94) {
    // No-ball — illegal delivery, 1 extra + optional batter runs
    const extraBatterRuns = rng() < 0.3 ? 4 : rng() < 0.6 ? 1 : 0;
    return {
      batterRuns: extraBatterRuns,
      extraRuns: 1,
      extraType: 'no_ball',
      isWicket: false,
      wicketType: null,
      isLegal: false,
    };
  }
  if (roll < 0.955) {
    return {
      batterRuns: 0,
      extraRuns: rng() < 0.5 ? 1 : 2,
      extraType: 'leg_bye',
      isWicket: false,
      wicketType: null,
      isLegal: true,
    };
  }
  if (roll < 0.962) {
    return {
      batterRuns: 0,
      extraRuns: 1,
      extraType: 'bye',
      isWicket: false,
      wicketType: null,
      isLegal: true,
    };
  }

  // Wicket!
  const wIdx = Math.floor(rng() * WICKET_TYPES.length);
  const wicketType = WICKET_TYPES[wIdx];
  return {
    batterRuns: 0,
    extraRuns: 0,
    extraType: null,
    isWicket: true,
    wicketType,
    isLegal: true,
  };
}

/**
 * Derive current batting pair and bowler deterministically from stored balls.
 */
export function deriveActivePlayers(matchRow, inningsBalls, battingRoster, bowlingRoster) {
  let strikerIdx = 0;
  let nonStrikerIdx = 1;
  let nextBatterIdx = 2;

  for (const ball of inningsBalls) {
    const isLegal = Boolean(ball.isLegal ?? ball.is_legal);
    const bRuns = Number(ball.batterRuns ?? ball.batter_runs ?? 0);
    const eType = ball.extraType ?? ball.extra_type ?? null;
    const isWicket = Boolean(ball.isWicket ?? ball.is_wicket);

    if (isWicket) {
      if (nextBatterIdx < battingRoster.batters.length) {
        strikerIdx = nextBatterIdx;
        nextBatterIdx += 1;
      }
    } else {
      // Rotate strike on odd runs (for batter runs or bye/leg_bye)
      const rotateRuns =
        eType === 'bye' || eType === 'leg_bye'
          ? Number(ball.extraRuns ?? ball.extra_runs ?? 0)
          : bRuns;
      if (rotateRuns % 2 === 1) {
        [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
      }
    }

    // Rotate strike at end of completed over (after 6th legal ball)
    if (isLegal) {
      const overLegalCount = inningsBalls.filter(
        (x) =>
          (x.isLegal ?? x.is_legal) &&
          Number(x.overNumber ?? x.over_number) === Number(ball.overNumber ?? ball.over_number) &&
          Number(x.seq) <= Number(ball.seq)
      ).length;
      if (overLegalCount === 6) {
        [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
      }
    }
  }

  const legalCount = inningsBalls.filter((b) => Boolean(b.isLegal ?? b.is_legal)).length;
  const overNumber = Math.floor(legalCount / 6) + 1;
  const bowlerIdx = (overNumber - 1) % bowlingRoster.bowlers.length;

  return {
    batsman: battingRoster.batters[Math.min(strikerIdx, battingRoster.batters.length - 1)],
    nonStriker: battingRoster.batters[Math.min(nonStrikerIdx, battingRoster.batters.length - 1)],
    bowler: bowlingRoster.bowlers[bowlerIdx],
    overNumber,
    legalBallsBefore: legalCount,
  };
}

/**
 * Always-live Cricket Match Simulator.
 * Guarantees:
 * - Single loop per match (never duplicates).
 * - Persists ball to PostgreSQL BEFORE broadcasting over WebSocket.
 * - Strictly increasing seq per match.
 * - Never depends on a connected browser.
 * - Transitions innings & continuously loops demo match into new match_cycle without deleting history.
 */
export class CricketSimulator {
  constructor({
    matchId = env.demoMatchId,
    intervalMs = env.simulatorIntervalMs,
    wsHub = null,
    commentaryWorker = null,
    rng = Math.random,
  } = {}) {
    this.matchId = matchId;
    this.intervalMs = Math.max(1000, Number(intervalMs) || 3000);
    this.wsHub = wsHub;
    this.commentaryWorker = commentaryWorker;
    this.rng = rng;

    this.timer = null;
    this.running = false;
    this.tickInFlight = false;
    this.ticksGenerated = 0;
    this.lastBallAt = null;
    this.lastError = null;
    this.cooldownTicks = 0;
  }

  start() {
    if (this.running) {
      return this.getStatus();
    }
    this.running = true;
    this.timer = setInterval(() => {
      this.tick().catch((err) => {
        this.lastError = err.message;
        logger.error(`Simulator tick error [${this.matchId}]:`, err.message);
      });
    }, this.intervalMs);

    if (this.timer.unref) this.timer.unref();
    logger.info(`Simulator started for match="${this.matchId}" every ${this.intervalMs}ms.`);
    return this.getStatus();
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    logger.info(`Simulator stopped for match="${this.matchId}".`);
    return this.getStatus();
  }

  restart(newIntervalMs) {
    this.stop();
    if (newIntervalMs) {
      this.intervalMs = Math.max(1000, Number(newIntervalMs));
    }
    return this.start();
  }

  getStatus() {
    return {
      matchId: this.matchId,
      running: this.running,
      intervalMs: this.intervalMs,
      ticksGenerated: this.ticksGenerated,
      lastBallAt: this.lastBallAt,
      lastError: this.lastError,
      inFlight: this.tickInFlight,
    };
  }

  async tick() {
    if (this.tickInFlight) {
      return null;
    }
    this.tickInFlight = true;

    try {
      // Brief pause between completed match / innings break before auto-continuing
      if (this.cooldownTicks > 0) {
        this.cooldownTicks -= 1;
        return null;
      }

      const outcome = await withTransaction(async (client) => {
        const matchRow = await matchRepository.findByIdForUpdate(this.matchId, client);
        if (!matchRow) {
          throw new Error(`Match "${this.matchId}" not found in database.`);
        }

        let matchCycle = Number(matchRow.match_cycle || 1);
        let currentInnings = Number(matchRow.current_innings || 1);
        let battingTeam = matchRow.batting_team;
        let bowlingTeam = matchRow.bowling_team;
        let status = matchRow.status;
        let targetRuns = matchRow.target_runs ? Number(matchRow.target_runs) : null;
        let firstInningsRuns = matchRow.first_innings_runs;
        let firstInningsWickets = matchRow.first_innings_wickets;
        let firstInningsOvers = matchRow.first_innings_overs;
        let resultText = matchRow.result_text;

        // Auto-transition from completed -> new live cycle
        if (status === 'completed') {
          matchCycle += 1;
          currentInnings = 1;
          battingTeam = matchRow.home_team;
          bowlingTeam = matchRow.away_team;
          status = 'live';
          targetRuns = null;
          firstInningsRuns = null;
          firstInningsWickets = null;
          firstInningsOvers = null;
          resultText = null;
        }

        // Auto-transition from innings break -> 2nd innings
        if (status === 'innings_break') {
          currentInnings = 2;
          battingTeam = matchRow.away_team;
          bowlingTeam = matchRow.home_team;
          status = 'live';
        }

        const inningsBalls = await ballRepository.findByCycleAndInnings(
          this.matchId,
          matchCycle,
          currentInnings,
          client
        );

        const battingRoster = getRosterForTeam(battingTeam, currentInnings === 1 ? 'home' : 'away');
        const bowlingRoster = getRosterForTeam(bowlingTeam, currentInnings === 1 ? 'away' : 'home');
        const active = deriveActivePlayers(matchRow, inningsBalls, battingRoster, bowlingRoster);

        const delivery = generateDeliveryOutcome(this.rng);
        const totalRuns = delivery.batterRuns + delivery.extraRuns;
        const lastSeq = await ballRepository.getLastSeq(this.matchId, client);
        const nextSeq = lastSeq + 1;

        const legalBallsInCurrentOver = inningsBalls.filter(
          (b) => Number(b.overNumber) === active.overNumber && b.isLegal
        ).length;
        const ballNumber = delivery.isLegal
          ? legalBallsInCurrentOver + 1
          : legalBallsInCurrentOver;

        const insertedBall = await ballRepository.insert(
          {
            matchId: this.matchId,
            seq: nextSeq,
            matchCycle,
            innings: currentInnings,
            overNumber: active.overNumber,
            ballNumber,
            battingTeam,
            bowlingTeam,
            batsman: active.batsman,
            nonStriker: active.nonStriker,
            bowler: active.bowler,
            batterRuns: delivery.batterRuns,
            extraRuns: delivery.extraRuns,
            extraType: delivery.extraType,
            totalRuns,
            isWicket: delivery.isWicket,
            wicketType: delivery.wicketType,
            dismissedBatter: delivery.isWicket ? active.batsman : null,
            isLegal: delivery.isLegal,
            commentary: null,
            commentarySource: 'pending',
          },
          client
        );

        const updatedInningsBalls = [...inningsBalls, insertedBall];
        const score = calculateInningsScore(updatedInningsBalls);
        const oversPerInnings = Number(matchRow.overs_per_innings || env.demoOversPerInnings);
        const maxLegalBalls = oversPerInnings * 6;

        const overCompleted = delivery.isLegal && legalBallsInCurrentOver + 1 === 6;
        let inningsCompleted = false;
        let matchCompleted = false;

        if (score.wickets >= 10 || score.legalBalls >= maxLegalBalls) {
          inningsCompleted = true;
        }
        if (currentInnings === 2 && targetRuns !== null && score.totalRuns >= targetRuns) {
          inningsCompleted = true;
          matchCompleted = true;
          const wicketsLeft = Math.max(0, 10 - score.wickets);
          resultText = `${battingTeam} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`;
        }

        if (inningsCompleted && currentInnings === 1) {
          firstInningsRuns = score.totalRuns;
          firstInningsWickets = score.wickets;
          firstInningsOvers = formatOvers(score.legalBalls);
          targetRuns = score.totalRuns + 1;
          status = 'innings_break';
        } else if (inningsCompleted && currentInnings === 2 && !matchCompleted) {
          matchCompleted = true;
          if (targetRuns !== null && score.totalRuns === targetRuns - 1) {
            resultText = 'Match Tied!';
          } else {
            const margin = Math.max(0, (targetRuns ?? score.totalRuns + 1) - 1 - score.totalRuns);
            resultText = `${bowlingTeam} won by ${margin} run${margin === 1 ? '' : 's'}`;
          }
          status = 'completed';
        } else if (matchCompleted) {
          status = 'completed';
        } else {
          status = 'live';
        }

        const updatedMatch = await matchRepository.updateState(
          this.matchId,
          {
            status,
            battingTeam,
            bowlingTeam,
            currentInnings,
            currentOver: score.overs,
            totalRuns: score.totalRuns,
            totalWickets: score.wickets,
            legalBalls: score.legalBalls,
            targetRuns,
            firstInningsRuns,
            firstInningsWickets,
            firstInningsOvers,
            resultText,
            matchCycle,
          },
          client
        );

        return {
          ball: insertedBall,
          match: updatedMatch,
          score,
          overCompleted,
          completedOverNumber: active.overNumber,
          inningsCompleted,
          matchCompleted,
        };
      });

      this.ticksGenerated += 1;
      this.lastBallAt = new Date().toISOString();
      this.lastError = null;

      // 1. IMMEDIATE WebSocket broadcast (ball is ALREADY committed to PostgreSQL!)
      if (this.wsHub) {
        this.wsHub.broadcastBall(this.matchId, outcome.ball);
        this.wsHub.broadcastEvent(this.matchId, {
          type: 'score_update',
          matchId: this.matchId,
          seq: outcome.ball.seq,
          status: outcome.match.status,
          innings: outcome.match.current_innings,
          battingTeam: outcome.match.batting_team,
          bowlingTeam: outcome.match.bowling_team,
          totalRuns: outcome.score.totalRuns,
          totalWickets: outcome.score.wickets,
          overs: outcome.score.overs,
          runRate: outcome.score.runRate,
          legalBalls: outcome.score.legalBalls,
          targetRuns: outcome.match.target_runs,
          resultText: outcome.match.result_text,
        });
      }

      // 2. ASYNC AI commentary generation (never blocks ball persistence or broadcast!)
      if (this.commentaryWorker) {
        this.commentaryWorker.enqueue(outcome.ball);
      }

      // 3. Score predictions once over completes (or innings ends mid-over)
      if (outcome.overCompleted || outcome.inningsCompleted) {
        const scoring = await predictionService.scoreCompletedOver(
          this.matchId,
          outcome.ball.matchCycle,
          outcome.ball.innings,
          outcome.completedOverNumber
        );
        if (scoring && this.wsHub) {
          const leaderboard = await predictionService.getLeaderboard(this.matchId);
          this.wsHub.broadcastEvent(this.matchId, {
            type: 'prediction_scored',
            matchId: this.matchId,
            result: scoring,
          });
          this.wsHub.broadcastEvent(this.matchId, {
            type: 'leaderboard_update',
            matchId: this.matchId,
            leaderboard,
          });
        }
      }

      // 4. Optional innings summary (async, non-blocking)
      if (outcome.inningsCompleted) {
        this.cooldownTicks = outcome.matchCompleted ? 3 : 2;
        generateInningsSummary(outcome.match, outcome.ball.innings, outcome.score)
          .then(async (summary) => {
            await matchRepository.saveInningsSummary({
              matchId: this.matchId,
              matchCycle: outcome.ball.matchCycle,
              innings: outcome.ball.innings,
              summaryText: summary.text,
              source: summary.source,
            });
            if (this.wsHub) {
              this.wsHub.broadcastEvent(this.matchId, {
                type: 'innings_summary',
                matchId: this.matchId,
                innings: outcome.ball.innings,
                summary: summary.text,
                source: summary.source,
              });
            }
          })
          .catch((err) => logger.warn('Innings summary generation failed:', err.message));
      }

      return outcome;
    } finally {
      this.tickInFlight = false;
    }
  }
}

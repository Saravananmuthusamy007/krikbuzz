import { generateGeminiText } from './geminiClient.js';
import { ballRepository } from '../repositories/ballRepository.js';
import { logger } from '../utils/logger.js';

const WICKET_LINES = [
  (b) => `OUT! ${b.bowler} strikes and removes ${b.dismissedBatter || b.batsman} (${b.wicketType || 'wicket'}). Huge moment in the over!`,
  (b) => `Big breakthrough! ${b.dismissedBatter || b.batsman} departs (${b.wicketType || 'wicket'}), ${b.bowler} gets the scalp.`,
  (b) => `WICKET! ${b.bowler} beats ${b.dismissedBatter || b.batsman} — that's ${b.wicketType || 'out'}.`,
];

const SIX_LINES = [
  (b) => `SIX! ${b.batsman} launches ${b.bowler} cleanly over the boundary for maximum runs.`,
  (b) => `Massive hit! ${b.batsman} sends ${b.bowler}'s delivery flying for SIX.`,
  (b) => `Up and over! ${b.batsman} takes ${b.bowler} downtown for six runs.`,
];

const FOUR_LINES = [
  (b) => `FOUR! Crisp strike by ${b.batsman} off ${b.bowler}, racing away to the fence.`,
  (b) => `Boundary! ${b.batsman} finds the gap off ${b.bowler} for four runs.`,
  (b) => `Well timed! ${b.batsman} picks up a boundary off ${b.bowler}.`,
];

const DOT_LINES = [
  (b) => `Dot ball. ${b.bowler} keeps it tight against ${b.batsman}.`,
  (b) => `No run. Solid bowling from ${b.bowler}, defended by ${b.batsman}.`,
  (b) => `Good discipline from ${b.bowler}, ${b.batsman} can't get it away.`,
];

function pickDeterministic(list, seed) {
  const idx = Math.abs(Number(seed) || 0) % list.length;
  return list[idx];
}

export function generateFallbackCommentary(ball) {
  const seed = Number(ball.seq || ball.ball || 0);
  if (ball.isWicket) {
    return pickDeterministic(WICKET_LINES, seed)(ball);
  }
  if (ball.extraType === 'wide') {
    return `Wide ball from ${ball.bowler}. ${ball.totalRuns} extra run${ball.totalRuns === 1 ? '' : 's'} added to the total.`;
  }
  if (ball.extraType === 'no_ball') {
    const suffix = ball.batterRuns > 0 ? ` ${ball.batsman} also picks up ${ball.batterRuns} off the bat.` : '';
    return `No-ball by ${ball.bowler}! ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} added.${suffix}`;
  }
  if (ball.extraType === 'bye') {
    return `${ball.extraRuns} bye${ball.extraRuns === 1 ? '' : 's'} taken off ${ball.bowler}'s delivery.`;
  }
  if (ball.extraType === 'leg_bye') {
    return `${ball.extraRuns} leg-bye${ball.extraRuns === 1 ? '' : 's'} off ${ball.bowler}.`;
  }
  if (ball.batterRuns === 6) {
    return pickDeterministic(SIX_LINES, seed)(ball);
  }
  if (ball.batterRuns === 4) {
    return pickDeterministic(FOUR_LINES, seed)(ball);
  }
  if (ball.batterRuns === 0) {
    return pickDeterministic(DOT_LINES, seed)(ball);
  }
  if (ball.batterRuns === 1) {
    return `Single taken. ${bFormat(ball.batsman)} rotates the strike off ${bFormat(ball.bowler)}.`;
  }
  return `${ball.batterRuns} runs! ${ball.batsman} pushes ${ball.bowler} into the gap and runs hard.`;
}

function bFormat(name) {
  return name || 'Batter';
}

export async function generateBallCommentary(ball, aiGenerator = generateGeminiText) {
  const prompt = [
    'You are a concise cricket commentator. Write exactly ONE short, energetic sentence (max 22 words) describing ONLY the delivery below.',
    'Do NOT invent field positions, stadium crowd details, weather, emotions, or statistics not present in the data.',
    `Delivery JSON: ${JSON.stringify({
      innings: ball.innings,
      over: ball.overNumber ?? ball.over,
      ball: ball.ballNumber ?? ball.ball,
      batsman: ball.batsman,
      bowler: ball.bowler,
      batterRuns: ball.batterRuns,
      extraRuns: ball.extraRuns,
      extraType: ball.extraType,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      isLegal: ball.isLegal,
    })}`,
  ].join('\n');

  const aiText = await aiGenerator(prompt, {
    maxOutputTokens: 60,
    temperature: 0.5,
    timeoutMs: 6000,
  });

  if (aiText && aiText.length > 5) {
    const cleaned = aiText.replace(/^["']|["']$/g, '').split(/\r?\n/)[0].trim().slice(0, 220);
    return { text: cleaned, source: 'gemini' };
  }

  return { text: generateFallbackCommentary(ball), source: 'fallback' };
}

/**
 * Non-blocking asynchronous commentary queue.
 * Ball persistence and WebSocket broadcast NEVER wait on Gemini.
 */
export class CommentaryWorker {
  constructor({ onCommentaryReady, repository = ballRepository, generator = generateBallCommentary } = {}) {
    this.onCommentaryReady = onCommentaryReady;
    this.repository = repository;
    this.generator = generator;
    this.queue = [];
    this.processing = false;
    this.stopped = false;
  }

  enqueue(ball) {
    if (this.stopped || !ball?.id) return;
    // Bound queue memory under extreme bursts
    if (this.queue.length >= 200) {
      this.queue.shift();
    }
    this.queue.push(ball);
    setImmediate(() => this.processNext());
  }

  async processNext() {
    if (this.processing || this.stopped || this.queue.length === 0) return;
    this.processing = true;

    const ball = this.queue.shift();
    try {
      const { text, source } = await this.generator(ball);
      const updated = await this.repository.updateCommentary(ball.id, text, source);
      if (this.onCommentaryReady && updated) {
        this.onCommentaryReady(updated);
      }
    } catch (err) {
      logger.warn(`Commentary worker failed for seq=${ball.seq}:`, err.message);
      try {
        const fallback = generateFallbackCommentary(ball);
        const updated = await this.repository.updateCommentary(ball.id, fallback, 'fallback');
        if (this.onCommentaryReady && updated) {
          this.onCommentaryReady(updated);
        }
      } catch (innerErr) {
        logger.error('Fallback commentary persistence failed:', innerErr.message);
      }
    } finally {
      this.processing = false;
      if (this.queue.length > 0 && !this.stopped) {
        setImmediate(() => this.processNext());
      }
    }
  }

  stop() {
    this.stopped = true;
    this.queue = [];
  }
}

export async function generateInningsSummary(match, inningsNum, scoreSummary) {
  const fallback = `Innings ${inningsNum} complete: ${scoreSummary.totalRuns}/${scoreSummary.wickets} in ${scoreSummary.overs} overs (RR ${scoreSummary.runRate}). Boundaries: ${scoreSummary.fours} fours, ${scoreSummary.sixes} sixes. Extras: ${scoreSummary.extraRuns}.`;

  const prompt = [
    'Write a crisp 2-sentence cricket innings summary using ONLY these verified facts. Do not invent any numbers or events.',
    JSON.stringify({
      teams: `${match.home_team} vs ${match.away_team}`,
      innings: inningsNum,
      battingTeam: inningsNum === 1 ? match.home_team : match.away_team,
      runs: scoreSummary.totalRuns,
      wickets: scoreSummary.wickets,
      overs: scoreSummary.overs,
      runRate: scoreSummary.runRate,
      fours: scoreSummary.fours,
      sixes: scoreSummary.sixes,
      extras: scoreSummary.extraRuns,
      topBatter: [...scoreSummary.batting].sort((a, b) => b.runs - a.runs)[0] || null,
      topBowler: [...scoreSummary.bowling].sort((a, b) => b.wickets - a.wickets)[0] || null,
    }),
  ].join('\n');

  const aiText = await generateGeminiText(prompt, { maxOutputTokens: 120, temperature: 0.3 });
  if (aiText) {
    return { text: aiText.slice(0, 500), source: 'gemini' };
  }
  return { text: fallback, source: 'fallback' };
}

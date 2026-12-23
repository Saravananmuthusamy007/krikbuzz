import {
  generateFallbackCommentary,
  generateBallCommentary,
  CommentaryWorker,
} from '../src/ai/commentaryService.js';
import { moderateChatMessage } from '../src/ai/moderationService.js';
import {
  answerMatchQuestion,
  UNSUPPORTED_RESPONSE,
  validateNumericGrounding,
} from '../src/ai/askMatchService.js';

const sampleBall = {
  id: 'b-1',
  seq: 1,
  innings: 1,
  overNumber: 1,
  ballNumber: 1,
  batsman: 'Aarav Sharma',
  bowler: 'Mohit Siraj',
  batterRuns: 6,
  extraRuns: 0,
  extraType: null,
  totalRuns: 6,
  isWicket: false,
  isLegal: true,
};

describe('AI Commentary & Async Queue', () => {
  test('generates accurate deterministic fallback commentary', () => {
    expect(generateFallbackCommentary(sampleBall)).toMatch(/SIX/i);
    expect(generateFallbackCommentary({ ...sampleBall, isWicket: true, wicketType: 'bowled' })).toMatch(/bowled/i);
    expect(generateFallbackCommentary({ ...sampleBall, batterRuns: 0, extraRuns: 1, extraType: 'wide', totalRuns: 1, isLegal: false })).toMatch(/Wide/i);
  });

  test('uses Gemini when available and falls back safely on failure', async () => {
    const ok = await generateBallCommentary(sampleBall, async () => 'Massive six straight down the ground!');
    expect(ok.source).toBe('gemini');
    expect(ok.text).toContain('Massive six');

    const fallback = await generateBallCommentary(sampleBall, async () => null);
    expect(fallback.source).toBe('fallback');
    expect(fallback.text).toContain('Aarav Sharma');
  });

  test('CommentaryWorker processes asynchronously without blocking caller', async () => {
    const events = [];
    const mockRepo = {
      async updateCommentary(id, text, source) {
        return { ...sampleBall, id, commentary: text, commentarySource: source };
      },
    };
    const worker = new CommentaryWorker({
      repository: mockRepo,
      generator: async () => ({ text: 'Crisp strike for six!', source: 'fallback' }),
      onCommentaryReady: (updated) => events.push(updated),
    });

    worker.enqueue(sampleBall);
    expect(events.length).toBe(0); // Non-blocking!
    await new Promise((r) => setTimeout(r, 40));
    expect(events.length).toBe(1);
    expect(events[0].commentary).toBe('Crisp strike for six!');
    worker.stop();
  });
});

describe('Chat Moderation Service', () => {
  test('allows friendly cricket banter', async () => {
    const res = await moderateChatMessage('What a brilliant six by Aarav!', { geminiAvailable: false });
    expect(res.allowed).toBe(true);
    expect(res.status).toBe('approved');
  });

  test('blocks abuse, hate speech, threats, and spam via rule prefilter', async () => {
    const abusive = await moderateChatMessage('fuck you loser', { geminiAvailable: false });
    expect(abusive.allowed).toBe(false);
    expect(abusive.source).toBe('rule');

    const spam = await moderateChatMessage('buy crypto now at bit.ly/free', { geminiAvailable: false });
    expect(spam.allowed).toBe(false);

    const threat = await moderateChatMessage('i will kill you', { geminiAvailable: false });
    expect(threat.allowed).toBe(false);
  });

  test('supports contextual Gemini moderation decisions', async () => {
    const blocked = await moderateChatMessage('Nobody wants you here, leave forever', {
      geminiAvailable: true,
      aiGenerator: async () => '{"allowed": false, "reason": "Harassment"}',
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.source).toBe('gemini');
  });

  test('uses safe fallback policy when Gemini API fails', async () => {
    const res = await moderateChatMessage('this is pure abuse and scam', {
      geminiAvailable: true,
      aiGenerator: async () => null,
    });
    expect(res.allowed).toBe(false);
    expect(res.source).toBe('fallback');
  });
});

describe('Grounded Ask the Match AI Assistant', () => {
  const match = {
    id: 'demo',
    home_team: 'Mumbai Mavericks',
    away_team: 'Bengaluru Strikers',
    batting_team: 'Mumbai Mavericks',
    bowling_team: 'Bengaluru Strikers',
    current_innings: 1,
    status: 'live',
  };

  const balls = [
    { seq: 1, innings: 1, overNumber: 1, ballNumber: 1, batsman: 'Aarav Sharma', bowler: 'Mohit Siraj', batterRuns: 4, extraRuns: 0, totalRuns: 4, isWicket: false, isLegal: true },
    { seq: 2, innings: 1, overNumber: 1, ballNumber: 2, batsman: 'Aarav Sharma', bowler: 'Mohit Siraj', batterRuns: 6, extraRuns: 0, totalRuns: 6, isWicket: false, isLegal: true },
    { seq: 3, innings: 1, overNumber: 1, ballNumber: 3, batsman: 'Aarav Sharma', bowler: 'Mohit Siraj', batterRuns: 0, extraRuns: 0, totalRuns: 0, isWicket: true, wicketType: 'caught', isLegal: true },
    { seq: 4, innings: 1, overNumber: 1, ballNumber: 4, batsman: 'Rohan Kulkarni', bowler: 'Mohit Siraj', batterRuns: 2, extraRuns: 0, totalRuns: 2, isWicket: false, isLegal: true },
    { seq: 5, innings: 1, overNumber: 1, ballNumber: 5, batsman: 'Rohan Kulkarni', bowler: 'Mohit Siraj', batterRuns: 0, extraRuns: 0, totalRuns: 0, isWicket: false, isLegal: true },
    { seq: 6, innings: 1, overNumber: 1, ballNumber: 6, batsman: 'Rohan Kulkarni', bowler: 'Mohit Siraj', batterRuns: 1, extraRuns: 0, totalRuns: 1, isWicket: false, isLegal: true },
  ];

  test('answers factual match questions accurately from stored balls', async () => {
    const topScorer = await answerMatchQuestion({ match, cycleBalls: balls, question: 'Who is the top scorer?', useGemini: false });
    expect(topScorer.answer).toContain('Aarav Sharma');
    expect(topScorer.answer).toContain('10');

    const wickets = await answerMatchQuestion({ match, cycleBalls: balls, question: 'How many wickets have fallen?', useGemini: false });
    expect(wickets.answer).toContain('1 wicket');

    const sixes = await answerMatchQuestion({ match, cycleBalls: balls, question: 'How many sixes have been hit?', useGemini: false });
    expect(sixes.answer).toContain('1 six');

    const topBowler = await answerMatchQuestion({ match, cycleBalls: balls, question: 'Which bowler has taken the most wickets?', useGemini: false });
    expect(topBowler.answer).toContain('Mohit Siraj');

    const lastOver = await answerMatchQuestion({ match, cycleBalls: balls, question: 'What happened in the last over?', useGemini: false });
    expect(lastOver.answer).toContain('13 runs');
  });

  test('refuses unsupported questions strictly', async () => {
    const weather = await answerMatchQuestion({ match, cycleBalls: balls, question: 'What is the weather forecast tomorrow?', useGemini: false });
    expect(weather.answer).toBe(UNSUPPORTED_RESPONSE);
  });

  test('rejects hallucinated numeric claims from LLM and falls back to verified facts', async () => {
    expect(validateNumericGrounding('He scored 10 runs off 3 balls', new Set([10, 3]))).toBe(true);
    expect(validateNumericGrounding('He scored 99 runs off 3 balls', new Set([10, 3]))).toBe(false);

    const hallucinated = await answerMatchQuestion({
      match,
      cycleBalls: balls,
      question: 'Who is the top scorer?',
      useGemini: true,
      aiGenerator: async () => 'Aarav Sharma scored 75 runs off 12 balls!',
    });

    expect(hallucinated.source).toBe('deterministic_validated_fallback');
    expect(hallucinated.answer).toContain('10 runs');
    expect(hallucinated.answer).not.toContain('75');
  });
});

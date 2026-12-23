import { generateGeminiText, isGeminiConfigured } from './geminiClient.js';
import { calculateInningsScore } from '../services/scoreService.js';

export const UNSUPPORTED_RESPONSE = "I don't have enough match data to answer that question.";

/**
 * Extract all numeric tokens from text for grounding validation.
 */
export function extractNumbers(text) {
  const matches = String(text || '').match(/\b\d+(?:\.\d+)?\b/g);
  return matches ? matches.map((n) => Number(n)) : [];
}

/**
 * Validate that every numeric claim in an AI-generated response exists in the grounded facts.
 */
export function validateNumericGrounding(answer, allowedNumbersSet) {
  const claimed = extractNumbers(answer);
  for (const num of claimed) {
    if (!allowedNumbersSet.has(num)) {
      return false;
    }
  }
  return true;
}

function collectAllowedNumbers(obj, set = new Set()) {
  if (typeof obj === 'number' && Number.isFinite(obj)) {
    set.add(obj);
    set.add(Math.round(obj));
    set.add(Number(obj.toFixed(1)));
    set.add(Number(obj.toFixed(2)));
  } else if (Array.isArray(obj)) {
    for (const item of obj) collectAllowedNumbers(item, set);
  } else if (obj && typeof obj === 'object') {
    for (const value of Object.values(obj)) collectAllowedNumbers(value, set);
  } else if (typeof obj === 'string') {
    for (const num of extractNumbers(obj)) set.add(num);
  }
  return set;
}

/**
 * Controlled question classifier (NEVER lets LLM write or execute SQL).
 */
export function classifyQuestion(question) {
  const q = String(question || '').toLowerCase().trim();

  if (/\b(weather|rain|forecast|pitch\s+report|ticket|price|president|news|ipl\s+history|world\s+cup\s+winner|who\s+will\s+win|predict\s+winner|stock|recipe)\b/.test(q)) {
    return { intent: 'unsupported' };
  }
  if (/\b(top\s+scorer|highest\s+scorer|most\s+runs|leading\s+run|best\s+batter|best\s+batsman)\b/.test(q)) {
    return { intent: 'top_scorer' };
  }
  if (/\b(most\s+wickets|top\s+bowler|best\s+bowler|leading\s+wicket|highest\s+wicket)\b/.test(q)) {
    return { intent: 'top_bowler' };
  }
  if (/\b(last\s+over|previous\s+over|recent\s+over|what\s+happened\s+in\s+(?:the\s+)?(?:last|previous)\s+over)\b/.test(q)) {
    return { intent: 'previous_over' };
  }
  if (/\b(run\s+rate|crr|scoring\s+rate)\b/.test(q)) {
    return { intent: 'run_rate' };
  }
  if (/\b(how\s+many\s+sixes|number\s+of\s+sixes|total\s+sixes|\b6s\b)\b/.test(q)) {
    return { intent: 'sixes' };
  }
  if (/\b(how\s+many\s+fours|number\s+of\s+fours|total\s+fours|\b4s\b|boundaries)\b/.test(q)) {
    return { intent: 'fours' };
  }
  if (/\b(how\s+many\s+wickets|wickets\s+have\s+fallen|wickets\s+fallen|wickets\s+down|total\s+wickets)\b/.test(q)) {
    return { intent: 'wickets' };
  }
  if (/\b(extras|wides|no[\s-]?balls)\b/.test(q)) {
    return { intent: 'extras' };
  }
  if (/\b(current\s+score|what\s+is\s+the\s+score|score\s+now|match\s+status|overs|who\s+is\s+batting|who\s+is\s+bowling)\b/.test(q)) {
    return { intent: 'current_score' };
  }
  if (/\b(how\s+many\s+runs\s+has|runs\s+scored\s+by|stats\s+for|score\s+of)\b/.test(q)) {
    return { intent: 'player_runs' };
  }
  if (/\b(match\s+summary|summarize|summary|overview)\b/.test(q)) {
    return { intent: 'summary' };
  }

  // Fallback check if question mentions a known player name directly
  return { intent: 'player_or_unknown' };
}

function buildCombinedStats(cycleBalls, currentInnings) {
  const activeBalls = cycleBalls.filter((b) => Number(b.innings) === Number(currentInnings));
  const allBatting = new Map();
  const allBowling = new Map();

  const fullScore = calculateInningsScore(cycleBalls);
  const currentScore = calculateInningsScore(activeBalls);

  for (const bat of fullScore.batting) {
    allBatting.set(bat.name.toLowerCase(), bat);
  }
  for (const bowl of fullScore.bowling) {
    allBowling.set(bowl.name.toLowerCase(), bowl);
  }

  return { fullScore, currentScore, allBatting, allBowling };
}

function findMentionedPlayer(question, batters, bowlers) {
  const q = String(question || '').toLowerCase();
  const allNames = [
    ...batters.map((b) => ({ name: b.name, role: 'batter', stats: b })),
    ...bowlers.map((b) => ({ name: b.name, role: 'bowler', stats: b })),
  ];

  // Try full name match first, then unique surname match
  for (const entry of allNames) {
    if (q.includes(entry.name.toLowerCase())) {
      return entry;
    }
  }
  for (const entry of allNames) {
    const parts = entry.name.toLowerCase().split(/\s+/);
    const lastName = parts[parts.length - 1];
    if (lastName && lastName.length >= 3 && q.includes(lastName)) {
      return entry;
    }
  }
  return null;
}

export async function answerMatchQuestion({
  match,
  cycleBalls,
  question,
  aiGenerator = generateGeminiText,
  useGemini = isGeminiConfigured(),
}) {
  if (!cycleBalls || cycleBalls.length === 0) {
    return {
      answer: UNSUPPORTED_RESPONSE,
      intent: 'no_data',
      grounded: true,
      source: 'deterministic',
    };
  }

  const { intent } = classifyQuestion(question);
  if (intent === 'unsupported') {
    return {
      answer: UNSUPPORTED_RESPONSE,
      intent,
      grounded: true,
      source: 'deterministic',
    };
  }

  const currentInnings = Number(match.current_innings || 1);
  const { fullScore, currentScore } = buildCombinedStats(cycleBalls, currentInnings);
  const sortedBatters = [...fullScore.batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const sortedBowlers = [...fullScore.bowling].sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
  );

  let facts = null;
  let deterministicAnswer = null;

  switch (intent) {
    case 'top_scorer': {
      const top = sortedBatters[0];
      if (!top) return { answer: UNSUPPORTED_RESPONSE, intent, grounded: true, source: 'deterministic' };
      facts = {
        intent,
        topScorer: top.name,
        runs: top.runs,
        balls: top.balls,
        fours: top.fours,
        sixes: top.sixes,
        strikeRate: top.strikeRate,
      };
      deterministicAnswer = `${top.name} is the top scorer with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`;
      break;
    }
    case 'top_bowler': {
      const top = sortedBowlers[0];
      if (!top) return { answer: UNSUPPORTED_RESPONSE, intent, grounded: true, source: 'deterministic' };
      facts = {
        intent,
        topBowler: top.name,
        wickets: top.wickets,
        runsConceded: top.runsConceded,
        overs: top.overs,
        economy: top.economy,
      };
      deterministicAnswer = `${top.name} leads the bowling attack with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runsConceded} runs in ${top.overs} overs (Econ ${top.economy}).`;
      break;
    }
    case 'wickets': {
      facts = {
        intent,
        innings: currentInnings,
        battingTeam: match.batting_team,
        wickets: currentScore.wickets,
        totalMatchWickets: fullScore.wickets,
        totalRuns: currentScore.totalRuns,
        overs: currentScore.overs,
      };
      deterministicAnswer = `${currentScore.wickets} wicket${currentScore.wickets === 1 ? ' has' : 's have'} fallen in innings ${currentInnings} (${match.batting_team}: ${currentScore.totalRuns}/${currentScore.wickets} in ${currentScore.overs} overs). Total match wickets: ${fullScore.wickets}.`;
      break;
    }
    case 'run_rate': {
      facts = {
        intent,
        battingTeam: match.batting_team,
        innings: currentInnings,
        runRate: currentScore.runRate,
        totalRuns: currentScore.totalRuns,
        overs: currentScore.overs,
      };
      deterministicAnswer = `The current run rate is ${currentScore.runRate} (${match.batting_team}: ${currentScore.totalRuns}/${currentScore.wickets} in ${currentScore.overs} overs).`;
      break;
    }
    case 'sixes': {
      facts = {
        intent,
        currentInningsSixes: currentScore.sixes,
        totalMatchSixes: fullScore.sixes,
        battingTeam: match.batting_team,
      };
      deterministicAnswer = `${fullScore.sixes} six${fullScore.sixes === 1 ? ' has' : 'es have'} been hit in this match (${currentScore.sixes} in the current innings by ${match.batting_team}).`;
      break;
    }
    case 'fours': {
      facts = {
        intent,
        currentInningsFours: currentScore.fours,
        totalMatchFours: fullScore.fours,
        battingTeam: match.batting_team,
      };
      deterministicAnswer = `${fullScore.fours} four${fullScore.fours === 1 ? ' has' : 's have'} been hit in this match (${currentScore.fours} in the current innings by ${match.batting_team}).`;
      break;
    }
    case 'extras': {
      facts = {
        intent,
        innings: currentInnings,
        extraRuns: currentScore.extraRuns,
        wides: currentScore.extrasBreakdown.wide,
        noBalls: currentScore.extrasBreakdown.no_ball,
        byes: currentScore.extrasBreakdown.bye,
        legByes: currentScore.extrasBreakdown.leg_bye,
      };
      deterministicAnswer = `There have been ${currentScore.extraRuns} extras in the current innings (wides: ${currentScore.extrasBreakdown.wide}, no-balls: ${currentScore.extrasBreakdown.no_ball}, byes: ${currentScore.extrasBreakdown.bye}, leg-byes: ${currentScore.extrasBreakdown.leg_bye}).`;
      break;
    }
    case 'previous_over': {
      const completedOrLatest = [...currentScore.overSummaries];
      const latest =
        completedOrLatest.length >= 2 && completedOrLatest[completedOrLatest.length - 1].legalBalls < 6
          ? completedOrLatest[completedOrLatest.length - 2]
          : completedOrLatest[completedOrLatest.length - 1];

      if (!latest) {
        return { answer: UNSUPPORTED_RESPONSE, intent, grounded: true, source: 'deterministic' };
      }

      const overBalls = cycleBalls.filter(
        (b) => Number(b.innings) === currentInnings && Number(b.overNumber) === latest.over
      );
      const outcomeTokens = overBalls.map((b) =>
        b.isWicket ? 'W' : b.extraType === 'wide' ? `${b.totalRuns}wd` : b.extraType === 'no_ball' ? `${b.totalRuns}nb` : `${b.totalRuns}`
      );
      facts = {
        intent,
        over: latest.over,
        runs: latest.runs,
        wickets: latest.wickets,
        extras: latest.extras,
        legalBalls: latest.legalBalls,
        outcomes: outcomeTokens.join(', '),
        bowler: overBalls[0]?.bowler || 'Unknown',
      };
      deterministicAnswer = `In over ${latest.over} (bowled by ${facts.bowler}): ${latest.runs} runs and ${latest.wickets} wicket${latest.wickets === 1 ? '' : 's'} (${outcomeTokens.join(' ')}).`;
      break;
    }
    case 'current_score':
    case 'summary': {
      facts = {
        intent,
        homeTeam: match.home_team,
        awayTeam: match.away_team,
        battingTeam: match.batting_team,
        bowlingTeam: match.bowling_team,
        innings: currentInnings,
        runs: currentScore.totalRuns,
        wickets: currentScore.wickets,
        overs: currentScore.overs,
        runRate: currentScore.runRate,
        currentBatsman: currentScore.currentBatsman,
        currentBowler: currentScore.currentBowler,
        topScorer: sortedBatters[0]?.name,
        topScorerRuns: sortedBatters[0]?.runs,
        sixes: currentScore.sixes,
        fours: currentScore.fours,
        status: match.status,
      };
      deterministicAnswer = `${match.batting_team} are ${currentScore.totalRuns}/${currentScore.wickets} in ${currentScore.overs} overs (RR ${currentScore.runRate}) in innings ${currentInnings} against ${match.bowling_team}. On strike: ${currentScore.currentBatsman || 'N/A'}, bowling: ${currentScore.currentBowler || 'N/A'}.`;
      break;
    }
    case 'player_runs':
    case 'player_or_unknown': {
      const mentioned = findMentionedPlayer(question, fullScore.batting, fullScore.bowling);
      if (!mentioned) {
        return {
          answer: UNSUPPORTED_RESPONSE,
          intent: 'unsupported',
          grounded: true,
          source: 'deterministic',
        };
      }
      if (mentioned.role === 'batter') {
        const s = mentioned.stats;
        facts = {
          intent: 'player_runs',
          player: s.name,
          runs: s.runs,
          balls: s.balls,
          fours: s.fours,
          sixes: s.sixes,
          strikeRate: s.strikeRate,
          status: s.isOut ? `out (${s.dismissal})` : 'not out',
        };
        deterministicAnswer = `${s.name} has scored ${s.runs} runs off ${s.balls} balls (${s.fours} fours, ${s.sixes} sixes, SR ${s.strikeRate}) — ${facts.status}.`;
      } else {
        const s = mentioned.stats;
        facts = {
          intent: 'player_bowling',
          player: s.name,
          wickets: s.wickets,
          runsConceded: s.runsConceded,
          overs: s.overs,
          economy: s.economy,
        };
        deterministicAnswer = `${s.name} has taken ${s.wickets} wicket${s.wickets === 1 ? '' : 's'} for ${s.runsConceded} runs in ${s.overs} overs (Econ ${s.economy}).`;
      }
      break;
    }
    default:
      return {
        answer: UNSUPPORTED_RESPONSE,
        intent: 'unsupported',
        grounded: true,
        source: 'deterministic',
      };
  }

  // For simple numerical queries, return deterministic response directly for 100% accuracy & speed.
  // For narrative intents (summary, previous_over), optionally phrase cleanly with Gemini + strict numeric validation.
  const canUseGeminiPhrasing =
    (useGemini || aiGenerator !== generateGeminiText) &&
    ['summary', 'previous_over', 'top_scorer', 'top_bowler'].includes(intent);

  if (!canUseGeminiPhrasing) {
    return {
      answer: deterministicAnswer,
      intent,
      facts,
      grounded: true,
      source: 'deterministic',
    };
  }

  const prompt = [
    'You are the Krikbuzz Live AI Match Assistant.',
    'Answer the user question in 1-2 concise sentences using ONLY the verified facts JSON below.',
    'STRICT RULES:',
    '- Never invent player names, field positions, or numbers not present in the facts JSON.',
    '- Every number in your answer must match the facts JSON exactly.',
    `- If the facts cannot answer the question, reply exactly: "${UNSUPPORTED_RESPONSE}"`,
    `Question: ${question}`,
    `Verified facts JSON: ${JSON.stringify(facts)}`,
  ].join('\n');

  const aiAnswer = await aiGenerator(prompt, {
    maxOutputTokens: 110,
    temperature: 0.1,
    timeoutMs: 6000,
  });

  if (!aiAnswer) {
    return {
      answer: deterministicAnswer,
      intent,
      facts,
      grounded: true,
      source: 'deterministic',
    };
  }

  // Validate every claimed number against the retrieved facts
  const allowedNumbers = collectAllowedNumbers(facts);
  if (!validateNumericGrounding(aiAnswer, allowedNumbers)) {
    return {
      answer: deterministicAnswer,
      intent,
      facts,
      grounded: true,
      source: 'deterministic_validated_fallback',
    };
  }

  return {
    answer: aiAnswer.trim(),
    intent,
    facts,
    grounded: true,
    source: 'gemini',
  };
}

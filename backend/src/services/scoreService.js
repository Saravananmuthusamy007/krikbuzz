/**
 * Reusable deterministic cricket score calculation service.
 * Single source of truth: stored ball records from PostgreSQL.
 */

export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  const completedOvers = Math.floor(safeBalls / 6);
  const remainder = safeBalls % 6;
  return `${completedOvers}.${remainder}`;
}

export function calculateRunRate(totalRuns, legalBalls) {
  const safeRuns = Math.max(0, Number(totalRuns) || 0);
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  if (safeBalls === 0) return 0;
  return Number((safeRuns / (safeBalls / 6)).toFixed(2));
}

export function calculateStrikeRate(runs, ballsFaced) {
  if (!ballsFaced || ballsFaced <= 0) return 0;
  return Number(((runs / ballsFaced) * 100).toFixed(1));
}

export function calculateEconomy(runsConceded, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number((runsConceded / (legalBalls / 6)).toFixed(2));
}

export function getBucketForRuns(totalRuns) {
  const runs = Number(totalRuns) || 0;
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scoreBucketPrediction(predictedBucket, actualBucket) {
  const order = ['0-5', '6-10', '11+'];
  const pIdx = order.indexOf(predictedBucket);
  const aIdx = order.indexOf(actualBucket);
  if (pIdx === -1 || aIdx === -1) return 0;
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function calculateInningsScore(balls = []) {
  let totalRuns = 0;
  let batterRuns = 0;
  let extraRuns = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let dots = 0;

  const extrasBreakdown = {
    wide: 0,
    no_ball: 0,
    bye: 0,
    leg_bye: 0,
  };

  const batterStats = new Map();
  const bowlerStats = new Map();
  const overMap = new Map();

  for (const ball of balls) {
    const bRuns = Number(ball.batterRuns ?? ball.batter_runs ?? 0);
    const eRuns = Number(ball.extraRuns ?? ball.extra_runs ?? 0);
    const tRuns = Number(ball.totalRuns ?? ball.total_runs ?? bRuns + eRuns);
    const isLegal = Boolean(ball.isLegal ?? ball.is_legal ?? true);
    const isWicket = Boolean(ball.isWicket ?? ball.is_wicket ?? false);
    const extraType = ball.extraType ?? ball.extra_type ?? null;
    const overNum = Number(ball.overNumber ?? ball.over_number ?? ball.over ?? 1);
    const batsman = ball.batsman || 'Unknown Batter';
    const bowler = ball.bowler || 'Unknown Bowler';
    const wicketType = ball.wicketType ?? ball.wicket_type ?? null;
    const dismissedBatter = ball.dismissedBatter ?? ball.dismissed_batter ?? batsman;

    totalRuns += tRuns;
    batterRuns += bRuns;
    extraRuns += eRuns;
    if (isLegal) legalBalls += 1;
    if (isWicket) wickets += 1;
    if (bRuns === 4) fours += 1;
    if (bRuns === 6) sixes += 1;
    if (isLegal && tRuns === 0 && !isWicket) dots += 1;

    if (extraType && Object.prototype.hasOwnProperty.call(extrasBreakdown, extraType)) {
      extrasBreakdown[extraType] += eRuns;
    }

    // Batter statistics (wides don't count as balls faced by batter)
    if (!batterStats.has(batsman)) {
      batterStats.set(batsman, {
        name: batsman,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissal: null,
      });
    }
    const bat = batterStats.get(batsman);
    bat.runs += bRuns;
    if (extraType !== 'wide') {
      bat.balls += 1;
    }
    if (bRuns === 4) bat.fours += 1;
    if (bRuns === 6) bat.sixes += 1;
    bat.strikeRate = calculateStrikeRate(bat.runs, bat.balls);

    if (isWicket) {
      if (!batterStats.has(dismissedBatter)) {
        batterStats.set(dismissedBatter, {
          name: dismissedBatter,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          strikeRate: 0,
          isOut: true,
          dismissal: wicketType || 'out',
        });
      } else {
        const dismissed = batterStats.get(dismissedBatter);
        dismissed.isOut = true;
        dismissed.dismissal = wicketType || 'out';
      }
    }

    // Bowler statistics (byes/leg-byes don't count against bowler runs)
    if (!bowlerStats.has(bowler)) {
      bowlerStats.set(bowler, {
        name: bowler,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        economy: 0,
      });
    }
    const bowl = bowlerStats.get(bowler);
    if (isLegal) {
      bowl.legalBalls += 1;
      bowl.overs = formatOvers(bowl.legalBalls);
    }
    if (extraType === 'wide') bowl.wides += 1;
    if (extraType === 'no_ball') bowl.noBalls += 1;
    const chargedToBowler =
      extraType === 'bye' || extraType === 'leg_bye' ? 0 : tRuns;
    bowl.runsConceded += chargedToBowler;
    if (isWicket && wicketType !== 'run_out') {
      bowl.wickets += 1;
    }
    bowl.economy = calculateEconomy(bowl.runsConceded, bowl.legalBalls);

    // Over-by-over summary
    if (!overMap.has(overNum)) {
      overMap.set(overNum, {
        over: overNum,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        extras: 0,
        balls: [],
      });
    }
    const overEntry = overMap.get(overNum);
    overEntry.runs += tRuns;
    if (isWicket) overEntry.wickets += 1;
    if (isLegal) overEntry.legalBalls += 1;
    overEntry.extras += eRuns;
    overEntry.balls.push(ball);
  }

  let cumulativeRuns = 0;
  const overSummaries = Array.from(overMap.values())
    .sort((a, b) => a.over - b.over)
    .map((ov) => {
      cumulativeRuns += ov.runs;
      return {
        over: ov.over,
        runs: ov.runs,
        wickets: ov.wickets,
        legalBalls: ov.legalBalls,
        extras: ov.extras,
        cumulativeRuns,
        runRate: Number((cumulativeRuns / ov.over).toFixed(2)),
        actualBucket: getBucketForRuns(ov.runs),
      };
    });

  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const currentBatsman = lastBall?.batsman || null;
  const currentBowler = lastBall?.bowler || null;

  return {
    totalRuns,
    batterRuns,
    extraRuns,
    extrasBreakdown,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    fours,
    sixes,
    dots,
    currentBatsman,
    currentBowler,
    batting: Array.from(batterStats.values()),
    bowling: Array.from(bowlerStats.values()),
    overSummaries,
    ballCount: balls.length,
  };
}

export function buildMatchScorecard(matchRow, cycleBalls = []) {
  const innings1Balls = cycleBalls.filter((b) => Number(b.innings) === 1);
  const innings2Balls = cycleBalls.filter((b) => Number(b.innings) === 2);

  const innings1 = calculateInningsScore(innings1Balls);
  const innings2 = calculateInningsScore(innings2Balls);

  const currentInningsNum = Number(matchRow.current_innings || 1);
  const active = currentInningsNum === 2 ? innings2 : innings1;
  const recentBalls = cycleBalls.slice(-12);

  const currentOverNumber =
    active.legalBalls > 0 && active.legalBalls % 6 === 0
      ? Math.floor(active.legalBalls / 6) + 1
      : Math.floor(active.legalBalls / 6) + 1;

  const targetRuns =
    currentInningsNum === 2
      ? Number(matchRow.target_runs || innings1.totalRuns + 1)
      : null;

  const maxLegalBalls = Number(matchRow.overs_per_innings || 20) * 6;
  const remainingBalls = Math.max(0, maxLegalBalls - active.legalBalls);
  const runsNeeded = targetRuns !== null ? Math.max(0, targetRuns - active.totalRuns) : null;
  const requiredRunRate =
    runsNeeded !== null && remainingBalls > 0
      ? calculateRunRate(runsNeeded, remainingBalls)
      : null;

  return {
    match: {
      id: matchRow.id,
      homeTeam: matchRow.home_team,
      awayTeam: matchRow.away_team,
      homeShort: matchRow.home_short,
      awayShort: matchRow.away_short,
      venue: matchRow.venue,
      format: matchRow.format,
      oversPerInnings: Number(matchRow.overs_per_innings),
      status: matchRow.status,
      battingTeam: matchRow.batting_team,
      bowlingTeam: matchRow.bowling_team,
      currentInnings: currentInningsNum,
      currentOver: active.overs,
      currentOverNumber,
      totalRuns: active.totalRuns,
      totalWickets: active.wickets,
      legalBalls: active.legalBalls,
      runRate: active.runRate,
      targetRuns,
      runsNeeded,
      remainingBalls,
      requiredRunRate,
      firstInningsRuns: innings1Balls.length > 0 ? innings1.totalRuns : matchRow.first_innings_runs,
      firstInningsWickets:
        innings1Balls.length > 0 ? innings1.wickets : matchRow.first_innings_wickets,
      firstInningsOvers:
        innings1Balls.length > 0 ? innings1.overs : matchRow.first_innings_overs,
      resultText: matchRow.result_text,
      matchCycle: Number(matchRow.match_cycle || 1),
      updatedAt:
        matchRow.updated_at instanceof Date
          ? matchRow.updated_at.toISOString()
          : matchRow.updated_at,
    },
    current: active,
    innings: {
      1: innings1,
      2: innings2,
    },
    recentBalls,
    lastSeq: cycleBalls.length > 0 ? Number(cycleBalls[cycleBalls.length - 1].seq) : 0,
  };
}

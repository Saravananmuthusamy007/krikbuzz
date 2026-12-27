import {
  formatOvers,
  calculateRunRate,
  getBucketForRuns,
  scoreBucketPrediction,
  calculateInningsScore,
  buildMatchScorecard,
} from '../src/services/scoreService.js';
import {
  generateDeliveryOutcome,
  deriveActivePlayers,
} from '../src/simulator/simulatorService.js';
import { getRosterForTeam } from '../src/simulator/roster.js';
import { getCricketCelebration } from '../src/websocket/wsHub.js';

describe('Score Calculation Service', () => {
  test('formats overs using legal balls only', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(18)).toBe('3.0');
    expect(formatOvers(20)).toBe('3.2');
  });

  test('calculates run rate accurately from legal balls only', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(30, 18)).toBe(10);
    expect(calculateRunRate(20, 20)).toBe(6);
  });

  test('handles wides, no-balls, byes, boundaries, and wickets separately', () => {
    const balls = [
      // Legal dot
      { seq: 1, innings: 1, overNumber: 1, ballNumber: 1, batsman: 'A', bowler: 'B', batterRuns: 0, extraRuns: 0, extraType: null, totalRuns: 0, isWicket: false, isLegal: true },
      // Wide (illegal, 1 extra run)
      { seq: 2, innings: 1, overNumber: 1, ballNumber: 1, batsman: 'A', bowler: 'B', batterRuns: 0, extraRuns: 1, extraType: 'wide', totalRuns: 1, isWicket: false, isLegal: false },
      // No-ball + 4 off the bat (illegal, 1 extra + 4 batter = 5 total)
      { seq: 3, innings: 1, overNumber: 1, ballNumber: 1, batsman: 'A', bowler: 'B', batterRuns: 4, extraRuns: 1, extraType: 'no_ball', totalRuns: 5, isWicket: false, isLegal: false },
      // SIX (legal)
      { seq: 4, innings: 1, overNumber: 1, ballNumber: 2, batsman: 'A', bowler: 'B', batterRuns: 6, extraRuns: 0, extraType: null, totalRuns: 6, isWicket: false, isLegal: true },
      // Wicket (legal)
      { seq: 5, innings: 1, overNumber: 1, ballNumber: 3, batsman: 'A', bowler: 'B', batterRuns: 0, extraRuns: 0, extraType: null, totalRuns: 0, isWicket: true, wicketType: 'bowled', isLegal: true },
      // Leg bye (legal, not charged to bowler)
      { seq: 6, innings: 1, overNumber: 1, ballNumber: 4, batsman: 'C', bowler: 'B', batterRuns: 0, extraRuns: 2, extraType: 'leg_bye', totalRuns: 2, isWicket: false, isLegal: true },
    ];

    const score = calculateInningsScore(balls);
    expect(score.legalBalls).toBe(4); // wides & no-balls excluded
    expect(score.overs).toBe('0.4');
    expect(score.batterRuns).toBe(10); // 4 + 6
    expect(score.extraRuns).toBe(4); // 1 wd + 1 nb + 2 lb
    expect(score.totalRuns).toBe(14);
    expect(score.wickets).toBe(1);
    expect(score.fours).toBe(1);
    expect(score.sixes).toBe(1);
    expect(score.extrasBreakdown.wide).toBe(1);
    expect(score.extrasBreakdown.no_ball).toBe(1);
    expect(score.extrasBreakdown.leg_bye).toBe(2);

    // Batter A did NOT face the wide ball (dot, no-ball, six, wicket = 4 balls faced per cricket rules)
    const batterA = score.batting.find((b) => b.name === 'A');
    expect(batterA.runs).toBe(10);
    expect(batterA.balls).toBe(4);
    expect(batterA.isOut).toBe(true);

    // Bowler B is NOT charged for the 2 leg-byes (14 - 2 = 12)
    const bowlerB = score.bowling.find((b) => b.name === 'B');
    expect(bowlerB.legalBalls).toBe(4);
    expect(bowlerB.runsConceded).toBe(12);
    expect(bowlerB.wickets).toBe(1);
    expect(bowlerB.wides).toBe(1);
    expect(bowlerB.noBalls).toBe(1);
  });

  test('bucket assignment and prediction scoring follow exact 10 / 3 / 0 rules', () => {
    expect(getBucketForRuns(0)).toBe('0-5');
    expect(getBucketForRuns(5)).toBe('0-5');
    expect(getBucketForRuns(6)).toBe('6-10');
    expect(getBucketForRuns(10)).toBe('6-10');
    expect(getBucketForRuns(11)).toBe('11+');
    expect(getBucketForRuns(22)).toBe('11+');

    expect(scoreBucketPrediction('6-10', '6-10')).toBe(10);
    expect(scoreBucketPrediction('0-5', '6-10')).toBe(3);
    expect(scoreBucketPrediction('11+', '6-10')).toBe(3);
    expect(scoreBucketPrediction('0-5', '11+')).toBe(0);
    expect(scoreBucketPrediction('11+', '0-5')).toBe(0);
  });

  test('buildMatchScorecard computes target and required run rate in innings 2', () => {
    const matchRow = {
      id: 'demo',
      home_team: 'Mumbai Mavericks',
      away_team: 'Bengaluru Strikers',
      home_short: 'MUM',
      away_short: 'BLR',
      venue: 'Wankhede',
      format: 'T20',
      overs_per_innings: 20,
      status: 'live',
      batting_team: 'Bengaluru Strikers',
      bowling_team: 'Mumbai Mavericks',
      current_innings: 2,
      target_runs: 101,
      match_cycle: 1,
    };

    const cycleBalls = [
      { seq: 1, innings: 1, overNumber: 1, ballNumber: 1, batsman: 'A', bowler: 'B', batterRuns: 100, extraRuns: 0, totalRuns: 100, isWicket: false, isLegal: true },
      { seq: 2, innings: 2, overNumber: 1, ballNumber: 1, batsman: 'C', bowler: 'D', batterRuns: 1, extraRuns: 0, totalRuns: 1, isWicket: false, isLegal: true },
    ];

    const sc = buildMatchScorecard(matchRow, cycleBalls);
    expect(sc.match.totalRuns).toBe(1);
    expect(sc.match.targetRuns).toBe(101);
    expect(sc.match.runsNeeded).toBe(100);
    expect(sc.match.remainingBalls).toBe(119);
    expect(sc.lastSeq).toBe(2);
  });
});

describe('Simulator Pure Logic', () => {
  test('generates wides, no-balls, boundaries, and wickets deterministically', () => {
    const wide = generateDeliveryOutcome(() => 0.89);
    expect(wide.extraType).toBe('wide');
    expect(wide.isLegal).toBe(false);
    expect(wide.batterRuns).toBe(0);

    const noBall = generateDeliveryOutcome(() => 0.93);
    expect(noBall.extraType).toBe('no_ball');
    expect(noBall.isLegal).toBe(false);

    const six = generateDeliveryOutcome(() => 0.84);
    expect(six.batterRuns).toBe(6);
    expect(six.isLegal).toBe(true);

    const wicket = generateDeliveryOutcome(() => 0.99);
    expect(wicket.isWicket).toBe(true);
    expect(wicket.isLegal).toBe(true);
    expect(wicket.wicketType).toBeTruthy();
  });

  test('rotates strike on odd runs and brings next batter on wicket', () => {
    const home = getRosterForTeam('Mumbai Mavericks', 'home');
    const away = getRosterForTeam('Bengaluru Strikers', 'away');
    const match = { home_team: 'Mumbai Mavericks', away_team: 'Bengaluru Strikers' };

    const start = deriveActivePlayers(match, [], home, away);
    expect(start.batsman).toBe(home.batters[0]);
    expect(start.nonStriker).toBe(home.batters[1]);
    expect(start.bowler).toBe(away.bowlers[0]);

    const afterSingle = deriveActivePlayers(
      match,
      [{ seq: 1, overNumber: 1, batterRuns: 1, extraRuns: 0, isLegal: true, isWicket: false }],
      home,
      away
    );
    expect(afterSingle.batsman).toBe(home.batters[1]);

    const afterWicket = deriveActivePlayers(
      match,
      [
        { seq: 1, overNumber: 1, batterRuns: 1, extraRuns: 0, isLegal: true, isWicket: false },
        { seq: 2, overNumber: 1, batterRuns: 0, extraRuns: 0, isLegal: true, isWicket: true },
      ],
      home,
      away
    );
    expect(afterWicket.batsman).toBe(home.batters[2]);
  });

  test('derives cricket celebrations only from verified delivery fields', () => {
    expect(getCricketCelebration({ batterRuns: 4, isWicket: false }).kind).toBe('four');
    expect(getCricketCelebration({ batterRuns: 6, isWicket: false }).kind).toBe('six');
    expect(getCricketCelebration({ batterRuns: 0, isWicket: true, wicketType: 'run out' }).kind).toBe('wicket');
    expect(getCricketCelebration({ batterRuns: 1, isWicket: false })).toBeNull();
    expect(getCricketCelebration({ batterRuns: 0, extraRuns: 1, extraType: 'wide', isWicket: false })).toBeNull();
  });
});

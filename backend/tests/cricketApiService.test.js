import { jest } from '@jest/globals';
import request from 'supertest';
import {
  CricketApiService,
  normalizeExternalMatch,
  normalizeExternalScorecard,
  normalizeExternalBalls,
  oversFloatToLegalBalls,
  redactApiKey,
  toInternalMatchId,
} from '../src/services/cricketApiService.js';
import { createApp } from '../src/app.js';

const sampleCurrentMatchPayload = {
  id: 'b5a498c8-7596-4b93-8ab0-e0efc3345312',
  name: 'India vs Australia, 1st T20I',
  matchType: 't20',
  status: 'India opt to bat',
  venue: 'Wankhede Stadium, Mumbai',
  date: '2026-12-22',
  dateTimeGMT: '2026-12-22T14:00:00Z',
  teams: ['India', 'Australia'],
  teamInfo: [
    { name: 'India', shortname: 'IND', img: 'https://example.com/ind.png' },
    { name: 'Australia', shortname: 'AUS', img: 'https://example.com/aus.png' },
  ],
  score: [
    { r: 165, w: 4, o: 18.2, inning: 'India Inning 1' },
  ],
  fantasyEnabled: true,
  bbbEnabled: true,
  hasSquad: true,
  matchStarted: true,
  matchEnded: false,
};

describe('CricketData.org Normalization & Helpers', () => {
  test('converts overs float notation accurately into legal balls', () => {
    expect(oversFloatToLegalBalls(0)).toBe(0);
    expect(oversFloatToLegalBalls(3)).toBe(18);
    expect(oversFloatToLegalBalls(3.2)).toBe(20);
    expect(oversFloatToLegalBalls(18.2)).toBe(110);
  });

  test('redacts apikey query param from error text', () => {
    const raw = 'Failed GET https://api.cricapi.com/v1/currentMatches?apikey=secret-123&offset=0';
    expect(redactApiKey(raw)).not.toContain('secret-123');
    expect(redactApiKey(raw)).toContain('apikey=[REDACTED]');
  });

  test('normalizes currentMatches entry into Krikbuzz match shape with cric_ prefix', () => {
    const m = normalizeExternalMatch(sampleCurrentMatchPayload);
    expect(m.id).toBe(toInternalMatchId(sampleCurrentMatchPayload.id));
    expect(m.id.startsWith('cric_')).toBe(true);
    expect(m.source).toBe('cricketdata');
    expect(m.homeShort).toBe('IND');
    expect(m.awayShort).toBe('AUS');
    expect(m.totalRuns).toBe(165);
    expect(m.totalWickets).toBe(4);
    expect(m.currentOver).toBe('18.2');
    expect(m.legalBalls).toBe(110);
    expect(m.bbbEnabled).toBe(true);
    expect(m.status).toBe('live');
  });

  test('normalizes official match_scorecard payload safely', () => {
    const sc = normalizeExternalScorecard({
      scorecard: [
        {
          inning: 'India Inning 1',
          totals: { r: 165, w: 4, o: 18.2 },
          extras: { b: 2, lb: 4, w: 7, nb: 1, total: 14 },
          batting: [
            {
              batsman: { id: 'p1', name: 'Virat Kohli' },
              'dismissal-text': 'not out',
              r: 68,
              b: 44,
              '4s': 6,
              '6s': 2,
              sr: 154.5,
            },
          ],
          bowling: [
            {
              bowler: { id: 'b1', name: 'Pat Cummins' },
              o: 3.2,
              m: 0,
              r: 28,
              w: 1,
              eco: 8.4,
            },
          ],
        },
      ],
    });

    expect(sc.inningsCount).toBe(1);
    expect(sc.innings[1].totalRuns).toBe(165);
    expect(sc.innings[1].extraRuns).toBe(14);
    expect(sc.innings[1].batting[0].name).toBe('Virat Kohli');
    expect(sc.innings[1].batting[0].isOut).toBe(false);
    expect(sc.innings[1].bowling[0].name).toBe('Pat Cummins');
    expect(sc.innings[1].bowling[0].legalBalls).toBe(20);
  });

  test('falls back to top-level score array and bowler wd/nb when scorecard totals/extras are empty', () => {
    const sc = normalizeExternalScorecard({
      score: [{ o: 20, r: 152, w: 7, inning: 'Thailand Inning 1' }],
      scorecard: [
        {
          inning: 'Thailand Inning 1',
          totals: {},
          extras: {},
          batting: [
            {
              batsman: { name: 'Batter One' },
              'dismissal-text': 'b Bowler',
              r: 140,
              b: 110,
              '4s': 12,
              '6s': 4,
              sr: 127.3,
            },
          ],
          bowling: [
            {
              bowler: { name: 'Daniel Smith' },
              o: 3,
              m: 0,
              r: 28,
              w: 1,
              wd: 6,
              nb: 1,
              eco: 9.3,
            },
          ],
        },
      ],
    });

    expect(sc.innings[1].totalRuns).toBe(152);
    expect(sc.innings[1].wickets).toBe(7);
    expect(sc.innings[1].overs).toBe('20.0');
    expect(sc.innings[1].extraRuns).toBe(12); // 152 - 140
    expect(sc.innings[1].extrasBreakdown.wide).toBe(6);
    expect(sc.innings[1].extrasBreakdown.no_ball).toBe(1);
    expect(sc.innings[1].runRate).toBe(7.6);
  });

  test('normalizes match_bbb deliveries and deduplicates via deterministic externalBallKey', () => {
    const normalizedMatch = normalizeExternalMatch(sampleCurrentMatchPayload);
    const balls = normalizeExternalBalls(
      {
        status: 'success',
        data: [
          { over: 1, ball: 2, runs: 4, batsman: 'Virat Kohli', bowler: 'Pat Cummins', text: 'Four through covers' },
          { over: 1, ball: 1, runs: 1, batsman: 'Rohit Sharma', bowler: 'Pat Cummins', text: 'Single' },
        ],
      },
      normalizedMatch
    );

    expect(balls.length).toBe(2);
    expect(balls[0].ballNumber).toBe(1); // Sorted chronologically
    expect(balls[1].ballNumber).toBe(2);
    expect(balls[0].externalBallKey).toBeTruthy();
    expect(balls[0].externalBallKey).not.toBe(balls[1].externalBallKey);
  });
});

describe('CricketApiService Caching, Quota Guard & Error Handling', () => {
  test('returns 503 CRICKET_API_NOT_CONFIGURED when CRICKET_API_KEY is missing', async () => {
    const svc = new CricketApiService({ apiKey: '' });
    await expect(svc.getCurrentMatches()).rejects.toMatchObject({
      statusCode: 503,
      code: 'CRICKET_API_NOT_CONFIGURED',
    });
  });

  test('caches currentMatches responses and tracks daily quota', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'success',
        data: [sampleCurrentMatchPayload],
        info: { hitsToday: 10, hitsLimit: 100 },
      }),
    });

    const svc = new CricketApiService({
      apiKey: 'test-cricket-key-1234',
      fetchImpl: fetchMock,
      listCacheMs: 60000,
    });

    const first = await svc.getCurrentMatches();
    const second = await svc.getCurrentMatches();

    expect(fetchMock).toHaveBeenCalledTimes(1); // Served second call from cache!
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(first.quota.hitsToday).toBe(10);
    expect(first.quota.hitsLimit).toBe(100);
    expect(first.quota.remainingHits).toBe(90);
    expect(JSON.stringify(first.quota)).not.toContain('test-cricket-key-1234');
  });

  test('stops calling external API when quota is exhausted near reserve limit', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'success',
        data: sampleCurrentMatchPayload,
        info: { hitsToday: 96, hitsLimit: 100 },
      }),
    });

    const svc = new CricketApiService({
      apiKey: 'test-cricket-key-1234',
      fetchImpl: fetchMock,
      quotaReserve: 5,
    });

    await svc.getMatchInfo(sampleCurrentMatchPayload.id);
    expect(svc.getQuotaStatus().quotaExhausted).toBe(true);

    // Different uncached endpoint must be blocked by quota guard
    await expect(svc.getMatchScorecard(sampleCurrentMatchPayload.id)).rejects.toMatchObject({
      statusCode: 429,
      code: 'CRICKET_API_QUOTA_EXHAUSTED',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test('exposes /api/real-matches/status without leaking CRICKET_API_KEY', async () => {
    const svc = new CricketApiService({ apiKey: 'super-secret-cric-key-999' });
    const app = createApp({ realMatchApiService: svc });
    const res = await request(app).get('/api/real-matches/status');

    expect(res.status).toBe(200);
    expect(res.body.quota.configured).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain('super-secret-cric-key-999');
  });

  test('handles unavailable BBB endpoint gracefully without fabricating balls', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 'failure',
        reason: 'Endpoint not enabled on current plan',
        info: { hitsToday: 11, hitsLimit: 100 },
      }),
    });

    const svc = new CricketApiService({
      apiKey: 'test-cricket-key-1234',
      fetchImpl: fetchMock,
    });

    const res = await svc.getMatchBallByBall(sampleCurrentMatchPayload.id);
    expect(res.available).toBe(false);
    expect(res.balls).toEqual([]);
    expect(res.reason).toContain('Endpoint not enabled');
  });
});

import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

/**
 * Prefix keeps external CricketData match IDs clearly separated from 'demo'.
 * CricketData match IDs are UUIDs (36 chars), so 'cric_' + 36 = 41 chars (<= VARCHAR(64)).
 */
export const REAL_MATCH_ID_PREFIX = 'cric_';

export function toInternalMatchId(externalId) {
  const clean = String(externalId || '').trim();
  if (!clean) return '';
  if (clean.startsWith(REAL_MATCH_ID_PREFIX)) return clean.slice(0, 64);
  return `${REAL_MATCH_ID_PREFIX}${clean}`.slice(0, 64);
}

export function toExternalMatchId(internalOrExternalId) {
  const clean = String(internalOrExternalId || '').trim();
  if (clean.startsWith(REAL_MATCH_ID_PREFIX)) {
    return clean.slice(REAL_MATCH_ID_PREFIX.length);
  }
  return clean;
}

export function isRealMatchId(matchId) {
  return String(matchId || '').startsWith(REAL_MATCH_ID_PREFIX);
}

/**
 * Redact apikey query parameter from any URL/error text before logging or returning.
 */
export function redactApiKey(text) {
  return String(text || '').replace(/([?&]apikey=)[^&\s"']+/gi, '$1[REDACTED]');
}

/**
 * Convert CricketData overs notation (e.g., 18.2 -> 18 overs + 2 balls = 110 legal balls).
 */
export function oversFloatToLegalBalls(oversValue) {
  const num = Number(oversValue);
  if (!Number.isFinite(num) || num < 0) return 0;
  const wholeOvers = Math.floor(num);
  const fracBalls = Math.round((num - wholeOvers) * 10);
  const validBalls = Math.min(5, Math.max(0, fracBalls));
  return wholeOvers * 6 + validBalls;
}

export function formatOversFromNumber(oversValue) {
  const legal = oversFloatToLegalBalls(oversValue);
  return `${Math.floor(legal / 6)}.${legal % 6}`;
}

export function normalizeMatchFormat(matchType) {
  const raw = String(matchType || 't20').toLowerCase();
  if (raw === 't20') return { format: 'T20', oversPerInnings: 20 };
  if (raw === 'odi') return { format: 'ODI', oversPerInnings: 50 };
  if (raw === 'test') return { format: 'TEST', oversPerInnings: 90 };
  return { format: raw.toUpperCase().slice(0, 16), oversPerInnings: 20 };
}

function makeShortName(teamName) {
  const words = String(teamName || 'TBD')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 4)
    .toUpperCase();
}

function deriveStatus(rawMatch) {
  if (rawMatch.matchEnded) return 'completed';
  if (!rawMatch.matchStarted) return 'scheduled';
  const statusText = String(rawMatch.status || '').toLowerCase();
  if (statusText.includes('innings break') || statusText.includes('break')) {
    return 'innings_break';
  }
  return 'live';
}

function pickTeamFromInningString(inningName, homeTeam, awayTeam) {
  const lower = String(inningName || '').toLowerCase();
  if (homeTeam && lower.includes(homeTeam.toLowerCase())) {
    return { battingTeam: homeTeam, bowlingTeam: awayTeam };
  }
  if (awayTeam && lower.includes(awayTeam.toLowerCase())) {
    return { battingTeam: awayTeam, bowlingTeam: homeTeam };
  }
  return { battingTeam: homeTeam, bowlingTeam: awayTeam };
}

/**
 * Normalize an official CricketData.org `currentMatches` / `match_info` item
 * into Krikbuzz Live's internal match structure.
 */
export function normalizeExternalMatch(rawMatch) {
  if (!rawMatch || !rawMatch.id) {
    throw new AppError('Invalid match payload from CricketData.org.', 502, 'CRICKET_API_INVALID_RESPONSE');
  }

  const teams = Array.isArray(rawMatch.teams) ? rawMatch.teams : [];
  const teamInfo = Array.isArray(rawMatch.teamInfo) ? rawMatch.teamInfo : [];

  const homeTeam = teams[0] || teamInfo[0]?.name || 'Team A';
  const awayTeam = teams[1] || teamInfo[1]?.name || 'Team B';

  const homeMeta = teamInfo.find((t) => t.name === homeTeam) || teamInfo[0] || {};
  const awayMeta = teamInfo.find((t) => t.name === awayTeam) || teamInfo[1] || {};

  const scores = Array.isArray(rawMatch.score) ? rawMatch.score : [];
  const firstInn = scores[0] || null;
  const secondInn = scores[1] || null;
  const latestInn = secondInn || firstInn;
  const currentInnings = scores.length >= 2 ? 2 : 1;

  const { format, oversPerInnings } = normalizeMatchFormat(rawMatch.matchType);
  const status = deriveStatus(rawMatch);

  const pair = latestInn
    ? pickTeamFromInningString(latestInn.inning, homeTeam, awayTeam)
    : { battingTeam: homeTeam, bowlingTeam: awayTeam };

  const currentLegalBalls = latestInn ? oversFloatToLegalBalls(latestInn.o) : 0;
  const currentOver = latestInn ? formatOversFromNumber(latestInn.o) : '0.0';
  const totalRuns = latestInn ? Number(latestInn.r || 0) : 0;
  const totalWickets = latestInn ? Number(latestInn.w || 0) : 0;
  const firstInningsRuns = firstInn ? Number(firstInn.r || 0) : null;
  const firstInningsWickets = firstInn ? Number(firstInn.w || 0) : null;
  const firstInningsOvers = firstInn ? formatOversFromNumber(firstInn.o) : null;
  const targetRuns = currentInnings === 2 && firstInningsRuns !== null ? firstInningsRuns + 1 : null;

  return {
    id: toInternalMatchId(rawMatch.id),
    externalId: String(rawMatch.id),
    source: 'cricketdata',
    name: rawMatch.name || `${homeTeam} vs ${awayTeam}`,
    homeTeam,
    awayTeam,
    homeShort: (homeMeta.shortname || makeShortName(homeTeam)).slice(0, 10),
    awayShort: (awayMeta.shortname || makeShortName(awayTeam)).slice(0, 10),
    homeLogo: homeMeta.img || null,
    awayLogo: awayMeta.img || null,
    venue: rawMatch.venue || 'Venue TBA',
    format,
    oversPerInnings,
    status,
    externalStatus: rawMatch.status || '',
    matchStarted: Boolean(rawMatch.matchStarted),
    matchEnded: Boolean(rawMatch.matchEnded),
    bbbEnabled: Boolean(rawMatch.bbbEnabled),
    fantasyEnabled: Boolean(rawMatch.fantasyEnabled),
    hasSquad: Boolean(rawMatch.hasSquad),
    dateTimeGMT: rawMatch.dateTimeGMT || null,
    battingTeam: pair.battingTeam,
    bowlingTeam: pair.bowlingTeam,
    currentInnings,
    currentOver,
    totalRuns,
    totalWickets,
    legalBalls: currentLegalBalls,
    targetRuns,
    firstInningsRuns,
    firstInningsWickets,
    firstInningsOvers,
    resultText: rawMatch.matchEnded ? rawMatch.status || null : null,
    externalScoreJson: scores,
  };
}

/**
 * Normalize an official CricketData.org `match_scorecard` response into the
 * batting/bowling/extras format expected by Krikbuzz Live's ScoreboardPanel.
 */
export function normalizeExternalScorecard(rawData) {
  const rawCards = Array.isArray(rawData?.scorecard) ? rawData.scorecard : [];
  const rawScores = Array.isArray(rawData?.score) ? rawData.score : [];

  const innings = {};
  rawCards.forEach((card, index) => {
    const innNum = index + 1;
    const rawBatting = Array.isArray(card.batting)
      ? card.batting
      : Array.isArray(card.batsman)
      ? card.batsman
      : [];
    const rawBowling = Array.isArray(card.bowling) ? card.bowling : [];
    const rawExtras = card.extras || card['extras-data'] || {};
    const rawTotals = card.totals || {};
    const matchedScore =
      rawScores.find(
        (s) =>
          s?.inning &&
          card?.inning &&
          String(s.inning).toLowerCase() === String(card.inning).toLowerCase()
      ) ||
      rawScores[index] ||
      {};

    const batting = rawBatting.map((b) => {
      const name = typeof b.batsman === 'object' ? b.batsman?.name : b.batsman;
      const dismissal = b['dismissal-text'] || b.dismissal || '';
      const isNotOut = !dismissal || dismissal.toLowerCase().includes('not out');
      return {
        name: name || 'Unknown Batter',
        runs: Number(b.r ?? 0),
        balls: Number(b.b ?? 0),
        fours: Number(b['4s'] ?? 0),
        sixes: Number(b['6s'] ?? 0),
        strikeRate: Number(b.sr ?? 0),
        isOut: !isNotOut,
        dismissal: isNotOut ? null : dismissal,
      };
    });

    const bowling = rawBowling.map((bw) => {
      const name = typeof bw.bowler === 'object' ? bw.bowler?.name : bw.bowler;
      const legalBalls = oversFloatToLegalBalls(bw.o ?? 0);
      return {
        name: name || 'Unknown Bowler',
        legalBalls,
        overs: formatOversFromNumber(bw.o ?? 0),
        maidens: Number(bw.m ?? 0),
        runsConceded: Number(bw.r ?? 0),
        wickets: Number(bw.w ?? 0),
        wides: Number(bw.wd ?? 0),
        noBalls: Number(bw.nb ?? 0),
        economy: Number(bw.eco ?? 0),
      };
    });

    const hasExplicitExtras =
      rawExtras.total !== undefined ||
      rawExtras.t !== undefined ||
      rawExtras.w !== undefined ||
      rawExtras.nb !== undefined ||
      rawExtras.b !== undefined ||
      rawExtras.lb !== undefined;

    const bowlerWides = bowling.reduce((sum, bw) => sum + bw.wides, 0);
    const bowlerNoBalls = bowling.reduce((sum, bw) => sum + bw.noBalls, 0);
    const batterRunsSum = batting.reduce((sum, x) => sum + x.runs, 0);

    const authoritativeRuns = rawTotals.r ?? matchedScore.r;
    const authoritativeWickets = rawTotals.w ?? matchedScore.w;
    const authoritativeOvers = rawTotals.o ?? matchedScore.o;

    const extrasBreakdown = {
      wide: Number(hasExplicitExtras ? rawExtras.w ?? 0 : bowlerWides),
      no_ball: Number(hasExplicitExtras ? rawExtras.nb ?? 0 : bowlerNoBalls),
      bye: Number(rawExtras.b ?? 0),
      leg_bye: Number(rawExtras.lb ?? 0),
    };

    const inferredExtrasTotal =
      authoritativeRuns !== undefined
        ? Math.max(0, Number(authoritativeRuns) - batterRunsSum)
        : extrasBreakdown.wide +
          extrasBreakdown.no_ball +
          extrasBreakdown.bye +
          extrasBreakdown.leg_bye;

    const extraRuns = Number(
      hasExplicitExtras
        ? rawExtras.total ??
            rawExtras.t ??
            extrasBreakdown.wide +
              extrasBreakdown.no_ball +
              extrasBreakdown.bye +
              extrasBreakdown.leg_bye
        : inferredExtrasTotal
    );

    const totalRuns = Number(authoritativeRuns ?? batterRunsSum + extraRuns);
    const totalWickets = Number(
      authoritativeWickets ?? batting.filter((x) => x.isOut).length
    );
    const legalBalls = oversFloatToLegalBalls(authoritativeOvers ?? 0);

    innings[innNum] = {
      inningName: card.inning || matchedScore.inning || `Innings ${innNum}`,
      totalRuns,
      wickets: totalWickets,
      legalBalls,
      overs: formatOversFromNumber(authoritativeOvers ?? 0),
      runRate: legalBalls > 0 ? Number((totalRuns / (legalBalls / 6)).toFixed(2)) : 0,
      fours: batting.reduce((sum, x) => sum + x.fours, 0),
      sixes: batting.reduce((sum, x) => sum + x.sixes, 0),
      extraRuns,
      extrasBreakdown,
      batting,
      bowling,
      currentBatsman: batting.find((b) => !b.isOut)?.name || batting[batting.length - 1]?.name || null,
      currentBowler: bowling[bowling.length - 1]?.name || null,
      overSummaries: [],
      ballCount: 0,
    };
  });

  return {
    innings,
    inningsCount: rawCards.length,
    rawScorecard: rawCards,
  };
}

/**
 * Normalize CricketData.org `match_bbb` response items when available.
 * Never fabricates missing deliveries — skips records without recognizable over/ball fields.
 */
export function normalizeExternalBalls(rawResponse, normalizedMatch) {
  const payload = rawResponse?.data;
  let items = [];

  if (Array.isArray(payload)) {
    items = payload;
  } else if (Array.isArray(payload?.bbb)) {
    items = payload.bbb;
  } else if (Array.isArray(payload?.balls)) {
    items = payload.balls;
  } else {
    return [];
  }

  const normalized = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const rawOver = item.over;
    const rawBall = item.ball;
    if (rawOver === undefined || rawBall === undefined) continue;

    const innings = Number(item.inning ?? item.innings ?? normalizedMatch?.currentInnings ?? 1) === 2 ? 2 : 1;
    // Handle 0-based or 1-based overs safely (ensure DB CHECK over_number >= 1)
    const parsedOver = Math.floor(Number(rawOver));
    const overNumber = parsedOver <= 0 ? 1 : parsedOver;
    const ballNumber = Math.max(0, Math.floor(Number(rawBall)));

    const totalRuns = Math.max(0, Number(item.runs ?? item.totalRuns ?? 0));
    const extraRuns = Math.max(0, Number(item.extras ?? item.extraRuns ?? 0));
    const batterRuns = Math.max(0, Number(item.batterRuns ?? totalRuns - extraRuns));
    const isWicket = Boolean(item.isWicket ?? item.is_wicket ?? false);
    const extraTypeRaw = item.extraType || item.extra_type || null;
    const allowedExtras = new Set(['wide', 'no_ball', 'bye', 'leg_bye']);
    const extraType = allowedExtras.has(extraTypeRaw) ? extraTypeRaw : null;
    const isLegal = extraType === 'wide' || extraType === 'no_ball' ? false : true;

    const commentary = item.text || item.commentary || null;
    const batsman =
      typeof item.batsman === 'object' ? item.batsman?.name : item.batsman || 'Unknown Batter';
    const bowler =
      typeof item.bowler === 'object' ? item.bowler?.name : item.bowler || 'Unknown Bowler';

    // Stable deterministic key prevents duplicates across repeated polls
    const externalBallKey = item.id
      ? `id:${item.id}`
      : `i${innings}_o${overNumber}_b${ballNumber}_r${totalRuns}_w${isWicket ? 1 : 0}_${String(extraType || 'n')}`;

    normalized.push({
      matchId: normalizedMatch.id,
      matchCycle: 1,
      innings,
      overNumber,
      ballNumber,
      battingTeam: normalizedMatch.battingTeam,
      bowlingTeam: normalizedMatch.bowlingTeam,
      batsman: String(batsman).slice(0, 100),
      nonStriker: null,
      bowler: String(bowler).slice(0, 100),
      batterRuns,
      extraRuns,
      extraType,
      totalRuns,
      isWicket,
      wicketType: isWicket ? item.wicketType || 'wicket' : null,
      dismissedBatter: isWicket ? String(batsman).slice(0, 100) : null,
      isLegal,
      commentary: commentary ? String(commentary) : null,
      commentarySource: 'fallback',
      externalBallKey: externalBallKey.slice(0, 160),
    });
  }

  // Sort chronologically by innings, over, ball
  normalized.sort(
    (a, b) => a.innings - b.innings || a.overNumber - b.overNumber || a.ballNumber - b.ballNumber
  );
  return normalized;
}

/**
 * Dedicated CricketData.org (CricAPI v1) client with:
 * - Strict backend-only CRICKET_API_KEY handling (never leaked)
 * - In-memory TTL caching to respect free-tier 100 hits/day
 * - Quota tracking from official response `info.hitsToday` / `info.hitsLimit`
 * - Clear error codes when unconfigured, rate-limited, quota-exhausted, or delayed
 */
export class CricketApiService {
  constructor({
    apiKey = env.cricketApiKey,
    baseUrl = env.cricketApiBaseUrl,
    listCacheMs = env.cricketApiListCacheMs,
    detailCacheMs = env.cricketApiDetailCacheMs,
    quotaReserve = env.cricketApiQuotaReserve,
    timeoutMs = env.cricketApiTimeoutMs,
    fetchImpl = globalThis.fetch,
  } = {}) {
    this.apiKey = apiKey ? String(apiKey).trim() : '';
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.listCacheMs = listCacheMs;
    this.detailCacheMs = detailCacheMs;
    this.quotaReserve = quotaReserve;
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;

    this.cache = new Map();
    this.quota = {
      hitsToday: null,
      hitsLimit: null,
      credits: null,
      lastUpdatedAt: null,
      lastError: null,
      quotaDay: null,
    };
  }

  isConfigured() {
    return Boolean(this.apiKey && this.apiKey.length >= 8);
  }

  getQuotaStatus() {
    const remaining =
      this.quota.hitsLimit !== null && this.quota.hitsToday !== null
        ? Math.max(0, this.quota.hitsLimit - this.quota.hitsToday)
        : null;
    const exhausted =
      this.quota.hitsLimit !== null &&
      this.quota.hitsToday !== null &&
      this.quota.hitsToday >= this.quota.hitsLimit - this.quotaReserve;

    return {
      configured: this.isConfigured(),
      provider: 'CricketData.org (CricAPI v1)',
      hitsToday: this.quota.hitsToday,
      hitsLimit: this.quota.hitsLimit,
      remainingHits: remaining,
      quotaReserve: this.quotaReserve,
      quotaExhausted: exhausted,
      lastUpdatedAt: this.quota.lastUpdatedAt,
      lastError: this.quota.lastError,
      cacheEntries: this.cache.size,
      note: 'Free plan allows 100 hits/day and data may be delayed by a few minutes.',
    };
  }

  _getCached(cacheKey, allowStale = false) {
    const entry = this.cache.get(cacheKey);
    if (!entry) return null;
    const isFresh = Date.now() < entry.expiresAt;
    if (isFresh || allowStale) {
      return { value: entry.value, cached: true, stale: !isFresh, cachedAt: entry.cachedAt };
    }
    return null;
  }

  _setCached(cacheKey, value, ttlMs) {
    const now = Date.now();
    this.cache.set(cacheKey, {
      value,
      cachedAt: new Date(now).toISOString(),
      expiresAt: now + ttlMs,
    });
  }

  _checkQuotaGuard() {
    const today = new Date().toISOString().slice(0, 10);
    if (this.quota.quotaDay && this.quota.quotaDay !== today) {
      // Daily quota resets each day on CricketData.org
      this.quota.hitsToday = null;
      this.quota.lastError = null;
      this.quota.quotaDay = today;
    }

    if (
      this.quota.hitsLimit !== null &&
      this.quota.hitsToday !== null &&
      this.quota.hitsToday >= this.quota.hitsLimit - this.quotaReserve
    ) {
      throw new AppError(
        `CricketData.org daily quota nearly exhausted (${this.quota.hitsToday}/${this.quota.hitsLimit} hits used). Try again after daily reset.`,
        429,
        'CRICKET_API_QUOTA_EXHAUSTED'
      );
    }
  }

  _updateQuotaFromInfo(info) {
    if (!info || typeof info !== 'object') return;
    if (info.hitsToday !== undefined) this.quota.hitsToday = Number(info.hitsToday);
    if (info.hitsLimit !== undefined) this.quota.hitsLimit = Number(info.hitsLimit);
    if (info.credits !== undefined) this.quota.credits = Number(info.credits);
    this.quota.lastUpdatedAt = new Date().toISOString();
    this.quota.quotaDay = new Date().toISOString().slice(0, 10);
    this.quota.lastError = null;
  }

  async _request(endpoint, params = {}, ttlMs = this.detailCacheMs, { bypassCache = false } = {}) {
    if (!this.isConfigured()) {
      throw new AppError(
        'CRICKET_API_KEY is not configured on the backend. Add it to backend/.env to enable real-world matches.',
        503,
        'CRICKET_API_NOT_CONFIGURED'
      );
    }

    const queryPairs = new URLSearchParams(params);
    const cacheKey = `${endpoint}?${queryPairs.toString()}`;

    if (!bypassCache) {
      const hit = this._getCached(cacheKey, false);
      if (hit) return hit;
    }

    try {
      this._checkQuotaGuard();
    } catch (quotaErr) {
      const stale = this._getCached(cacheKey, true);
      if (stale) return { ...stale, warning: quotaErr.message };
      throw quotaErr;
    }

    const url = new URL(`${this.baseUrl}/${endpoint}`);
    url.searchParams.set('apikey', this.apiKey);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetchImpl(url.toString(), {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (res.status === 429) {
        this.quota.lastError = 'Rate limited by CricketData.org (HTTP 429).';
        const stale = this._getCached(cacheKey, true);
        if (stale) return { ...stale, warning: this.quota.lastError };
        throw new AppError(this.quota.lastError, 429, 'CRICKET_API_RATE_LIMITED');
      }

      if (!res.ok) {
        const errMsg = `CricketData.org returned HTTP ${res.status}.`;
        this.quota.lastError = errMsg;
        const stale = this._getCached(cacheKey, true);
        if (stale) return { ...stale, warning: errMsg };
        throw new AppError(errMsg, 502, 'CRICKET_API_UNAVAILABLE');
      }

      const json = await res.json();
      if (json?.info) {
        this._updateQuotaFromInfo(json.info);
      }

      if (json?.status !== 'success') {
        const reason = redactApiKey(json?.reason || json?.message || 'API returned non-success status');
        this.quota.lastError = reason;
        const lower = reason.toLowerCase();

        if (lower.includes('hits') || lower.includes('limit') || lower.includes('quota')) {
          const stale = this._getCached(cacheKey, true);
          if (stale) return { ...stale, warning: reason };
          throw new AppError(
            `CricketData.org quota exhausted: ${reason}`,
            429,
            'CRICKET_API_QUOTA_EXHAUSTED'
          );
        }
        if (lower.includes('invalid apikey') || lower.includes('blocked')) {
          throw new AppError(
            `CricketData.org authentication error: ${reason}`,
            401,
            'CRICKET_API_AUTH_ERROR'
          );
        }
        throw new AppError(
          `CricketData.org error: ${reason}`,
          502,
          'CRICKET_API_ERROR'
        );
      }

      this._setCached(cacheKey, json, ttlMs);
      return { value: json, cached: false, stale: false, cachedAt: new Date().toISOString() };
    } catch (err) {
      if (err instanceof AppError) throw err;

      const safeMsg =
        err.name === 'AbortError'
          ? 'CricketData.org request timed out (data may be delayed).'
          : `Unable to reach CricketData.org: ${redactApiKey(err.message)}`;
      this.quota.lastError = safeMsg;
      logger.warn(safeMsg);

      const stale = this._getCached(cacheKey, true);
      if (stale) return { ...stale, warning: safeMsg };
      throw new AppError(safeMsg, 503, 'CRICKET_API_UNAVAILABLE');
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Official endpoint: GET /v1/currentMatches?apikey=...&offset=<offset>
   */
  async getCurrentMatches({ offset = 0, bypassCache = false } = {}) {
    const result = await this._request(
      'currentMatches',
      { offset },
      this.listCacheMs,
      { bypassCache }
    );
    const list = Array.isArray(result.value?.data) ? result.value.data : [];
    return {
      matches: list.map(normalizeExternalMatch),
      cached: result.cached,
      stale: result.stale,
      cachedAt: result.cachedAt,
      warning: result.warning || null,
      quota: this.getQuotaStatus(),
    };
  }

  /**
   * Official endpoint: GET /v1/match_info?apikey=...&id=<matchId>
   */
  async getMatchInfo(externalId, { bypassCache = false } = {}) {
    const cleanId = toExternalMatchId(externalId);
    if (!cleanId) {
      throw new AppError('External match ID is required.', 400, 'INVALID_MATCH_ID');
    }
    const result = await this._request(
      'match_info',
      { id: cleanId },
      this.detailCacheMs,
      { bypassCache }
    );
    const match = normalizeExternalMatch(result.value?.data);
    return {
      match,
      cached: result.cached,
      stale: result.stale,
      cachedAt: result.cachedAt,
      warning: result.warning || null,
      quota: this.getQuotaStatus(),
    };
  }

  /**
   * Official endpoint: GET /v1/match_scorecard?apikey=...&id=<matchId>
   */
  async getMatchScorecard(externalId, { bypassCache = false } = {}) {
    const cleanId = toExternalMatchId(externalId);
    if (!cleanId) {
      throw new AppError('External match ID is required.', 400, 'INVALID_MATCH_ID');
    }
    const result = await this._request(
      'match_scorecard',
      { id: cleanId },
      this.detailCacheMs,
      { bypassCache }
    );
    const normalized = normalizeExternalScorecard(result.value?.data);
    return {
      scorecard: normalized,
      cached: result.cached,
      stale: result.stale,
      cachedAt: result.cachedAt,
      warning: result.warning || null,
      quota: this.getQuotaStatus(),
    };
  }

  /**
   * Official endpoint: GET /v1/match_bbb?apikey=...&id=<matchId>
   * Gracefully reports when ball-by-ball is not supported by the plan or match.
   */
  async getMatchBallByBall(externalId, normalizedMatch = null, { bypassCache = false } = {}) {
    const cleanId = toExternalMatchId(externalId);
    if (!cleanId) {
      throw new AppError('External match ID is required.', 400, 'INVALID_MATCH_ID');
    }

    try {
      const result = await this._request(
        'match_bbb',
        { id: cleanId },
        this.detailCacheMs,
        { bypassCache }
      );
      const matchCtx = normalizedMatch || {
        id: toInternalMatchId(cleanId),
        battingTeam: 'Batting Team',
        bowlingTeam: 'Bowling Team',
        currentInnings: 1,
      };
      const balls = normalizeExternalBalls(result.value, matchCtx);

      if (balls.length === 0) {
        return {
          available: false,
          balls: [],
          reason:
            'Ball-by-ball deliveries are not currently returned for this match or API plan.',
          cached: result.cached,
          stale: result.stale,
          warning: result.warning || null,
          quota: this.getQuotaStatus(),
        };
      }

      return {
        available: true,
        balls,
        cached: result.cached,
        stale: result.stale,
        cachedAt: result.cachedAt,
        warning: result.warning || null,
        quota: this.getQuotaStatus(),
      };
    } catch (err) {
      // Do not fail hard if only the BBB tier endpoint is unavailable on user's plan
      if (
        err.code === 'CRICKET_API_ERROR' ||
        err.code === 'CRICKET_API_UNAVAILABLE' ||
        err.code === 'CRICKET_API_INVALID_RESPONSE'
      ) {
        return {
          available: false,
          balls: [],
          reason: err.message,
          cached: false,
          stale: false,
          warning: err.message,
          quota: this.getQuotaStatus(),
        };
      }
      throw err;
    }
  }
}

export const cricketApiService = new CricketApiService();

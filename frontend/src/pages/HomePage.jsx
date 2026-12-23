import React, { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Radio,
  ArrowRight,
  Zap,
  Target,
  MessageSquare,
  Sparkles,
  MapPin,
  RefreshCw,
  Globe,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import { matchService, realMatchService } from '../services/api.js';
import { getBallBadge, getStatusLabel, extractErrorMessage } from '../utils/formatters.js';
import { LoadingSpinner, ErrorState } from '../components/common/States.jsx';

export function HomePage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('demo'); // 'demo' | 'real'

  // Demo / stored matches state
  const [storedMatches, setStoredMatches] = useState([]);
  const [loadingDemo, setLoadingDemo] = useState(true);
  const [demoError, setDemoError] = useState('');

  // Real-world CricketData.org state
  const [realMatches, setRealMatches] = useState([]);
  const [realStatus, setRealStatus] = useState(null);
  const [realLoaded, setRealLoaded] = useState(false);
  const [loadingReal, setLoadingReal] = useState(false);
  const [realError, setRealError] = useState('');
  const [realWarning, setRealWarning] = useState('');
  const [openingId, setOpeningId] = useState('');

  const loadStoredMatches = useCallback(async () => {
    setDemoError('');
    try {
      const data = await matchService.listMatches();
      setStoredMatches(data.matches || []);
    } catch (err) {
      setDemoError(extractErrorMessage(err, 'Unable to reach Krikbuzz Live backend.'));
    } finally {
      setLoadingDemo(false);
    }
  }, []);

  const loadRealMatches = useCallback(async () => {
    setLoadingReal(true);
    setRealError('');
    setRealWarning('');
    try {
      const statusData = await realMatchService.getStatus();
      setRealStatus(statusData);
      if (!statusData?.quota?.configured) {
        setRealMatches([]);
        setRealError(
          'CRICKET_API_KEY is not configured in backend/.env yet. Add your CricketData.org key to load real-world matches.'
        );
        setRealLoaded(true);
        return;
      }

      const data = await realMatchService.listCurrentMatches(0);
      setRealMatches(data.matches || []);
      if (data.quota) {
        setRealStatus((prev) => ({ ...(prev || {}), quota: data.quota }));
      }
      if (data.warning) {
        setRealWarning(data.warning);
      }
      setRealLoaded(true);
    } catch (err) {
      setRealError(extractErrorMessage(err, 'Unable to load real-world matches from CricketData.org.'));
      setRealLoaded(true);
    } finally {
      setLoadingReal(false);
    }
  }, []);

  useEffect(() => {
    loadStoredMatches();
    const timer = setInterval(loadStoredMatches, 5000);
    return () => clearInterval(timer);
  }, [loadStoredMatches]);

  useEffect(() => {
    if (tab === 'real' && !realLoaded && !loadingReal) {
      loadRealMatches();
    }
  }, [tab, realLoaded, loadingReal, loadRealMatches]);

  const handleOpenRealMatch = async (match) => {
    setOpeningId(match.externalId);
    try {
      const res = await realMatchService.getMatchInfo(match.externalId);
      const targetId = res.matchId || match.id;
      if (res.warning) {
        toast(res.warning, { icon: '⚠️' });
      }
      navigate(`/matches/${targetId}`);
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to sync real match details.'));
    } finally {
      setOpeningId('');
    }
  };

  const demoMatches = storedMatches.filter((m) => m.source !== 'cricketdata');
  const trackedRealMatches = storedMatches.filter((m) => m.source === 'cricketdata');

  const features = [
    {
      icon: Zap,
      title: 'Race-Free WS Replay',
      desc: 'Native WebSocket streaming with buffering-subscriber replay via ?matchId=demo&since=<seq>.',
    },
    {
      icon: Target,
      title: 'Over Predictions',
      desc: 'Predict 0-5, 6-10, or 11+ runs per over with automatic transactional locking and scoring.',
    },
    {
      icon: MessageSquare,
      title: 'AI-Moderated Chat',
      desc: 'Rate-limited fan rooms guarded by rule prefilters and Google Gemini contextual moderation.',
    },
    {
      icon: Sparkles,
      title: 'Grounded Match AI',
      desc: 'Async ball-by-ball commentary and Ask the Match Q&A verified strictly against PostgreSQL.',
    },
  ];

  const quota = realStatus?.quota;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      {/* Hero Banner */}
      <section className="card p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 border-navy-700/90">
        <div className="max-w-2xl space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-pitch-500/15 border border-pitch-500/35 text-pitch-400 text-xs font-semibold">
            <Radio className="w-3.5 h-3.5 animate-pulse-slow" />
            Demo Simulator + Real CricketData.org Matches
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight leading-tight">
            Every delivery, live in real time on{' '}
            <span className="text-pitch-400">Krikbuzz Live</span>
          </h1>
          <p className="text-sm sm:text-base text-slate-400 leading-relaxed">
            Switch seamlessly between the always-live simulated demo match and real-world fixtures
            powered securely by CricketData.org — with WebSocket replay, predictions, chat, and grounded AI.
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <Link to="/matches/demo" className="btn-primary px-5 py-2.5">
              Open Demo Match Centre
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => setTab('real')}
              className="btn-secondary px-5 py-2.5"
            >
              <Globe className="w-4 h-4 text-sky-400" />
              Browse Real Matches
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:w-72 shrink-0">
          <div className="rounded-xl bg-navy-900 border border-navy-700 p-4">
            <div className="text-xs text-slate-400 uppercase font-semibold">Demo Tick</div>
            <div className="mt-1 text-2xl font-mono font-bold text-white">3s</div>
            <div className="text-[11px] text-slate-500">Always live</div>
          </div>
          <div className="rounded-xl bg-navy-900 border border-navy-700 p-4">
            <div className="text-xs text-slate-400 uppercase font-semibold">Protocol</div>
            <div className="mt-1 text-2xl font-mono font-bold text-pitch-400">WS</div>
            <div className="text-[11px] text-slate-500">Native + Replay</div>
          </div>
          <div className="rounded-xl bg-navy-900 border border-navy-700 p-4">
            <div className="text-xs text-slate-400 uppercase font-semibold">Real API</div>
            <div className="mt-1 text-lg font-mono font-bold text-sky-400">CricAPI</div>
            <div className="text-[11px] text-slate-500">Cached &amp; safe</div>
          </div>
          <div className="rounded-xl bg-navy-900 border border-navy-700 p-4">
            <div className="text-xs text-slate-400 uppercase font-semibold">AI Source</div>
            <div className="mt-1 text-2xl font-mono font-bold text-amber-300">SQL</div>
            <div className="text-[11px] text-slate-500">100% grounded</div>
          </div>
        </div>
      </section>

      {/* Match Selector Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-navy-900 border border-navy-700 p-1">
            <button
              type="button"
              onClick={() => setTab('demo')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                tab === 'demo' ? 'bg-pitch-500 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Radio className="w-4 h-4" />
              Demo Matches ({demoMatches.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('real')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${
                tab === 'real' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Globe className="w-4 h-4" />
              Real Matches (CricketData)
            </button>
          </div>

          <div className="flex items-center gap-3">
            {tab === 'real' && quota && (
              <span className="text-xs font-mono px-2.5 py-1 rounded-md bg-navy-900 border border-navy-700 text-slate-300">
                {quota.configured
                  ? quota.hitsLimit !== null
                    ? `Quota: ${quota.hitsToday ?? 0}/${quota.hitsLimit} hits`
                    : 'API Ready'
                  : 'Key Not Set'}
              </span>
            )}
            <button
              type="button"
              onClick={() => (tab === 'demo' ? loadStoredMatches() : loadRealMatches())}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingReal && tab === 'real' ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          </div>
        </div>

        {/* DEMO TAB */}
        {tab === 'demo' && (
          <>
            {loadingDemo ? (
              <LoadingSpinner label="Connecting to live demo matches..." />
            ) : demoError ? (
              <ErrorState message={demoError} onRetry={loadStoredMatches} />
            ) : demoMatches.length === 0 ? (
              <div className="card p-8 text-center text-sm text-slate-400">
                No demo match seeded yet. Run database migrations and seed script on the backend.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {demoMatches.map((match) => {
                  const statusMeta = getStatusLabel(match.status);
                  return (
                    <Link
                      key={match.id}
                      to={`/matches/${match.id}`}
                      className="card p-5 hover:border-pitch-500/60 transition-all group block"
                    >
                      <div className="flex items-center justify-between gap-2 mb-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-bold tracking-wider ${statusMeta.className}`}
                          >
                            {statusMeta.text}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-navy-800 border border-navy-600 text-[10px] font-bold text-slate-300 uppercase">
                            Demo Sim
                          </span>
                          <span className="text-xs text-slate-400 font-medium">
                            {match.format} • ID: <code className="text-slate-300">{match.id}</code>
                          </span>
                        </div>
                        <span className="text-xs text-pitch-400 font-semibold group-hover:translate-x-0.5 transition-transform inline-flex items-center gap-1">
                          Watch <ArrowRight className="w-3.5 h-3.5" />
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <div className="space-y-1.5">
                          <div className="text-lg font-bold text-white">{match.battingTeam}</div>
                          <div className="text-sm text-slate-400">vs {match.bowlingTeam}</div>
                          <div className="inline-flex items-center gap-1 text-xs text-slate-500 pt-1">
                            <MapPin className="w-3.5 h-3.5" />
                            {match.venue}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-3xl font-mono font-bold text-white tabular-nums">
                            {match.totalRuns}/{match.totalWickets}
                          </div>
                          <div className="text-sm font-mono text-pitch-400 font-semibold">
                            {match.currentOver} overs
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Innings {match.currentInnings}
                          </div>
                        </div>
                      </div>

                      {match.recentBalls && match.recentBalls.length > 0 && (
                        <div className="mt-4 pt-3 border-t border-navy-700/70 flex items-center gap-1.5 overflow-x-auto">
                          <span className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold mr-1 shrink-0">
                            Recent:
                          </span>
                          {match.recentBalls.map((ball) => {
                            const badge = getBallBadge(ball);
                            return (
                              <span
                                key={ball.seq}
                                className={`shrink-0 min-w-[28px] h-7 px-1.5 rounded border text-[11px] font-mono font-bold flex items-center justify-center ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}

            {trackedRealMatches.length > 0 && (
              <div className="pt-2 space-y-3">
                <h3 className="text-sm font-bold text-slate-300">Recently Synced Real Matches</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {trackedRealMatches.map((m) => (
                    <Link
                      key={m.id}
                      to={`/matches/${m.id}`}
                      className="card p-4 hover:border-sky-500/50 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">
                          {m.homeShort} vs {m.awayShort}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {m.externalStatus || m.venue}
                        </div>
                      </div>
                      <span className="font-mono text-sm font-bold text-sky-400 shrink-0">
                        {m.totalRuns}/{m.totalWickets}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {/* REAL MATCHES TAB */}
        {tab === 'real' && (
          <div className="space-y-4">
            {realWarning && (
              <div className="rounded-xl bg-amber-950/35 border border-amber-500/40 px-4 py-3 text-xs text-amber-200 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                <span>{realWarning} (showing cached data)</span>
              </div>
            )}

            {loadingReal ? (
              <LoadingSpinner label="Fetching real-world fixtures from CricketData.org..." />
            ) : realError ? (
              <div className="card p-6 border-amber-500/35 bg-amber-950/15 space-y-3">
                <div className="flex items-start gap-2.5 text-sm text-amber-200">
                  <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold text-white">CricketData.org Integration Notice</div>
                    <p className="text-xs text-amber-200/90 leading-relaxed">{realError}</p>
                    <p className="text-[11px] text-slate-400">
                      Set <code className="text-slate-200">CRICKET_API_KEY</code> in{' '}
                      <code className="text-slate-200">backend/.env</code> and restart the backend. The
                      demo simulator continues running unaffected.
                    </p>
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={loadRealMatches} className="btn-secondary text-xs">
                    Retry
                  </button>
                  <button type="button" onClick={() => setTab('demo')} className="btn-primary text-xs">
                    Back to Demo Match
                  </button>
                </div>
              </div>
            ) : realMatches.length === 0 ? (
              <div className="card p-8 text-center text-sm text-slate-400">
                No current live or recent real-world matches returned by CricketData.org right now.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {realMatches.map((match) => {
                  const statusMeta = getStatusLabel(match.status);
                  const isOpening = openingId === match.externalId;
                  return (
                    <button
                      key={match.externalId}
                      type="button"
                      disabled={isOpening}
                      onClick={() => handleOpenRealMatch(match)}
                      className="card p-5 text-left hover:border-sky-500/60 transition-all group w-full disabled:opacity-70"
                    >
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-bold tracking-wider ${statusMeta.className}`}
                          >
                            {statusMeta.text}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-500/30 text-[10px] font-bold text-sky-300 uppercase">
                            {match.format}
                          </span>
                          {match.bbbEnabled && (
                            <span className="px-2 py-0.5 rounded-md bg-pitch-500/15 border border-pitch-500/30 text-[10px] font-bold text-pitch-300 uppercase">
                              BBB
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-sky-400 font-semibold inline-flex items-center gap-1">
                          {isOpening ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Syncing...
                            </>
                          ) : (
                            <>
                              Open{' '}
                              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                            </>
                          )}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <div className="text-base font-bold text-white truncate">{match.name}</div>
                          <div className="text-xs text-slate-400 truncate">
                            {match.externalStatus || 'Status pending'}
                          </div>
                          <div className="inline-flex items-center gap-1 text-xs text-slate-500 pt-0.5 truncate max-w-full">
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{match.venue}</span>
                          </div>
                        </div>
                        {match.matchStarted && (
                          <div className="text-right shrink-0">
                            <div className="text-2xl font-mono font-bold text-white tabular-nums">
                              {match.totalRuns}/{match.totalWickets}
                            </div>
                            <div className="text-xs font-mono text-sky-400 font-semibold">
                              {match.currentOver} ov
                            </div>
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <p className="text-[11px] text-slate-500">
              Note: Free CricketData.org plans allow 100 API hits/day and data may lag by a few minutes.
              Responses are cached server-side and polled only when explicitly tracked by an admin.
            </p>
          </div>
        )}
      </section>

      {/* Capabilities Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {features.map(({ icon: Icon, title, desc }) => (
          <div key={title} className="card p-5 space-y-2">
            <div className="w-9 h-9 rounded-lg bg-navy-800 border border-navy-700 flex items-center justify-center">
              <Icon className="w-4 h-4 text-pitch-400" />
            </div>
            <h3 className="text-sm font-bold text-white">{title}</h3>
            <p className="text-xs text-slate-400 leading-relaxed">{desc}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

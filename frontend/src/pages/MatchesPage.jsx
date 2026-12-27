import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { RefreshCw, Search, Radio } from 'lucide-react';
import { matchService, realMatchService } from '../services/api.js';
import { LoadingSpinner, EmptyState } from '../components/common/States.jsx';

function statusForMatch(match) {
  if (match.matchEnded || match.status === 'completed') return 'completed';
  if (match.matchStarted === false || match.status === 'scheduled' || match.status === 'upcoming') return 'upcoming';
  return 'live';
}

export function MatchesPage() {
  const navigate = useNavigate();
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [format, setFormat] = useState('all');
  const [openingId, setOpeningId] = useState('');

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const statusData = await realMatchService.getStatus();
      const [storedData, realData] = await Promise.all([
        matchService.listMatches(),
        statusData?.quota?.configured ? realMatchService.listCurrentMatches(0) : Promise.resolve({ matches: [] }),
      ]);

      const demoMatches = (storedData.matches || []).filter((match) => match.source !== 'cricketdata');
      const realMatches = realData.matches || [];
      setMatches([...demoMatches, ...realMatches]);
      if (!statusData?.quota?.configured) {
        setError('CRICKET_API_KEY is not configured. Demo matches remain available.');
      }
    } catch (err) {
      setError(err?.response?.data?.error || 'Unable to load matches.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMatches();
  }, [loadMatches]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return matches.filter((match) => {
      const matchStatus = statusForMatch(match);
      const searchable = `${match.name || ''} ${match.homeTeam || ''} ${match.awayTeam || ''}`.toLowerCase();
      return (
        (!term || searchable.includes(term)) &&
        (status === 'all' || matchStatus === status) &&
        (format === 'all' || String(match.format || '').toLowerCase() === format)
      );
    });
  }, [matches, search, status, format]);

  const openMatch = async (match) => {
    if (match.source === 'cricketdata' && match.externalId) {
      setOpeningId(match.externalId);
      try {
        const synced = await realMatchService.getMatchInfo(match.externalId);
        navigate(`/matches/${synced.matchId || match.id}`);
        return;
      } catch (err) {
        toast.error(err?.response?.data?.error || 'Failed to open match details.');
      } finally {
        setOpeningId('');
      }
      return;
    }
    navigate(`/matches/${match.id}`);
  };

  const groups = [
    ['live', 'Live Matches'],
    ['upcoming', 'Upcoming Matches'],
    ['completed', 'Completed Matches'],
  ];

  if (loading) return <LoadingSpinner label="Loading matches..." />;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white">All Matches</h1>
          <p className="text-sm text-slate-400 mt-0.5">Live, upcoming, and completed cricket matches.</p>
        </div>
        <button type="button" onClick={loadMatches} className="btn-secondary">
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          {error}
        </div>
      )}

      <div className="card p-3 flex flex-wrap gap-2">
        <label className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="input-field w-full pl-9"
            placeholder="Search team or tournament"
          />
        </label>
        <select value={status} onChange={(event) => setStatus(event.target.value)} className="input-field">
          <option value="all">All statuses</option>
          <option value="live">Live</option>
          <option value="upcoming">Upcoming</option>
          <option value="completed">Completed</option>
        </select>
        <select value={format} onChange={(event) => setFormat(event.target.value)} className="input-field">
          <option value="all">All formats</option>
          <option value="t20">T20</option>
          <option value="odi">ODI</option>
          <option value="test">Test</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No matches found" description="Try another search or refresh the match list." icon={Radio} />
      ) : (
        groups.map(([group, title]) => {
          const groupMatches = filtered.filter((match) => statusForMatch(match) === group);
          if (!groupMatches.length) return null;
          return (
            <section key={group} className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-slate-300">{title}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {groupMatches.map((match) => (
                  <button
                    key={match.id || match.externalId}
                    type="button"
                    onClick={() => openMatch(match)}
                    disabled={Boolean(openingId)}
                    className="card p-4 text-left hover:border-pitch-500/40 transition-colors disabled:opacity-70"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-bold uppercase text-pitch-400">{match.format || 'Match'}</span>
                      <span className="text-xs text-slate-400">{match.externalStatus || match.status}</span>
                    </div>
                    <div className="mt-3 text-lg font-bold text-white">
                      {match.homeTeam || match.home_team} <span className="text-slate-500">vs</span>{' '}
                      {match.awayTeam || match.away_team}
                    </div>
                    {match.venue && <div className="mt-1 text-xs text-slate-400">{match.venue}</div>}
                    {group === 'live' && (
                      <div className="mt-3 text-sm font-mono text-slate-200">
                        {match.battingTeam || match.batting_team}: {match.totalRuns ?? 0}/{match.totalWickets ?? 0}
                        {' '}({match.currentOver || '0.0'})
                      </div>
                    )}
                    {match.resultText && <div className="mt-2 text-xs text-pitch-300">{match.resultText}</div>}
                  </button>
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}

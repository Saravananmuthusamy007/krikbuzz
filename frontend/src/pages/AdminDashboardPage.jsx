import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  Shield,
  Users,
  Wifi,
  ShieldAlert,
  Play,
  Square,
  RotateCcw,
  StepForward,
  RefreshCw,
} from 'lucide-react';
import { adminService, matchService } from '../services/api.js';
import { extractErrorMessage, formatTime } from '../utils/formatters.js';
import { LoadingSpinner, ErrorState } from '../components/common/States.jsx';

export function AdminDashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [acting, setActing] = useState(false);

  const loadOverview = useCallback(async () => {
    setError('');
    try {
      const overview = await adminService.getOverview();
      setData(overview);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load admin overview.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
    const timer = setInterval(loadOverview, 5000);
    return () => clearInterval(timer);
  }, [loadOverview]);

  const runSimAction = async (matchId, action) => {
    setActing(true);
    try {
      await matchService.simulate(matchId, { action });
      toast.success(`Simulator "${action}" executed for ${matchId}`);
      await loadOverview();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Simulator command failed.'));
    } finally {
      setActing(false);
    }
  };

  if (loading && !data) return <LoadingSpinner label="Loading admin dashboard..." />;
  if (error && !data) return <ErrorState message={error} onRetry={loadOverview} />;

  const stats = data?.stats || {};
  const simulators = data?.simulators || [];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            <Shield className="w-6 h-6 text-amber-400" />
            Admin Dashboard
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Protected match operations, simulator controls, user monitoring &amp; moderation audit.
          </p>
        </div>
        <button type="button" onClick={loadOverview} className="btn-secondary">
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-4">
          <div className="text-xs text-slate-400 font-semibold flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-pitch-400" /> Total Users
          </div>
          <div className="mt-1.5 text-2xl font-mono font-bold text-white">{stats.totalUsers ?? 0}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-400 font-semibold flex items-center gap-1.5">
            <Wifi className="w-3.5 h-3.5 text-sky-400" /> Live WS Clients
          </div>
          <div className="mt-1.5 text-2xl font-mono font-bold text-white">
            {stats.connectedClients ?? 0}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-400 font-semibold flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" /> Blocked Chat Events
          </div>
          <div className="mt-1.5 text-2xl font-mono font-bold text-white">
            {stats.blockedEventsCount ?? 0}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-400 font-semibold">Services</div>
          <div className="mt-1.5 flex items-center gap-2 text-xs font-semibold">
            <span
              className={`px-2 py-0.5 rounded ${
                stats.geminiConfigured
                  ? 'bg-pitch-500/20 text-pitch-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              Gemini: {stats.geminiConfigured ? 'ON' : 'Fallback'}
            </span>
            <span
              className={`px-2 py-0.5 rounded ${
                stats.redisEnabled ? 'bg-sky-500/20 text-sky-300' : 'bg-navy-700 text-slate-300'
              }`}
            >
              Redis: {stats.redisEnabled ? 'ON' : 'Single'}
            </span>
          </div>
        </div>
      </div>

      {/* Simulator Controls */}
      <div className="card p-5 space-y-4">
        <h2 className="text-sm font-bold text-white">Simulator Control</h2>
        {simulators.length === 0 ? (
          <p className="text-xs text-slate-400">No simulators registered.</p>
        ) : (
          simulators.map((sim) => (
            <div
              key={sim.matchId}
              className="rounded-xl bg-navy-900 border border-navy-700 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-white">{sim.matchId}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                      sim.running
                        ? 'bg-pitch-500/20 text-pitch-400'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {sim.running ? 'Running' : 'Stopped'}
                  </span>
                </div>
                <div className="text-xs text-slate-400 font-mono">
                  Interval: {sim.intervalMs}ms • Ticks: {sim.ticksGenerated} • Last ball:{' '}
                  {sim.lastBallAt ? formatTime(sim.lastBallAt) : 'None yet'}
                </div>
                {sim.lastError && (
                  <div className="text-xs text-rose-400">Last error: {sim.lastError}</div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={acting || sim.running}
                  onClick={() => runSimAction(sim.matchId, 'start')}
                  className="btn-primary py-1.5 px-3 text-xs"
                >
                  <Play className="w-3.5 h-3.5" /> Start
                </button>
                <button
                  type="button"
                  disabled={acting || !sim.running}
                  onClick={() => runSimAction(sim.matchId, 'stop')}
                  className="btn-secondary py-1.5 px-3 text-xs text-rose-300"
                >
                  <Square className="w-3.5 h-3.5" /> Stop
                </button>
                <button
                  type="button"
                  disabled={acting}
                  onClick={() => runSimAction(sim.matchId, 'restart')}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restart
                </button>
                <button
                  type="button"
                  disabled={acting}
                  onClick={() => runSimAction(sim.matchId, 'tick')}
                  className="btn-secondary py-1.5 px-3 text-xs text-sky-300"
                >
                  <StepForward className="w-3.5 h-3.5" /> Bowl 1 Ball
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Users & Moderation Tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-navy-700/80">
            <h2 className="text-sm font-bold text-white">Registered Users</h2>
          </div>
          <div className="overflow-x-auto max-h-80">
            <table className="w-full text-xs">
              <thead className="bg-navy-900/60 text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="text-left px-4 py-2.5">Name</th>
                  <th className="text-left px-3 py-2.5">Email</th>
                  <th className="text-right px-4 py-2.5">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-800">
                {(data?.users || []).map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-semibold text-white">{u.name}</td>
                    <td className="px-3 py-2.5 text-slate-400">{u.email}</td>
                    <td className="px-4 py-2.5 text-right">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          u.role === 'admin'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-navy-700 text-slate-300'
                        }`}
                      >
                        {u.role}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-navy-700/80">
            <h2 className="text-sm font-bold text-white">Blocked Chat Audit Log</h2>
          </div>
          <div className="overflow-x-auto max-h-80">
            {(data?.moderationEvents || []).length === 0 ? (
              <p className="p-6 text-xs text-slate-500 text-center">No blocked messages recorded yet.</p>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-navy-900/60 text-slate-400 uppercase tracking-wider">
                  <tr>
                    <th className="text-left px-4 py-2.5">User</th>
                    <th className="text-left px-3 py-2.5">Reason</th>
                    <th className="text-right px-4 py-2.5">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-800">
                  {data.moderationEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-4 py-2.5 font-semibold text-slate-200">
                        {ev.user_name || 'Unknown'}
                      </td>
                      <td className="px-3 py-2.5 text-rose-300">{ev.reason}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-slate-400">{ev.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

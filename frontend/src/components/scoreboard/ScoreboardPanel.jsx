import React, { useState } from 'react';
import { MapPin, Activity, Users } from 'lucide-react';
import { getBallBadge, getStatusLabel } from '../../utils/formatters.js';
import { ConnectionBadge } from '../common/ConnectionBadge.jsx';

export function ScoreboardPanel({ scorecard, balls = [], wsStatus, onReconnect }) {
  const [selectedInnings, setSelectedInnings] = useState(null);

  if (!scorecard?.match) return null;
  const { match, current, innings } = scorecard;
  const statusMeta = getStatusLabel(match.status);
  const activeInningsNum = selectedInnings || match.currentInnings || 1;
  const displayedInnings = innings?.[activeInningsNum] || current;

  const recent = balls.slice(-12);

  return (
    <div className="space-y-4">
      {/* Main Broadcast Scoreboard Header */}
      <div className="card overflow-hidden">
        <div className="px-4 sm:px-6 py-3 bg-navy-900/70 border-b border-navy-700/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold tracking-wider ${statusMeta.className}`}>
              {statusMeta.text}
            </span>
            <span className="text-xs font-semibold text-slate-300 uppercase tracking-wide">
              {match.format} • Innings {match.currentInnings}
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 text-xs text-slate-400">
              <MapPin className="w-3.5 h-3.5" />
              {match.venue}
            </span>
          </div>
          <ConnectionBadge wsStatus={wsStatus} onReconnect={onReconnect} />
        </div>

        <div className="p-4 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <div className="text-xs font-medium text-slate-400 mb-1">
                {match.homeTeam} vs {match.awayTeam}
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                {match.battingTeam}
              </h1>
              <div className="mt-2 flex items-baseline gap-3 flex-wrap">
                <span className="text-4xl sm:text-5xl font-mono font-bold text-white tabular-nums">
                  {match.totalRuns}/{match.totalWickets}
                </span>
                <span className="text-lg font-mono text-pitch-400 font-semibold">
                  ({match.currentOver} ov)
                </span>
                <span className="text-sm text-slate-400 font-mono">
                  CRR <span className="text-slate-100 font-semibold">{Number(match.runRate || 0).toFixed(2)}</span>
                </span>
              </div>
              {match.targetRuns && match.currentInnings === 2 && !match.resultText && (
                <p className="mt-2 text-sm text-amber-300 font-medium">
                  Target {match.targetRuns} • Need {match.runsNeeded} runs in {match.remainingBalls} balls
                  {match.requiredRunRate !== null ? ` (RRR ${match.requiredRunRate.toFixed(2)})` : ''}
                </p>
              )}
              {match.firstInningsRuns !== null && match.currentInnings === 2 && (
                <p className="mt-1 text-xs text-slate-400">
                  1st Innings: {match.homeTeam} {match.firstInningsRuns}/{match.firstInningsWickets} ({match.firstInningsOvers} ov)
                </p>
              )}
              {match.resultText && (
                <p className="mt-2 inline-block px-3 py-1 rounded-md bg-pitch-500/15 border border-pitch-500/30 text-pitch-300 text-sm font-semibold">
                  {match.resultText}
                </p>
              )}
            </div>

            {/* Active Striker & Bowler */}
            <div className="grid grid-cols-2 gap-3 sm:min-w-[300px]">
              <div className="rounded-lg bg-navy-900 border border-navy-700/80 p-3">
                <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1">
                  <Activity className="w-3 h-3 text-pitch-400" />
                  On Strike
                </div>
                <div className="mt-1 text-sm font-semibold text-white truncate">
                  {current?.currentBatsman || 'Waiting...'}
                </div>
                {current?.currentBatsman && (
                  <div className="text-xs font-mono text-slate-400 mt-0.5">
                    {(() => {
                      const bat = current.batting?.find((b) => b.name === current.currentBatsman);
                      return bat ? `${bat.runs} (${bat.balls}) • SR ${bat.strikeRate}` : '-';
                    })()}
                  </div>
                )}
              </div>
              <div className="rounded-lg bg-navy-900 border border-navy-700/80 p-3">
                <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold flex items-center gap-1">
                  <Users className="w-3 h-3 text-sky-400" />
                  Bowler
                </div>
                <div className="mt-1 text-sm font-semibold text-white truncate">
                  {current?.currentBowler || 'Waiting...'}
                </div>
                {current?.currentBowler && (
                  <div className="text-xs font-mono text-slate-400 mt-0.5">
                    {(() => {
                      const bw = current.bowling?.find((b) => b.name === current.currentBowler);
                      return bw ? `${bw.wickets}-${bw.runsConceded} (${bw.overs})` : '-';
                    })()}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Recent deliveries strip */}
          <div className="mt-5 pt-4 border-t border-navy-700/70">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Recent Deliveries
              </span>
              <span className="text-xs font-mono text-slate-500">
                4s: {current?.fours ?? 0} • 6s: {current?.sixes ?? 0} • Extras: {current?.extraRuns ?? 0}
              </span>
            </div>
            {recent.length === 0 ? (
              <p className="text-xs text-slate-500">
                {match.source === 'cricketdata'
                  ? match.externalStatus || 'No ball-by-ball deliveries available from provider for this match yet.'
                  : 'Waiting for the first delivery...'}
              </p>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {recent.map((ball) => {
                  const badge = getBallBadge(ball);
                  return (
                    <div
                      key={ball.seq}
                      title={`Seq #${ball.seq}: ${ball.batsman} vs ${ball.bowler} (${ball.totalRuns} runs)`}
                      className={`shrink-0 min-w-[36px] h-9 px-2 rounded-lg border flex items-center justify-center font-mono text-xs font-bold animate-ball-in ${badge.className}`}
                    >
                      {badge.label}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Detailed Batting & Bowling Scorecard */}
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-navy-700/80 flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-sm font-bold text-white">Detailed Scorecard</h2>
          <div className="flex gap-1.5">
            {[1, 2].map((inn) => {
              const disabled = inn === 2 && (innings?.[2]?.ballCount || 0) === 0;
              const isSelected = activeInningsNum === inn;
              return (
                <button
                  key={inn}
                  type="button"
                  disabled={disabled}
                  onClick={() => setSelectedInnings(inn)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'bg-pitch-500 text-white'
                      : 'bg-navy-800 text-slate-300 hover:bg-navy-700 disabled:opacity-40'
                  }`}
                >
                  Innings {inn}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-navy-700/80">
          {/* Batting Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-navy-900/60 text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="text-left px-4 py-2.5">Batter</th>
                  <th className="text-right px-2 py-2.5">R</th>
                  <th className="text-right px-2 py-2.5">B</th>
                  <th className="text-right px-2 py-2.5">4s</th>
                  <th className="text-right px-2 py-2.5">6s</th>
                  <th className="text-right px-4 py-2.5">SR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-800">
                {(displayedInnings?.batting || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      No batting data recorded yet.
                    </td>
                  </tr>
                ) : (
                  displayedInnings.batting.map((bat) => (
                    <tr key={bat.name} className="hover:bg-navy-800/40">
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-100">
                          {bat.name}
                          {!bat.isOut && <span className="text-pitch-400 ml-1">*</span>}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {bat.isOut ? bat.dismissal : 'not out'}
                        </div>
                      </td>
                      <td className="text-right px-2 py-2.5 font-mono font-bold text-white">{bat.runs}</td>
                      <td className="text-right px-2 py-2.5 font-mono text-slate-300">{bat.balls}</td>
                      <td className="text-right px-2 py-2.5 font-mono text-slate-300">{bat.fours}</td>
                      <td className="text-right px-2 py-2.5 font-mono text-slate-300">{bat.sixes}</td>
                      <td className="text-right px-4 py-2.5 font-mono text-slate-300">{bat.strikeRate.toFixed(1)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Bowling Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-navy-900/60 text-slate-400 uppercase tracking-wider">
                <tr>
                  <th className="text-left px-4 py-2.5">Bowler</th>
                  <th className="text-right px-2 py-2.5">O</th>
                  <th className="text-right px-2 py-2.5">R</th>
                  <th className="text-right px-2 py-2.5">W</th>
                  <th className="text-right px-4 py-2.5">Econ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-800">
                {(displayedInnings?.bowling || []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                      No bowling data recorded yet.
                    </td>
                  </tr>
                ) : (
                  displayedInnings.bowling.map((bowl) => (
                    <tr key={bowl.name} className="hover:bg-navy-800/40">
                      <td className="px-4 py-2.5 font-semibold text-slate-100">{bowl.name}</td>
                      <td className="text-right px-2 py-2.5 font-mono text-slate-300">{bowl.overs}</td>
                      <td className="text-right px-2 py-2.5 font-mono text-slate-300">{bowl.runsConceded}</td>
                      <td className="text-right px-2 py-2.5 font-mono font-bold text-pitch-400">{bowl.wickets}</td>
                      <td className="text-right px-4 py-2.5 font-mono text-slate-300">{bowl.economy.toFixed(2)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Extras footer */}
        <div className="px-4 py-2.5 bg-navy-900/50 border-t border-navy-700/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>
            Extras: <strong className="text-slate-200">{displayedInnings?.extraRuns ?? 0}</strong> (wd{' '}
            {displayedInnings?.extrasBreakdown?.wide ?? 0}, nb{' '}
            {displayedInnings?.extrasBreakdown?.no_ball ?? 0}, b{' '}
            {displayedInnings?.extrasBreakdown?.bye ?? 0}, lb{' '}
            {displayedInnings?.extrasBreakdown?.leg_bye ?? 0})
          </span>
          <span className="font-mono">
            Total: {displayedInnings?.totalRuns ?? 0}/{displayedInnings?.wickets ?? 0} ({displayedInnings?.overs ?? '0.0'} ov)
          </span>
        </div>
      </div>
    </div>
  );
}

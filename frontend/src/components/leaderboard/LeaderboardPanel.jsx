import React from 'react';
import { Trophy, RefreshCw, Medal } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { EmptyState } from '../common/States.jsx';

export function LeaderboardPanel({ leaderboard = [], onRefresh }) {
  const { user } = useAuth();

  return (
    <div className="card overflow-hidden">
      <div className="px-4 py-3 border-b border-navy-700/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-amber-400" />
          <h2 className="text-sm font-bold text-white">Prediction Leaderboard</h2>
        </div>
        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        )}
      </div>

      {leaderboard.length === 0 ? (
        <EmptyState
          title="No rankings yet"
          description="Submit an over prediction to claim the #1 spot on the leaderboard."
          icon={Trophy}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-navy-900/60 text-slate-400 uppercase tracking-wider">
              <tr>
                <th className="text-left px-4 py-2.5 w-16">Rank</th>
                <th className="text-left px-3 py-2.5">Fan</th>
                <th className="text-right px-3 py-2.5">Exact</th>
                <th className="text-right px-3 py-2.5">Total</th>
                <th className="text-right px-4 py-2.5">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-800">
              {leaderboard.map((row) => {
                const isMe = user && row.userId === user.id;
                const rankColor =
                  row.rank === 1
                    ? 'text-amber-300'
                    : row.rank === 2
                    ? 'text-slate-300'
                    : row.rank === 3
                    ? 'text-orange-300'
                    : 'text-slate-400';

                return (
                  <tr
                    key={row.userId}
                    className={isMe ? 'bg-pitch-500/10' : 'hover:bg-navy-800/40'}
                  >
                    <td className={`px-4 py-3 font-mono font-bold ${rankColor}`}>
                      <span className="inline-flex items-center gap-1">
                        {row.rank <= 3 && <Medal className="w-3.5 h-3.5" />}
                        #{row.rank}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-semibold text-white">
                      {row.name}
                      {isMe && (
                        <span className="ml-2 text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-pitch-500/20 text-pitch-300">
                          You
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-300">
                      {row.correctPredictions}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-400">
                      {row.totalPredictions}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-pitch-400 text-sm">
                      {row.totalPoints}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

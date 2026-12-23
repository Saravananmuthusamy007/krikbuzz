import React from 'react';
import { Mic, Sparkles, Clock } from 'lucide-react';
import { getBallBadge, formatOverBall, formatTime } from '../../utils/formatters.js';
import { EmptyState } from '../common/States.jsx';

export function CommentaryFeed({ balls = [], summaries = [], maxItems = 60, isRealMatch = false, bbbEnabled = true }) {
  const ordered = [...balls].sort((a, b) => Number(b.seq) - Number(a.seq)).slice(0, maxItems);

  return (
    <div className="space-y-4">
      {summaries.length > 0 && (
        <div className="space-y-2">
          {summaries.map((sum) => (
            <div
              key={sum.innings}
              className="card p-4 border-pitch-500/30 bg-pitch-500/5 space-y-1.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-pitch-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Innings {sum.innings} Summary
                </span>
                <span className="text-[11px] font-mono text-slate-500">{sum.source}</span>
              </div>
              <p className="text-sm text-slate-200 leading-relaxed">{sum.summary_text}</p>
            </div>
          ))}
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-navy-700/80 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-pitch-400" />
            <h2 className="text-sm font-bold text-white">Ball-by-Ball Commentary</h2>
          </div>
          <span className="text-xs font-mono text-slate-400">{balls.length} deliveries</span>
        </div>

        {ordered.length === 0 ? (
          <EmptyState
            title={
              isRealMatch && !bbbEnabled
                ? 'Ball-by-ball feed not available on this API plan'
                : isRealMatch
                ? 'No real deliveries synced yet'
                : 'Waiting for live deliveries'
            }
            description={
              isRealMatch
                ? 'Only verified CricketData.org deliveries are shown here — fake balls are never generated for real matches.'
                : 'Commentary streams in asynchronously as soon as each delivery is bowled.'
            }
            icon={Mic}
          />
        ) : (
          <div className="divide-y divide-navy-800 max-h-[560px] overflow-y-auto">
            {ordered.map((ball) => {
              const badge = getBallBadge(ball);
              const pending = !ball.commentary;
              return (
                <div
                  key={ball.seq}
                  className="p-4 flex items-start gap-3 hover:bg-navy-800/40 transition-colors animate-ball-in"
                >
                  <div className="flex flex-col items-center gap-1 shrink-0 w-12">
                    <span className="text-[11px] font-mono font-semibold text-slate-400">
                      {formatOverBall(ball)}
                    </span>
                    <div
                      className={`w-9 h-9 rounded-lg border flex items-center justify-center font-mono text-xs font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </div>
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-slate-200">
                        {ball.bowler} to {ball.batsman}
                      </span>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        {ball.commentarySource === 'gemini' && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[10px] font-semibold">
                            <Sparkles className="w-2.5 h-2.5" /> AI
                          </span>
                        )}
                        <span className="font-mono">#{ball.seq}</span>
                        <span className="hidden sm:inline">{formatTime(ball.createdAt)}</span>
                      </div>
                    </div>
                    {pending ? (
                      <p className="mt-1 text-xs text-slate-500 italic flex items-center gap-1.5">
                        <Clock className="w-3 h-3 animate-pulse" />
                        Generating commentary...
                      </p>
                    ) : (
                      <p className="mt-1 text-sm text-slate-300 leading-relaxed">{ball.commentary}</p>
                    )}
                    <div className="mt-1.5 text-[11px] text-slate-500 flex items-center gap-3 flex-wrap">
                      <span>Innings {ball.innings}</span>
                      <span>
                        Batter: <strong className="text-slate-300">{ball.batterRuns}</strong>
                      </span>
                      {ball.extraRuns > 0 && (
                        <span className="text-amber-300">
                          Extra: {ball.extraRuns} ({ball.extraType})
                        </span>
                      )}
                      {!ball.isLegal && <span className="text-orange-300 font-medium">Illegal delivery</span>}
                      {ball.isWicket && (
                        <span className="text-rose-400 font-semibold">
                          WICKET ({ball.wicketType})
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

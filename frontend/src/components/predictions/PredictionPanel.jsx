import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Target, Lock, CheckCircle2, Clock } from 'lucide-react';
import { matchService } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { extractErrorMessage } from '../../utils/formatters.js';

const BUCKETS = [
  { id: '0-5', label: '0–5 Runs', desc: 'Tight over / wickets' },
  { id: '6-10', label: '6–10 Runs', desc: 'Balanced over' },
  { id: '11+', label: '11+ Runs', desc: 'Big hitting over' },
];

export function PredictionPanel({ matchId = 'demo', scorecard, onPredictionSaved }) {
  const { isAuthenticated } = useAuth();
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [targetOver, setTargetOver] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [myPredictions, setMyPredictions] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [formError, setFormError] = useState('');

  const match = scorecard?.match;
  const currentInnings = Number(match?.currentInnings || 1);
  const legalBalls = Number(match?.legalBalls || 0);
  const oversPerInnings = Number(match?.oversPerInnings || 20);
  // Next over that hasn't started yet: if legalBalls is multiple of 6, current over might have started if illegal ball exists
  const currentOverInProgress = Math.floor(legalBalls / 6) + 1;
  const suggestedNextOver = Math.min(oversPerInnings, currentOverInProgress + 1);

  useEffect(() => {
    if (!targetOver || Number(targetOver) <= currentOverInProgress) {
      setTargetOver(String(suggestedNextOver));
    }
  }, [suggestedNextOver, currentOverInProgress, targetOver]);

  const loadHistory = useCallback(async () => {
    if (!isAuthenticated) {
      setMyPredictions([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const data = await matchService.getMyPredictions(matchId);
      setMyPredictions(data.predictions || []);
    } catch {
      // ignore
    } finally {
      setLoadingHistory(false);
    }
  }, [isAuthenticated, matchId]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, scorecard?.match?.currentOver]);

  const chosenOver = Number(targetOver || suggestedNextOver);
  const alreadyPredicted = myPredictions.some(
    (p) => Number(p.innings) === currentInnings && Number(p.over) === chosenOver
  );
  const isLocked = chosenOver <= currentOverInProgress;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!isAuthenticated) return;

    setSubmitting(true);
    try {
      await matchService.submitPrediction(matchId, {
        innings: currentInnings,
        over: chosenOver,
        bucket: selectedBucket,
      });
      toast.success(`Predicted ${selectedBucket} runs for Innings ${currentInnings}, Over ${chosenOver}!`);
      await loadHistory();
      if (onPredictionSaved) onPredictionSaved();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Could not submit prediction.');
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
          <div>
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Target className="w-4 h-4 text-pitch-400" />
              Over Run Prediction
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Exact bucket: <strong className="text-pitch-400">+10 pts</strong> • Adjacent bucket:{' '}
              <strong className="text-amber-300">+3 pts</strong> • Miss: 0 pts
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-md bg-navy-900 border border-navy-700 text-xs font-mono text-slate-300">
            Innings {currentInnings} • Live Over {currentOverInProgress}
          </span>
        </div>

        {!isAuthenticated ? (
          <div className="rounded-lg bg-navy-900 border border-navy-700 p-5 text-center space-y-3">
            <Lock className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm text-slate-300">Sign in to submit predictions and climb the leaderboard.</p>
            <div className="flex justify-center gap-2">
              <Link to="/login" className="btn-primary">
                Log in
              </Link>
              <Link to="/signup" className="btn-secondary">
                Create account
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-semibold text-slate-300" htmlFor="predict-over">
                Target Over
              </label>
              <input
                id="predict-over"
                type="number"
                min={1}
                max={oversPerInnings}
                value={targetOver}
                onChange={(e) => setTargetOver(e.target.value)}
                className="input-field w-24 py-1.5 font-mono"
              />
              {isLocked && (
                <span className="inline-flex items-center gap-1 text-xs text-rose-400 font-medium">
                  <Lock className="w-3.5 h-3.5" /> Locked (in progress or completed)
                </span>
              )}
              {!isLocked && alreadyPredicted && (
                <span className="inline-flex items-center gap-1 text-xs text-pitch-400 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Submitted for Over {chosenOver}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {BUCKETS.map((b) => {
                const active = selectedBucket === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBucket(b.id)}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      active
                        ? 'bg-pitch-500/15 border-pitch-400 text-white shadow-sm'
                        : 'bg-navy-900 border-navy-700 text-slate-300 hover:border-navy-500'
                    }`}
                  >
                    <div className="font-mono font-bold text-lg">{b.label}</div>
                    <div className="text-xs text-slate-400 mt-0.5">{b.desc}</div>
                  </button>
                );
              })}
            </div>

            {formError && (
              <div className="rounded-lg bg-rose-950/40 border border-rose-500/40 px-3 py-2 text-xs text-rose-200">
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || isLocked || alreadyPredicted || match?.status === 'completed'}
              className="btn-primary w-full sm:w-auto"
            >
              {submitting
                ? 'Submitting...'
                : alreadyPredicted
                ? `Already Predicted Over ${chosenOver}`
                : isLocked
                ? 'Over Locked'
                : `Lock Prediction (${selectedBucket}) for Over ${chosenOver}`}
            </button>
          </form>
        )}
      </div>

      {isAuthenticated && (
        <div className="card overflow-hidden">
          <div className="px-4 py-3 border-b border-navy-700/80 flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Your Predictions</h3>
            <span className="text-xs font-mono text-slate-400">
              {myPredictions.reduce((sum, p) => sum + Number(p.points || 0), 0)} total pts
            </span>
          </div>
          {loadingHistory ? (
            <div className="p-6 text-center text-xs text-slate-400">Loading your predictions...</div>
          ) : myPredictions.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              You haven&apos;t submitted any predictions for this match yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-navy-900/60 text-slate-400 uppercase tracking-wider">
                  <tr>
                    <th className="text-left px-4 py-2.5">Innings / Over</th>
                    <th className="text-left px-3 py-2.5">Pick</th>
                    <th className="text-left px-3 py-2.5">Actual</th>
                    <th className="text-right px-4 py-2.5">Points</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-800">
                  {myPredictions.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 font-mono text-slate-200">
                        Inn {p.innings} • Over {p.over}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-white">{p.bucket}</td>
                      <td className="px-3 py-2.5">
                        {p.isScored ? (
                          <span className="font-mono text-slate-300">
                            {p.actualRuns} ({p.actualBucket})
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Clock className="w-3 h-3" /> Pending
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold">
                        {p.isScored ? (
                          <span
                            className={
                              p.points === 10
                                ? 'text-pitch-400'
                                : p.points === 3
                                ? 'text-amber-300'
                                : 'text-slate-500'
                            }
                          >
                            +{p.points}
                          </span>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Activity,
  Mic,
  BarChart3,
  Target,
  Trophy,
  MessageSquare,
  Sparkles,
  ArrowLeft,
  RefreshCw,
  Globe,
  Radio,
  Info,
} from 'lucide-react';
import { useLiveMatch } from '../hooks/useLiveMatch.js';
import { matchService, realMatchService } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { extractErrorMessage, formatTime } from '../utils/formatters.js';
import { ScoreboardPanel } from '../components/scoreboard/ScoreboardPanel.jsx';
import { CommentaryFeed } from '../components/commentary/CommentaryFeed.jsx';
import { MatchStatsCharts } from '../components/scoreboard/MatchStatsCharts.jsx';
import { PredictionPanel } from '../components/predictions/PredictionPanel.jsx';
import { LeaderboardPanel } from '../components/leaderboard/LeaderboardPanel.jsx';
import { ChatPanel } from '../components/chat/ChatPanel.jsx';
import { AskMatchPanel } from '../components/assistant/AskMatchPanel.jsx';
import { LoadingSpinner, ErrorState } from '../components/common/States.jsx';
import { MatchReactionBar } from '../components/common/MatchReactionBar.jsx';

const TABS = [
  { id: 'overview', label: 'Live Centre', icon: Activity },
  { id: 'commentary', label: 'Commentary', icon: Mic },
  { id: 'stats', label: 'Statistics', icon: BarChart3 },
  { id: 'predictions', label: 'Predictions', icon: Target },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
];

export function MatchCentrePage() {
  const { id = 'demo' } = useParams();
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');
  const [availableMatches, setAvailableMatches] = useState([]);
  const [syncing, setSyncing] = useState(false);

  const {
    scorecard,
    balls,
    leaderboard,
    messages,
    summaries,
    loading,
    error,
    wsStatus,
    chatCursor,
    chatError,
    typingUsers,
    chatHistoryLoading,
    reloadAll,
    refreshScorecard,
    refreshLeaderboard,
    reconnectNow,
    sendChat,
    sendTyping,
    stopTyping,
    clearChatError,
    loadOlderMessages,
    reactionBursts,
    celebrationBursts,
    sendReaction,
  } = useLiveMatch(id);

  useEffect(() => {
    matchService
      .listMatches()
      .then((res) => setAvailableMatches(res.matches || []))
      .catch(() => {});
  }, [id]);

  const isRealMatch = scorecard?.match?.source === 'cricketdata';

  const handleManualSync = async () => {
    if (!scorecard?.match?.externalId) return;
    setSyncing(true);
    try {
      const res = await realMatchService.syncMatch(scorecard.match.externalId, isAdmin);
      if (res.warning) {
        toast(res.warning, { icon: '⚠️' });
      } else {
        toast.success(
          res.bbb?.newBalls?.length
            ? `Synced ${res.bbb.newBalls.length} new real deliveries!`
            : 'Scorecard refreshed from CricketData.org'
        );
      }
      await refreshScorecard();
    } catch (err) {
      toast.error(extractErrorMessage(err, 'Failed to sync from CricketData.org.'));
    } finally {
      setSyncing(false);
    }
  };

  if (loading && !scorecard) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12">
        <LoadingSpinner label="Loading live match centre..." />
      </div>
    );
  }

  if (error && !scorecard) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-12 space-y-4">
        <ErrorState message={error} onRetry={reloadAll} />
        <div className="text-center">
          <Link to="/" className="text-sm text-pitch-400 hover:underline inline-flex items-center gap-1">
            <ArrowLeft className="w-4 h-4" /> Back to matches
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Match Selector & Real-Match Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <label htmlFor="match-switcher" className="text-xs font-semibold text-slate-400">
            Match:
          </label>
          <select
            id="match-switcher"
            value={id}
            onChange={(e) => navigate(`/matches/${e.target.value}`)}
            className="rounded-lg bg-navy-850 border border-navy-700 text-xs sm:text-sm text-slate-100 px-3 py-1.5 focus:outline-none focus:border-pitch-500"
          >
            {availableMatches.length === 0 && <option value={id}>{id}</option>}
            {availableMatches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.source === 'cricketdata' ? '🌐 [REAL] ' : '⚡ [DEMO] '}
                {m.homeShort} vs {m.awayShort} ({m.totalRuns}/{m.totalWickets})
              </option>
            ))}
          </select>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
              isRealMatch
                ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                : 'bg-pitch-500/15 text-pitch-400 border-pitch-500/35'
            }`}
          >
            {isRealMatch ? <Globe className="w-3 h-3" /> : <Radio className="w-3 h-3" />}
            {isRealMatch ? 'CricketData.org' : 'Demo Simulator'}
          </span>
        </div>

        {isRealMatch && (
          <div className="flex items-center gap-2">
            {scorecard?.match?.lastSyncedAt && (
              <span className="text-[11px] font-mono text-slate-400">
                Synced {formatTime(scorecard.match.lastSyncedAt)}
              </span>
            )}
            <button
              type="button"
              disabled={syncing}
              onClick={handleManualSync}
              className="btn-secondary py-1.5 px-3 text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Syncing...' : 'Sync Now'}
            </button>
          </div>
        )}
      </div>

      {isRealMatch && !scorecard?.match?.bbbEnabled && balls.length === 0 && (
        <div className="rounded-xl bg-navy-850 border border-sky-500/30 px-4 py-2.5 text-xs text-sky-200 flex items-start gap-2">
          <Info className="w-4 h-4 shrink-0 text-sky-400 mt-0.5" />
          <span>
            This real-world fixture shows the official CricketData.org scorecard &amp; status.
            Ball-by-ball delivery feed is not enabled on this match/API plan — no fake deliveries are
            generated. Fan chat, leaderboard, and Ask the Match remain available.
          </span>
        </div>
      )}

      {/* Compact Tab Navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {TABS.map(({ id: tabId, label, icon: Icon }) => {
          const active = activeTab === tabId;
          return (
            <button
              key={tabId}
              type="button"
              onClick={() => setActiveTab(tabId)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition-colors ${
                active
                  ? 'bg-pitch-500 text-white border-pitch-400'
                  : 'bg-navy-850 text-slate-300 border-navy-700 hover:bg-navy-800 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              {label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="space-y-5">
          <ScoreboardPanel
            scorecard={scorecard}
            balls={balls}
            wsStatus={wsStatus}
            onReconnect={reconnectNow}
          />
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <div className="xl:col-span-2 space-y-5">
              <CommentaryFeed
                balls={balls}
                summaries={summaries}
                maxItems={25}
                isRealMatch={isRealMatch}
                bbbEnabled={scorecard?.match?.bbbEnabled}
              />
            </div>
            <div className="space-y-5">
              <PredictionPanel
                matchId={id}
                scorecard={scorecard}
                onPredictionSaved={refreshLeaderboard}
              />
              <LeaderboardPanel leaderboard={leaderboard.slice(0, 8)} onRefresh={refreshLeaderboard} />
            </div>
          </div>
        </div>
      )}

      {activeTab === 'commentary' && (
        <CommentaryFeed
          balls={balls}
          summaries={summaries}
          maxItems={120}
          isRealMatch={isRealMatch}
          bbbEnabled={scorecard?.match?.bbbEnabled}
        />
      )}
      {activeTab === 'stats' && <MatchStatsCharts scorecard={scorecard} />}
      {activeTab === 'predictions' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2">
            <PredictionPanel
              matchId={id}
              scorecard={scorecard}
              onPredictionSaved={refreshLeaderboard}
            />
          </div>
          <LeaderboardPanel leaderboard={leaderboard} onRefresh={refreshLeaderboard} />
        </div>
      )}
      {activeTab === 'leaderboard' && (
        <LeaderboardPanel leaderboard={leaderboard} onRefresh={refreshLeaderboard} />
      )}
      {activeTab === 'chat' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2">
            <ChatPanel
              matchId={id}
              messages={messages}
              wsStatus={wsStatus}
              sendChat={sendChat}
              sendTyping={sendTyping}
              stopTyping={stopTyping}
              chatError={chatError}
              clearChatError={clearChatError}
              typingUsers={typingUsers}
              chatHistoryLoading={chatHistoryLoading}
              chatCursor={chatCursor}
              loadOlderMessages={loadOlderMessages}
              loading={loading}
            />
          </div>
          <AskMatchPanel matchId={id} />
        </div>
      )}
      {activeTab === 'ask' && <AskMatchPanel matchId={id} />}
      {scorecard?.match?.status !== 'completed' && (
        <MatchReactionBar
          bursts={reactionBursts}
          celebrations={celebrationBursts}
          onReact={sendReaction}
        />
      )}
    </div>
  );
}

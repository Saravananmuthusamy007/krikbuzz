import React, { useEffect, useState } from 'react';
import { useLiveMatch } from '../hooks/useLiveMatch.js';
import { matchService, realMatchService } from '../services/api.js';
import { PredictionPanel } from '../components/predictions/PredictionPanel.jsx';
import { LeaderboardPanel } from '../components/leaderboard/LeaderboardPanel.jsx';
import { ChatPanel } from '../components/chat/ChatPanel.jsx';
import { AskMatchPanel } from '../components/assistant/AskMatchPanel.jsx';
import { ConnectionBadge } from '../components/common/ConnectionBadge.jsx';
import { LoadingSpinner, ErrorState } from '../components/common/States.jsx';

function PageHeader({ title, subtitle, wsStatus, onReconnect }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-white">{title}</h1>
        <p className="text-sm text-slate-400 mt-0.5">{subtitle}</p>
      </div>
      <ConnectionBadge wsStatus={wsStatus} onReconnect={onReconnect} />
    </div>
  );
}

export function PredictionsPage() {
  const { scorecard, leaderboard, loading, error, wsStatus, reloadAll, refreshLeaderboard, reconnectNow } =
    useLiveMatch('demo');

  if (loading && !scorecard) return <LoadingSpinner label="Loading predictions..." />;
  if (error && !scorecard) return <ErrorState message={error} onRetry={reloadAll} />;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <PageHeader
        title="Fan Predictions"
        subtitle="Predict total runs (including extras) before each over starts."
        wsStatus={wsStatus}
        onReconnect={reconnectNow}
      />
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2">
          <PredictionPanel matchId="demo" scorecard={scorecard} onPredictionSaved={refreshLeaderboard} />
        </div>
        <LeaderboardPanel leaderboard={leaderboard} onRefresh={refreshLeaderboard} />
      </div>
    </div>
  );
}

export function LeaderboardPage() {
  const { leaderboard, loading, error, wsStatus, reloadAll, refreshLeaderboard, reconnectNow } =
    useLiveMatch('demo');

  if (loading && leaderboard.length === 0) return <LoadingSpinner label="Loading leaderboard..." />;
  if (error && leaderboard.length === 0) return <ErrorState message={error} onRetry={reloadAll} />;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <PageHeader
        title="Global Match Leaderboard"
        subtitle="Live rankings updated automatically after every scored over."
        wsStatus={wsStatus}
        onReconnect={reconnectNow}
      />
      <LeaderboardPanel leaderboard={leaderboard} onRefresh={refreshLeaderboard} />
    </div>
  );
}

export function ChatPage() {
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [matchOptions, setMatchOptions] = useState([]);
  useEffect(() => {
    Promise.all([matchService.listMatches(), realMatchService.listCurrentMatches(0).catch(() => ({ matches: [] }))])
      .then(([stored, real]) => {
        const unique = new Map();
        for (const match of [...(stored.matches || []), ...(real.matches || [])]) {
          unique.set(match.id || `cric_${match.externalId}`, match);
        }
        setMatchOptions(Array.from(unique.values()));
      })
      .catch(() => setMatchOptions([{ id: 'demo', name: 'Mumbai Mavericks vs Bengaluru Strikers' }]));
  }, []);

  const {
    messages,
    loading,
    error,
    wsStatus,
    reloadAll,
    reconnectNow,
    sendChat,
    sendTyping,
    stopTyping,
    chatError,
    clearChatError,
    typingUsers,
    chatHistoryLoading,
    chatCursor,
    loadOlderMessages,
    scorecard,
  } = useLiveMatch(selectedMatchId);

  if (loading && messages.length === 0) return <LoadingSpinner label="Connecting to fan chat..." />;
  if (error && messages.length === 0) return <ErrorState message={error} onRetry={reloadAll} />;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <PageHeader
        title="Fan Chat & AI Assistant"
        subtitle="Discuss the live action in real time with AI-powered safety moderation."
        wsStatus={wsStatus}
        onReconnect={reconnectNow}
      />
      {matchOptions.length > 0 && (
        <div className="card p-3 flex flex-wrap items-center gap-3">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-400" htmlFor="chat-match">
            Match room
          </label>
          <select
            id="chat-match"
            value={selectedMatchId}
            onChange={async (event) => {
              const nextId = event.target.value;
              const match = matchOptions.find((item) => (item.id || `cric_${item.externalId}`) === nextId);
              if (match?.externalId && match.source === 'cricketdata') {
                try {
                  const synced = await realMatchService.getMatchInfo(match.externalId);
                  setSelectedMatchId(synced.matchId || nextId);
                  return;
                } catch {
                  return;
                }
              }
              setSelectedMatchId(nextId);
            }}
            className="input-field flex-1 min-w-[220px]"
          >
            {matchOptions.map((match) => (
              <option key={match.id || match.externalId} value={match.id || `cric_${match.externalId}`}>
                {match.name || `${match.homeTeam || match.home_team} vs ${match.awayTeam || match.away_team}`}
              </option>
            ))}
          </select>
          {scorecard?.match && (
            <span className="text-xs font-mono text-slate-300">
              {scorecard.match.battingTeam}: {scorecard.match.totalRuns}/{scorecard.match.totalWickets}
              {' '}({scorecard.match.currentOver})
            </span>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChatPanel
          matchId={selectedMatchId}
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
        <AskMatchPanel matchId={selectedMatchId} />
      </div>
    </div>
  );
}

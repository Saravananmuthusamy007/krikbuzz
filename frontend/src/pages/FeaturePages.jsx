import React from 'react';
import { useLiveMatch } from '../hooks/useLiveMatch.js';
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
  const { messages, loading, error, wsStatus, reloadAll, reconnectNow } = useLiveMatch('demo');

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
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <ChatPanel matchId="demo" messages={messages} />
        <AskMatchPanel matchId="demo" />
      </div>
    </div>
  );
}

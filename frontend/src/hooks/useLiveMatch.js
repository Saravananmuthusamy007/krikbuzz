import { useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import { matchService } from '../services/api.js';
import { MatchWebSocketClient } from '../websocket/wsClient.js';
import { useAuth } from '../context/AuthContext.jsx';

function mergeChatMessages(...lists) {
  const messages = new Map();
  for (const list of lists) {
    for (const message of list || []) {
      const key = message.id || `client:${message.clientMessageId}`;
      if (!messages.has(key)) {
        messages.set(key, message);
      }
    }
  }
  return Array.from(messages.values()).sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

/**
 * Custom hook that loads authoritative initial state from REST API,
 * connects via native WebSocket with `since=<lastSeq>` replay,
 * keeps balls, commentary, scorecard, leaderboard, and chat live in sync.
 */
export function useLiveMatch(matchId = 'demo') {
  const { isAuthenticated, getWsTicket, user } = useAuth();

  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [messages, setMessages] = useState([]);
  const [chatCursor, setChatCursor] = useState(null);
  const [chatError, setChatError] = useState(null);
  const [typingUsers, setTypingUsers] = useState([]);
  const [chatHistoryLoading, setChatHistoryLoading] = useState(true);
  const [summaries, setSummaries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [wsStatus, setWsStatus] = useState({ status: 'connecting', lastSeq: 0, attempts: 0 });
  const [reactionBursts, setReactionBursts] = useState([]);
  const [celebrationBursts, setCelebrationBursts] = useState([]);

  const wsRef = useRef(null);
  const refreshTimerRef = useRef(null);
  const getWsTicketRef = useRef(getWsTicket);
  const isAuthRef = useRef(isAuthenticated);
  const typingTimersRef = useRef(new Map());
  getWsTicketRef.current = getWsTicket;
  isAuthRef.current = isAuthenticated;

  const refreshScorecard = useCallback(async () => {
    try {
      const data = await matchService.getMatch(matchId);
      setScorecard(data);
      setSummaries(data.summaries || []);
      return data;
    } catch {
      return null;
    }
  }, [matchId]);

  const scheduleScorecardRefresh = useCallback(() => {
    if (refreshTimerRef.current) return;
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      refreshScorecard();
    }, 350);
  }, [refreshScorecard]);

  const reloadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [matchData, lbData, chatData] = await Promise.all([
        matchService.getMatch(matchId),
        matchService.getLeaderboard(matchId),
        matchService.getChat(matchId),
      ]);

      const tailCursor = Math.max(0, Number(matchData.lastSeq || 0) - 200);
      const ballsData = await matchService.getBalls(matchId, tailCursor);

      setScorecard(matchData);
      setSummaries(matchData.summaries || []);
      const fetchedBalls = ballsData.balls || [];
      setBalls(fetchedBalls);
      setLeaderboard(lbData.leaderboard || []);
      setMessages((prev) => mergeChatMessages(chatData.messages || [], prev));
      setChatCursor(chatData.nextCursor || null);

      const maxSeq = Math.max(
        Number(matchData.lastSeq || 0),
        fetchedBalls.length > 0 ? Number(fetchedBalls[fetchedBalls.length - 1].seq) : 0
      );
      if (wsRef.current) {
        wsRef.current.setLastSeq(maxSeq);
      }
      return maxSeq;
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to load live match data.');
      return 0;
    } finally {
      setLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    let cancelled = false;
    setMessages([]);
    setChatCursor(null);
    setChatError(null);
    setTypingUsers([]);
    setChatHistoryLoading(true);
    setReactionBursts([]);
    setCelebrationBursts([]);

    async function init() {
      const initialSeq = await reloadAll();
      if (cancelled) return;

      const client = new MatchWebSocketClient({
        matchId,
        initialSeq,
        getTicket: () => (isAuthRef.current ? getWsTicketRef.current() : Promise.resolve(null)),
        onStatusChange: (statusObj) => {
          if (!cancelled) {
            setWsStatus(statusObj);
            if (statusObj.status === 'live') setChatHistoryLoading(false);
          }
        },
        onEvent: (event) => {
          if (cancelled) return;

          if (event.type === 'ball' && event.ball) {
            setBalls((prev) => {
              if (prev.some((b) => Number(b.seq) === Number(event.ball.seq))) return prev;
              const next = [...prev, event.ball];
              next.sort((a, b) => Number(a.seq) - Number(b.seq));
              return next.slice(-500);
            });
            scheduleScorecardRefresh();
          } else if (event.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) =>
                Number(b.seq) === Number(event.seq) || b.id === event.ballId
                  ? { ...b, commentary: event.commentary, commentarySource: event.source }
                  : b
              )
            );
          } else if (event.type === 'score_update') {
            setScorecard((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                match: {
                  ...prev.match,
                  status: event.status,
                  currentInnings: event.innings,
                  battingTeam: event.battingTeam,
                  bowlingTeam: event.bowlingTeam,
                  totalRuns: event.totalRuns,
                  totalWickets: event.totalWickets,
                  currentOver: event.overs,
                  runRate: event.runRate,
                  legalBalls: event.legalBalls,
                  targetRuns: event.targetRuns,
                  resultText: event.resultText,
                },
              };
            });
            scheduleScorecardRefresh();
          } else if (
            (event.type === 'chat:new_message' || event.type === 'chat') &&
            (event.payload || event.message)
          ) {
            const message = event.payload || event.message;
            setMessages((prev) => mergeChatMessages(prev, [message]).slice(-120));
          } else if (event.type === 'chat:history' && Array.isArray(event.payload?.messages)) {
            const history = event.payload.messages;
            setMessages((prev) => mergeChatMessages(history, prev).slice(-120));
            const oldest = history[0];
            setChatCursor(
              history.length === 50 && oldest
                ? { before: oldest.createdAt, beforeId: oldest.id }
                : null
            );
            setChatHistoryLoading(false);
          } else if (event.type === 'chat:error' && event.payload) {
            setChatError(event.payload);
          } else if (event.type === 'chat:message_ack' && event.payload) {
            setMessages((prev) =>
              prev.map((message) =>
                message.clientMessageId === event.payload.clientMessageId
                  ? {
                      ...message,
                      id: event.payload.id,
                      createdAt: event.payload.createdAt || message.createdAt,
                      pending: false,
                    }
                  : message
              )
            );
          } else if (
            event.type === 'new_match_reaction' &&
            event.payload?.emoji &&
            event.payload.matchId === matchId
          ) {
            const burst = {
              id: event.payload.reactionId,
              emoji: event.payload.emoji,
              left: 8 + Math.random() * 84,
              delay: Math.random() * 0.25,
            };
            setReactionBursts((prev) => [...prev.slice(-11), burst]);
            setTimeout(() => {
              setReactionBursts((prev) => prev.filter((item) => item.id !== burst.id));
            }, 2600);
          } else if (
            event.type === 'cricket_celebration' &&
            event.payload?.matchId === matchId
          ) {
            const burst = {
              id: `celebration-${event.payload.deliveryId}-${event.payload.kind}`,
              kind: event.payload.kind,
              title: event.payload.title,
              emojis: event.payload.emojis || [],
              deliveryId: event.payload.deliveryId,
            };
            setCelebrationBursts((prev) => [
              ...prev.filter((item) => item.id !== burst.id).slice(-5),
              burst,
            ]);
            setTimeout(() => {
              setCelebrationBursts((prev) => prev.filter((item) => item.id !== burst.id));
            }, event.payload.kind === 'six' ? 4200 : 3400);
          } else if (event.type === 'chat:typing' && event.payload?.userId) {
            const { userId, senderName } = event.payload;
            setTypingUsers((prev) => {
              const filtered = prev.filter((user) => user.userId !== userId);
              return [...filtered, { userId, senderName }];
            });
            const existingTimer = typingTimersRef.current.get(userId);
            if (existingTimer) clearTimeout(existingTimer);
            const timer = setTimeout(() => {
              typingTimersRef.current.delete(userId);
              setTypingUsers((prev) => prev.filter((user) => user.userId !== userId));
            }, 2500);
            typingTimersRef.current.set(userId, timer);
          } else if (event.type === 'chat:stop_typing' && event.payload?.userId) {
            const timer = typingTimersRef.current.get(event.payload.userId);
            if (timer) clearTimeout(timer);
            typingTimersRef.current.delete(event.payload.userId);
            setTypingUsers((prev) =>
              prev.filter((user) => user.userId !== event.payload.userId)
            );
          } else if (event.type === 'leaderboard_update' && Array.isArray(event.leaderboard)) {
            setLeaderboard(event.leaderboard);
          } else if (event.type === 'prediction_scored' && event.result) {
            toast.success(
              `Over ${event.result.over} scored: ${event.result.totalRuns} runs (bucket ${event.result.actualBucket})`,
              { icon: '🏆', id: `scored-${event.result.innings}-${event.result.over}` }
            );
          } else if (event.type === 'innings_summary' && event.summary) {
            setSummaries((prev) => {
              const filtered = prev.filter((s) => Number(s.innings) !== Number(event.innings));
              return [
                ...filtered,
                {
                  innings: event.innings,
                  summary_text: event.summary,
                  source: event.source,
                },
              ].sort((a, b) => a.innings - b.innings);
            });
          }
        },
      });

      wsRef.current = client;
      client.connect();
    }

    init();

    return () => {
      cancelled = true;
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
      for (const timer of typingTimersRef.current.values()) {
        clearTimeout(timer);
      }
      typingTimersRef.current.clear();
      if (wsRef.current) {
        wsRef.current.disconnect();
        wsRef.current = null;
      }
    };
  }, [matchId, reloadAll, scheduleScorecardRefresh]);

  const reconnectNow = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.reconnectAttempts = 0;
      wsRef.current.connect();
    }
  }, []);

  const sendChat = useCallback((text) => {
    const clientMessageId = wsRef.current?.sendChat(text);
    if (!clientMessageId) {
      setChatError({
        code: 'CHAT_DISCONNECTED',
        message: 'Chat is disconnected. Please wait for reconnection.',
      });
      return false;
    }
    setMessages((prev) =>
      mergeChatMessages(prev, [
        {
          id: `pending-${clientMessageId}`,
          clientMessageId,
          matchId,
          userId: user?.id,
          senderName: user?.name || 'You',
          userName: user?.name || 'You',
          userRole: user?.role,
          text,
          createdAt: new Date().toISOString(),
          pending: true,
        },
      ]).slice(-120)
    );
    return true;
  }, [matchId, user]);

  const sendReaction = useCallback((emoji) => {
    return wsRef.current?.sendEvent('send_match_reaction', { matchId, emoji }) || false;
  }, [matchId]);

  const sendTyping = useCallback(() => {
    wsRef.current?.sendTyping();
  }, []);

  const stopTyping = useCallback(() => {
    wsRef.current?.sendStopTyping();
  }, []);

  const clearChatError = useCallback(() => setChatError(null), []);

  const loadOlderMessages = useCallback(async () => {
    if (!chatCursor || chatHistoryLoading) return;
    setChatHistoryLoading(true);
    try {
      const data = await matchService.getChat(matchId, {
        limit: 50,
        before: chatCursor.before,
        beforeId: chatCursor.beforeId,
      });
      setMessages((prev) => mergeChatMessages(data.messages || [], prev).slice(-120));
      setChatCursor(data.nextCursor || null);
    } catch {
      setChatError({
        code: 'CHAT_HISTORY_FAILED',
        message: 'Unable to load older chat messages.',
      });
    } finally {
      setChatHistoryLoading(false);
    }
  }, [matchId, chatCursor, chatHistoryLoading]);

  const refreshLeaderboard = useCallback(async () => {
    try {
      const data = await matchService.getLeaderboard(matchId);
      setLeaderboard(data.leaderboard || []);
    } catch {
      // ignore
    }
  }, [matchId]);

  return {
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
    reactionBursts,
    celebrationBursts,
    sendReaction,
    sendChat,
    sendTyping,
    stopTyping,
    clearChatError,
    loadOlderMessages,
  };
}

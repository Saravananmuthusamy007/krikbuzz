import { useState, useEffect, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';
import { matchService } from '../services/api.js';
import { MatchWebSocketClient } from '../websocket/wsClient.js';
import { useAuth } from '../context/AuthContext.jsx';

/**
 * Custom hook that loads authoritative initial state from REST API,
 * connects via native WebSocket with `since=<lastSeq>` replay,
 * keeps balls, commentary, scorecard, leaderboard, and chat live in sync.
 */
export function useLiveMatch(matchId = 'demo') {
  const { isAuthenticated, getWsTicket } = useAuth();

  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [messages, setMessages] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [wsStatus, setWsStatus] = useState({ status: 'connecting', lastSeq: 0, attempts: 0 });

  const wsRef = useRef(null);
  const refreshTimerRef = useRef(null);
  const getWsTicketRef = useRef(getWsTicket);
  const isAuthRef = useRef(isAuthenticated);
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
      setMessages(chatData.messages || []);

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

    async function init() {
      const initialSeq = await reloadAll();
      if (cancelled) return;

      const client = new MatchWebSocketClient({
        matchId,
        initialSeq,
        getTicket: () => (isAuthRef.current ? getWsTicketRef.current() : Promise.resolve(null)),
        onStatusChange: (statusObj) => {
          if (!cancelled) setWsStatus(statusObj);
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
          } else if (event.type === 'chat' && event.message) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === event.message.id)) return prev;
              return [...prev, event.message].slice(-120);
            });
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
    reloadAll,
    refreshScorecard,
    refreshLeaderboard,
    reconnectNow,
  };
}

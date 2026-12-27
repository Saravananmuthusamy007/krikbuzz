import React, { useState, useRef, useEffect } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { MessageSquare, Send, ShieldAlert, Wifi, WifiOff, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { formatShortTime } from '../../utils/formatters.js';
import { EmptyState } from '../common/States.jsx';

export function ChatPanel({
  matchId = 'demo',
  messages = [],
  wsStatus = { status: 'offline' },
  sendChat,
  sendTyping,
  stopTyping,
  chatError,
  clearChatError,
  typingUsers = [],
  chatHistoryLoading = false,
  chatCursor = null,
  loadOlderMessages,
  loading = false,
}) {
  const { user, isAuthenticated } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [modFeedback, setModFeedback] = useState(null);
  const bottomRef = useRef(null);
  const typingTimerRef = useRef(null);

  const isLive = wsStatus.status === 'live';

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!chatError) return;
    const message =
      chatError.code === 'MODERATION_BLOCKED'
        ? `Blocked by moderation: ${chatError.reason || chatError.message}`
        : chatError.message || 'Unable to send chat message.';
    setModFeedback({
      type: chatError.code === 'MODERATION_BLOCKED' ? 'moderation' : 'error',
      text: message,
    });
    toast.error(message);
    clearChatError?.();
  }, [chatError, clearChatError]);

  useEffect(
    () => () => {
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    },
    []
  );

  const handleSend = (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !isAuthenticated || sending) return;

    setModFeedback(null);
    setSending(true);
    stopTyping?.();
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }

    const sent = sendChat?.(trimmed);
    if (sent) {
      setText('');
    } else {
      const message = 'Chat is disconnected. Please wait for reconnection.';
      setModFeedback({ type: 'error', text: message });
      toast.error(message);
    }
    setSending(false);
  };

  const handleTextChange = (e) => {
    const value = e.target.value;
    setText(value);
    if (value.trim()) {
      sendTyping?.();
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {
        stopTyping?.();
        typingTimerRef.current = null;
      }, 1400);
    } else {
      stopTyping?.();
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
        typingTimerRef.current = null;
      }
    }
  };

  return (
    <div className="card flex flex-col h-[560px] overflow-hidden">
      <div className="px-4 py-3 border-b border-navy-700/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-pitch-400" />
          <h2 className="text-sm font-bold text-white">Live Fan Chat · {matchId}</h2>
        </div>
        <span
          className={`inline-flex items-center gap-1 text-[11px] font-medium ${
            isLive ? 'text-pitch-400' : 'text-slate-400'
          }`}
        >
          {isLive ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
          {isLive ? 'Live' : wsStatus.status}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {chatCursor && (
          <button
            type="button"
            onClick={loadOlderMessages}
            disabled={chatHistoryLoading}
            className="mx-auto block text-[11px] text-pitch-400 hover:text-pitch-300 disabled:text-slate-500"
          >
            {chatHistoryLoading ? 'Loading older messages...' : 'Load older messages'}
          </button>
        )}
        {loading && messages.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-400">
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
            Loading chat history...
          </div>
        ) : messages.length === 0 ? (
          <EmptyState
            title="Start the conversation"
            description="Cheer for your team or discuss the last delivery. All messages are screened by AI moderation."
            icon={MessageSquare}
          />
        ) : (
          messages.map((msg) => {
            const isMine = user && msg.userId === user.id;
            return (
              <div
                key={msg.id || msg.clientMessageId}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 mb-1 text-[11px]">
                  <span className="font-semibold text-slate-300">
                    {msg.senderName || msg.userName}
                  </span>
                  {msg.userRole === 'admin' && (
                    <span className="px-1 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold uppercase">
                      Admin
                    </span>
                  )}
                  <span className="text-slate-500 font-mono">{formatShortTime(msg.createdAt)}</span>
                </div>
                <div
                  className={`max-w-[85%] rounded-xl px-3.5 py-2 text-sm break-words ${
                    isMine
                      ? 'bg-pitch-600 text-white rounded-tr-sm'
                      : 'bg-navy-800 text-slate-100 border border-navy-700 rounded-tl-sm'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
        {typingUsers.length > 0 && (
          <div className="text-[11px] text-slate-400 italic">
            {typingUsers.map((typingUser) => typingUser.senderName).join(', ')} typing...
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {modFeedback && (
        <div className="mx-3 mb-2 rounded-lg bg-rose-950/50 border border-rose-500/40 px-3 py-2 text-xs text-rose-200 flex items-start gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{modFeedback.text}</span>
        </div>
      )}

      <div className="p-3 border-t border-navy-700/80 bg-navy-900/60">
        {isAuthenticated ? (
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <input
              type="text"
              value={text}
              onChange={handleTextChange}
              placeholder="Say something about the match..."
              maxLength={500}
              className="input-field flex-1"
              aria-label="Chat message"
            />
            <button
              type="submit"
              disabled={sending || !text.trim() || !isAuthenticated}
              className="btn-primary shrink-0 px-3.5 py-2.5"
              aria-label="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        ) : (
          <div className="text-center py-1 text-xs text-slate-400">
            <Link to="/login" className="text-pitch-400 hover:underline font-semibold">
              Log in
            </Link>{' '}
            or{' '}
            <Link to="/signup" className="text-pitch-400 hover:underline font-semibold">
              sign up
            </Link>{' '}
            to join the live fan chat.
          </div>
        )}
      </div>
    </div>
  );
}

import React, { useState, useRef, useEffect } from 'react';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { matchService } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { formatShortTime, extractErrorMessage } from '../../utils/formatters.js';
import { EmptyState } from '../common/States.jsx';

export function ChatPanel({ matchId = 'demo', messages = [] }) {
  const { user, isAuthenticated } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [modFeedback, setModFeedback] = useState(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSend = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || !isAuthenticated) return;

    setModFeedback(null);
    setSending(true);
    try {
      await matchService.sendChat(matchId, trimmed);
      setText('');
    } catch (err) {
      const status = err?.response?.status;
      const reason = err?.response?.data?.reason;
      const msg = extractErrorMessage(err, 'Failed to send message.');
      if (status === 422) {
        setModFeedback({
          type: 'moderation',
          text: reason ? `Blocked by moderation: ${reason}` : msg,
        });
        toast.error('Message blocked by AI moderation');
      } else if (status === 429) {
        setModFeedback({ type: 'rate', text: msg });
        toast.error('Rate limit reached (max 5 messages / 10s)');
      } else {
        setModFeedback({ type: 'error', text: msg });
        toast.error(msg);
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="card flex flex-col h-[560px] overflow-hidden">
      <div className="px-4 py-3 border-b border-navy-700/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-pitch-400" />
          <h2 className="text-sm font-bold text-white">Live Fan Chat</h2>
        </div>
        <span className="text-[11px] text-slate-400 font-medium">AI moderated • 5 msg / 10s</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.length === 0 ? (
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
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-2 mb-1 text-[11px]">
                  <span className="font-semibold text-slate-300">{msg.userName}</span>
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
              onChange={(e) => setText(e.target.value)}
              placeholder="Say something about the match..."
              maxLength={500}
              className="input-field flex-1"
              aria-label="Chat message"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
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

import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, Send, ShieldCheck, Loader2 } from 'lucide-react';
import { matchService } from '../../services/api.js';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'What is the current score?',
  'How many wickets have fallen?',
  'What happened in the last over?',
  'What is the current run rate?',
  'Which bowler has taken the most wickets?',
];

export function AskMatchPanel({ matchId = 'demo' }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [conversation, setConversation] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: "Hello! I'm your Krikbuzz AI assistant. I can help with live match analysis, cricket rules, or simply have a conversation.",
      source: 'system',
      timestamp: new Date().toISOString(),
    },
  ]);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.length, loading]);

  useEffect(() => {
    setConversationId(null);
    setConversation([
      {
        id: 'welcome',
        role: 'assistant',
        text: "Hello! I'm your Krikbuzz AI assistant for this match. Ask me about the score, players, cricket rules, or anything else.",
        source: 'system',
        timestamp: new Date().toISOString(),
      },
    ]);
  }, [matchId]);

  const ask = async (q, isRetry = false) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;

    if (!isRetry) {
      setConversation((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: 'user', text: trimmed, timestamp: new Date().toISOString() },
      ]);
    }
    setQuestion('');
    setLoading(true);

    try {
      const data = await matchService.askMatch(matchId, trimmed, conversationId);
      if (typeof data?.answer !== 'string' || !data.answer.trim()) {
        throw new Error('Assistant returned an empty response');
      }
      if (data.conversationId) setConversationId(data.conversationId);
      setConversation((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.answer,
          source: data.source === 'error' ? 'error' : data.source,
          grounded: data.grounded,
          timestamp: data.timestamp || new Date().toISOString(),
          ...(data.source === 'error' ? { retryText: trimmed } : {}),
        },
      ]);
    } catch (err) {
      setConversation((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: "I couldn't get an answer right now. Please try again.",
          source: 'error',
          timestamp: new Date().toISOString(),
          retryText: trimmed,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    ask(question);
  };

  return (
    <div className="card flex flex-col h-[560px] overflow-hidden">
      <div className="px-4 py-3 border-b border-navy-700/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-sky-400" />
          <h2 className="text-sm font-bold text-white">Ask the Match AI</h2>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-pitch-400 font-medium">
          <ShieldCheck className="w-3.5 h-3.5" /> Grounded facts
        </span>
      </div>

      {/* Suggested prompts */}
      <div className="px-4 py-2.5 bg-navy-900/50 border-b border-navy-700/70 flex gap-2 overflow-x-auto">
        {SUGGESTED_QUESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={loading}
            onClick={() => ask(s)}
            className="shrink-0 text-xs px-3 py-1 rounded-full bg-navy-800 hover:bg-navy-700 border border-navy-600 text-slate-300 hover:text-white transition-colors disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {conversation.map((item) => (
          <div
            key={item.id}
            className={`flex flex-col ${item.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                item.role === 'user'
                  ? 'bg-sky-600 text-white rounded-tr-sm'
                  : item.source === 'error'
                  ? 'bg-rose-950/50 border border-rose-500/40 text-rose-200 rounded-tl-sm'
                  : 'bg-navy-800 border border-navy-700 text-slate-100 rounded-tl-sm'
              }`}
            >
              {item.text}
              {item.retryText && (
                <button
                  type="button"
                  onClick={() => ask(item.retryText, true)}
                  disabled={loading}
                  className="mt-2 block text-xs font-semibold text-rose-200 underline disabled:opacity-50"
                >
                  Try again
                </button>
              )}
              {item.timestamp && (
                <div className={`mt-1 text-[9px] ${item.role === 'user' ? 'text-sky-100' : 'text-slate-500'}`}>
                  {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </div>
              )}
              {item.role === 'assistant' && item.source && item.source !== 'system' && item.source !== 'error' && (
                <div className="mt-1.5 text-[10px] font-mono text-slate-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3 h-3 text-pitch-400" />
                  <span>{item.source === 'gemini' ? 'Gemini assistant' : `Verified via PostgreSQL (${item.source})`}</span>
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
            Gemini is thinking...
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-navy-700/80 bg-navy-900/60 flex items-center gap-2"
      >
        <textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              ask(question);
            }
          }}
          placeholder="Ask me anything about cricket, this match, or just say hello..."
          maxLength={300}
          rows={1}
          className="input-field flex-1"
          aria-label="Ask a question about the match"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="btn-primary shrink-0 px-3.5 py-2.5"
          aria-label="Ask question"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}

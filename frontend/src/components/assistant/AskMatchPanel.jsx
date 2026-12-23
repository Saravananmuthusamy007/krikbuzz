import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, Send, ShieldCheck, Loader2 } from 'lucide-react';
import { matchService } from '../../services/api.js';
import { extractErrorMessage } from '../../utils/formatters.js';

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
  const [conversation, setConversation] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ask me anything about this live match. Every answer is strictly grounded in stored PostgreSQL ball data — no hallucinations.',
      source: 'system',
    },
  ]);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation.length, loading]);

  const ask = async (q) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;

    setConversation((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: trimmed },
    ]);
    setQuestion('');
    setLoading(true);

    try {
      const data = await matchService.askMatch(matchId, trimmed);
      setConversation((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.answer,
          source: data.source,
          grounded: data.grounded,
        },
      ]);
    } catch (err) {
      setConversation((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: extractErrorMessage(err, 'Unable to answer right now. Please try again.'),
          source: 'error',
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
              {item.role === 'assistant' && item.source && item.source !== 'system' && item.source !== 'error' && (
                <div className="mt-1.5 text-[10px] font-mono text-slate-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3 h-3 text-pitch-400" />
                  <span>Verified via PostgreSQL ({item.source})</span>
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
            Checking stored match data...
          </div>
        )}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-3 border-t border-navy-700/80 bg-navy-900/60 flex items-center gap-2"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about top scorer, wickets, last over, run rate..."
          maxLength={300}
          className="input-field flex-1"
          aria-label="Ask a question about the match"
        />
        <button
          type="submit"
          disabled={loading || question.trim().length < 3}
          className="btn-primary shrink-0 px-3.5 py-2.5"
          aria-label="Ask question"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}

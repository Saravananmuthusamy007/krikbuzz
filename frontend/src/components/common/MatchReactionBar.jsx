import React from 'react';
import { useAuth } from '../../context/AuthContext.jsx';

const REACTION_EMOJIS = ['❤️','🔥','😍','👏','😂','😮','😢','🏏','💪','🙌','💯','😡'];

export function MatchReactionBar({ bursts = [], celebrations = [], onReact }) {
  const { isAuthenticated } = useAuth();
  return (
    <>
      <div className="fixed inset-0 pointer-events-none z-[75] overflow-hidden" aria-hidden="true">
        {celebrations.map((celebration) => (
          <div
            key={celebration.id}
            className={`cricket-celebration cricket-celebration--${celebration.kind}`}
          >
            <div className="cricket-celebration__glow" />
            <div className="cricket-celebration__title">{celebration.title}</div>
            <div className="cricket-celebration__emojis">
              {celebration.emojis.map((emoji, index) => (
                <span
                  key={`${celebration.id}-${emoji}-${index}`}
                  style={{ '--emoji-index': index }}
                >
                  {emoji}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="fixed inset-0 pointer-events-none z-[70] overflow-hidden" aria-hidden="true">
        {bursts.map((burst) => (
          <span
            key={burst.id}
            className="match-reaction-burst absolute bottom-16 text-3xl sm:text-4xl"
            style={{ left: `${burst.left}%`, animationDelay: `${burst.delay}s` }}
          >
            {burst.emoji}
          </span>
        ))}
      </div>
      <div className="fixed bottom-20 right-3 sm:bottom-6 sm:right-6 z-[60] max-w-[calc(100vw-24px)]">
        <div className="card !rounded-full px-2 py-1.5 flex items-center gap-0.5 overflow-x-auto shadow-xl">
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={!isAuthenticated}
              onClick={() => onReact?.(emoji)}
              title={isAuthenticated ? `React ${emoji}` : 'Log in to react'}
              className="shrink-0 w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center rounded-full hover:bg-navy-700 active:scale-90 transition-all text-lg disabled:opacity-40"
              aria-label={`Send ${emoji} reaction`}
            >
              <span>{emoji}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

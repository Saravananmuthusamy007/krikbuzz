import React from 'react';
import { Wifi, WifiOff, RefreshCw } from 'lucide-react';

const STATUS_META = {
  live: {
    label: 'Live WS',
    dot: 'bg-pitch-400 animate-pulse-slow',
    badge: 'border-pitch-500/35 bg-pitch-500/10 text-pitch-400',
    Icon: Wifi,
  },
  replaying: {
    label: 'Replaying...',
    dot: 'bg-sky-400 animate-pulse',
    badge: 'border-sky-500/35 bg-sky-500/10 text-sky-300',
    Icon: RefreshCw,
  },
  connecting: {
    label: 'Connecting',
    dot: 'bg-amber-400 animate-pulse',
    badge: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
    Icon: RefreshCw,
  },
  reconnecting: {
    label: 'Reconnecting',
    dot: 'bg-amber-400 animate-pulse',
    badge: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
    Icon: RefreshCw,
  },
  offline: {
    label: 'Offline',
    dot: 'bg-rose-400',
    badge: 'border-rose-500/35 bg-rose-500/10 text-rose-300',
    Icon: WifiOff,
  },
};

export function ConnectionBadge({ wsStatus, onReconnect }) {
  const state = wsStatus?.status || 'connecting';
  const meta = STATUS_META[state] || STATUS_META.connecting;
  const Icon = meta.Icon;

  return (
    <div className="flex items-center gap-2">
      <div
        className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full border text-xs font-medium ${meta.badge}`}
        title={`WebSocket sequence cursor: #${wsStatus?.lastSeq ?? 0}`}
      >
        <span className={`w-2 h-2 rounded-full ${meta.dot}`} />
        <Icon className="w-3.5 h-3.5" />
        <span>{meta.label}</span>
        <span className="font-mono text-[11px] opacity-80">#{wsStatus?.lastSeq ?? 0}</span>
      </div>
      {(state === 'offline' || state === 'reconnecting') && onReconnect && (
        <button
          type="button"
          onClick={onReconnect}
          className="text-xs px-2 py-1 rounded-md bg-navy-800 hover:bg-navy-700 border border-navy-600 text-slate-200 transition-colors"
        >
          Retry
        </button>
      )}
    </div>
  );
}

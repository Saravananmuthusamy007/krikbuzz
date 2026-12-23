import React from 'react';
import { Loader2, AlertTriangle, Inbox } from 'lucide-react';

export function LoadingSpinner({ label = 'Loading...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-slate-400 gap-3">
      <Loader2 className="w-7 h-7 animate-spin text-pitch-400" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function ErrorState({ message = 'Unable to load data.', onRetry }) {
  return (
    <div className="card p-6 text-center space-y-3 border-rose-500/30 bg-rose-950/15">
      <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
      <p className="text-sm text-rose-200">{message}</p>
      {onRetry && (
        <button type="button" onClick={onRetry} className="btn-secondary">
          Try Again
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title = 'No data yet', description = '', icon: Icon = Inbox }) {
  return (
    <div className="py-10 px-4 text-center text-slate-400 space-y-2">
      <Icon className="w-8 h-8 mx-auto text-slate-600" />
      <p className="text-sm font-medium text-slate-300">{title}</p>
      {description && <p className="text-xs text-slate-500 max-w-sm mx-auto">{description}</p>}
    </div>
  );
}

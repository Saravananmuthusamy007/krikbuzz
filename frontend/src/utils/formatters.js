export function getBallBadge(ball) {
  if (!ball) return { label: '·', className: 'bg-navy-700 text-slate-300 border-navy-600' };
  if (ball.isWicket) {
    return { label: 'W', className: 'bg-rose-600/20 text-rose-400 border-rose-500/40' };
  }
  if (ball.extraType === 'wide') {
    return {
      label: `${ball.totalRuns}wd`,
      className: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    };
  }
  if (ball.extraType === 'no_ball') {
    return {
      label: `${ball.totalRuns}nb`,
      className: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
    };
  }
  if (ball.extraType === 'bye') {
    return {
      label: `${ball.extraRuns}b`,
      className: 'bg-slate-600/30 text-slate-200 border-slate-500/40',
    };
  }
  if (ball.extraType === 'leg_bye') {
    return {
      label: `${ball.extraRuns}lb`,
      className: 'bg-slate-600/30 text-slate-200 border-slate-500/40',
    };
  }
  if (Number(ball.batterRuns) === 6) {
    return { label: '6', className: 'bg-pitch-500 text-white border-pitch-400' };
  }
  if (Number(ball.batterRuns) === 4) {
    return { label: '4', className: 'bg-sky-500/25 text-sky-300 border-sky-400/50' };
  }
  if (Number(ball.totalRuns) === 0) {
    return { label: '•', className: 'bg-navy-800 text-slate-400 border-navy-600' };
  }
  return {
    label: String(ball.totalRuns),
    className: 'bg-navy-700 text-slate-100 border-navy-600',
  };
}

export function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

export function formatShortTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function formatOverBall(ball) {
  if (!ball) return '';
  const overNum = Number(ball.overNumber ?? ball.over ?? 1);
  const ballNum = Number(ball.ballNumber ?? ball.ball ?? 0);
  // Display human cricket over notation e.g. over 1, ball 3 -> "0.3"
  const displayOver = Math.max(0, overNum - 1);
  return `${displayOver}.${ballNum}`;
}

export function getStatusLabel(status) {
  switch (status) {
    case 'live':
      return { text: 'LIVE', className: 'bg-pitch-500/20 text-pitch-400 border-pitch-500/40' };
    case 'innings_break':
      return { text: 'INNINGS BREAK', className: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
    case 'completed':
      return { text: 'COMPLETED', className: 'bg-slate-600/25 text-slate-300 border-slate-500/40' };
    default:
      return { text: 'UPCOMING', className: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
  }
}

export function extractErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  return err?.response?.data?.error || err?.message || fallback;
}

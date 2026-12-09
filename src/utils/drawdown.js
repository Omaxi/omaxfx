/**
 * Calculate the deepest closed-trade drawdown and the time spent in that
 * drawdown episode. Duration runs from the preceding equity peak until
 * recovery; if the account has not recovered, it is measured through the
 * latest closed trade and marked ongoing.
 */
export function getMaxDrawdown(trades = [], startingBalance = 100000) {
  const ordered = (Array.isArray(trades) ? trades : [])
    .filter(trade => Number.isFinite(Number(trade?.pnl)))
    .slice()
    .sort((a, b) => Number(a.closeTime || a.openTime || 0) - Number(b.closeTime || b.openTime || 0));

  let equity = Number(startingBalance) || 100000;
  let peak = equity;
  let peakTime = null;
  let maxDrawdown = 0;
  let maxDurationMs = null;
  let maxDurationOngoing = false;
  let episode = null;

  ordered.forEach((trade, index) => {
    const stampValue = Number(trade.closeTime || trade.openTime || 0);
    const stamp = Number.isFinite(stampValue) && stampValue > 0 ? stampValue * 1000 : null;
    if (index === 0 && peakTime == null) {
      const opened = Number(trade.openTime || 0);
      peakTime = Number.isFinite(opened) && opened > 0 ? opened * 1000 : stamp;
    }
    equity += Number(trade.pnl) || 0;

    if (equity >= peak) {
      if (episode) {
        const duration = peakTime != null && stamp != null ? Math.max(0, stamp - peakTime) : null;
        if (episode.depth >= maxDrawdown) {
          maxDrawdown = episode.depth;
          maxDurationMs = duration;
          maxDurationOngoing = false;
        }
        episode = null;
      }
      peak = equity;
      peakTime = stamp ?? peakTime;
      return;
    }

    const depth = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (!episode) episode = { depth: 0 };
    episode.depth = Math.max(episode.depth, depth);
    if (depth >= maxDrawdown) {
      maxDrawdown = depth;
      maxDurationMs = peakTime != null && stamp != null ? Math.max(0, stamp - peakTime) : null;
      maxDurationOngoing = true;
    }
  });

  return {
    percentage: maxDrawdown,
    durationMs: maxDurationMs,
    ongoing: maxDurationOngoing,
  };
}

export function formatDrawdownDuration(durationMs) {
  if (!Number.isFinite(durationMs) || durationMs < 0) return 'Duration unavailable';
  const totalMinutes = Math.floor(durationMs / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days) return hours ? days + 'd ' + hours + 'h' : days + 'd';
  if (hours) return minutes ? hours + 'h ' + minutes + 'm' : hours + 'h';
  return minutes + 'm';
}

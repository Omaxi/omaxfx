// Fair Value Gap detection adapted from "Fair Value Gap [LuxAlgo]" by LuxAlgo.
// © LuxAlgo. Source license: CC BY-NC-SA 4.0
// https://creativecommons.org/licenses/by-nc-sa/4.0/
// This implementation follows the source's three-candle confirmation and
// close-based mitigation rules. Default threshold is 0%, matching LuxAlgo.

export const formatFvgTimeframe = (minutes) => {
  const value = Number(minutes);
  if (!Number.isFinite(value) || value <= 0) return '';
  if (value < 60) return `${value}m`;
  if (value === 1440) return '1D';
  if (value === 10080) return '1W';
  return value % 60 === 0 ? `${value / 60}h` : `${value}m`;
};

// LuxAlgo's default Threshold % is zero and Auto is disabled.
export const detectFairValueGaps = (candles, timeframe, thresholdPercent = 0) => {
  if (!Array.isArray(candles) || candles.length < 3) return [];
  const threshold = Math.max(0, Number(thresholdPercent) || 0) / 100;
  const gaps = [];

  // Range-min/max segment trees let each gap find its first close-through
  // mitigation in O(log n), instead of rescanning every later candle.
  const size = 2 ** Math.ceil(Math.log2(candles.length));
  const minTree = new Array(size * 2).fill(Infinity);
  const maxTree = new Array(size * 2).fill(-Infinity);
  for (let index = 0; index < candles.length; index++) {
    const close = Number(candles[index]?.close);
    if (Number.isFinite(close)) {
      minTree[size + index] = close;
      maxTree[size + index] = close;
    }
  }
  for (let node = size - 1; node > 0; node--) {
    minTree[node] = Math.min(minTree[node * 2], minTree[node * 2 + 1]);
    maxTree[node] = Math.max(maxTree[node * 2], maxTree[node * 2 + 1]);
  }
  const firstCrossing = (node, left, right, fromIndex, thresholdPrice, direction) => {
    if (right <= fromIndex) return -1;
    if (direction === 'below' ? minTree[node] >= thresholdPrice : maxTree[node] <= thresholdPrice) return -1;
    if (right - left === 1) return left < candles.length ? left : -1;
    const middle = (left + right) >> 1;
    const first = firstCrossing(node * 2, left, middle, fromIndex, thresholdPrice, direction);
    return first >= 0 ? first : firstCrossing(node * 2 + 1, middle, right, fromIndex, thresholdPrice, direction);
  };

  for (let i = 2; i < candles.length; i++) {
    const first = candles[i - 2];
    const middle = candles[i - 1];
    const third = candles[i];
    const values = [first?.high, first?.low, middle?.close, third?.high, third?.low];
    if (!values.every(value => Number.isFinite(Number(value)))) continue;

    let direction = null;
    let top = 0;
    let bottom = 0;

    // Exact LuxAlgo confirmation: the middle candle must also close beyond
    // the first candle's boundary; a wick-only three-candle gap is not enough.
    if (
      Number(third.low) > Number(first.high) &&
      Number(middle.close) > Number(first.high) &&
      (Number(third.low) - Number(first.high)) / Number(first.high) > threshold
    ) {
      direction = 'bullish';
      top = Number(third.low);
      bottom = Number(first.high);
    } else if (
      Number(third.high) < Number(first.low) &&
      Number(middle.close) < Number(first.low) &&
      Number(third.high) !== 0 &&
      (Number(first.low) - Number(third.high)) / Number(third.high) > threshold
    ) {
      direction = 'bearish';
      top = Number(first.low);
      bottom = Number(third.high);
    }

    if (!direction || !(top > bottom)) continue;

    // LuxAlgo considers an FVG mitigated only after a candle CLOSES through
    // the far edge, not when a wick merely touches it.
    // Aggregated candle timestamps identify the candle OPEN. Only expose
    // formation/mitigation after that timeframe candle has fully completed.
    const candleCloseTime = candle => Number(candle?.time) + Math.max(1, Number(timeframe) || 1) * 60 - 60;
    const mitigationIndex = firstCrossing(
      1, 0, size, i + 1, direction === 'bullish' ? bottom : top,
      direction === 'bullish' ? 'below' : 'above',
    );
    const mitigatedAt = mitigationIndex >= 0 ? candleCloseTime(candles[mitigationIndex]) : null;

    gaps.push({
      id: `${timeframe}:${Number(third.time)}:${direction}`,
      direction,
      top,
      bottom,
      // Keep the confirmation time separate from the visual anchor. The gap is only
      // revealed after candle 3 completes, but its rectangle begins at candle 1.
      startTime: candleCloseTime(third),
      anchorTime: Number(first.time),
      mitigatedAt,
      timeframe: Number(timeframe),
    });
  }

  return gaps;
};

// Keep only the most recently formed FVG for a timeframe. If that latest
// zone has already been mitigated, return no zone rather than reviving an older one.
export const latestFairValueGap = (gaps, cutoff = Infinity) => {
  if (!Array.isArray(gaps)) return null;
  const latest = [...gaps]
    .filter(zone => Number(zone.startTime) <= Number(cutoff))
    .sort((a, b) => Number(a.startTime) - Number(b.startTime)
      || String(a.id).localeCompare(String(b.id)))
    .at(-1);
  if (!latest || (latest.mitigatedAt != null && Number(latest.mitigatedAt) <= Number(cutoff))) return null;
  return latest;
};


// Return at most two zones: the newest still-active FVG and the newest
// FVG that has been mitigated by the replay cutoff. The latter is retained
// as an inverse FVG (iFVG) instead of disappearing from the chart.
export const latestFairValueGapPair = (gaps, cutoff = Infinity) => {
  if (!Array.isArray(gaps)) return [];
  const formed = gaps
    .filter(zone => Number(zone.startTime) <= Number(cutoff))
    .sort((a, b) => Number(a.startTime) - Number(b.startTime)
      || String(a.id).localeCompare(String(b.id)));

  let active = null;
  let mitigated = null;
  for (const zone of formed) {
    const mitigationTime = zone.mitigatedAt == null ? null : Number(zone.mitigatedAt);
    if (mitigationTime != null && Number.isFinite(mitigationTime) && mitigationTime <= Number(cutoff)) {
      mitigated = { ...zone, isIFVG: true };
    } else {
      active = { ...zone, isIFVG: false };
    }
  }

  return [active, mitigated].filter(Boolean);
};

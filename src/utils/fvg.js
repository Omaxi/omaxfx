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
function heapPush(heap, item, compare) {
  heap.push(item);
  let index = heap.length - 1;
  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);
    if (compare(heap[index], heap[parent]) >= 0) break;
    [heap[index], heap[parent]] = [heap[parent], heap[index]];
    index = parent;
  }
}

function heapPop(heap, compare) {
  if (!heap.length) return null;
  const first = heap[0];
  const last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    let index = 0;
    while (true) {
      const left = index * 2 + 1, right = left + 1;
      let best = index;
      if (left < heap.length && compare(heap[left], heap[best]) < 0) best = left;
      if (right < heap.length && compare(heap[right], heap[best]) < 0) best = right;
      if (best === index) break;
      [heap[index], heap[best]] = [heap[best], heap[index]];
      index = best;
    }
  }
  return first;
}

export const detectFairValueGaps = (candles, timeframe, thresholdPercent = 0) => {
  if (!Array.isArray(candles) || candles.length < 3) return [];
  const threshold = Math.max(0, Number(thresholdPercent) || 0) / 100;
  const gaps = [];
  // Active zones are kept in heaps. Each zone enters and leaves a heap once,
  // replacing the old per-zone scan of every future candle (quadratic worst case).
  const bullish = [];
  const bearish = [];
  const bullishPriority = (a, b) => b.level - a.level; // highest far-edge first
  const bearishPriority = (a, b) => a.level - b.level; // lowest far-edge first

  for (let i = 2; i < candles.length; i++) {
    const first = candles[i - 2];
    const middle = candles[i - 1];
    const third = candles[i];
    const values = [first?.high, first?.low, middle?.close, third?.high, third?.low, third?.close];
    if (!values.every(value => Number.isFinite(Number(value)))) continue;

    const close = Number(third.close);
    // A gap is mitigated only by a later completed candle close through its
    // far boundary. Wick touches do not count.
    while (bullish.length && close < bullish[0].level) {
      const item = heapPop(bullish, bullishPriority);
      item.zone.mitigatedAt = Number(third.time);
    }
    while (bearish.length && close > bearish[0].level) {
      const item = heapPop(bearish, bearishPriority);
      item.zone.mitigatedAt = Number(third.time);
    }

    let direction = null, top = 0, bottom = 0;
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

    const zone = {
      id: `${timeframe}:${Number(third.time)}:${direction}`,
      direction, top, bottom,
      // The third bar is the confirmation bar; its close is known at this
      // replay step, and later bars alone may mitigate the new zone.
      startTime: Number(third.time),
      anchorTime: Number(first.time),
      mitigatedAt: null,
      timeframe: Number(timeframe),
    };
    gaps.push(zone);
    if (direction === 'bullish') heapPush(bullish, { level: bottom, zone }, bullishPriority);
    else heapPush(bearish, { level: top, zone }, bearishPriority);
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
  if (!latest || (latest.mitigatedAt != null && Number(latest.mitigatedAt) + Math.max(0, Number(latest.timeframe) || 0) * 60 <= Number(cutoff))) return null;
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
    const mitigationCloseTime = mitigationTime == null ? null : mitigationTime + Math.max(0, Number(zone.timeframe) || 0) * 60;
    if (mitigationCloseTime != null && Number.isFinite(mitigationCloseTime) && mitigationCloseTime <= Number(cutoff)) {
      mitigated = { ...zone, isIFVG: true };
    } else {
      active = { ...zone, isIFVG: false };
    }
  }

  return [active, mitigated].filter(Boolean);
};

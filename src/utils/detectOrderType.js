// Infer market/stop/limit from the side and the entry's position versus replay price.
export function detectOrderType(side, entryPrice, marketPrice) {
  const entry = Number(entryPrice);
  const market = Number(marketPrice);
  if (!Number.isFinite(entry) || !Number.isFinite(market) || entry <= 0 || market <= 0) return null;
  if (Math.abs(entry - market) <= Math.max(1, Math.abs(market)) * Number.EPSILON * 8) return 'market';
  if (side === 'buy') return entry > market ? 'stop' : 'limit';
  if (side === 'sell') return entry < market ? 'stop' : 'limit';
  return null;
}

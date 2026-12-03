// Contract and quote-currency metadata used by order sizing and realized/unrealized PnL.
const SYMBOL_CONTRACT = {
  XAUUSD: 100,
  EURUSD: 100000,
};
const DEFAULT_CONTRACT = 100;

export const getContractSize = (symbol, specs = {}) =>
  specs?.[symbol]?.contractSize ?? SYMBOL_CONTRACT[symbol] ?? DEFAULT_CONTRACT;

const baseSymbol = (symbol) => String(symbol || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6);

export const getPricePrecision = (symbol, specs = {}) => {
  const configured = Number(specs?.[symbol]?.precision);
  if (Number.isInteger(configured) && configured >= 0 && configured <= 10) return configured;
  const base = baseSymbol(symbol);
  // Defaults apply only when the broker/import did not supply a specification.
  if (/^[A-Z]{6}$/.test(base) && base !== 'XAUUSD' && base !== 'XAGUSD') return base.endsWith('JPY') ? 3 : 5;
  if (base === 'EURUSD' || symbol === 'CUSTOM') return 5;
  if (base === 'XAUUSD') return 3;
  return String(symbol || '').toUpperCase().includes('JPY') ? 3 : 2;
};

export const getPriceTickSize = (symbol, specs = {}) => {
  const configured = Number(specs?.[symbol]?.tickSize);
  if (Number.isFinite(configured) && configured > 0) return configured;
  const base = baseSymbol(symbol);
  if ((/^[A-Z]{6}$/.test(base) && base !== 'XAUUSD' && base !== 'XAGUSD') || symbol === 'CUSTOM') {
    return base.endsWith('JPY') ? 0.001 : 0.00001;
  }
  if (base === 'XAUUSD') return 0.001;
  return symbol?.includes('JPY') ? 0.001 : 0.01;
};

// Five-decimal FX quotes use 0.00001 points and 0.0001 pips.
 // Default qualifying market orders to 5 pips of risk; the order modal's
 // default 1:2 risk/reward setting then places TP at 10 pips.
export const getDefaultMarketStopDistance = (symbol, tickSize, precision = getPricePrecision(symbol)) =>
  precision === 5 ? 5 * tickSize * 10 : 100 * tickSize;

export const getPnlMultiplier = (symbol, specs = {}) => {
  const spec = specs?.[symbol];
  const quoteCurrency = String(spec?.quoteCurrency || '').toUpperCase();
  const accountCurrency = String(spec?.accountCurrency || '').toUpperCase();
  const conversion = Number(spec?.quoteToAccountRate);
  // Preserve legacy USD-account specifications that predate explicit currency
  // metadata, but never silently treat a known cross-currency conversion as 1.
  if (quoteCurrency && accountCurrency && quoteCurrency !== accountCurrency &&
      (!Number.isFinite(conversion) || conversion <= 0)) return NaN;
  const rate = Number.isFinite(conversion) && conversion > 0 ? conversion : 1;
  return Number(getContractSize(symbol, specs)) * rate;
};

export const calculateUnrealizedPnlAtPrice = (positions, markPrice, fallbackSymbol, specs = {}) =>
  (positions || []).reduce((sum, pos) => {
    const entry = Number(pos.entryPrice), size = Number(pos.size);
    const multiplier = Number(getPnlMultiplier(pos.symbol || fallbackSymbol, specs));
    if (![markPrice, entry, size, multiplier].every(Number.isFinite) || size < 0 || multiplier <= 0) return sum;
    const isBuy = pos.type === 'buy';
    const diff = isBuy ? markPrice - entry : entry - markPrice;
    return sum + diff * multiplier * size;
  }, 0);

export const calculateIntrabarUnrealizedPnl = (positions, candle, fallbackSymbol, specs = {}) =>
  (positions || []).reduce((sum, pos) => {
    if (!candle) return sum;
    const isBuy = pos.type === 'buy';
    const markPrice = isBuy ? Number(candle.low) : Number(candle.high);
    const entry = Number(pos.entryPrice), size = Number(pos.size);
    const multiplier = Number(getPnlMultiplier(pos.symbol || fallbackSymbol, specs));
    if (![markPrice, entry, size, multiplier].every(Number.isFinite) || size < 0 || multiplier <= 0) return sum;
    const diff = isBuy ? markPrice - entry : entry - markPrice;
    return sum + diff * multiplier * size;
  }, 0);

export const calculateFavorableIntrabarPnl = (positions, candle, fallbackSymbol, specs = {}) =>
  (positions || []).reduce((sum, pos) => {
    if (!candle) return sum;
    const isBuy = pos.type === 'buy';
    const markPrice = isBuy ? Number(candle.high) : Number(candle.low);
    const entry = Number(pos.entryPrice), size = Number(pos.size);
    const multiplier = Number(getPnlMultiplier(pos.symbol || fallbackSymbol, specs));
    if (![markPrice, entry, size, multiplier].every(Number.isFinite) || size < 0 || multiplier <= 0) return sum;
    const diff = isBuy ? markPrice - entry : entry - markPrice;
    return sum + diff * multiplier * size;
  }, 0);

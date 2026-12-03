import test from 'node:test';
import assert from 'node:assert/strict';
import { useStore } from './store.js';

function configureStore(overrides = {}) {
  const original = useStore.getState();
  useStore.setState({
    rawData: [{ time: 60, open: 100, high: 101, low: 99, close: 100 }],
    currentIndex: 0,
    gameState: { isOver: false, reason: null, message: '', startTime: null },
    rules: { maxRiskPerTrade: 1, maxDailyLoss: 5, maxDrawdown: 10, propFirmEnabled: true },
    balance: 10000,
    peakBalance: 10000,
    positions: [],
    pendingOrders: [],
    tradeHistory: [],
    symbol: 'EURUSD',
    contractSpecs: { EURUSD: { contractSize: 100000, quoteToAccountRate: 1 } },
    soundEnabled: false,
    ...overrides,
  });
  return () => useStore.setState(original, true);
}

test('market order risk sizing uses the actual market fill price', () => {
  const restore = configureStore();
  try {
    useStore.getState().placeOrder({
      side: 'buy', type: 'market', riskPercent: 1,
      entryPrice: 101, slPrice: 99, tpPrice: 102, riskAmount: 100,
    });
    const position = useStore.getState().positions[0];
    assert.ok(position);
    assert.equal(position.entryPrice, 100);
    assert.equal(position.initialRiskDistance, 1);
    assert.equal(position.size, 0.001);
  } finally { restore(); }
});

test('prop-firm OFF bypasses the configured maximum risk percentage', () => {
  const restore = configureStore({ rules: { maxRiskPerTrade: 1, maxDailyLoss: 5, maxDrawdown: 10, propFirmEnabled: false } });
  try {
    useStore.getState().placeOrder({
      side: 'buy', type: 'market', riskPercent: 3,
      entryPrice: 100, slPrice: 99, tpPrice: 103, riskAmount: 300,
    });
    assert.equal(useStore.getState().positions.length, 1);
    assert.equal(useStore.getState().positions[0].riskPercent, 3);
  } finally { restore(); }
});

test('invalid order prices are rejected without mutating positions or pending orders', () => {
  const restore = configureStore();
  try {
    useStore.getState().placeOrder({
      side: 'buy', type: 'market', riskPercent: 1,
      entryPrice: 100, slPrice: 100, tpPrice: 102, riskAmount: 100,
    });
    assert.equal(useStore.getState().positions.length, 0);
    assert.equal(useStore.getState().pendingOrders.length, 0);
  } finally { restore(); }
});

test('stepForward fills a buy limit at the requested price and removes it from pending orders', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 101, low: 99, close: 100 },
      { time: 120, open: 100, high: 101, low: 98.5, close: 100 },
      { time: 180, open: 100, high: 101, low: 99, close: 100 },
    ],
    pendingOrders: [{
      id: 'limit-1', type: 'buy', orderType: 'limit', entryPrice: 99,
      sl: 98, tp: 102, size: 0.001, riskAmount: 100, symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    const state = useStore.getState();
    assert.equal(state.pendingOrders.length, 0);
    assert.equal(state.positions.length, 1);
    assert.equal(state.positions[0].entryPrice, 99);
    assert.equal(state.positions[0].isPending, false);
  } finally { restore(); }
});

test('stepForward fills a buy stop only on an upward trigger', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 100.5, low: 99.5, close: 100 },
      { time: 120, open: 100, high: 102, low: 100.5, close: 101 },
      { time: 180, open: 101, high: 102, low: 100, close: 101 },
    ],
    pendingOrders: [{
      id: 'stop-1', type: 'buy', orderType: 'stop', entryPrice: 101,
      sl: 100, tp: 103, size: 0.001, riskAmount: 100, symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    const state = useStore.getState();
    assert.equal(state.pendingOrders.length, 0);
    assert.equal(state.positions.length, 1);
    assert.equal(state.positions[0].entryPrice, 101);
  } finally { restore(); }
});

test('resolves same-bar pending entry exits with stop-loss priority', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 101, low: 99, close: 100 },
      { time: 120, open: 100, high: 101, low: 97, close: 99 },
      { time: 180, open: 99, high: 100, low: 98.5, close: 99 },
    ],
    pendingOrders: [{
      id: 'limit-same-bar', type: 'buy', orderType: 'limit', entryPrice: 99,
      sl: 98, tp: 100, size: 0.001, riskAmount: 100, symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    const state = useStore.getState();
    assert.equal(state.pendingOrders.length, 0);
    assert.equal(state.positions.length, 0);
    assert.equal(state.tradeHistory.length, 1);
    assert.equal(state.tradeHistory[0].reason, 'SL');
    assert.equal(state.tradeHistory[0].exitPrice, 98);
    assert.equal(state.tradeHistory[0].pnl, -100);
  } finally { restore(); }
});

test('open buy positions exit at the candle open when price gaps below stop loss', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 101, low: 99, close: 100 },
      { time: 120, open: 96, high: 99, low: 95, close: 97 },
      { time: 180, open: 97, high: 98, low: 96, close: 97 },
    ],
    positions: [{
      id: 'gap-sl', type: 'buy', entryPrice: 100, sl: 98, tp: 105,
      size: 0.001, symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    const state = useStore.getState();
    assert.equal(state.positions.length, 0);
    assert.equal(state.tradeHistory[0].exitPrice, 96);
    assert.equal(state.tradeHistory[0].pnl, -400);
  } finally { restore(); }
});

test('open buy positions receive the opening price when market gaps above take profit', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 101, low: 99, close: 100 },
      { time: 120, open: 106, high: 107, low: 104, close: 106 },
      { time: 180, open: 106, high: 107, low: 105, close: 106 },
    ],
    positions: [{
      id: 'gap-tp', type: 'buy', entryPrice: 100, sl: 98, tp: 105,
      size: 0.001, symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    const state = useStore.getState();
    assert.equal(state.positions.length, 0);
    assert.equal(state.tradeHistory[0].exitPrice, 106);
    assert.equal(state.tradeHistory[0].pnl, 600);
  } finally { restore(); }
});


test('allows scale-in market positions while pending orders already exist', () => {
  const restore = configureStore({
    positions: [{ id: 'already-open', type: 'buy', entryPrice: 100, sl: 99, tp: 102, size: 0.01 }],
    pendingOrders: [{ id: 'pending-one', type: 'buy', orderType: 'limit', entryPrice: 99, sl: 98, tp: 101, size: 0.001 }],
  });
  try {
    useStore.getState().placeOrder({
      side: 'sell', type: 'market', riskPercent: 1,
      entryPrice: 100, slPrice: 101, tpPrice: 98, riskAmount: 100,
    });
    const state = useStore.getState();
    assert.equal(state.positions.length, 2);
    assert.equal(state.positions[0].id, 'already-open');
    assert.equal(state.positions[1].type, 'sell');
    assert.equal(state.pendingOrders.length, 1);
  } finally { restore(); }
});

test('allows several pending orders and fills every order triggered by the same candle', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 101, low: 99, close: 100 },
      { time: 120, open: 100, high: 102, low: 97, close: 100 },
      { time: 180, open: 100, high: 102, low: 99, close: 100 },
    ],
    positions: [{ id: 'already-open', type: 'sell', entryPrice: 100, sl: 110, tp: 90, size: 0.001, symbol: 'EURUSD' }],
    pendingOrders: [
      { id: 'pending-one', type: 'buy', orderType: 'limit', entryPrice: 99, sl: 90, tp: 110, size: 0.001, riskAmount: 100, symbol: 'EURUSD' },
      { id: 'pending-two', type: 'buy', orderType: 'limit', entryPrice: 98, sl: 89, tp: 111, size: 0.001, riskAmount: 100, symbol: 'EURUSD' },
    ],
  });
  try {
    useStore.getState().stepForward();
    const state = useStore.getState();
    assert.equal(state.pendingOrders.length, 0);
    assert.equal(state.positions.length, 3);
    assert.ok(state.positions.some(position => position.id === 'pending-one'));
    assert.ok(state.positions.some(position => position.id === 'pending-two'));
  } finally { restore(); }
});

test('market execution on a 15m chart uses the latest replayed 1m close', () => {
  const rawData = Array.from({ length: 31 }, (_, i) => ({
    time: i * 60, open: 1 + i / 10000, high: 1.01 + i / 10000,
    low: 0.99 + i / 10000, close: 1 + i / 10000,
  }));
  const restore = configureStore({
    rawData,
    displayData: [],
    currentIndex: 14,
    timeframe: 15,
    contractSpecs: { EURUSD: { contractSize: 100000, quoteToAccountRate: 1 } },
  });
  try {
    useStore.setState({ displayData: rawData.reduce((acc, candle, i) => {
      const bucket = Math.floor(candle.time / 900) * 900;
      const last = acc[acc.length - 1];
      if (!last || last.time !== bucket) acc.push({ time: bucket, open: candle.open, high: candle.high, low: candle.low, close: candle.close, volume: 0 });
      else { last.high = Math.max(last.high, candle.high); last.low = Math.min(last.low, candle.low); last.close = candle.close; }
      return acc;
    }, []) });
    useStore.getState().placeOrder({
      side: 'buy', type: 'market', riskPercent: 1,
      entryPrice: 999, slPrice: 0.99, tpPrice: 1.1, riskAmount: 100,
    });
    const position = useStore.getState().positions[0];
    assert.ok(position);
    assert.equal(position.entryPrice, rawData[14].close);
    assert.equal(position.openTime, rawData[14].time);
  } finally { restore(); }
});


test('15m Next Bar processes the next 15m bucket from its first 1m candle', () => {
  const rawData = Array.from({ length: 31 }, (_, i) => ({
    time: i * 60,
    open: 100,
    high: 101,
    low: i === 15 ? 98 : 99.5,
    close: 100,
  }));
  const restore = configureStore({
    gameStarted: true,
    timeframe: 15,
    currentIndex: 14,
    rawData,
    positions: [{
      id: '15m-position', type: 'buy', entryPrice: 100, sl: 99, tp: 105,
      size: 0.001, symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    const state = useStore.getState();
    assert.equal(state.tradeHistory.length, 1);
    assert.equal(state.tradeHistory[0].reason, 'SL');
    assert.equal(state.tradeHistory[0].closeTime, rawData[15].time);
    assert.equal(state.currentIndex, 29);
  } finally { restore(); }
});

test('switching between 1m and 15m preserves the exact 1m replay cursor', () => {
  const rawData = Array.from({ length: 46 }, (_, i) => ({
    time: i * 60, open: 1, high: 2, low: 0.5, close: 1.5,
  }));
  const restore = configureStore({ rawData, currentIndex: 14, timeframe: 1 });
  try {
    useStore.getState().setTimeframe(15);
    assert.equal(useStore.getState().currentIndex, 14);
    useStore.getState().setTimeframe(1);
    assert.equal(useStore.getState().currentIndex, 14);
  } finally { restore(); }
});


test('1m replay advances exactly one source candle even when timestamps cross a large date gap', () => {
  const rawData = [
    { time: 60, open: 100, high: 101, low: 99, close: 100 },
    { time: 60 + 30 * 86400, open: 200, high: 201, low: 199, close: 200 },
    { time: 60 + 30 * 86400 + 60, open: 201, high: 202, low: 200, close: 201 },
  ];
  const restore = configureStore({ gameStarted: true, timeframe: 1, currentIndex: 0, rawData });
  try {
    useStore.getState().stepForward();
    assert.equal(useStore.getState().currentIndex, 1);
    assert.equal(useStore.getState().rawData[useStore.getState().currentIndex].close, 200);
  } finally { restore(); }
});

test('5m replay advances one timestamp-aligned candle bucket across missing-minute gaps', () => {
  const rawData = [
    { time: 60, open: 100, high: 101, low: 99, close: 100 },
    { time: 120, open: 100, high: 102, low: 99, close: 101 },
    { time: 180, open: 101, high: 103, low: 100, close: 102 },
    { time: 300, open: 102, high: 104, low: 101, close: 103 },
    { time: 900, open: 103, high: 105, low: 102, close: 104 },
    { time: 960, open: 104, high: 106, low: 103, close: 105 },
  ];
  const restore = configureStore({ gameStarted: true, timeframe: 5, currentIndex: 0, rawData });
  try {
    useStore.getState().stepForward();
    assert.equal(useStore.getState().currentIndex, 2);
    useStore.getState().stepForward();
    assert.equal(useStore.getState().currentIndex, 3);
  } finally { restore(); }
});


test('autoplay minute mode advances one source candle while the chart is set to 15m', () => {
  const rawData = Array.from({ length: 40 }, (_, i) => ({
    time: i * 60, open: 100 + i, high: 101 + i, low: 99 + i, close: 100.5 + i,
  }));
  const restore = configureStore({ gameStarted: true, timeframe: 15, currentIndex: 14, rawData });
  try {
    useStore.getState().stepForward('minute', 1);
    assert.equal(useStore.getState().currentIndex, 15);
    assert.equal(useStore.getState().rawData[15].close, 115.5);
    useStore.getState().stepForward('minute', 5);
    assert.equal(useStore.getState().currentIndex, 20);
  } finally { restore(); }
});

test('new backtest starts with the complete preceding market day as chart context', () => {
  const original = useStore.getState();
  const dayStart = Math.floor(Date.UTC(2026, 0, 2) / 1000) - 3 * 3600;
  const candles = [
    { time: dayStart - 86400, open: 1, high: 1.1, low: 0.9, close: 1 },
    { time: dayStart - 43200, open: 1, high: 1.2, low: 0.95, close: 1.1 },
    { time: dayStart - 60, open: 1.1, high: 1.2, low: 1, close: 1.15 },
    { time: dayStart, open: 1.15, high: 1.25, low: 1.1, close: 1.2 },
    { time: dayStart + 60, open: 1.2, high: 1.3, low: 1.15, close: 1.25 },
  ];
  try {
    useStore.setState({
      symbol: 'TEST', timezone: 'UTC+3', timeframe: 1,
      allRawData: candles, allRawDataBySymbol: { TEST: candles },
    });
    useStore.getState().startGame(dayStart, dayStart + 3600, {
      startingBalance: 10000, maxRiskPerTrade: 1, maxDailyLoss: 5, maxDrawdown: 10,
    });
    const state = useStore.getState();
    assert.equal(state.rawData.length, 5);
    assert.equal(state.currentIndex, 3);
    assert.equal(state.rawData[state.currentIndex].time, dayStart);
    assert.equal(state.gamePeriod.from, dayStart);
  } finally {
    useStore.setState(original, true);
  }
});

test('when CSV begins on the selected start date, its first day becomes context and replay starts on the next data day', () => {
  const original = useStore.getState();
  const firstDayStart = Math.floor(Date.UTC(2026, 0, 2) / 1000) - 3 * 3600;
  const secondDayStart = firstDayStart + 86400;
  const candles = [
    { time: firstDayStart, open: 1, high: 1.1, low: 0.9, close: 1 },
    { time: firstDayStart + 43200, open: 1, high: 1.2, low: 0.95, close: 1.1 },
    { time: secondDayStart, open: 1.1, high: 1.2, low: 1, close: 1.15 },
    { time: secondDayStart + 60, open: 1.15, high: 1.25, low: 1.1, close: 1.2 },
  ];
  try {
    useStore.setState({
      symbol: 'TEST', timezone: 'UTC+3', timeframe: 1,
      allRawData: candles, allRawDataBySymbol: { TEST: candles },
    });
    useStore.getState().startGame(firstDayStart, secondDayStart + 3600, {
      startingBalance: 10000, maxRiskPerTrade: 1, maxDailyLoss: 5, maxDrawdown: 10,
    });
    const state = useStore.getState();
    assert.equal(state.rawData.length, 4);
    assert.equal(state.currentIndex, 2);
    assert.equal(state.rawData[state.currentIndex].time, secondDayStart);
    assert.equal(state.gamePeriod.from, secondDayStart);
  } finally {
    useStore.setState(original, true);
  }
});

test('custom CSV import keeps UTC+3 timestamps unchanged', () => {
  const original = useStore.getState();
  const candles = [
    { time: 1767225600, open: 1.1, high: 1.2, low: 1.0, close: 1.15, volume: 0 },
    { time: 1767225660, open: 1.15, high: 1.25, low: 1.1, close: 1.2, volume: 0 },
  ];
  try {
    useStore.setState({ timezone: 'UTC+3' });
    useStore.getState().setCustomSymbolData('TEST', candles, {
      contractSize: 100000, tickSize: 0.00001, precision: 5,
    });
    const state = useStore.getState();
    assert.equal(state.symbol, 'TEST');
    assert.deepEqual(state.rawData.map(candle => candle.time), candles.map(candle => candle.time));
    assert.deepEqual(state.allRawData.map(candle => candle.time), candles.map(candle => candle.time));
  } finally {
    useStore.setState(original, true);
  }
});


test('moves stop to breakeven at the configured R trigger', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 100.5, low: 99.5, close: 100 },
      { time: 120, open: 100, high: 101, low: 99.5, close: 100.5 },
      { time: 180, open: 100.5, high: 101, low: 100, close: 100.5 },
    ],
    positions: [{
      id: 'be-half-r', type: 'buy', entryPrice: 100, sl: 98, tp: 106,
      size: 0.001, initialSize: 0.001, initialRiskDistance: 2,
      breakevenEnabled: true, breakevenTriggerR: 0.5, breakevenDone: false,
      symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    const position = useStore.getState().positions[0];
    assert.equal(position.sl, 100);
    assert.equal(position.breakevenDone, true);
  } finally { restore(); }
});

test('takes a configured partial profit once and includes it in final trade P&L', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 100.5, low: 99.5, close: 100 },
      { time: 120, open: 100, high: 102.2, low: 99.5, close: 102 },
      { time: 180, open: 102, high: 104.5, low: 101.5, close: 104 },
    ],
    positions: [{
      id: 'partial-50', type: 'buy', entryPrice: 100, sl: 98, tp: 104,
      size: 0.001, initialSize: 0.001, initialRiskDistance: 2,
      partialTakeProfitEnabled: true, partialTriggerR: 1,
      partialClosePercent: 50, partialTakeProfitDone: false,
      realizedPnl: 0, riskAmount: 200, symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    let state = useStore.getState();
    assert.equal(state.positions.length, 1);
    assert.equal(state.positions[0].size, 0.0005);
    assert.equal(state.positions[0].partialTakeProfitDone, true);
    assert.equal(state.positions[0].partialClosePrice, 102);
    assert.equal(state.positions[0].realizedPnl, 100);
    assert.equal(state.balance, 10100);

    useStore.getState().stepForward();
    state = useStore.getState();
    assert.equal(state.positions.length, 0);
    assert.equal(state.tradeHistory.length, 1);
    assert.equal(state.tradeHistory[0].reason, 'TP');
    assert.equal(state.tradeHistory[0].size, 0.001);
    assert.equal(state.tradeHistory[0].remainingSizeAtExit, 0.0005);
    assert.equal(state.tradeHistory[0].realizedPartialPnl, 100);
    assert.equal(state.tradeHistory[0].pnl, 300);
    assert.equal(state.balance, 10300);
  } finally { restore(); }
});

test('daily loss breach closes floating positions and records them in trade history', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 101, low: 99.5, close: 100 },
      { time: 120, open: 100, high: 101, low: 98, close: 99.5 },
    ],
    currentIndex: 0,
    rules: { maxRiskPerTrade: 1, maxDailyLoss: 1.5, maxDrawdown: 99, propFirmEnabled: true },
    dailyLoss: { day: '1970-01-01', dayStartBalance: 10000 },
    positions: [{
      id: 'floating-loss-1', type: 'buy', entryPrice: 100, sl: 90, tp: 120,
      size: 0.001, initialSize: 0.001, symbol: 'EURUSD', openTime: 60,
      riskAmount: 1000, realizedPnl: 0,
    }],
    pendingOrders: [{
      id: 'pending-after-breach', type: 'buy', orderType: 'limit',
      entryPrice: 95, sl: 90, tp: 110, size: 0.001, symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    const state = useStore.getState();
    assert.equal(state.gameState.isOver, true);
    assert.equal(state.gameState.reason, 'daily_loss');
    assert.equal(state.tradeHistory.length, 1);
    assert.equal(state.tradeHistory[0].reason, 'DAILY_LOSS');
    assert.equal(state.tradeHistory[0].exitPrice, 98);
    assert.equal(state.tradeHistory[0].pnl, -200);
    assert.equal(state.balance, 9800);
    assert.equal(state.positions.length, 0);
    assert.equal(state.pendingOrders.length, 0);
  } finally { restore(); }
});


test('Jump to Session advances to the next real session candle across missing dates', () => {
  const at = (value) => Math.floor(Date.parse(`${value}Z`) / 1000) - 3 * 3600;
  const restore = configureStore({
    gameStarted: true,
    currentIndex: 0,
    timezone: 'UTC+3',
    rawData: [
      { time: at('2026-01-02T10:59:00'), open: 1, high: 1, low: 1, close: 1 },
      { time: at('2026-01-03T10:59:00'), open: 1, high: 1, low: 1, close: 1 },
      { time: at('2026-01-03T11:07:00'), open: 1, high: 1, low: 1, close: 1 },
    ],
    sessionTimes: { asian: 3, london: 11, newyork: 16 },
    sessionEndTimes: { asian: 8, london: 13, newyork: 18 },
  });
  try {
    const previousRecenter = useStore.getState().recenterToken;
    const index = useStore.getState().jumpToSession('london');
    assert.equal(index, 2);
    assert.equal(useStore.getState().currentIndex, 2);
    assert.equal(useStore.getState().recenterToken, previousRecenter + 1);
    assert.equal(useStore.getState().isPlaying, false);
    assert.equal(useStore.getState().sessionJumpNotice, null);
  } finally { restore(); }
});

test('saved backtest restore reinstates replay cursor, market data, trades and chart drawings', () => {
  const restore = configureStore();
  try {
    const rawData = [
      { time: 60, open: 100, high: 101, low: 99, close: 100 },
      { time: 120, open: 101, high: 102, low: 100, close: 101 },
      { time: 180, open: 102, high: 103, low: 101, close: 102 },
    ];
    const snapshot = {
      symbol: 'EURUSD',
      timezone: 'UTC+3',
      timeframe: 5,
      rawData,
      allRawData: rawData,
      currentIndex: 1,
      gamePeriod: { from: 60, to: 180 },
      rules: { startingBalance: 50000, maxRiskPerTrade: 1, maxDailyLoss: 5, maxDrawdown: 10 },
      balance: 51250,
      peakBalance: 51500,
      positions: [{ id: 'open-1', type: 'buy', entryPrice: 100, sl: 99, tp: 104, size: 0.01 }],
      pendingOrders: [{ id: 'pending-1', type: 'sell', entryPrice: 103, sl: 104, tp: 101, size: 0.01 }],
      tradeHistory: [{ id: 'closed-1', pnl: 250, closeTime: 60 }],
      drawings: [{ id: 'drawing-1', type: 'horizontal', points: [{ time: 120, price: 101 }] }],
      chartDrawings: { main: [{ id: 'chart-drawing-1', type: 'rectangle', points: [] }] },
      sessionTimes: { asian: 3, london: 11, newyork: 16 },
      sessionEndTimes: { asian: 8, london: 13, newyork: 18 },
      contractSpec: { contractSize: 100000, quoteToAccountRate: 1 },
    };
    assert.equal(useStore.getState().restoreBacktestSession(snapshot), true);
    const state = useStore.getState();
    assert.equal(state.currentIndex, 1);
    assert.equal(state.rawData.length, 3);
    assert.equal(state.displayData.length > 0, true);
    assert.equal(state.balance, 51250);
    assert.equal(state.positions[0].id, 'open-1');
    assert.equal(state.pendingOrders[0].id, 'pending-1');
    assert.equal(state.tradeHistory[0].id, 'closed-1');
    assert.equal(state.drawings[0].id, 'drawing-1');
    assert.equal(state.chartDrawings.main[0].id, 'chart-drawing-1');
    assert.equal(state.isPlaying, false);
    assert.equal(state.gameStarted, true);
  } finally { restore(); }
});

test('blocks symbol switching while positions or pending orders are active', () => {
  const restore = configureStore({
    allRawDataBySymbol: {
      EURUSD: [{ time: 60, open: 1, high: 1.1, low: 0.9, close: 1 }],
      GBPUSD: [{ time: 60, open: 1.2, high: 1.3, low: 1.1, close: 1.2 }],
    },
    positions: [{ id: 'open-eur', type: 'buy', entryPrice: 1, sl: 0.9, tp: 1.2, size: 0.01, symbol: 'EURUSD' }],
  });
  try {
    useStore.getState().setSymbol('GBPUSD');
    const state = useStore.getState();
    assert.equal(state.symbol, 'EURUSD');
    assert.equal(state.positions[0].symbol, 'EURUSD');
    assert.match(state.symbolWarning.message, /Close all open positions/);
  } finally { restore(); }
});

test('period end closes remaining positions at the final close and cancels pending orders', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 101, low: 99, close: 100 },
      { time: 120, open: 100, high: 102, low: 99, close: 101 },
    ],
    positions: [{
      id: 'end-position', type: 'buy', entryPrice: 100, sl: 95, tp: 110,
      size: 0.001, symbol: 'EURUSD',
    }],
    pendingOrders: [{
      id: 'end-pending', type: 'buy', orderType: 'limit', entryPrice: 90,
      sl: 89, tp: 95, size: 0.001, riskAmount: 100, symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    const state = useStore.getState();
    assert.equal(state.gameState.reason, 'period_end');
    assert.equal(state.positions.length, 0);
    assert.equal(state.pendingOrders.length, 0);
    assert.equal(state.tradeHistory.length, 1);
    assert.equal(state.tradeHistory[0].reason, 'PERIOD_END');
    assert.equal(state.tradeHistory[0].exitPrice, 101);
    assert.equal(state.balance, 10100);
  } finally { restore(); }
});

test('manual close that breaches drawdown liquidates every other position and pending order', () => {
  const restore = configureStore({
    rawData: [{ time: 60, open: 99, high: 100, low: 98, close: 99 }],
    rules: { maxRiskPerTrade: 1, maxDailyLoss: 5, maxDrawdown: 1, propFirmEnabled: true },
    dailyLoss: { day: null, dayStartBalance: 10000 },
    positions: [
      { id: 'manual-close', type: 'buy', entryPrice: 100, sl: 95, tp: 110, size: 0.001, symbol: 'EURUSD' },
      { id: 'remaining-loss', type: 'buy', entryPrice: 100.5, sl: 95, tp: 110, size: 0.001, symbol: 'EURUSD' },
    ],
    pendingOrders: [{ id: 'must-cancel', type: 'buy', orderType: 'limit', entryPrice: 98, sl: 95, tp: 102, size: 0.001, symbol: 'EURUSD' }],
  });
  try {
    useStore.getState().closePosition('manual-close');
    const state = useStore.getState();
    assert.equal(state.gameState.reason, 'drawdown');
    assert.equal(state.positions.length, 0);
    assert.equal(state.pendingOrders.length, 0);
    assert.equal(state.tradeHistory.length, 2);
    assert.ok(state.tradeHistory.some(trade => trade.reason === 'MANUAL'));
    assert.ok(state.tradeHistory.some(trade => trade.reason === 'DRAWDOWN'));
    assert.equal(state.balance, 9750);
  } finally { restore(); }
});

test('newly filled pending positions are marked at the candle close for equity checks', () => {
  const restore = configureStore({
    gameStarted: true,
    rawData: [
      { time: 60, open: 100, high: 101, low: 99, close: 100 },
      { time: 120, open: 100, high: 101, low: 98, close: 100 },
      { time: 180, open: 100, high: 101, low: 99, close: 100 },
    ],
    pendingOrders: [{
      id: 'close-mark', type: 'buy', orderType: 'limit', entryPrice: 99,
      sl: 90, tp: 110, size: 0.001, riskAmount: 900, symbol: 'EURUSD',
    }],
  });
  try {
    useStore.getState().stepForward();
    assert.equal(useStore.getState().positions.length, 1);
    assert.equal(useStore.getState().peakBalance, 10100);
  } finally { restore(); }
});

test('trade screenshots retain only drawings from the chart where the trade was opened', () => {
  const restore = configureStore({
    rawData: [{ time: 60, open: 100, high: 101, low: 99, close: 100 }],
    activeChartId: 'mini-1',
    chartDrawings: {
      'mini-1': [{ id: 'mini-one-drawing', type: 'horizontal', points: [{ time: 60, price: 100 }] }],
      'mini-2': [{ id: 'mini-two-drawing', type: 'horizontal', points: [{ time: 60, price: 101 }] }],
    },
    positions: [{
      id: 'mini-trade', type: 'buy', entryPrice: 100, sl: 99, tp: 102,
      size: 0.001, symbol: 'EURUSD', chartId: 'mini-1',
    }],
  });
  try {
    useStore.getState().closePosition('mini-trade');
    const snapshot = useStore.getState().tradeHistory[0].drawingSnapshot;
    assert.deepEqual(Object.keys(snapshot.chartDrawings), ['mini-1']);
    assert.equal(snapshot.chartDrawings['mini-1'][0].id, 'mini-one-drawing');
    assert.equal(snapshot.drawings.length, 0);
  } finally { restore(); }
});

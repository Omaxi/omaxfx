import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAnalyticsPrintHtml } from './analyticsPdf.js';

const base = {
  traderName: 'PDF regression',
  symbol: 'XAUUSD',
  startBalance: 10000,
  balance: 10020,
  timezone: 'UTC+3',
  backtestRange: { from: '11/02, 02:00', to: '11/02, 03:00', elapsed: 'Elapsed: 1h' },
  trades: [],
  metrics: {
    netPnl: 20, returnPct: 0.2, totalTrades: 0, wins: 0, losses: 0, breakeven: 0,
    winRate: 0, grossProfit: 0, grossLoss: 0, avgWin: 0, avgLoss: 0, avgRatio: 0,
    profitFactor: 0, averageR: 0, maxClosedDrawdown: 0, largestWin: 0, largestLoss: 0,
    maxWins: 0, maxLosses: 0, currentStreak: '0 flat', longTrades: 0, longWinRate: 0,
    shortTrades: 0, shortWinRate: 0, maxBalance: 10020,
  },
  dailyEntries: [],
  screenshots: {},
};

test('builds the analytics PDF when the trade-by-trade curve contains a drawdown', () => {
  const html = buildAnalyticsPrintHtml({
    ...base,
    curve: [
      { timestamp: 1793600400, label: '11-02 02:00', pnl: 100, benchmarkPnl: 20 },
      { timestamp: 1793601000, label: '11-02 02:10', pnl: -50, benchmarkPnl: 35 },
      { timestamp: 1793601600, label: '11-02 02:20', pnl: 20, benchmarkPnl: 55 },
    ],
  });

  assert.match(html, /Max DD/);
  assert.match(html, /<title>PDF regression - Performance Reports<\/title>/);
  assert.doesNotMatch(html, /class="report-title"/);
  assert.match(html, /<header class="cover"><h1>PDF regression - Performance Reports<\/h1>/);
  assert.doesNotMatch(html, /Trading statistics|Full performance metrics|metric-value/);
  assert.match(html, /Trading calendar · All active months/);
  assert.doesNotMatch(html, /Expectancy &amp; Profit Factor/);
  assert.match(html, /Winners and Losers/);
  assert.doesNotMatch(html, /Performance by side/);
  assert.match(html, /Performance by day/);
  assert.match(html, /Performance by month/);
  assert.doesNotMatch(html, /Performance by session/);
  assert.match(html, /month-histogram/);
  assert.match(html, /month-hist-bar/);
  assert.doesNotMatch(html, /month-grid|month-cell/);
  assert.match(html, /top-metrics/);
  assert.match(html, /summary-card b\.gain/);
  assert.match(html, /summary-card b\.loss/);
  assert.match(html, /size:A4 portrait/);
  assert.match(html, /equityBlueFill/);
  assert.match(html, /drawdownFill/);
  assert.match(html, /stop-color="#2563eb"/);
  assert.match(html, /stroke="#2563eb" stroke-width="3"/);
  // Max DD belongs beside the chart title, not inside the SVG plot.
  assert.match(html, /curve-dd-badge/);
  const equitySvg = html.match(/<svg[\s\S]*?<\/svg>/)?.[0] || '';
  assert.doesNotMatch(equitySvg, /Max DD/);
  assert.doesNotMatch(html, /Buy &amp; Hold|benchmarkPnl|benchmark curve/i);
  assert.doesNotMatch(html, /Use your browser's Print dialog/);
  assert.match(html, /Profit and loss · Over time/);
});


test('uses semantic colors for report metrics and the daily trade journal', () => {
  const html = buildAnalyticsPrintHtml({
    ...base,
    trades: [{
      id: 'trade-color-test', symbol: 'XAUUSD', type: 'buy', pnl: 50,
      openTime: 1793600400, closeTime: 1793601000,
      entryPrice: 3900, exitPrice: 3901, sl: 3898, tp: 3904,
      size: 0.1, riskAmount: 20, reason: 'TP',
    }],
    dailyEntries: [['2026-11-02', { pnl: 50, trades: 1, wins: 1 }]],
    curve: [{ timestamp: 1793601000, label: '11-02 02:10', pnl: 50 }],
  });

  assert.doesNotMatch(html, /class="eyebrow"/);
  assert.doesNotMatch(html, /Full performance metrics|Starting balance|Final balance|Peak closed balance/);
  assert.match(html, /summary-card b\.gain/);
  assert.match(html, /summary-card b\.loss/);
  assert.match(html, /journal-value gain/);
  assert.match(html, /journal-value loss/);
  assert.match(html, /journal-value warn/);
  assert.match(html, /trade-side buy/);
});

test('builds the analytics PDF when no drawdown exists', () => {
  const html = buildAnalyticsPrintHtml({
    ...base,
    curve: [
      { timestamp: 1793600400, label: '11-02 02:00', pnl: 10 },
      { timestamp: 1793601000, label: '11-02 02:10', pnl: 20 },
    ],
  });

  assert.match(html, /Profit and loss · Over time/);
});


test('exports a consistently professional white report regardless of the application theme', () => {
  const html = buildAnalyticsPrintHtml({
    ...base,
    curve: [{ timestamp: 1793600400, label: '11-02 02:00', pnl: 0, benchmarkPnl: 0 }],
  });

  assert.ok(html.includes('@page{size:A4 portrait;margin:12mm 12mm 13mm;background:#ffffff}'));
  assert.ok(html.includes('html,body{background:#f4f7fb;color:#172033;color-scheme:light'));
  assert.ok(html.includes('.summary-card{background:#fff'));
  assert.ok(html.includes('.dashboard-panel,.curve{background:#fff'));
  assert.ok(html.includes('.curve svg{display:block;width:100%;max-width:920px'));
  assert.ok(html.includes('color-scheme:light!important'));
});


test('numbers trade screenshots sequentially across dates, not from one on each day', () => {
  const trades = [
    { id: 'trade-1', symbol: 'XAUUSD', type: 'buy', pnl: 10, openTime: 1793600400, closeTime: 1793601000 },
    { id: 'trade-2', symbol: 'XAUUSD', type: 'sell', pnl: -5, openTime: 1793686800, closeTime: 1793687400 },
    { id: 'trade-3', symbol: 'XAUUSD', type: 'buy', pnl: 15, openTime: 1793688000, closeTime: 1793688600 },
  ];
  const html = buildAnalyticsPrintHtml({
    ...base,
    trades,
    dailyEntries: [
      ['2026-11-02', { pnl: 10, trades: 1, wins: 1 }],
      ['2026-11-03', { pnl: 10, trades: 2, wins: 1 }],
    ],
    curve: [
      { timestamp: 1793601000, label: '11-02 02:10', pnl: 10 },
      { timestamp: 1793687400, label: '11-03 02:10', pnl: 5 },
      { timestamp: 1793688600, label: '11-03 02:30', pnl: 20 },
    ],
  });

  assert.match(html, /Trade #1/);
  assert.match(html, /Trade #2/);
  assert.match(html, /Trade #3/);
  assert.equal((html.match(/Trade #1/g) || []).length, 1);
  assert.equal((html.match(/Trade #2/g) || []).length, 1);
  assert.equal((html.match(/Trade #3/g) || []).length, 1);
});


test('uses the user-selected PDF calendar cell width and height', () => {
  const html = buildAnalyticsPrintHtml({
    ...base,
    dailyEntries: [['2026-11-02', { pnl: 10, trades: 1, wins: 1 }]],
    calendarCellWidthMm: 27,
    calendarCellHeightMm: 11,
    curve: [],
  });
  assert.match(html, /--calendar-cell-width:27mm;--calendar-cell-height:11mm/);
  assert.match(html, /grid-template-rows:repeat\(6,var\(--calendar-cell-height,13mm\)\)/);
});


test('centers the fixed-width calendar and weekly summaries as one group', () => {
  const html = buildAnalyticsPrintHtml({ ...base, dailyEntries: [['2026-11-02', { pnl: 10, trades: 1, wins: 1 }]], curve: [] });
  assert.match(html, /\.month-content\{display:flex;justify-content:center;align-items:flex-start;gap:0;width:100%/);
  assert.match(html, /\.calendar-main\{flex:0 0 calc\(var\(--calendar-cell-width,23mm\)\*7\)/);
  assert.match(html, /\.week-summary\{flex:0 0 74px;width:74px/);
});

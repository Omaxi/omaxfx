import { useState, useEffect, useRef } from 'react';
import { useStore, INITIAL_BALANCE } from '../store';
import { fmtMoney } from '../utils/format';
import { X, TrendingUp, TrendingDown, CalendarDays, ChevronLeft, ChevronRight, BarChart3, Target, Activity, Award, Download } from 'lucide-react';
import TradeDayModal from './TradeDayModal';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { getTradeScreenshot, renderTradeScreenshot, saveTradeScreenshot } from '../utils/tradeScreenshots';
import { buildAnalyticsPrintHtml, writeAnalyticsPrintWindow } from '../utils/analyticsPdf';

const money = (value) => `$${fmtMoney(Math.abs(value), 0)}`;
const MARKET_TZ_OFFSET_SECONDS = 3 * 60 * 60;
const marketDate = (unix) => {
  const value = Number(unix);
  const seconds = Math.abs(value) > 1e12 ? value / 1000 : value;
  return new Date((seconds + MARKET_TZ_OFFSET_SECONDS) * 1000);
};
const marketMonth = (unix) => {
  const date = marketDate(unix);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), 1);
};
const dateKey = (unix) => {
  if (!unix) return '';
  const d = marketDate(unix);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
};
const dayLabel = (key) => Number(key.slice(-2));
const fmtPct = (value) => `${value.toFixed(1)}%`;

export default function AnalyticsModal() {
  const store = useStore();
  const { isAnalyticsOpen, closeAnalytics } = store;
  const tradeHistory = store.tradeHistory;
  const balance = store.balance;
  const rules = store.rules;
  const sessionTimes = store.sessionTimes || {};
  const sessionEndTimes = store.sessionEndTimes || {};
  const rawData = store.rawData;
  const currentIndex = store.currentIndex;
  const sessionId = store.sessionId;
  const timeframe = store.timeframe;
  const uiMode = store.uiMode;
  const screenshotCandles = rawData.length ? rawData : (store.allRawDataBySymbol?.[store.symbol] || []);
  const [selectedDate, setSelectedDate] = useState(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [monthCursor, setMonthCursor] = useState(() => {
    const marketTime = rawData?.[currentIndex]?.time;
    const latest = tradeHistory.reduce((value, trade) => Math.max(value, Number(trade.closeTime || trade.openTime || 0)), 0);
    return marketMonth(marketTime || latest || Date.now() / 1000);
  });
  const initializedMonthForOpen = useRef(false);
  useEffect(() => {
    if (!isAnalyticsOpen) {
      initializedMonthForOpen.current = false;
      return;
    }
    // Wait for the selected market dataset to finish loading. Initialize once
    // per open so later manual calendar navigation is not overwritten.
    if (initializedMonthForOpen.current) return;
    const marketTime = rawData?.[currentIndex]?.time;
    const latestTradeTime = tradeHistory.reduce((latest, trade) => Math.max(latest, Number(trade.closeTime || trade.openTime || 0)), 0);
    const timestamp = marketTime || latestTradeTime;
    if (!timestamp) return;
    setMonthCursor(marketMonth(timestamp));
    setSelectedDate(null);
    initializedMonthForOpen.current = true;
  }, [isAnalyticsOpen, rawData, currentIndex, tradeHistory]);

  if (!isAnalyticsOpen) return null;

  const startBalance = rules?.startingBalance ?? INITIAL_BALANCE;
  const trades = [...tradeHistory].sort((a, b) => (a.closeTime || a.openTime || 0) - (b.closeTime || b.openTime || 0));
  const wins = trades.filter(t => t.pnl > 0);
  const losses = trades.filter(t => t.pnl < 0);
  const breakeven = trades.filter(t => t.pnl === 0);
  const netPnl = trades.reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);
  const grossProfit = wins.reduce((sum, t) => sum + t.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((sum, t) => sum + t.pnl, 0));
  const winRate = trades.length ? wins.length / trades.length * 100 : 0;
  const avgWin = wins.length ? grossProfit / wins.length : 0;
  const avgLoss = losses.length ? grossLoss / losses.length : 0;
  const avgRatio = avgLoss ? avgWin / avgLoss : 0;
  const profitFactor = grossLoss ? grossProfit / grossLoss : grossProfit ? Infinity : 0;
  const largestWin = wins.length ? Math.max(...wins.map(t => t.pnl)) : 0;
  const largestLoss = losses.length ? Math.min(...losses.map(t => t.pnl)) : 0;

  let maxWins = 0, maxLosses = 0, streakWins = 0, streakLosses = 0;
  trades.forEach(t => {
    if (t.pnl > 0) { streakWins++; streakLosses = 0; maxWins = Math.max(maxWins, streakWins); }
    else if (t.pnl < 0) { streakLosses++; streakWins = 0; maxLosses = Math.max(maxLosses, streakLosses); }
    else { streakWins = 0; streakLosses = 0; }
  });
  const latestTrade = trades[trades.length - 1];
  let currentTradeStreak = 0;
  if (latestTrade) {
    const sign = Math.sign(latestTrade.pnl);
    for (let i = trades.length - 1; i >= 0 && Math.sign(trades[i].pnl) === sign && sign !== 0; i--) currentTradeStreak++;
  }

  const daily = {};
  trades.forEach(t => {
    const key = dateKey(t.closeTime || t.openTime);
    if (!key) return;
    if (!daily[key]) daily[key] = { pnl: 0, trades: 0, wins: 0 };
    daily[key].pnl += Number(t.pnl) || 0;
    daily[key].trades++;
    if (t.pnl > 0) daily[key].wins++;
  });
  const dailyEntries = Object.entries(daily).sort(([a], [b]) => a.localeCompare(b));
  let cumulative = 0;
  const curve = trades.map((trade, index) => {
    cumulative += Number(trade.pnl) || 0;
    const timestamp = Number(trade.closeTime || trade.openTime || 0);
    const date = dateKey(timestamp);
    const time = marketDate(timestamp);
    const hh = String(time.getUTCHours()).padStart(2, '0');
    const mm = String(time.getUTCMinutes()).padStart(2, '0');
    return { date, timestamp, tradeNumber: index + 1, pnl: cumulative, label: date.slice(5) + ' ' + hh + ':' + mm };
  });

  // Plot cumulative realized R when every closed trade has a recorded initial
  // risk amount. Keep the original currency curve intact for the PDF report.
  const hasCompleteRData = trades.length > 0 && trades.every(trade =>
    Number.isFinite(Number(trade.riskAmount)) && Number(trade.riskAmount) > 0
  );
  let cumulativeR = 0;
  const equityCurve = hasCompleteRData
    ? trades.map((trade, index) => {
        cumulativeR += Number(trade.pnl) / Number(trade.riskAmount);
        return { tradeNumber: index + 1, equity: cumulativeR, pnl: Number(trade.pnl) || 0 };
      })
    : curve.map(point => ({ tradeNumber: point.tradeNumber, equity: point.pnl, pnl: point.pnl }));
  const equityUnit = hasCompleteRData ? 'R' : '
  const month = monthCursor.getMonth();
  const monthName = monthCursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: 42 }, (_, i) => {
    const day = i - firstWeekday + 1;
    if (day < 1 || day > daysInMonth) return null;
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { day, key, ...(daily[key] || { pnl: 0, trades: 0, wins: 0 }) };
  });
  const weeks = Array.from({ length: 6 }, (_, week) => {
    const row = cells.slice(week * 7, week * 7 + 7).filter(Boolean);
    return { pnl: row.reduce((s, d) => s + d.pnl, 0), trades: row.reduce((s, d) => s + d.trades, 0), days: row.filter(d => d.trades).length };
  });
  const monthlyTrades = cells.filter(Boolean).reduce((s, d) => s + d.trades, 0);
  const monthlyPnl = cells.filter(Boolean).reduce((s, d) => s + d.pnl, 0);
  const activeDays = cells.filter(d => d?.trades).length;

  const longTrades = trades.filter(t => t.type === 'buy');
  const shortTrades = trades.filter(t => t.type === 'sell');
  const longWins = longTrades.filter(t => t.pnl > 0).length;
  const shortWins = shortTrades.filter(t => t.pnl > 0).length;
  const sessionPerformance = [
    { key: 'asian', label: 'Asia' },
    { key: 'london', label: 'London' },
    { key: 'newyork', label: 'New York' },
  ].map(session => {
    const start = Number(sessionTimes[session.key] ?? ({ asian: 3, london: 11, newyork: 16 }[session.key]));
    const end = Number(sessionEndTimes[session.key] ?? ({ asian: 8, london: 13, newyork: 18 }[session.key]));
    const sessionTrades = trades.filter(trade => {
      const timestamp = Number(trade.openTime);
      if (!Number.isFinite(timestamp)) return false;
      const marketDateTime = new Date((timestamp + MARKET_TZ_OFFSET_SECONDS) * 1000);
      const hour = marketDateTime.getUTCHours() + marketDateTime.getUTCMinutes() / 60;
      return start < end ? hour >= start && hour < end : start > end ? hour >= start || hour < end : false;
    });
    return {
      ...session,
      trades: sessionTrades.length,
      pnl: sessionTrades.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0),
    };
  }).filter(session => session.trades > 0);
  const bestSession = [...sessionPerformance].sort((a, b) => b.pnl - a.pnl)[0] || null;
  const worstSession = [...sessionPerformance].sort((a, b) => a.pnl - b.pnl)[0] || null;
  let maxBalance = startBalance;
  let runningBalance = startBalance;
  let maxClosedDrawdown = 0;
  trades.forEach(t => {
    runningBalance += t.pnl;
    maxBalance = Math.max(maxBalance, runningBalance);
    if (maxBalance > 0) maxClosedDrawdown = Math.max(maxClosedDrawdown, (maxBalance - runningBalance) / maxBalance * 100);
  });
  const rTrades = trades.filter(t => Number.isFinite(Number(t.riskAmount)) && Number(t.riskAmount) > 0);
  const averageR = rTrades.length
    ? rTrades.reduce((sum, trade) => sum + Number(trade.pnl) / Number(trade.riskAmount), 0) / rTrades.length
    : 0;
  const returnPct = startBalance ? netPnl / startBalance * 100 : 0;
  const monthChange = (offset) => setMonthCursor(new Date(year, month + offset, 1));
  const selectedDayTrades = selectedDate ? trades.filter(t => dateKey(t.closeTime || t.openTime) === selectedDate) : [];
  const goToMarketMonth = () => {
    const marketTime = rawData?.[currentIndex]?.time;
    const latestTradeTime = trades.reduce((latest, trade) => Math.max(latest, trade.closeTime || trade.openTime || 0), 0);
    const timestamp = marketTime || latestTradeTime;
    if (timestamp) setMonthCursor(marketMonth(timestamp));
  };
  // Report the actual active trading session, not the much wider CSV/backtest
  // data-selection window. This prevents inactive calendar days inflating elapsed time.
  const tradeStart = trades.length ? Math.min(...trades.map(t => Number(t.openTime)).filter(Number.isFinite)) : null;
  const tradeEnd = trades.length ? Math.max(...trades.map(t => Number(t.closeTime)).filter(Number.isFinite)) : null;
  const rangeStart = Number.isFinite(tradeStart) ? tradeStart : (rawData[0]?.time ?? screenshotCandles[0]?.time ?? null);
  const rangeEnd = Number.isFinite(tradeEnd) ? tradeEnd : (rawData[rawData.length - 1]?.time ?? screenshotCandles[screenshotCandles.length - 1]?.time ?? null);
  const formatRangeTime = value => value == null ? '—' : marketDate(value).toLocaleString(undefined, {
    timeZone: 'UTC', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const rangeSeconds = rangeStart != null && rangeEnd != null ? Math.max(0, Number(rangeEnd) - Number(rangeStart)) : 0;
  const rangeElapsed = rangeSeconds >= 86400
    ? Math.floor(rangeSeconds / 86400)+'d '+Math.floor(rangeSeconds % 86400 / 3600)+'h '+Math.floor(rangeSeconds % 3600 / 60)+'m'
    : rangeSeconds >= 3600 ? Math.floor(rangeSeconds / 3600)+'h '+Math.floor(rangeSeconds % 3600 / 60)+'m'
    : Math.floor(rangeSeconds / 60)+'m';
  const backtestRange = { from: formatRangeTime(rangeStart), to: formatRangeTime(rangeEnd), elapsed: 'Elapsed: '+rangeElapsed };

  const streakText = latestTrade ? (latestTrade.pnl > 0 ? 'Winning' : latestTrade.pnl < 0 ? 'Losing' : 'Flat') : 'No streak';
  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekdayStats = weekdayNames.map((label, weekday) => {
    const matching = trades.filter(trade => marketDate(trade.closeTime || trade.openTime).getUTCDay() === weekday);
    return { label, trades: matching.length, pnl: matching.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0) };
  });
  const mostActiveWeekday = [...weekdayStats].sort((a, b) => b.trades - a.trades)[0];
  const weekdaysWithTrades = weekdayStats.filter(day => day.trades > 0);
  const mostProfitableWeekday = [...weekdaysWithTrades].sort((a, b) => b.pnl - a.pnl)[0] || null;
  const leastProfitableWeekday = [...weekdaysWithTrades].sort((a, b) => a.pnl - b.pnl)[0] || null;
  const profitableDays = dailyEntries.filter(([, day]) => day.pnl > 0).length;
  const totalActiveDays = dailyEntries.length;
  const averageDurationSeconds = trades.length ? trades.reduce((sum, trade) => {
    const duration = Number(trade.closeTime) - Number(trade.openTime);
    return sum + (Number.isFinite(duration) && duration > 0 ? duration : 0);
  }, 0) / trades.length : 0;
  const averageDurationLabel = averageDurationSeconds >= 3600
    ? Math.floor(averageDurationSeconds / 3600) + 'h ' + Math.floor(averageDurationSeconds % 3600 / 60) + 'm'
    : averageDurationSeconds >= 60 ? Math.floor(averageDurationSeconds / 60) + 'm ' + Math.floor(averageDurationSeconds % 60) + 's' : Math.round(averageDurationSeconds) + ' sec';


  const exportAnalyticsPdf = async () => {
    // The installed desktop app uses Electron's native Save As dialog.
    // Keep the print-window fallback for browser/PWA users.
    const isDesktop = Boolean(window.tradePastDesktop?.isElectron);
    const printWindow = isDesktop ? null : window.open('', '_blank');
    if (!isDesktop && !printWindow) {
      window.alert('The report window was blocked. Allow pop-ups or use the installed desktop app to save the PDF directly.');
      return;
    }
    if (printWindow) printWindow.document.write('<!doctype html><title>Preparing TradePast report</title><body style="font:14px Arial;padding:32px;background:#0b0e11;color:#d5d9e2">Preparing your analytics report and loading trade screenshots…</body>');
    setIsExportingPdf(true);
    try {
      const screenshots = {};
      await Promise.all(trades.map(async trade => {
        const key = String(trade.id);
        // Prefer the immutable image captured at trade close; later drawing edits
        // must not rewrite the historical journal screenshot.
        const saved = await getTradeScreenshot(trade.id, sessionId || 'unsaved-session');
        const image = saved || renderTradeScreenshot(trade, screenshotCandles, timeframe, 'dark', {
          drawings: trade.drawingSnapshot?.drawings || [],
          chartDrawings: trade.drawingSnapshot?.chartDrawings || {},
          pencilStrokes: trade.drawingSnapshot?.pencilStrokes || [],
        });
        if (!saved && image) await saveTradeScreenshot(trade.id, image, sessionId || 'unsaved-session').catch(() => false);
        if (image) screenshots[key] = image;
      }));
      const metrics = {
        netPnl, returnPct, totalTrades: trades.length, wins: wins.length, losses: losses.length,
        breakeven: breakeven.length, winRate, grossProfit, grossLoss, avgWin, avgLoss, avgRatio,
        profitFactor, averageR, maxClosedDrawdown, largestWin, largestLoss, maxWins, maxLosses,
        currentStreak: `${currentTradeStreak} ${streakText.toLowerCase()}`,
        longTrades: longTrades.length, longWinRate: longTrades.length ? longWins / longTrades.length * 100 : 0,
        shortTrades: shortTrades.length, shortWinRate: shortTrades.length ? shortWins / shortTrades.length * 100 : 0,
        bestSession: bestSession ? { label: bestSession.label, pnl: bestSession.pnl, trades: bestSession.trades } : null,
        worstSession: worstSession ? { label: worstSession.label, pnl: worstSession.pnl, trades: worstSession.trades } : null,
        maxBalance,
      };
      const html = buildAnalyticsPrintHtml({
        traderName: store.playerName || 'Trader',
        symbol: store.symbol,
        sessionId,
        startBalance,
        balance,
        timezone: store.timezone || 'UTC+3',
        backtestRange,
        trades,
        metrics,
        dailyEntries,
        curve,
        screenshots,
      });
      if (isDesktop) {
        const result = await window.tradePastDesktop.exportAnalyticsPdf(html);
        if (!result?.canceled) window.alert('Analytics PDF saved successfully.');
      } else {
        writeAnalyticsPrintWindow(printWindow, html);
      }
    } catch (error) {
      if (printWindow && !printWindow.closed) printWindow.close();
      window.alert(error?.message || 'The analytics PDF could not be prepared. Please try again.');
      console.error('Analytics PDF export failed:', error);
    } finally {
      setIsExportingPdf(false);
    }
  };


  return (
    <div className="analytics-modal-overlay fixed inset-0 z-[300] bg-[#0b0e11] p-1.5 sm:p-2" onClick={closeAnalytics}>
      <div className="analytics-modal-shell h-full w-full overflow-hidden rounded-lg border border-[#2a2e39] bg-[#131722] text-white flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="h-8 shrink-0 flex items-center justify-between px-3 border-b border-[#2a2e39]">
          <div className="flex items-center gap-2 text-xs font-bold"><BarChart3 size={14} className="text-blue-400"/> TradePast <span className="text-gray-400 font-medium">Performance analytics</span></div>
          <div className="flex items-center gap-2">
            <button onClick={exportAnalyticsPdf} disabled={isExportingPdf} className="theme-action-contrast inline-flex items-center gap-1.5 rounded bg-blue-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60"><Download size={12}/>{isExportingPdf ? 'Preparing PDF…' : 'Export PDF'}</button>
            <button onClick={closeAnalytics} className={`!bg-transparent rounded p-1 transition-colors ${uiMode === 'light' ? 'text-slate-500 hover:!bg-slate-100 hover:text-slate-900' : 'text-gray-400 hover:!bg-[#2a2e39] hover:text-white'}`} aria-label="Close analytics"><X size={15}/></button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-1.5 p-1.5 shrink-0">
          <Metric title="Net P&L" value={`${netPnl >= 0 ? '+' : '-'}${money(netPnl)}`} color={netPnl >= 0 ? '#21c58b' : '#f05252'} detail={`${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(2)}% return`}/>
          <Metric title="Trade win %" value={fmtPct(winRate)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${wins.length} wins · ${losses.length} losses`} gauge={winRate}/>
          <Metric title="Avg win/loss trade" value={avgRatio.toFixed(2)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${money(avgWin)} avg win / -${money(avgLoss)} avg loss`}/>
          <Metric title="Profit factor" value={profitFactor === Infinity ? '∞' : profitFactor.toFixed(2)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${trades.length} closed trades`} ring={profitFactor}/>
          <Metric title="Average R" value={`${averageR >= 0 ? '+' : ''}${averageR.toFixed(2)}R`} color={averageR >= 0 ? '#21c58b' : '#f05252'} detail="Average realized R multiple"/>
          <Metric title="Closed DD" value={`${maxClosedDrawdown.toFixed(2)}%`} color="#f05252" detail="Closed-trade equity curve"/>
          <Metric title="Current streak" value={`${currentTradeStreak} trades`} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={streakText} streak/>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-[minmax(220px,34%)_minmax(0,1fr)] gap-1.5 px-1.5 pb-1.5">
          <div className="min-h-0 grid grid-rows-[minmax(0,1fr)_minmax(0,1fr)] gap-1.5">
            <section className="min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] flex flex-col overflow-hidden">
              <div className="h-7 shrink-0 flex items-center justify-between px-2 border-b border-[#2a2e39]">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold text-gray-100">Equity Curve</span>
                  <span className="rounded bg-[#242333] px-1 py-0.5 text-[8px] font-semibold leading-none text-violet-300">{equityUnit}</span>
                </div>
                <span className={`text-[10px] font-bold tabular-nums ${equityCurve[equityCurve.length - 1]?.equity >= 0 ? 'text-[#55d6b0]' : 'text-[#55d6b0]'}`}>
                  {equityCurve.length ? (equityCurve[equityCurve.length - 1].equity >= 0 ? '+' : '') + (hasCompleteRData ? equityCurve[equityCurve.length - 1].equity.toFixed(2) + 'R' : money(equityCurve[equityCurve.length - 1].equity)) : ''}
                </span>
              </div>
              <div className="flex-1 min-h-0 p-1.5">
                {equityCurve.length ? <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={equityCurve} margin={{ top: 7, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="analyticsEquityFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#55d6b0" stopOpacity={0.18}/>
                        <stop offset="100%" stopColor="#55d6b0" stopOpacity={0.015}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical horizontal stroke="#252832" strokeOpacity={0.72} strokeDasharray="0"/>
                    <XAxis dataKey="tradeNumber" tick={{ fill: '#777d88', fontSize: 8 }} axisLine={false} tickLine={false} tickMargin={5} minTickGap={18}/>
                    <YAxis tick={{ fill: '#777d88', fontSize: 8 }} axisLine={false} tickLine={false} tickMargin={5} width={30}
                      tickFormatter={v => hasCompleteRData ? Number(v).toFixed(0) : (v === 0 ? '$0' : `${(v / 1000).toFixed(0)}k`)}/>
                    <Tooltip
                      contentStyle={{ background: '#17171d', border: '1px solid #303039', borderRadius: 7, fontSize: 10, color: '#e5e7eb' }}
                      labelStyle={{ color: '#9295a0' }}
                      labelFormatter={v => `Trade ${v}`}
                      formatter={(value, name, item) => [hasCompleteRData ? `${Number(value).toFixed(2)}R` : money(value), 'Equity']}
                    />
                    <Area type="natural" dataKey="equity" stroke="#55d6b0" strokeWidth={1.8} fill="url(#analyticsEquityFill)" activeDot={{ r: 3, fill: '#55d6b0', stroke: '#17171d', strokeWidth: 1 }} isAnimationActive={false}/>
                  </AreaChart>
                </ResponsiveContainer> : <Empty text="Close trades to build your equity curve"/>}
              </div>
            </section>

            <section className="analytics-statistics-panel min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] overflow-hidden flex flex-col">
              <div className="h-7 shrink-0 flex items-center gap-1.5 px-2 border-b border-[#2a2e39] text-[10px] font-semibold text-gray-200"><Award size={12} className="text-amber-400"/> Trading statistics</div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 p-2 content-start">
                <Stat label="Largest win" value={`+${money(largestWin)}`} color="text-emerald-400"/>
                <Stat label="Largest loss" value={`-${money(largestLoss)}`} color="text-red-400"/>
                <Stat label="Max consecutive wins" value={maxWins}/>
                <Stat label="Max consecutive losses" value={maxLosses}/>
                <Stat label="Total trades" value={trades.length}/>
                <Stat label="Breakeven" value={breakeven.length}/>
                <Stat label="Long trades" value={`${longTrades.length} · ${longTrades.length ? Math.round(longWins / longTrades.length * 100) : 0}% win`} color="text-emerald-400"/>
                <Stat label="Short trades" value={`${shortTrades.length} · ${shortTrades.length ? Math.round(shortWins / shortTrades.length * 100) : 0}% win`} color="text-red-400"/>
                <Stat label="Final balance" value={money(balance)}/>
                <Stat label="Max balance" value={money(maxBalance)}/>
                <Stat label="Best session" value={bestSession ? `${bestSession.label} · +${money(bestSession.pnl)}` : '—'} color={bestSession?.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}/>
                <Stat label="Worst session" value={worstSession ? `${worstSession.label} · ${worstSession.pnl > 0 ? '+' : '-'}${money(worstSession.pnl)}` : '—'} color={worstSession?.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}/>
              </div>
              <div className="mt-auto px-2 pb-2">
                <div className="analytics-statistics-track h-1.5 rounded-full bg-[#2a2e39] overflow-hidden flex">
                  <div className="bg-emerald-500" style={{ width: `${trades.length ? wins.length / trades.length * 100 : 0}%` }}/>
                  <div className="bg-red-500" style={{ width: `${trades.length ? losses.length / trades.length * 100 : 0}%` }}/>
                  <div className="analytics-statistics-neutral flex-1 bg-gray-500"/>
                </div>
                <div className="mt-1 flex justify-between text-[8px] text-gray-500"><span>{wins.length} wins</span><span>{losses.length} losses</span><span>{breakeven.length} breakeven</span></div>
              </div>
            </section>
          </div>

          <section className="min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] flex flex-col overflow-hidden">
            <div className="h-8 shrink-0 flex items-center justify-between gap-2 px-2 border-b border-[#2a2e39]">
              <div className="flex items-center gap-1.5">
                <button onClick={() => monthChange(-1)} className="p-1 rounded hover:bg-[#2a2e39]" aria-label="Previous month"><ChevronLeft size={13}/></button>
                <span className="w-28 text-center text-[10px] font-bold">{monthName}</span>
                <button onClick={() => monthChange(1)} className="p-1 rounded hover:bg-[#2a2e39]" aria-label="Next month"><ChevronRight size={13}/></button>
                <button onClick={goToMarketMonth} className="ml-1 px-2 py-0.5 rounded border border-[#2a2e39] text-[9px] text-gray-300 hover:bg-[#2a2e39]">Market month</button>
              </div>
              <div className="flex items-center gap-2 text-[9px]"><span className="text-gray-400">Monthly stats:</span><b className={monthlyPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>{monthlyPnl >= 0 ? '+' : '-'}{money(monthlyPnl)}</b><span className="rounded-full bg-[#1e222d] px-2 py-0.5 text-violet-300">{activeDays} days</span></div>
            </div>
            <div className="flex-1 min-h-0 p-1.5 flex flex-col">
              <div className="grid grid-cols-[minmax(0,1fr)_74px] gap-0 h-full min-h-0">
                <div className="min-w-0 min-h-0 flex flex-col">
                  <div className="grid grid-cols-7 gap-0 h-5 shrink-0 mb-1">
                    {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => <div key={d} className="rounded-none bg-[#1e222d] text-center text-[9px] leading-5 font-semibold text-gray-400">{d}</div>)}
                  </div>
                  <div className="analytics-calendar-grid grid grid-cols-7 grid-rows-6 gap-0 flex-1 min-h-0">
                    {cells.map((d, i) => <CalendarDay key={d?.key || `empty-${i}`} day={d} selected={selectedDate === d?.key} onClick={() => d && setSelectedDate(d.key)}/>)}
                  </div>
                </div>
                <div className="min-h-0 flex flex-col pt-6 gap-0">
                  {weeks.map((w, i) => <div key={i} className="flex-1 min-h-0 rounded-none border border-[#2a2e39] bg-[#1e222d] px-1.5 py-1 flex flex-col justify-center">
                    <span className="text-[8px] text-gray-500">Week {i + 1}</span>
                    <b className={`text-[11px] leading-tight ${w.pnl > 0 ? 'text-emerald-400' : w.pnl < 0 ? 'text-red-400' : 'text-gray-300'}`}>{money(w.pnl)}</b>
                    <span className="text-[8px] text-gray-500">{w.trades} trades · {w.days} days</span>
                  </div>)}
                </div>
              </div>
            </div>
            <div className="h-6 shrink-0 px-2 border-t border-[#2a2e39] flex items-center justify-between text-[9px] text-gray-500">
              <span>{monthlyTrades} trades in {monthName}</span>
              <span>{activeDays} active trading days</span>
            </div>
          </section>
        </div>
      </div>
      {selectedDate && <TradeDayModal date={selectedDate} trades={selectedDayTrades} sessionId={sessionId} candles={rawData} timeframe={timeframe} onClose={() => setSelectedDate(null)} />}
    </div>
  );
}


function Metric({ title, value, color, detail, gauge, ring, streak }) {
  const progress = Number.isFinite(Number(gauge)) ? Math.max(0, Math.min(100, Number(gauge))) : null;
  return (
    <div className="min-w-0 rounded-md border border-[#2a2e39] bg-[#1a1e29] px-2 py-1.5 flex flex-col justify-center">
      <div className="text-[9px] leading-tight text-gray-400 truncate">{title}</div>
      <div className="mt-0.5 text-[15px] leading-tight font-bold tabular-nums truncate" style={{ color: color || '#f4f4f5' }}>{value}</div>
      {detail && <div className="mt-0.5 text-[8px] leading-tight text-gray-500 truncate">{detail}</div>}
      {progress != null && <div className="mt-1 h-1 rounded-full bg-[#303644] overflow-hidden"><div className="h-full rounded-full bg-blue-500" style={{ width: progress + '%' }}/></div>}
      {ring != null && !Number.isFinite(Number(gauge)) && <div className="mt-1 h-1 rounded-full bg-[#303644] overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: Math.max(0, Math.min(100, Number(ring) / (1 + Number(ring)) * 100)) + '%' }}/></div>}
      {streak && <div className="mt-0.5 text-[8px] text-gray-500">Consecutive result streak</div>}
    </div>
  );
}

function Stat({ label, value, color = 'text-gray-200' }) {
  return (
    <div className="min-w-0 flex items-center justify-between gap-2 text-[9px]">
      <span className="truncate text-gray-500">{label}</span>
      <span className={`shrink-0 font-semibold tabular-nums ${color}`}>{value}</span>
    </div>
  );
}

function CalendarDay({ day, selected, onClick }) {
  if (!day) return <div className="analytics-calendar-empty border border-[#2a2e39] bg-[#131722]"/>;
  const pnl = Number(day.pnl) || 0;
  const hasTrades = Number(day.trades) > 0;
  const tone = hasTrades
    ? pnl > 0 ? 'bg-emerald-900/45 border-[#2a2e39]'
      : pnl < 0 ? 'bg-red-950/45 border-[#2a2e39]'
      : 'bg-[#202530] border-[#2a2e39]'
    : 'bg-[#191d26] border-[#2a2e39]';
  return (
    <button type="button" onClick={onClick}
      className={`analytics-calendar-day min-w-0 min-h-0 rounded-none border px-1 py-0.5 flex flex-col items-center justify-center overflow-hidden transition-colors ${tone} ${hasTrades ? (pnl > 0 ? 'analytics-day-positive' : pnl < 0 ? 'analytics-day-negative' : 'analytics-day-neutral') : 'analytics-day-empty'} ${selected ? 'ring-1 ring-blue-500 border-blue-500' : 'hover:border-gray-500'}`}>
      <span className="text-[8px] leading-none text-gray-400">{day.day}</span>
      {hasTrades && <>
        <span className={`mt-1 text-[9px] leading-tight font-bold tabular-nums ${pnl > 0 ? 'text-emerald-400' : pnl < 0 ? 'text-red-400' : 'text-gray-300'}`}>
          {pnl > 0 ? '+' : pnl < 0 ? '-' : ''}{money(pnl)}
        </span>
        <span className="text-[7px] leading-tight text-gray-500">{day.trades} trades</span>
      </>}
    </button>
  );
}

function Empty({ text }) {
  return <div className="h-full grid place-items-center text-[10px] text-gray-500">{text}</div>;
}
;

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const monthName = monthCursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: 42 }, (_, i) => {
    const day = i - firstWeekday + 1;
    if (day < 1 || day > daysInMonth) return null;
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { day, key, ...(daily[key] || { pnl: 0, trades: 0, wins: 0 }) };
  });
  const weeks = Array.from({ length: 6 }, (_, week) => {
    const row = cells.slice(week * 7, week * 7 + 7).filter(Boolean);
    return { pnl: row.reduce((s, d) => s + d.pnl, 0), trades: row.reduce((s, d) => s + d.trades, 0), days: row.filter(d => d.trades).length };
  });
  const monthlyTrades = cells.filter(Boolean).reduce((s, d) => s + d.trades, 0);
  const monthlyPnl = cells.filter(Boolean).reduce((s, d) => s + d.pnl, 0);
  const activeDays = cells.filter(d => d?.trades).length;

  const longTrades = trades.filter(t => t.type === 'buy');
  const shortTrades = trades.filter(t => t.type === 'sell');
  const longWins = longTrades.filter(t => t.pnl > 0).length;
  const shortWins = shortTrades.filter(t => t.pnl > 0).length;
  const sessionPerformance = [
    { key: 'asian', label: 'Asia' },
    { key: 'london', label: 'London' },
    { key: 'newyork', label: 'New York' },
  ].map(session => {
    const start = Number(sessionTimes[session.key] ?? ({ asian: 3, london: 11, newyork: 16 }[session.key]));
    const end = Number(sessionEndTimes[session.key] ?? ({ asian: 8, london: 13, newyork: 18 }[session.key]));
    const sessionTrades = trades.filter(trade => {
      const timestamp = Number(trade.openTime);
      if (!Number.isFinite(timestamp)) return false;
      const marketDateTime = new Date((timestamp + MARKET_TZ_OFFSET_SECONDS) * 1000);
      const hour = marketDateTime.getUTCHours() + marketDateTime.getUTCMinutes() / 60;
      return start < end ? hour >= start && hour < end : start > end ? hour >= start || hour < end : false;
    });
    return {
      ...session,
      trades: sessionTrades.length,
      pnl: sessionTrades.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0),
    };
  }).filter(session => session.trades > 0);
  const bestSession = [...sessionPerformance].sort((a, b) => b.pnl - a.pnl)[0] || null;
  const worstSession = [...sessionPerformance].sort((a, b) => a.pnl - b.pnl)[0] || null;
  let maxBalance = startBalance;
  let runningBalance = startBalance;
  let maxClosedDrawdown = 0;
  trades.forEach(t => {
    runningBalance += t.pnl;
    maxBalance = Math.max(maxBalance, runningBalance);
    if (maxBalance > 0) maxClosedDrawdown = Math.max(maxClosedDrawdown, (maxBalance - runningBalance) / maxBalance * 100);
  });
  const rTrades = trades.filter(t => Number.isFinite(Number(t.riskAmount)) && Number(t.riskAmount) > 0);
  const averageR = rTrades.length
    ? rTrades.reduce((sum, trade) => sum + Number(trade.pnl) / Number(trade.riskAmount), 0) / rTrades.length
    : 0;
  const returnPct = startBalance ? netPnl / startBalance * 100 : 0;
  const monthChange = (offset) => setMonthCursor(new Date(year, month + offset, 1));
  const selectedDayTrades = selectedDate ? trades.filter(t => dateKey(t.closeTime || t.openTime) === selectedDate) : [];
  const goToMarketMonth = () => {
    const marketTime = rawData?.[currentIndex]?.time;
    const latestTradeTime = trades.reduce((latest, trade) => Math.max(latest, trade.closeTime || trade.openTime || 0), 0);
    const timestamp = marketTime || latestTradeTime;
    if (timestamp) setMonthCursor(marketMonth(timestamp));
  };
  // Report the actual active trading session, not the much wider CSV/backtest
  // data-selection window. This prevents inactive calendar days inflating elapsed time.
  const tradeStart = trades.length ? Math.min(...trades.map(t => Number(t.openTime)).filter(Number.isFinite)) : null;
  const tradeEnd = trades.length ? Math.max(...trades.map(t => Number(t.closeTime)).filter(Number.isFinite)) : null;
  const rangeStart = Number.isFinite(tradeStart) ? tradeStart : (rawData[0]?.time ?? screenshotCandles[0]?.time ?? null);
  const rangeEnd = Number.isFinite(tradeEnd) ? tradeEnd : (rawData[rawData.length - 1]?.time ?? screenshotCandles[screenshotCandles.length - 1]?.time ?? null);
  const formatRangeTime = value => value == null ? '—' : marketDate(value).toLocaleString(undefined, {
    timeZone: 'UTC', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const rangeSeconds = rangeStart != null && rangeEnd != null ? Math.max(0, Number(rangeEnd) - Number(rangeStart)) : 0;
  const rangeElapsed = rangeSeconds >= 86400
    ? Math.floor(rangeSeconds / 86400)+'d '+Math.floor(rangeSeconds % 86400 / 3600)+'h '+Math.floor(rangeSeconds % 3600 / 60)+'m'
    : rangeSeconds >= 3600 ? Math.floor(rangeSeconds / 3600)+'h '+Math.floor(rangeSeconds % 3600 / 60)+'m'
    : Math.floor(rangeSeconds / 60)+'m';
  const backtestRange = { from: formatRangeTime(rangeStart), to: formatRangeTime(rangeEnd), elapsed: 'Elapsed: '+rangeElapsed };

  const streakText = latestTrade ? (latestTrade.pnl > 0 ? 'Winning' : latestTrade.pnl < 0 ? 'Losing' : 'Flat') : 'No streak';
  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekdayStats = weekdayNames.map((label, weekday) => {
    const matching = trades.filter(trade => marketDate(trade.closeTime || trade.openTime).getUTCDay() === weekday);
    return { label, trades: matching.length, pnl: matching.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0) };
  });
  const mostActiveWeekday = [...weekdayStats].sort((a, b) => b.trades - a.trades)[0];
  const weekdaysWithTrades = weekdayStats.filter(day => day.trades > 0);
  const mostProfitableWeekday = [...weekdaysWithTrades].sort((a, b) => b.pnl - a.pnl)[0] || null;
  const leastProfitableWeekday = [...weekdaysWithTrades].sort((a, b) => a.pnl - b.pnl)[0] || null;
  const profitableDays = dailyEntries.filter(([, day]) => day.pnl > 0).length;
  const totalActiveDays = dailyEntries.length;
  const averageDurationSeconds = trades.length ? trades.reduce((sum, trade) => {
    const duration = Number(trade.closeTime) - Number(trade.openTime);
    return sum + (Number.isFinite(duration) && duration > 0 ? duration : 0);
  }, 0) / trades.length : 0;
  const averageDurationLabel = averageDurationSeconds >= 3600
    ? Math.floor(averageDurationSeconds / 3600) + 'h ' + Math.floor(averageDurationSeconds % 3600 / 60) + 'm'
    : averageDurationSeconds >= 60 ? Math.floor(averageDurationSeconds / 60) + 'm ' + Math.floor(averageDurationSeconds % 60) + 's' : Math.round(averageDurationSeconds) + ' sec';


  const exportAnalyticsPdf = async () => {
    // The installed desktop app uses Electron's native Save As dialog.
    // Keep the print-window fallback for browser/PWA users.
    const isDesktop = Boolean(window.tradePastDesktop?.isElectron);
    const printWindow = isDesktop ? null : window.open('', '_blank');
    if (!isDesktop && !printWindow) {
      window.alert('The report window was blocked. Allow pop-ups or use the installed desktop app to save the PDF directly.');
      return;
    }
    if (printWindow) printWindow.document.write('<!doctype html><title>Preparing TradePast report</title><body style="font:14px Arial;padding:32px;background:#0b0e11;color:#d5d9e2">Preparing your analytics report and loading trade screenshots…</body>');
    setIsExportingPdf(true);
    try {
      const screenshots = {};
      await Promise.all(trades.map(async trade => {
        const key = String(trade.id);
        // Prefer the immutable image captured at trade close; later drawing edits
        // must not rewrite the historical journal screenshot.
        const saved = await getTradeScreenshot(trade.id, sessionId || 'unsaved-session');
        const image = saved || renderTradeScreenshot(trade, screenshotCandles, timeframe, 'dark', {
          drawings: trade.drawingSnapshot?.drawings || [],
          chartDrawings: trade.drawingSnapshot?.chartDrawings || {},
          pencilStrokes: trade.drawingSnapshot?.pencilStrokes || [],
        });
        if (!saved && image) await saveTradeScreenshot(trade.id, image, sessionId || 'unsaved-session').catch(() => false);
        if (image) screenshots[key] = image;
      }));
      const metrics = {
        netPnl, returnPct, totalTrades: trades.length, wins: wins.length, losses: losses.length,
        breakeven: breakeven.length, winRate, grossProfit, grossLoss, avgWin, avgLoss, avgRatio,
        profitFactor, averageR, maxClosedDrawdown, largestWin, largestLoss, maxWins, maxLosses,
        currentStreak: `${currentTradeStreak} ${streakText.toLowerCase()}`,
        longTrades: longTrades.length, longWinRate: longTrades.length ? longWins / longTrades.length * 100 : 0,
        shortTrades: shortTrades.length, shortWinRate: shortTrades.length ? shortWins / shortTrades.length * 100 : 0,
        bestSession: bestSession ? { label: bestSession.label, pnl: bestSession.pnl, trades: bestSession.trades } : null,
        worstSession: worstSession ? { label: worstSession.label, pnl: worstSession.pnl, trades: worstSession.trades } : null,
        maxBalance,
      };
      const html = buildAnalyticsPrintHtml({
        traderName: store.playerName || 'Trader',
        symbol: store.symbol,
        sessionId,
        startBalance,
        balance,
        timezone: store.timezone || 'UTC+3',
        backtestRange,
        trades,
        metrics,
        dailyEntries,
        curve,
        screenshots,
      });
      if (isDesktop) {
        const result = await window.tradePastDesktop.exportAnalyticsPdf(html);
        if (!result?.canceled) window.alert('Analytics PDF saved successfully.');
      } else {
        writeAnalyticsPrintWindow(printWindow, html);
      }
    } catch (error) {
      if (printWindow && !printWindow.closed) printWindow.close();
      window.alert(error?.message || 'The analytics PDF could not be prepared. Please try again.');
      console.error('Analytics PDF export failed:', error);
    } finally {
      setIsExportingPdf(false);
    }
  };


  return (
    <div className="analytics-modal-overlay fixed inset-0 z-[300] bg-[#0b0e11] p-1.5 sm:p-2" onClick={closeAnalytics}>
      <div className="analytics-modal-shell h-full w-full overflow-hidden rounded-lg border border-[#2a2e39] bg-[#131722] text-white flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="h-8 shrink-0 flex items-center justify-between px-3 border-b border-[#2a2e39]">
          <div className="flex items-center gap-2 text-xs font-bold"><BarChart3 size={14} className="text-blue-400"/> TradePast <span className="text-gray-400 font-medium">Performance analytics</span></div>
          <div className="flex items-center gap-2">
            <button onClick={exportAnalyticsPdf} disabled={isExportingPdf} className="theme-action-contrast inline-flex items-center gap-1.5 rounded bg-blue-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60"><Download size={12}/>{isExportingPdf ? 'Preparing PDF…' : 'Export PDF'}</button>
            <button onClick={closeAnalytics} className={`!bg-transparent rounded p-1 transition-colors ${uiMode === 'light' ? 'text-slate-500 hover:!bg-slate-100 hover:text-slate-900' : 'text-gray-400 hover:!bg-[#2a2e39] hover:text-white'}`} aria-label="Close analytics"><X size={15}/></button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-1.5 p-1.5 shrink-0">
          <Metric title="Net P&L" value={`${netPnl >= 0 ? '+' : '-'}${money(netPnl)}`} color={netPnl >= 0 ? '#21c58b' : '#f05252'} detail={`${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(2)}% return`}/>
          <Metric title="Trade win %" value={fmtPct(winRate)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${wins.length} wins · ${losses.length} losses`} gauge={winRate}/>
          <Metric title="Avg win/loss trade" value={avgRatio.toFixed(2)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${money(avgWin)} avg win / -${money(avgLoss)} avg loss`}/>
          <Metric title="Profit factor" value={profitFactor === Infinity ? '∞' : profitFactor.toFixed(2)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${trades.length} closed trades`} ring={profitFactor}/>
          <Metric title="Average R" value={`${averageR >= 0 ? '+' : ''}${averageR.toFixed(2)}R`} color={averageR >= 0 ? '#21c58b' : '#f05252'} detail="Average realized R multiple"/>
          <Metric title="Closed DD" value={`${maxClosedDrawdown.toFixed(2)}%`} color="#f05252" detail="Closed-trade equity curve"/>
          <Metric title="Current streak" value={`${currentTradeStreak} trades`} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={streakText} streak/>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-[minmax(220px,34%)_minmax(0,1fr)] gap-1.5 px-1.5 pb-1.5">
          <div className="min-h-0 grid grid-rows-[minmax(0,1fr)_minmax(0,1fr)] gap-1.5">
            <section className="min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] flex flex-col overflow-hidden">
              <div className="h-7 shrink-0 flex items-center justify-between px-2 border-b border-[#2a2e39]">
                <span className="text-[10px] font-semibold text-gray-200">Trade-by-trade cumulative P&L</span>
                <span className={`text-[10px] font-bold ${cumulative >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{money(cumulative)}</span>
              </div>
              <div className="flex-1 min-h-0 p-1">
                {curve.length ? <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={curve} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                    <defs><linearGradient id="analyticsPnlFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2c67c5" stopOpacity={0.34}/><stop offset="100%" stopColor="#ffffff" stopOpacity={0.03}/></linearGradient></defs>
                    <CartesianGrid vertical={false} horizontal={false}/>
                    <XAxis dataKey="label" tick={{ fill: '#777d84', fontSize: 8 }} axisLine={false} tickLine={false} minTickGap={20}/>
                    <YAxis tick={{ fill: '#777d84', fontSize: 8 }} axisLine={false} tickLine={false} width={38} tickFormatter={v => v === 0 ? '$0' : `$${(v / 1000).toFixed(0)}k`}/>
                    <Tooltip contentStyle={{ background: uiMode === 'light' ? '#ffffff' : '#131722', border: '1px solid ' + (uiMode === 'light' ? '#dbe2ea' : '#2a2e39'), borderRadius: 5, fontSize: 10, color: uiMode === 'light' ? '#1e293b' : '#f3f4f6' }} labelStyle={{ color: uiMode === 'light' ? '#64748b' : '#aab0b6' }} formatter={v => [money(v), 'Cumulative P&L']}/>
                    <Area type="monotone" dataKey="pnl" stroke="#2c67c5" strokeWidth={2.5} fill="url(#analyticsPnlFill)" isAnimationActive={false}/>
                  </AreaChart>
                </ResponsiveContainer> : <Empty text="Close trades to build your P&L curve"/>}
              </div>
            </section>

            <section className="analytics-statistics-panel min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] overflow-hidden flex flex-col">
              <div className="h-7 shrink-0 flex items-center gap-1.5 px-2 border-b border-[#2a2e39] text-[10px] font-semibold text-gray-200"><Award size={12} className="text-amber-400"/> Trading statistics</div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 p-2 content-start">
                <Stat label="Largest win" value={`+${money(largestWin)}`} color="text-emerald-400"/>
                <Stat label="Largest loss" value={`-${money(largestLoss)}`} color="text-red-400"/>
                <Stat label="Max consecutive wins" value={maxWins}/>
                <Stat label="Max consecutive losses" value={maxLosses}/>
                <Stat label="Total trades" value={trades.length}/>
                <Stat label="Breakeven" value={breakeven.length}/>
                <Stat label="Long trades" value={`${longTrades.length} · ${longTrades.length ? Math.round(longWins / longTrades.length * 100) : 0}% win`} color="text-emerald-400"/>
                <Stat label="Short trades" value={`${shortTrades.length} · ${shortTrades.length ? Math.round(shortWins / shortTrades.length * 100) : 0}% win`} color="text-red-400"/>
                <Stat label="Final balance" value={money(balance)}/>
                <Stat label="Max balance" value={money(maxBalance)}/>
                <Stat label="Best session" value={bestSession ? `${bestSession.label} · +${money(bestSession.pnl)}` : '—'} color={bestSession?.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}/>
                <Stat label="Worst session" value={worstSession ? `${worstSession.label} · ${worstSession.pnl > 0 ? '+' : '-'}${money(worstSession.pnl)}` : '—'} color={worstSession?.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}/>
              </div>
              <div className="mt-auto px-2 pb-2">
                <div className="analytics-statistics-track h-1.5 rounded-full bg-[#2a2e39] overflow-hidden flex">
                  <div className="bg-emerald-500" style={{ width: `${trades.length ? wins.length / trades.length * 100 : 0}%` }}/>
                  <div className="bg-red-500" style={{ width: `${trades.length ? losses.length / trades.length * 100 : 0}%` }}/>
                  <div className="analytics-statistics-neutral flex-1 bg-gray-500"/>
                </div>
                <div className="mt-1 flex justify-between text-[8px] text-gray-500"><span>{wins.length} wins</span><span>{losses.length} losses</span><span>{breakeven.length} breakeven</span></div>
              </div>
            </section>
          </div>

          <section className="min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] flex flex-col overflow-hidden">
            <div className="h-8 shrink-0 flex items-center justify-between gap-2 px-2 border-b border-[#2a2e39]">
              <div className="flex items-center gap-1.5">
                <button onClick={() => monthChange(-1)} className="p-1 rounded hover:bg-[#2a2e39]" aria-label="Previous month"><ChevronLeft size={13}/></button>
                <span className="w-28 text-center text-[10px] font-bold">{monthName}</span>
                <button onClick={() => monthChange(1)} className="p-1 rounded hover:bg-[#2a2e39]" aria-label="Next month"><ChevronRight size={13}/></button>
                <button onClick={goToMarketMonth} className="ml-1 px-2 py-0.5 rounded border border-[#2a2e39] text-[9px] text-gray-300 hover:bg-[#2a2e39]">Market month</button>
              </div>
              <div className="flex items-center gap-2 text-[9px]"><span className="text-gray-400">Monthly stats:</span><b className={monthlyPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>{monthlyPnl >= 0 ? '+' : '-'}{money(monthlyPnl)}</b><span className="rounded-full bg-[#1e222d] px-2 py-0.5 text-violet-300">{activeDays} days</span></div>
            </div>
            <div className="flex-1 min-h-0 p-1.5 flex flex-col">
              <div className="grid grid-cols-[minmax(0,1fr)_74px] gap-0 h-full min-h-0">
                <div className="min-w-0 min-h-0 flex flex-col">
                  <div className="grid grid-cols-7 gap-0 h-5 shrink-0 mb-1">
                    {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => <div key={d} className="rounded-none bg-[#1e222d] text-center text-[9px] leading-5 font-semibold text-gray-400">{d}</div>)}
                  </div>
                  <div className="analytics-calendar-grid grid grid-cols-7 grid-rows-6 gap-0 flex-1 min-h-0">
                    {cells.map((d, i) => <CalendarDay key={d?.key || `empty-${i}`} day={d} selected={selectedDate === d?.key} onClick={() => d && setSelectedDate(d.key)}/>)}
                  </div>
                </div>
                <div className="min-h-0 flex flex-col pt-6 gap-0">
                  {weeks.map((w, i) => <div key={i} className="flex-1 min-h-0 rounded-none border border-[#2a2e39] bg-[#1e222d] px-1.5 py-1 flex flex-col justify-center">
                    <span className="text-[8px] text-gray-500">Week {i + 1}</span>
                    <b className={`text-[11px] leading-tight ${w.pnl > 0 ? 'text-emerald-400' : w.pnl < 0 ? 'text-red-400' : 'text-gray-300'}`}>{money(w.pnl)}</b>
                    <span className="text-[8px] text-gray-500">{w.trades} trades · {w.days} days</span>
                  </div>)}
                </div>
              </div>
            </div>
            <div className="h-6 shrink-0 px-2 border-t border-[#2a2e39] flex items-center justify-between text-[9px] text-gray-500">
              <span>{monthlyTrades} trades in {monthName}</span>
              <span>{activeDays} active trading days</span>
            </div>
          </section>
        </div>
      </div>
      {selectedDate && <TradeDayModal date={selectedDate} trades={selectedDayTrades} sessionId={sessionId} candles={rawData} timeframe={timeframe} onClose={() => setSelectedDate(null)} />}
    </div>
  );
}


function Metric({ title, value, color, detail, gauge, ring, streak }) {
  const progress = Number.isFinite(Number(gauge)) ? Math.max(0, Math.min(100, Number(gauge))) : null;
  return (
    <div className="min-w-0 rounded-md border border-[#2a2e39] bg-[#1a1e29] px-2 py-1.5 flex flex-col justify-center">
      <div className="text-[9px] leading-tight text-gray-400 truncate">{title}</div>
      <div className="mt-0.5 text-[15px] leading-tight font-bold tabular-nums truncate" style={{ color: color || '#f4f4f5' }}>{value}</div>
      {detail && <div className="mt-0.5 text-[8px] leading-tight text-gray-500 truncate">{detail}</div>}
      {progress != null && <div className="mt-1 h-1 rounded-full bg-[#303644] overflow-hidden"><div className="h-full rounded-full bg-blue-500" style={{ width: progress + '%' }}/></div>}
      {ring != null && !Number.isFinite(Number(gauge)) && <div className="mt-1 h-1 rounded-full bg-[#303644] overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: Math.max(0, Math.min(100, Number(ring) / (1 + Number(ring)) * 100)) + '%' }}/></div>}
      {streak && <div className="mt-0.5 text-[8px] text-gray-500">Consecutive result streak</div>}
    </div>
  );
}

function Stat({ label, value, color = 'text-gray-200' }) {
  return (
    <div className="min-w-0 flex items-center justify-between gap-2 text-[9px]">
      <span className="truncate text-gray-500">{label}</span>
      <span className={`shrink-0 font-semibold tabular-nums ${color}`}>{value}</span>
    </div>
  );
}

function CalendarDay({ day, selected, onClick }) {
  if (!day) return <div className="analytics-calendar-empty border border-[#2a2e39] bg-[#131722]"/>;
  const pnl = Number(day.pnl) || 0;
  const hasTrades = Number(day.trades) > 0;
  const tone = hasTrades
    ? pnl > 0 ? 'bg-emerald-900/45 border-[#2a2e39]'
      : pnl < 0 ? 'bg-red-950/45 border-[#2a2e39]'
      : 'bg-[#202530] border-[#2a2e39]'
    : 'bg-[#191d26] border-[#2a2e39]';
  return (
    <button type="button" onClick={onClick}
      className={`analytics-calendar-day min-w-0 min-h-0 rounded-none border px-1 py-0.5 flex flex-col items-center justify-center overflow-hidden transition-colors ${tone} ${hasTrades ? (pnl > 0 ? 'analytics-day-positive' : pnl < 0 ? 'analytics-day-negative' : 'analytics-day-neutral') : 'analytics-day-empty'} ${selected ? 'ring-1 ring-blue-500 border-blue-500' : 'hover:border-gray-500'}`}>
      <span className="text-[8px] leading-none text-gray-400">{day.day}</span>
      {hasTrades && <>
        <span className={`mt-1 text-[9px] leading-tight font-bold tabular-nums ${pnl > 0 ? 'text-emerald-400' : pnl < 0 ? 'text-red-400' : 'text-gray-300'}`}>
          {pnl > 0 ? '+' : pnl < 0 ? '-' : ''}{money(pnl)}
        </span>
        <span className="text-[7px] leading-tight text-gray-500">{day.trades} trades</span>
      </>}
    </button>
  );
}

function Empty({ text }) {
  return <div className="h-full grid place-items-center text-[10px] text-gray-500">{text}</div>;
}
;

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const monthName = monthCursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: 42 }, (_, i) => {
    const day = i - firstWeekday + 1;
    if (day < 1 || day > daysInMonth) return null;
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { day, key, ...(daily[key] || { pnl: 0, trades: 0, wins: 0 }) };
  });
  const weeks = Array.from({ length: 6 }, (_, week) => {
    const row = cells.slice(week * 7, week * 7 + 7).filter(Boolean);
    return { pnl: row.reduce((s, d) => s + d.pnl, 0), trades: row.reduce((s, d) => s + d.trades, 0), days: row.filter(d => d.trades).length };
  });
  const monthlyTrades = cells.filter(Boolean).reduce((s, d) => s + d.trades, 0);
  const monthlyPnl = cells.filter(Boolean).reduce((s, d) => s + d.pnl, 0);
  const activeDays = cells.filter(d => d?.trades).length;

  const longTrades = trades.filter(t => t.type === 'buy');
  const shortTrades = trades.filter(t => t.type === 'sell');
  const longWins = longTrades.filter(t => t.pnl > 0).length;
  const shortWins = shortTrades.filter(t => t.pnl > 0).length;
  const sessionPerformance = [
    { key: 'asian', label: 'Asia' },
    { key: 'london', label: 'London' },
    { key: 'newyork', label: 'New York' },
  ].map(session => {
    const start = Number(sessionTimes[session.key] ?? ({ asian: 3, london: 11, newyork: 16 }[session.key]));
    const end = Number(sessionEndTimes[session.key] ?? ({ asian: 8, london: 13, newyork: 18 }[session.key]));
    const sessionTrades = trades.filter(trade => {
      const timestamp = Number(trade.openTime);
      if (!Number.isFinite(timestamp)) return false;
      const marketDateTime = new Date((timestamp + MARKET_TZ_OFFSET_SECONDS) * 1000);
      const hour = marketDateTime.getUTCHours() + marketDateTime.getUTCMinutes() / 60;
      return start < end ? hour >= start && hour < end : start > end ? hour >= start || hour < end : false;
    });
    return {
      ...session,
      trades: sessionTrades.length,
      pnl: sessionTrades.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0),
    };
  }).filter(session => session.trades > 0);
  const bestSession = [...sessionPerformance].sort((a, b) => b.pnl - a.pnl)[0] || null;
  const worstSession = [...sessionPerformance].sort((a, b) => a.pnl - b.pnl)[0] || null;
  let maxBalance = startBalance;
  let runningBalance = startBalance;
  let maxClosedDrawdown = 0;
  trades.forEach(t => {
    runningBalance += t.pnl;
    maxBalance = Math.max(maxBalance, runningBalance);
    if (maxBalance > 0) maxClosedDrawdown = Math.max(maxClosedDrawdown, (maxBalance - runningBalance) / maxBalance * 100);
  });
  const rTrades = trades.filter(t => Number.isFinite(Number(t.riskAmount)) && Number(t.riskAmount) > 0);
  const averageR = rTrades.length
    ? rTrades.reduce((sum, trade) => sum + Number(trade.pnl) / Number(trade.riskAmount), 0) / rTrades.length
    : 0;
  const returnPct = startBalance ? netPnl / startBalance * 100 : 0;
  const monthChange = (offset) => setMonthCursor(new Date(year, month + offset, 1));
  const selectedDayTrades = selectedDate ? trades.filter(t => dateKey(t.closeTime || t.openTime) === selectedDate) : [];
  const goToMarketMonth = () => {
    const marketTime = rawData?.[currentIndex]?.time;
    const latestTradeTime = trades.reduce((latest, trade) => Math.max(latest, trade.closeTime || trade.openTime || 0), 0);
    const timestamp = marketTime || latestTradeTime;
    if (timestamp) setMonthCursor(marketMonth(timestamp));
  };
  // Report the actual active trading session, not the much wider CSV/backtest
  // data-selection window. This prevents inactive calendar days inflating elapsed time.
  const tradeStart = trades.length ? Math.min(...trades.map(t => Number(t.openTime)).filter(Number.isFinite)) : null;
  const tradeEnd = trades.length ? Math.max(...trades.map(t => Number(t.closeTime)).filter(Number.isFinite)) : null;
  const rangeStart = Number.isFinite(tradeStart) ? tradeStart : (rawData[0]?.time ?? screenshotCandles[0]?.time ?? null);
  const rangeEnd = Number.isFinite(tradeEnd) ? tradeEnd : (rawData[rawData.length - 1]?.time ?? screenshotCandles[screenshotCandles.length - 1]?.time ?? null);
  const formatRangeTime = value => value == null ? '—' : marketDate(value).toLocaleString(undefined, {
    timeZone: 'UTC', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const rangeSeconds = rangeStart != null && rangeEnd != null ? Math.max(0, Number(rangeEnd) - Number(rangeStart)) : 0;
  const rangeElapsed = rangeSeconds >= 86400
    ? Math.floor(rangeSeconds / 86400)+'d '+Math.floor(rangeSeconds % 86400 / 3600)+'h '+Math.floor(rangeSeconds % 3600 / 60)+'m'
    : rangeSeconds >= 3600 ? Math.floor(rangeSeconds / 3600)+'h '+Math.floor(rangeSeconds % 3600 / 60)+'m'
    : Math.floor(rangeSeconds / 60)+'m';
  const backtestRange = { from: formatRangeTime(rangeStart), to: formatRangeTime(rangeEnd), elapsed: 'Elapsed: '+rangeElapsed };

  const streakText = latestTrade ? (latestTrade.pnl > 0 ? 'Winning' : latestTrade.pnl < 0 ? 'Losing' : 'Flat') : 'No streak';
  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekdayStats = weekdayNames.map((label, weekday) => {
    const matching = trades.filter(trade => marketDate(trade.closeTime || trade.openTime).getUTCDay() === weekday);
    return { label, trades: matching.length, pnl: matching.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0) };
  });
  const mostActiveWeekday = [...weekdayStats].sort((a, b) => b.trades - a.trades)[0];
  const weekdaysWithTrades = weekdayStats.filter(day => day.trades > 0);
  const mostProfitableWeekday = [...weekdaysWithTrades].sort((a, b) => b.pnl - a.pnl)[0] || null;
  const leastProfitableWeekday = [...weekdaysWithTrades].sort((a, b) => a.pnl - b.pnl)[0] || null;
  const profitableDays = dailyEntries.filter(([, day]) => day.pnl > 0).length;
  const totalActiveDays = dailyEntries.length;
  const averageDurationSeconds = trades.length ? trades.reduce((sum, trade) => {
    const duration = Number(trade.closeTime) - Number(trade.openTime);
    return sum + (Number.isFinite(duration) && duration > 0 ? duration : 0);
  }, 0) / trades.length : 0;
  const averageDurationLabel = averageDurationSeconds >= 3600
    ? Math.floor(averageDurationSeconds / 3600) + 'h ' + Math.floor(averageDurationSeconds % 3600 / 60) + 'm'
    : averageDurationSeconds >= 60 ? Math.floor(averageDurationSeconds / 60) + 'm ' + Math.floor(averageDurationSeconds % 60) + 's' : Math.round(averageDurationSeconds) + ' sec';


  const exportAnalyticsPdf = async () => {
    // The installed desktop app uses Electron's native Save As dialog.
    // Keep the print-window fallback for browser/PWA users.
    const isDesktop = Boolean(window.tradePastDesktop?.isElectron);
    const printWindow = isDesktop ? null : window.open('', '_blank');
    if (!isDesktop && !printWindow) {
      window.alert('The report window was blocked. Allow pop-ups or use the installed desktop app to save the PDF directly.');
      return;
    }
    if (printWindow) printWindow.document.write('<!doctype html><title>Preparing TradePast report</title><body style="font:14px Arial;padding:32px;background:#0b0e11;color:#d5d9e2">Preparing your analytics report and loading trade screenshots…</body>');
    setIsExportingPdf(true);
    try {
      const screenshots = {};
      await Promise.all(trades.map(async trade => {
        const key = String(trade.id);
        // Prefer the immutable image captured at trade close; later drawing edits
        // must not rewrite the historical journal screenshot.
        const saved = await getTradeScreenshot(trade.id, sessionId || 'unsaved-session');
        const image = saved || renderTradeScreenshot(trade, screenshotCandles, timeframe, 'dark', {
          drawings: trade.drawingSnapshot?.drawings || [],
          chartDrawings: trade.drawingSnapshot?.chartDrawings || {},
          pencilStrokes: trade.drawingSnapshot?.pencilStrokes || [],
        });
        if (!saved && image) await saveTradeScreenshot(trade.id, image, sessionId || 'unsaved-session').catch(() => false);
        if (image) screenshots[key] = image;
      }));
      const metrics = {
        netPnl, returnPct, totalTrades: trades.length, wins: wins.length, losses: losses.length,
        breakeven: breakeven.length, winRate, grossProfit, grossLoss, avgWin, avgLoss, avgRatio,
        profitFactor, averageR, maxClosedDrawdown, largestWin, largestLoss, maxWins, maxLosses,
        currentStreak: `${currentTradeStreak} ${streakText.toLowerCase()}`,
        longTrades: longTrades.length, longWinRate: longTrades.length ? longWins / longTrades.length * 100 : 0,
        shortTrades: shortTrades.length, shortWinRate: shortTrades.length ? shortWins / shortTrades.length * 100 : 0,
        bestSession: bestSession ? { label: bestSession.label, pnl: bestSession.pnl, trades: bestSession.trades } : null,
        worstSession: worstSession ? { label: worstSession.label, pnl: worstSession.pnl, trades: worstSession.trades } : null,
        maxBalance,
      };
      const html = buildAnalyticsPrintHtml({
        traderName: store.playerName || 'Trader',
        symbol: store.symbol,
        sessionId,
        startBalance,
        balance,
        timezone: store.timezone || 'UTC+3',
        backtestRange,
        trades,
        metrics,
        dailyEntries,
        curve,
        screenshots,
      });
      if (isDesktop) {
        const result = await window.tradePastDesktop.exportAnalyticsPdf(html);
        if (!result?.canceled) window.alert('Analytics PDF saved successfully.');
      } else {
        writeAnalyticsPrintWindow(printWindow, html);
      }
    } catch (error) {
      if (printWindow && !printWindow.closed) printWindow.close();
      window.alert(error?.message || 'The analytics PDF could not be prepared. Please try again.');
      console.error('Analytics PDF export failed:', error);
    } finally {
      setIsExportingPdf(false);
    }
  };


  return (
    <div className="analytics-modal-overlay fixed inset-0 z-[300] bg-[#0b0e11] p-1.5 sm:p-2" onClick={closeAnalytics}>
      <div className="analytics-modal-shell h-full w-full overflow-hidden rounded-lg border border-[#2a2e39] bg-[#131722] text-white flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="h-8 shrink-0 flex items-center justify-between px-3 border-b border-[#2a2e39]">
          <div className="flex items-center gap-2 text-xs font-bold"><BarChart3 size={14} className="text-blue-400"/> TradePast <span className="text-gray-400 font-medium">Performance analytics</span></div>
          <div className="flex items-center gap-2">
            <button onClick={exportAnalyticsPdf} disabled={isExportingPdf} className="theme-action-contrast inline-flex items-center gap-1.5 rounded bg-blue-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60"><Download size={12}/>{isExportingPdf ? 'Preparing PDF…' : 'Export PDF'}</button>
            <button onClick={closeAnalytics} className={`!bg-transparent rounded p-1 transition-colors ${uiMode === 'light' ? 'text-slate-500 hover:!bg-slate-100 hover:text-slate-900' : 'text-gray-400 hover:!bg-[#2a2e39] hover:text-white'}`} aria-label="Close analytics"><X size={15}/></button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-1.5 p-1.5 shrink-0">
          <Metric title="Net P&L" value={`${netPnl >= 0 ? '+' : '-'}${money(netPnl)}`} color={netPnl >= 0 ? '#21c58b' : '#f05252'} detail={`${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(2)}% return`}/>
          <Metric title="Trade win %" value={fmtPct(winRate)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${wins.length} wins · ${losses.length} losses`} gauge={winRate}/>
          <Metric title="Avg win/loss trade" value={avgRatio.toFixed(2)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${money(avgWin)} avg win / -${money(avgLoss)} avg loss`}/>
          <Metric title="Profit factor" value={profitFactor === Infinity ? '∞' : profitFactor.toFixed(2)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${trades.length} closed trades`} ring={profitFactor}/>
          <Metric title="Average R" value={`${averageR >= 0 ? '+' : ''}${averageR.toFixed(2)}R`} color={averageR >= 0 ? '#21c58b' : '#f05252'} detail="Average realized R multiple"/>
          <Metric title="Closed DD" value={`${maxClosedDrawdown.toFixed(2)}%`} color="#f05252" detail="Closed-trade equity curve"/>
          <Metric title="Current streak" value={`${currentTradeStreak} trades`} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={streakText} streak/>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-[minmax(220px,34%)_minmax(0,1fr)] gap-1.5 px-1.5 pb-1.5">
          <div className="min-h-0 grid grid-rows-[minmax(0,1fr)_minmax(0,1fr)] gap-1.5">
            <section className="min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] flex flex-col overflow-hidden">
              <div className="h-7 shrink-0 flex items-center justify-between px-2 border-b border-[#2a2e39]">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold text-gray-100">Equity Curve</span>
                  <span className="rounded bg-[#242333] px-1 py-0.5 text-[8px] font-semibold leading-none text-violet-300">{equityUnit}</span>
                </div>
                <span className={`text-[10px] font-bold tabular-nums ${equityCurve[equityCurve.length - 1]?.equity >= 0 ? 'text-[#55d6b0]' : 'text-[#55d6b0]'}`}>
                  {equityCurve.length ? (equityCurve[equityCurve.length - 1].equity >= 0 ? '+' : '') + (hasCompleteRData ? equityCurve[equityCurve.length - 1].equity.toFixed(2) + 'R' : money(equityCurve[equityCurve.length - 1].equity)) : ''}
                </span>
              </div>
              <div className="flex-1 min-h-0 p-1.5">
                {equityCurve.length ? <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={equityCurve} margin={{ top: 7, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="analyticsEquityFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#55d6b0" stopOpacity={0.18}/>
                        <stop offset="100%" stopColor="#55d6b0" stopOpacity={0.015}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical horizontal stroke="#252832" strokeOpacity={0.72} strokeDasharray="0"/>
                    <XAxis dataKey="tradeNumber" tick={{ fill: '#777d88', fontSize: 8 }} axisLine={false} tickLine={false} tickMargin={5} minTickGap={18}/>
                    <YAxis tick={{ fill: '#777d88', fontSize: 8 }} axisLine={false} tickLine={false} tickMargin={5} width={30}
                      tickFormatter={v => hasCompleteRData ? Number(v).toFixed(0) : (v === 0 ? '$0' : `${(v / 1000).toFixed(0)}k`)}/>
                    <Tooltip
                      contentStyle={{ background: '#17171d', border: '1px solid #303039', borderRadius: 7, fontSize: 10, color: '#e5e7eb' }}
                      labelStyle={{ color: '#9295a0' }}
                      labelFormatter={v => `Trade ${v}`}
                      formatter={(value, name, item) => [hasCompleteRData ? `${Number(value).toFixed(2)}R` : money(value), 'Equity']}
                    />
                    <Area type="natural" dataKey="equity" stroke="#55d6b0" strokeWidth={1.8} fill="url(#analyticsEquityFill)" activeDot={{ r: 3, fill: '#55d6b0', stroke: '#17171d', strokeWidth: 1 }} isAnimationActive={false}/>
                  </AreaChart>
                </ResponsiveContainer> : <Empty text="Close trades to build your equity curve"/>}
              </div>
            </section>

            <section className="analytics-statistics-panel min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] overflow-hidden flex flex-col">
              <div className="h-7 shrink-0 flex items-center gap-1.5 px-2 border-b border-[#2a2e39] text-[10px] font-semibold text-gray-200"><Award size={12} className="text-amber-400"/> Trading statistics</div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 p-2 content-start">
                <Stat label="Largest win" value={`+${money(largestWin)}`} color="text-emerald-400"/>
                <Stat label="Largest loss" value={`-${money(largestLoss)}`} color="text-red-400"/>
                <Stat label="Max consecutive wins" value={maxWins}/>
                <Stat label="Max consecutive losses" value={maxLosses}/>
                <Stat label="Total trades" value={trades.length}/>
                <Stat label="Breakeven" value={breakeven.length}/>
                <Stat label="Long trades" value={`${longTrades.length} · ${longTrades.length ? Math.round(longWins / longTrades.length * 100) : 0}% win`} color="text-emerald-400"/>
                <Stat label="Short trades" value={`${shortTrades.length} · ${shortTrades.length ? Math.round(shortWins / shortTrades.length * 100) : 0}% win`} color="text-red-400"/>
                <Stat label="Final balance" value={money(balance)}/>
                <Stat label="Max balance" value={money(maxBalance)}/>
                <Stat label="Best session" value={bestSession ? `${bestSession.label} · +${money(bestSession.pnl)}` : '—'} color={bestSession?.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}/>
                <Stat label="Worst session" value={worstSession ? `${worstSession.label} · ${worstSession.pnl > 0 ? '+' : '-'}${money(worstSession.pnl)}` : '—'} color={worstSession?.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}/>
              </div>
              <div className="mt-auto px-2 pb-2">
                <div className="analytics-statistics-track h-1.5 rounded-full bg-[#2a2e39] overflow-hidden flex">
                  <div className="bg-emerald-500" style={{ width: `${trades.length ? wins.length / trades.length * 100 : 0}%` }}/>
                  <div className="bg-red-500" style={{ width: `${trades.length ? losses.length / trades.length * 100 : 0}%` }}/>
                  <div className="analytics-statistics-neutral flex-1 bg-gray-500"/>
                </div>
                <div className="mt-1 flex justify-between text-[8px] text-gray-500"><span>{wins.length} wins</span><span>{losses.length} losses</span><span>{breakeven.length} breakeven</span></div>
              </div>
            </section>
          </div>

          <section className="min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] flex flex-col overflow-hidden">
            <div className="h-8 shrink-0 flex items-center justify-between gap-2 px-2 border-b border-[#2a2e39]">
              <div className="flex items-center gap-1.5">
                <button onClick={() => monthChange(-1)} className="p-1 rounded hover:bg-[#2a2e39]" aria-label="Previous month"><ChevronLeft size={13}/></button>
                <span className="w-28 text-center text-[10px] font-bold">{monthName}</span>
                <button onClick={() => monthChange(1)} className="p-1 rounded hover:bg-[#2a2e39]" aria-label="Next month"><ChevronRight size={13}/></button>
                <button onClick={goToMarketMonth} className="ml-1 px-2 py-0.5 rounded border border-[#2a2e39] text-[9px] text-gray-300 hover:bg-[#2a2e39]">Market month</button>
              </div>
              <div className="flex items-center gap-2 text-[9px]"><span className="text-gray-400">Monthly stats:</span><b className={monthlyPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>{monthlyPnl >= 0 ? '+' : '-'}{money(monthlyPnl)}</b><span className="rounded-full bg-[#1e222d] px-2 py-0.5 text-violet-300">{activeDays} days</span></div>
            </div>
            <div className="flex-1 min-h-0 p-1.5 flex flex-col">
              <div className="grid grid-cols-[minmax(0,1fr)_74px] gap-0 h-full min-h-0">
                <div className="min-w-0 min-h-0 flex flex-col">
                  <div className="grid grid-cols-7 gap-0 h-5 shrink-0 mb-1">
                    {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => <div key={d} className="rounded-none bg-[#1e222d] text-center text-[9px] leading-5 font-semibold text-gray-400">{d}</div>)}
                  </div>
                  <div className="analytics-calendar-grid grid grid-cols-7 grid-rows-6 gap-0 flex-1 min-h-0">
                    {cells.map((d, i) => <CalendarDay key={d?.key || `empty-${i}`} day={d} selected={selectedDate === d?.key} onClick={() => d && setSelectedDate(d.key)}/>)}
                  </div>
                </div>
                <div className="min-h-0 flex flex-col pt-6 gap-0">
                  {weeks.map((w, i) => <div key={i} className="flex-1 min-h-0 rounded-none border border-[#2a2e39] bg-[#1e222d] px-1.5 py-1 flex flex-col justify-center">
                    <span className="text-[8px] text-gray-500">Week {i + 1}</span>
                    <b className={`text-[11px] leading-tight ${w.pnl > 0 ? 'text-emerald-400' : w.pnl < 0 ? 'text-red-400' : 'text-gray-300'}`}>{money(w.pnl)}</b>
                    <span className="text-[8px] text-gray-500">{w.trades} trades · {w.days} days</span>
                  </div>)}
                </div>
              </div>
            </div>
            <div className="h-6 shrink-0 px-2 border-t border-[#2a2e39] flex items-center justify-between text-[9px] text-gray-500">
              <span>{monthlyTrades} trades in {monthName}</span>
              <span>{activeDays} active trading days</span>
            </div>
          </section>
        </div>
      </div>
      {selectedDate && <TradeDayModal date={selectedDate} trades={selectedDayTrades} sessionId={sessionId} candles={rawData} timeframe={timeframe} onClose={() => setSelectedDate(null)} />}
    </div>
  );
}


function Metric({ title, value, color, detail, gauge, ring, streak }) {
  const progress = Number.isFinite(Number(gauge)) ? Math.max(0, Math.min(100, Number(gauge))) : null;
  return (
    <div className="min-w-0 rounded-md border border-[#2a2e39] bg-[#1a1e29] px-2 py-1.5 flex flex-col justify-center">
      <div className="text-[9px] leading-tight text-gray-400 truncate">{title}</div>
      <div className="mt-0.5 text-[15px] leading-tight font-bold tabular-nums truncate" style={{ color: color || '#f4f4f5' }}>{value}</div>
      {detail && <div className="mt-0.5 text-[8px] leading-tight text-gray-500 truncate">{detail}</div>}
      {progress != null && <div className="mt-1 h-1 rounded-full bg-[#303644] overflow-hidden"><div className="h-full rounded-full bg-blue-500" style={{ width: progress + '%' }}/></div>}
      {ring != null && !Number.isFinite(Number(gauge)) && <div className="mt-1 h-1 rounded-full bg-[#303644] overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: Math.max(0, Math.min(100, Number(ring) / (1 + Number(ring)) * 100)) + '%' }}/></div>}
      {streak && <div className="mt-0.5 text-[8px] text-gray-500">Consecutive result streak</div>}
    </div>
  );
}

function Stat({ label, value, color = 'text-gray-200' }) {
  return (
    <div className="min-w-0 flex items-center justify-between gap-2 text-[9px]">
      <span className="truncate text-gray-500">{label}</span>
      <span className={`shrink-0 font-semibold tabular-nums ${color}`}>{value}</span>
    </div>
  );
}

function CalendarDay({ day, selected, onClick }) {
  if (!day) return <div className="analytics-calendar-empty border border-[#2a2e39] bg-[#131722]"/>;
  const pnl = Number(day.pnl) || 0;
  const hasTrades = Number(day.trades) > 0;
  const tone = hasTrades
    ? pnl > 0 ? 'bg-emerald-900/45 border-[#2a2e39]'
      : pnl < 0 ? 'bg-red-950/45 border-[#2a2e39]'
      : 'bg-[#202530] border-[#2a2e39]'
    : 'bg-[#191d26] border-[#2a2e39]';
  return (
    <button type="button" onClick={onClick}
      className={`analytics-calendar-day min-w-0 min-h-0 rounded-none border px-1 py-0.5 flex flex-col items-center justify-center overflow-hidden transition-colors ${tone} ${hasTrades ? (pnl > 0 ? 'analytics-day-positive' : pnl < 0 ? 'analytics-day-negative' : 'analytics-day-neutral') : 'analytics-day-empty'} ${selected ? 'ring-1 ring-blue-500 border-blue-500' : 'hover:border-gray-500'}`}>
      <span className="text-[8px] leading-none text-gray-400">{day.day}</span>
      {hasTrades && <>
        <span className={`mt-1 text-[9px] leading-tight font-bold tabular-nums ${pnl > 0 ? 'text-emerald-400' : pnl < 0 ? 'text-red-400' : 'text-gray-300'}`}>
          {pnl > 0 ? '+' : pnl < 0 ? '-' : ''}{money(pnl)}
        </span>
        <span className="text-[7px] leading-tight text-gray-500">{day.trades} trades</span>
      </>}
    </button>
  );
}

function Empty({ text }) {
  return <div className="h-full grid place-items-center text-[10px] text-gray-500">{text}</div>;
}
;

  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  const monthName = monthCursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: 42 }, (_, i) => {
    const day = i - firstWeekday + 1;
    if (day < 1 || day > daysInMonth) return null;
    const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { day, key, ...(daily[key] || { pnl: 0, trades: 0, wins: 0 }) };
  });
  const weeks = Array.from({ length: 6 }, (_, week) => {
    const row = cells.slice(week * 7, week * 7 + 7).filter(Boolean);
    return { pnl: row.reduce((s, d) => s + d.pnl, 0), trades: row.reduce((s, d) => s + d.trades, 0), days: row.filter(d => d.trades).length };
  });
  const monthlyTrades = cells.filter(Boolean).reduce((s, d) => s + d.trades, 0);
  const monthlyPnl = cells.filter(Boolean).reduce((s, d) => s + d.pnl, 0);
  const activeDays = cells.filter(d => d?.trades).length;

  const longTrades = trades.filter(t => t.type === 'buy');
  const shortTrades = trades.filter(t => t.type === 'sell');
  const longWins = longTrades.filter(t => t.pnl > 0).length;
  const shortWins = shortTrades.filter(t => t.pnl > 0).length;
  const sessionPerformance = [
    { key: 'asian', label: 'Asia' },
    { key: 'london', label: 'London' },
    { key: 'newyork', label: 'New York' },
  ].map(session => {
    const start = Number(sessionTimes[session.key] ?? ({ asian: 3, london: 11, newyork: 16 }[session.key]));
    const end = Number(sessionEndTimes[session.key] ?? ({ asian: 8, london: 13, newyork: 18 }[session.key]));
    const sessionTrades = trades.filter(trade => {
      const timestamp = Number(trade.openTime);
      if (!Number.isFinite(timestamp)) return false;
      const marketDateTime = new Date((timestamp + MARKET_TZ_OFFSET_SECONDS) * 1000);
      const hour = marketDateTime.getUTCHours() + marketDateTime.getUTCMinutes() / 60;
      return start < end ? hour >= start && hour < end : start > end ? hour >= start || hour < end : false;
    });
    return {
      ...session,
      trades: sessionTrades.length,
      pnl: sessionTrades.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0),
    };
  }).filter(session => session.trades > 0);
  const bestSession = [...sessionPerformance].sort((a, b) => b.pnl - a.pnl)[0] || null;
  const worstSession = [...sessionPerformance].sort((a, b) => a.pnl - b.pnl)[0] || null;
  let maxBalance = startBalance;
  let runningBalance = startBalance;
  let maxClosedDrawdown = 0;
  trades.forEach(t => {
    runningBalance += t.pnl;
    maxBalance = Math.max(maxBalance, runningBalance);
    if (maxBalance > 0) maxClosedDrawdown = Math.max(maxClosedDrawdown, (maxBalance - runningBalance) / maxBalance * 100);
  });
  const rTrades = trades.filter(t => Number.isFinite(Number(t.riskAmount)) && Number(t.riskAmount) > 0);
  const averageR = rTrades.length
    ? rTrades.reduce((sum, trade) => sum + Number(trade.pnl) / Number(trade.riskAmount), 0) / rTrades.length
    : 0;
  const returnPct = startBalance ? netPnl / startBalance * 100 : 0;
  const monthChange = (offset) => setMonthCursor(new Date(year, month + offset, 1));
  const selectedDayTrades = selectedDate ? trades.filter(t => dateKey(t.closeTime || t.openTime) === selectedDate) : [];
  const goToMarketMonth = () => {
    const marketTime = rawData?.[currentIndex]?.time;
    const latestTradeTime = trades.reduce((latest, trade) => Math.max(latest, trade.closeTime || trade.openTime || 0), 0);
    const timestamp = marketTime || latestTradeTime;
    if (timestamp) setMonthCursor(marketMonth(timestamp));
  };
  // Report the actual active trading session, not the much wider CSV/backtest
  // data-selection window. This prevents inactive calendar days inflating elapsed time.
  const tradeStart = trades.length ? Math.min(...trades.map(t => Number(t.openTime)).filter(Number.isFinite)) : null;
  const tradeEnd = trades.length ? Math.max(...trades.map(t => Number(t.closeTime)).filter(Number.isFinite)) : null;
  const rangeStart = Number.isFinite(tradeStart) ? tradeStart : (rawData[0]?.time ?? screenshotCandles[0]?.time ?? null);
  const rangeEnd = Number.isFinite(tradeEnd) ? tradeEnd : (rawData[rawData.length - 1]?.time ?? screenshotCandles[screenshotCandles.length - 1]?.time ?? null);
  const formatRangeTime = value => value == null ? '—' : marketDate(value).toLocaleString(undefined, {
    timeZone: 'UTC', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
  const rangeSeconds = rangeStart != null && rangeEnd != null ? Math.max(0, Number(rangeEnd) - Number(rangeStart)) : 0;
  const rangeElapsed = rangeSeconds >= 86400
    ? Math.floor(rangeSeconds / 86400)+'d '+Math.floor(rangeSeconds % 86400 / 3600)+'h '+Math.floor(rangeSeconds % 3600 / 60)+'m'
    : rangeSeconds >= 3600 ? Math.floor(rangeSeconds / 3600)+'h '+Math.floor(rangeSeconds % 3600 / 60)+'m'
    : Math.floor(rangeSeconds / 60)+'m';
  const backtestRange = { from: formatRangeTime(rangeStart), to: formatRangeTime(rangeEnd), elapsed: 'Elapsed: '+rangeElapsed };

  const streakText = latestTrade ? (latestTrade.pnl > 0 ? 'Winning' : latestTrade.pnl < 0 ? 'Losing' : 'Flat') : 'No streak';
  const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const weekdayStats = weekdayNames.map((label, weekday) => {
    const matching = trades.filter(trade => marketDate(trade.closeTime || trade.openTime).getUTCDay() === weekday);
    return { label, trades: matching.length, pnl: matching.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0) };
  });
  const mostActiveWeekday = [...weekdayStats].sort((a, b) => b.trades - a.trades)[0];
  const weekdaysWithTrades = weekdayStats.filter(day => day.trades > 0);
  const mostProfitableWeekday = [...weekdaysWithTrades].sort((a, b) => b.pnl - a.pnl)[0] || null;
  const leastProfitableWeekday = [...weekdaysWithTrades].sort((a, b) => a.pnl - b.pnl)[0] || null;
  const profitableDays = dailyEntries.filter(([, day]) => day.pnl > 0).length;
  const totalActiveDays = dailyEntries.length;
  const averageDurationSeconds = trades.length ? trades.reduce((sum, trade) => {
    const duration = Number(trade.closeTime) - Number(trade.openTime);
    return sum + (Number.isFinite(duration) && duration > 0 ? duration : 0);
  }, 0) / trades.length : 0;
  const averageDurationLabel = averageDurationSeconds >= 3600
    ? Math.floor(averageDurationSeconds / 3600) + 'h ' + Math.floor(averageDurationSeconds % 3600 / 60) + 'm'
    : averageDurationSeconds >= 60 ? Math.floor(averageDurationSeconds / 60) + 'm ' + Math.floor(averageDurationSeconds % 60) + 's' : Math.round(averageDurationSeconds) + ' sec';


  const exportAnalyticsPdf = async () => {
    // The installed desktop app uses Electron's native Save As dialog.
    // Keep the print-window fallback for browser/PWA users.
    const isDesktop = Boolean(window.tradePastDesktop?.isElectron);
    const printWindow = isDesktop ? null : window.open('', '_blank');
    if (!isDesktop && !printWindow) {
      window.alert('The report window was blocked. Allow pop-ups or use the installed desktop app to save the PDF directly.');
      return;
    }
    if (printWindow) printWindow.document.write('<!doctype html><title>Preparing TradePast report</title><body style="font:14px Arial;padding:32px;background:#0b0e11;color:#d5d9e2">Preparing your analytics report and loading trade screenshots…</body>');
    setIsExportingPdf(true);
    try {
      const screenshots = {};
      await Promise.all(trades.map(async trade => {
        const key = String(trade.id);
        // Prefer the immutable image captured at trade close; later drawing edits
        // must not rewrite the historical journal screenshot.
        const saved = await getTradeScreenshot(trade.id, sessionId || 'unsaved-session');
        const image = saved || renderTradeScreenshot(trade, screenshotCandles, timeframe, 'dark', {
          drawings: trade.drawingSnapshot?.drawings || [],
          chartDrawings: trade.drawingSnapshot?.chartDrawings || {},
          pencilStrokes: trade.drawingSnapshot?.pencilStrokes || [],
        });
        if (!saved && image) await saveTradeScreenshot(trade.id, image, sessionId || 'unsaved-session').catch(() => false);
        if (image) screenshots[key] = image;
      }));
      const metrics = {
        netPnl, returnPct, totalTrades: trades.length, wins: wins.length, losses: losses.length,
        breakeven: breakeven.length, winRate, grossProfit, grossLoss, avgWin, avgLoss, avgRatio,
        profitFactor, averageR, maxClosedDrawdown, largestWin, largestLoss, maxWins, maxLosses,
        currentStreak: `${currentTradeStreak} ${streakText.toLowerCase()}`,
        longTrades: longTrades.length, longWinRate: longTrades.length ? longWins / longTrades.length * 100 : 0,
        shortTrades: shortTrades.length, shortWinRate: shortTrades.length ? shortWins / shortTrades.length * 100 : 0,
        bestSession: bestSession ? { label: bestSession.label, pnl: bestSession.pnl, trades: bestSession.trades } : null,
        worstSession: worstSession ? { label: worstSession.label, pnl: worstSession.pnl, trades: worstSession.trades } : null,
        maxBalance,
      };
      const html = buildAnalyticsPrintHtml({
        traderName: store.playerName || 'Trader',
        symbol: store.symbol,
        sessionId,
        startBalance,
        balance,
        timezone: store.timezone || 'UTC+3',
        backtestRange,
        trades,
        metrics,
        dailyEntries,
        curve,
        screenshots,
      });
      if (isDesktop) {
        const result = await window.tradePastDesktop.exportAnalyticsPdf(html);
        if (!result?.canceled) window.alert('Analytics PDF saved successfully.');
      } else {
        writeAnalyticsPrintWindow(printWindow, html);
      }
    } catch (error) {
      if (printWindow && !printWindow.closed) printWindow.close();
      window.alert(error?.message || 'The analytics PDF could not be prepared. Please try again.');
      console.error('Analytics PDF export failed:', error);
    } finally {
      setIsExportingPdf(false);
    }
  };


  return (
    <div className="analytics-modal-overlay fixed inset-0 z-[300] bg-[#0b0e11] p-1.5 sm:p-2" onClick={closeAnalytics}>
      <div className="analytics-modal-shell h-full w-full overflow-hidden rounded-lg border border-[#2a2e39] bg-[#131722] text-white flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="h-8 shrink-0 flex items-center justify-between px-3 border-b border-[#2a2e39]">
          <div className="flex items-center gap-2 text-xs font-bold"><BarChart3 size={14} className="text-blue-400"/> TradePast <span className="text-gray-400 font-medium">Performance analytics</span></div>
          <div className="flex items-center gap-2">
            <button onClick={exportAnalyticsPdf} disabled={isExportingPdf} className="theme-action-contrast inline-flex items-center gap-1.5 rounded bg-blue-600 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-blue-500 disabled:cursor-wait disabled:opacity-60"><Download size={12}/>{isExportingPdf ? 'Preparing PDF…' : 'Export PDF'}</button>
            <button onClick={closeAnalytics} className={`!bg-transparent rounded p-1 transition-colors ${uiMode === 'light' ? 'text-slate-500 hover:!bg-slate-100 hover:text-slate-900' : 'text-gray-400 hover:!bg-[#2a2e39] hover:text-white'}`} aria-label="Close analytics"><X size={15}/></button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-1.5 p-1.5 shrink-0">
          <Metric title="Net P&L" value={`${netPnl >= 0 ? '+' : '-'}${money(netPnl)}`} color={netPnl >= 0 ? '#21c58b' : '#f05252'} detail={`${returnPct >= 0 ? '+' : ''}${returnPct.toFixed(2)}% return`}/>
          <Metric title="Trade win %" value={fmtPct(winRate)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${wins.length} wins · ${losses.length} losses`} gauge={winRate}/>
          <Metric title="Avg win/loss trade" value={avgRatio.toFixed(2)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${money(avgWin)} avg win / -${money(avgLoss)} avg loss`}/>
          <Metric title="Profit factor" value={profitFactor === Infinity ? '∞' : profitFactor.toFixed(2)} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={`${trades.length} closed trades`} ring={profitFactor}/>
          <Metric title="Average R" value={`${averageR >= 0 ? '+' : ''}${averageR.toFixed(2)}R`} color={averageR >= 0 ? '#21c58b' : '#f05252'} detail="Average realized R multiple"/>
          <Metric title="Closed DD" value={`${maxClosedDrawdown.toFixed(2)}%`} color="#f05252" detail="Closed-trade equity curve"/>
          <Metric title="Current streak" value={`${currentTradeStreak} trades`} color={uiMode === 'light' ? '#1e293b' : '#f4f4f5'} detail={streakText} streak/>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-[minmax(220px,34%)_minmax(0,1fr)] gap-1.5 px-1.5 pb-1.5">
          <div className="min-h-0 grid grid-rows-[minmax(0,1fr)_minmax(0,1fr)] gap-1.5">
            <section className="min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] flex flex-col overflow-hidden">
              <div className="h-7 shrink-0 flex items-center justify-between px-2 border-b border-[#2a2e39]">
                <span className="text-[10px] font-semibold text-gray-200">Trade-by-trade cumulative P&L</span>
                <span className={`text-[10px] font-bold ${cumulative >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{money(cumulative)}</span>
              </div>
              <div className="flex-1 min-h-0 p-1">
                {curve.length ? <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={curve} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                    <defs><linearGradient id="analyticsPnlFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2c67c5" stopOpacity={0.34}/><stop offset="100%" stopColor="#ffffff" stopOpacity={0.03}/></linearGradient></defs>
                    <CartesianGrid vertical={false} horizontal={false}/>
                    <XAxis dataKey="label" tick={{ fill: '#777d84', fontSize: 8 }} axisLine={false} tickLine={false} minTickGap={20}/>
                    <YAxis tick={{ fill: '#777d84', fontSize: 8 }} axisLine={false} tickLine={false} width={38} tickFormatter={v => v === 0 ? '$0' : `$${(v / 1000).toFixed(0)}k`}/>
                    <Tooltip contentStyle={{ background: uiMode === 'light' ? '#ffffff' : '#131722', border: '1px solid ' + (uiMode === 'light' ? '#dbe2ea' : '#2a2e39'), borderRadius: 5, fontSize: 10, color: uiMode === 'light' ? '#1e293b' : '#f3f4f6' }} labelStyle={{ color: uiMode === 'light' ? '#64748b' : '#aab0b6' }} formatter={v => [money(v), 'Cumulative P&L']}/>
                    <Area type="monotone" dataKey="pnl" stroke="#2c67c5" strokeWidth={2.5} fill="url(#analyticsPnlFill)" isAnimationActive={false}/>
                  </AreaChart>
                </ResponsiveContainer> : <Empty text="Close trades to build your P&L curve"/>}
              </div>
            </section>

            <section className="analytics-statistics-panel min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] overflow-hidden flex flex-col">
              <div className="h-7 shrink-0 flex items-center gap-1.5 px-2 border-b border-[#2a2e39] text-[10px] font-semibold text-gray-200"><Award size={12} className="text-amber-400"/> Trading statistics</div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 p-2 content-start">
                <Stat label="Largest win" value={`+${money(largestWin)}`} color="text-emerald-400"/>
                <Stat label="Largest loss" value={`-${money(largestLoss)}`} color="text-red-400"/>
                <Stat label="Max consecutive wins" value={maxWins}/>
                <Stat label="Max consecutive losses" value={maxLosses}/>
                <Stat label="Total trades" value={trades.length}/>
                <Stat label="Breakeven" value={breakeven.length}/>
                <Stat label="Long trades" value={`${longTrades.length} · ${longTrades.length ? Math.round(longWins / longTrades.length * 100) : 0}% win`} color="text-emerald-400"/>
                <Stat label="Short trades" value={`${shortTrades.length} · ${shortTrades.length ? Math.round(shortWins / shortTrades.length * 100) : 0}% win`} color="text-red-400"/>
                <Stat label="Final balance" value={money(balance)}/>
                <Stat label="Max balance" value={money(maxBalance)}/>
                <Stat label="Best session" value={bestSession ? `${bestSession.label} · +${money(bestSession.pnl)}` : '—'} color={bestSession?.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}/>
                <Stat label="Worst session" value={worstSession ? `${worstSession.label} · ${worstSession.pnl > 0 ? '+' : '-'}${money(worstSession.pnl)}` : '—'} color={worstSession?.pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}/>
              </div>
              <div className="mt-auto px-2 pb-2">
                <div className="analytics-statistics-track h-1.5 rounded-full bg-[#2a2e39] overflow-hidden flex">
                  <div className="bg-emerald-500" style={{ width: `${trades.length ? wins.length / trades.length * 100 : 0}%` }}/>
                  <div className="bg-red-500" style={{ width: `${trades.length ? losses.length / trades.length * 100 : 0}%` }}/>
                  <div className="analytics-statistics-neutral flex-1 bg-gray-500"/>
                </div>
                <div className="mt-1 flex justify-between text-[8px] text-gray-500"><span>{wins.length} wins</span><span>{losses.length} losses</span><span>{breakeven.length} breakeven</span></div>
              </div>
            </section>
          </div>

          <section className="min-h-0 rounded-md border border-[#2a2e39] bg-[#131722] flex flex-col overflow-hidden">
            <div className="h-8 shrink-0 flex items-center justify-between gap-2 px-2 border-b border-[#2a2e39]">
              <div className="flex items-center gap-1.5">
                <button onClick={() => monthChange(-1)} className="p-1 rounded hover:bg-[#2a2e39]" aria-label="Previous month"><ChevronLeft size={13}/></button>
                <span className="w-28 text-center text-[10px] font-bold">{monthName}</span>
                <button onClick={() => monthChange(1)} className="p-1 rounded hover:bg-[#2a2e39]" aria-label="Next month"><ChevronRight size={13}/></button>
                <button onClick={goToMarketMonth} className="ml-1 px-2 py-0.5 rounded border border-[#2a2e39] text-[9px] text-gray-300 hover:bg-[#2a2e39]">Market month</button>
              </div>
              <div className="flex items-center gap-2 text-[9px]"><span className="text-gray-400">Monthly stats:</span><b className={monthlyPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}>{monthlyPnl >= 0 ? '+' : '-'}{money(monthlyPnl)}</b><span className="rounded-full bg-[#1e222d] px-2 py-0.5 text-violet-300">{activeDays} days</span></div>
            </div>
            <div className="flex-1 min-h-0 p-1.5 flex flex-col">
              <div className="grid grid-cols-[minmax(0,1fr)_74px] gap-0 h-full min-h-0">
                <div className="min-w-0 min-h-0 flex flex-col">
                  <div className="grid grid-cols-7 gap-0 h-5 shrink-0 mb-1">
                    {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => <div key={d} className="rounded-none bg-[#1e222d] text-center text-[9px] leading-5 font-semibold text-gray-400">{d}</div>)}
                  </div>
                  <div className="analytics-calendar-grid grid grid-cols-7 grid-rows-6 gap-0 flex-1 min-h-0">
                    {cells.map((d, i) => <CalendarDay key={d?.key || `empty-${i}`} day={d} selected={selectedDate === d?.key} onClick={() => d && setSelectedDate(d.key)}/>)}
                  </div>
                </div>
                <div className="min-h-0 flex flex-col pt-6 gap-0">
                  {weeks.map((w, i) => <div key={i} className="flex-1 min-h-0 rounded-none border border-[#2a2e39] bg-[#1e222d] px-1.5 py-1 flex flex-col justify-center">
                    <span className="text-[8px] text-gray-500">Week {i + 1}</span>
                    <b className={`text-[11px] leading-tight ${w.pnl > 0 ? 'text-emerald-400' : w.pnl < 0 ? 'text-red-400' : 'text-gray-300'}`}>{money(w.pnl)}</b>
                    <span className="text-[8px] text-gray-500">{w.trades} trades · {w.days} days</span>
                  </div>)}
                </div>
              </div>
            </div>
            <div className="h-6 shrink-0 px-2 border-t border-[#2a2e39] flex items-center justify-between text-[9px] text-gray-500">
              <span>{monthlyTrades} trades in {monthName}</span>
              <span>{activeDays} active trading days</span>
            </div>
          </section>
        </div>
      </div>
      {selectedDate && <TradeDayModal date={selectedDate} trades={selectedDayTrades} sessionId={sessionId} candles={rawData} timeframe={timeframe} onClose={() => setSelectedDate(null)} />}
    </div>
  );
}


function Metric({ title, value, color, detail, gauge, ring, streak }) {
  const progress = Number.isFinite(Number(gauge)) ? Math.max(0, Math.min(100, Number(gauge))) : null;
  return (
    <div className="min-w-0 rounded-md border border-[#2a2e39] bg-[#1a1e29] px-2 py-1.5 flex flex-col justify-center">
      <div className="text-[9px] leading-tight text-gray-400 truncate">{title}</div>
      <div className="mt-0.5 text-[15px] leading-tight font-bold tabular-nums truncate" style={{ color: color || '#f4f4f5' }}>{value}</div>
      {detail && <div className="mt-0.5 text-[8px] leading-tight text-gray-500 truncate">{detail}</div>}
      {progress != null && <div className="mt-1 h-1 rounded-full bg-[#303644] overflow-hidden"><div className="h-full rounded-full bg-blue-500" style={{ width: progress + '%' }}/></div>}
      {ring != null && !Number.isFinite(Number(gauge)) && <div className="mt-1 h-1 rounded-full bg-[#303644] overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: Math.max(0, Math.min(100, Number(ring) / (1 + Number(ring)) * 100)) + '%' }}/></div>}
      {streak && <div className="mt-0.5 text-[8px] text-gray-500">Consecutive result streak</div>}
    </div>
  );
}

function Stat({ label, value, color = 'text-gray-200' }) {
  return (
    <div className="min-w-0 flex items-center justify-between gap-2 text-[9px]">
      <span className="truncate text-gray-500">{label}</span>
      <span className={`shrink-0 font-semibold tabular-nums ${color}`}>{value}</span>
    </div>
  );
}

function CalendarDay({ day, selected, onClick }) {
  if (!day) return <div className="analytics-calendar-empty border border-[#2a2e39] bg-[#131722]"/>;
  const pnl = Number(day.pnl) || 0;
  const hasTrades = Number(day.trades) > 0;
  const tone = hasTrades
    ? pnl > 0 ? 'bg-emerald-900/45 border-[#2a2e39]'
      : pnl < 0 ? 'bg-red-950/45 border-[#2a2e39]'
      : 'bg-[#202530] border-[#2a2e39]'
    : 'bg-[#191d26] border-[#2a2e39]';
  return (
    <button type="button" onClick={onClick}
      className={`analytics-calendar-day min-w-0 min-h-0 rounded-none border px-1 py-0.5 flex flex-col items-center justify-center overflow-hidden transition-colors ${tone} ${hasTrades ? (pnl > 0 ? 'analytics-day-positive' : pnl < 0 ? 'analytics-day-negative' : 'analytics-day-neutral') : 'analytics-day-empty'} ${selected ? 'ring-1 ring-blue-500 border-blue-500' : 'hover:border-gray-500'}`}>
      <span className="text-[8px] leading-none text-gray-400">{day.day}</span>
      {hasTrades && <>
        <span className={`mt-1 text-[9px] leading-tight font-bold tabular-nums ${pnl > 0 ? 'text-emerald-400' : pnl < 0 ? 'text-red-400' : 'text-gray-300'}`}>
          {pnl > 0 ? '+' : pnl < 0 ? '-' : ''}{money(pnl)}
        </span>
        <span className="text-[7px] leading-tight text-gray-500">{day.trades} trades</span>
      </>}
    </button>
  );
}

function Empty({ text }) {
  return <div className="h-full grid place-items-center text-[10px] text-gray-500">{text}</div>;
}

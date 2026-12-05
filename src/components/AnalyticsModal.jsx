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
  const analyticsDesign = store.analyticsDesign || 'basic';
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


  if (analyticsDesign === 'hobo') {
    const surface = uiMode === 'light' ? '#ffffff' : '#292a31';
    const panel = uiMode === 'light' ? '#f8fafc' : '#202127';
    const border = uiMode === 'light' ? '#dbe2ea' : '#383941';
    const primaryText = uiMode === 'light' ? '#1e293b' : '#f1f2f4';
    const mutedText = uiMode === 'light' ? '#64748b' : '#a0a1a8';
    const balanceCurve = curve.map(point => ({ ...point, accountBalance: startBalance + point.pnl }));
    return (
      <div className="analytics-modal-overlay fixed inset-0 z-[300] p-3 sm:p-5" style={{ background: uiMode === 'light' ? '#eef1f5' : '#1d1e23' }} onClick={closeAnalytics}>
        <div className="analytics-modal-shell h-full w-full overflow-hidden rounded-xl flex flex-col" style={{ background: panel, color: primaryText }} onClick={e => e.stopPropagation()}>
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b" style={{ borderColor: border }}>
            <div><div className="text-sm font-bold tracking-wide">TRADEPAST <span className="ml-2 text-xs font-medium" style={{ color: mutedText }}>Performance overview</span></div>
              <div className="mt-1 text-[10px]" style={{ color: mutedText }}>{store.symbol} · {backtestRange.from} — {backtestRange.to} · {backtestRange.elapsed}</div></div>
            <div className="flex items-center gap-2">
              <button onClick={exportAnalyticsPdf} disabled={isExportingPdf} className="theme-action-contrast inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-60"><Download size={13}/>{isExportingPdf ? 'Preparing PDF…' : 'Export PDF'}</button>
              <button onClick={closeAnalytics} className="rounded-md p-2 hover:bg-white/10" style={{ color: mutedText }} aria-label="Close analytics"><X size={17}/></button>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-3">
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <HoboMetric title="Total P&L" value={(netPnl < 0 ? '-' : '') + money(netPnl)} detail={(returnPct >= 0 ? '+' : '') + returnPct.toFixed(2) + '% return'} color={netPnl >= 0 ? '#35d18a' : '#f16a70'} surface={surface} muted={mutedText}/>
              <HoboMetric title="Trade Win %" value={fmtPct(winRate)} detail={wins.length + ' wins · ' + losses.length + ' losses'} gauge={winRate} surface={surface} muted={mutedText}/>
              <HoboMetric title="Avg Win / Avg Loss" value={avgRatio.toFixed(2)} detail={money(avgWin) + ' avg win · ' + money(avgLoss) + ' avg loss'} surface={surface} muted={mutedText}/>
              <HoboMetric title="Day Win %" value={(totalActiveDays ? (profitableDays / totalActiveDays * 100).toFixed(1) : '0.0') + '%'} detail={profitableDays + ' profitable days of ' + totalActiveDays} gauge={totalActiveDays ? profitableDays / totalActiveDays * 100 : 0} surface={surface} muted={mutedText}/>
              <HoboMetric title="Profit Factor" value={profitFactor === Infinity ? '∞' : profitFactor.toFixed(2)} detail={trades.length + ' closed trades'} ring={profitFactor} surface={surface} muted={mutedText}/>
              <HoboMetric title="Average R" value={(averageR >= 0 ? '+' : '') + averageR.toFixed(2) + 'R'} detail="Average realized R multiple" color={averageR >= 0 ? '#35d18a' : '#f16a70'} surface={surface} muted={mutedText}/>
            </div>
            <section className="rounded-xl p-4 sm:p-5" style={{ background: surface, border: '1px solid ' + border }}>
              <div className="flex items-center justify-between gap-3 mb-3"><div><h3 className="text-xs font-semibold">Account Balance</h3><p className="mt-1 text-[10px]" style={{ color: mutedText }}>Equity calculated from closed trades</p></div>
                <div className="text-right"><div className="text-lg font-bold" style={{ color: balance >= startBalance ? '#35d18a' : '#f16a70' }}>{money(balance)}</div><div className="text-[9px]" style={{ color: mutedText }}>Final balance</div></div></div>
              <div className="h-[230px] sm:h-[290px]">
                {balanceCurve.length ? <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={balanceCurve} margin={{ top: 8, right: 14, left: 4, bottom: 2 }}>
                    <defs><linearGradient id="hoboBalanceFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#85858d" stopOpacity={0.28}/><stop offset="100%" stopColor="#85858d" stopOpacity={0.02}/></linearGradient></defs>
                    <CartesianGrid stroke={border} strokeDasharray="3 4" vertical={false}/>
                    <XAxis dataKey="label" tick={{ fill: mutedText, fontSize: 9 }} axisLine={{ stroke: border }} tickLine={false} minTickGap={28}/>
                    <YAxis tick={{ fill: mutedText, fontSize: 9 }} axisLine={false} tickLine={false} width={58} tickFormatter={v => ' fixed inset-0 z-[300] bg-[#0b0e11] p-1.5 sm:p-2" onClick={closeAnalytics}>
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
              <div className="grid grid-cols-[minmax(0,1fr)_74px] gap-1.5 h-full min-h-0">
                <div className="min-w-0 min-h-0 flex flex-col">
                  <div className="grid grid-cols-7 gap-1 h-5 shrink-0 mb-1">
                    {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => <div key={d} className="rounded bg-[#1e222d] text-center text-[9px] leading-5 font-semibold text-gray-400">{d}</div>)}
                  </div>
                  <div className="grid grid-cols-7 grid-rows-6 gap-1 flex-1 min-h-0">
                    {cells.map((d, i) => <CalendarDay key={d?.key || `empty-${i}`} day={d} selected={selectedDate === d?.key} onClick={() => d && setSelectedDate(d.key)}/>)}
                  </div>
                </div>
                <div className="min-h-0 flex flex-col pt-6 gap-1">
                  {weeks.map((w, i) => <div key={i} className="flex-1 min-h-0 rounded border border-[#2a2e39] bg-[#1e222d] px-1.5 py-1 flex flex-col justify-center">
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


function HoboMetric({ title, value, detail, color, gauge, ring, surface, muted }) {
  return <div className="min-h-[104px] rounded-xl p-4 flex items-center justify-between gap-3" style={{ background: surface }}>
    <div className="min-w-0"><div className="text-[10px] font-semibold uppercase tracking-wide truncate" style={{ color: muted }}>{title}</div><div className="mt-2 text-xl sm:text-2xl font-bold leading-tight truncate" style={{ color: color || '#f1f2f4' }}>{value}</div><div className="mt-1 text-[10px] truncate" style={{ color: muted }}>{detail}</div></div>
    {gauge != null && <div className="w-12 h-12 rounded-full shrink-0 grid place-items-center" style={{ background: 'conic-gradient(#35d18a ' + gauge + '%, #e85d66 0)' }}><div className="w-9 h-9 rounded-full" style={{ background: surface }}/></div>}
    {ring != null && <div className="w-12 h-12 rounded-full shrink-0 grid place-items-center" style={{ background: 'conic-gradient(#35d18a ' + Math.max(0, Math.min(100, ring / (1 + ring) * 100)) + '%, #e85d66 0)' }}><div className="w-9 h-9 rounded-full grid place-items-center text-[9px] font-bold" style={{ background: surface, color: muted }}>{ring === Infinity ? '∞' : ring.toFixed(1)}</div></div>}
  </div>;
}
function HoboInfoCard({ title, value, detail, valueColor, surface, muted }) {
  return <div className="min-h-[88px] rounded-xl p-4 flex flex-col justify-center" style={{ background: surface }}>
    <div className="text-[10px] font-semibold" style={{ color: muted }}>{title}</div><div className="mt-2 text-lg font-bold truncate" style={{ color: valueColor || '#f1f2f4' }}>{value}</div>{detail && <div className="mt-1 text-[10px]" style={{ color: muted }}>{detail}</div>}
  </div>;
}
function HoboDetail({ label, value, positive, negative }) {
  return <div className="flex items-center justify-between gap-2 border-b border-white/10 py-2 text-[11px]"><span className="text-gray-400">{label}</span><b className={positive ? 'text-emerald-400' : negative ? 'text-red-400' : 'text-gray-200'}>{value}</b></div>;
}

function Metric({ title, value, color, detail, gauge, ring, streak }) {
  return <div className="h-[58px] min-w-0 rounded-md bg-[#1e222d] border border-[#2a2e39] px-2.5 py-1.5 flex items-center justify-between gap-1">
    <div className="min-w-0">
      <div className="text-[8px] text-gray-500 truncate">{title}</div>
      <div className="text-[15px] font-bold leading-5 truncate" style={{ color }}>{value}</div>
      <div className="text-[8px] text-gray-500 truncate">{detail}</div>
    </div>
    {gauge != null && <div className="w-8 h-8 rounded-full shrink-0 grid place-items-center" style={{ background: `conic-gradient(#20bd89 ${gauge}%, #ef5350 0)` }}><div className="w-6 h-6 rounded-full bg-[#1e222d]"/></div>}
    {ring != null && <div className="w-8 h-8 rounded-full shrink-0 border-[3px]" style={{ borderColor: ring >= 1 ? '#20bd89' : '#ef5350', opacity: 0.9 }}/>}
    {streak && <Activity size={20} className="shrink-0 text-emerald-400"/>}
  </div>;
}
function Stat({ label, value, color = 'text-gray-200' }) {
  return <div className="flex items-center justify-between gap-1 text-[9px] border-b border-[#2a2e39]/70 py-0.5"><span className="text-gray-500 truncate">{label}</span><b className={`font-mono ${color}`}>{value}</b></div>;
}
function CalendarDay({ day, selected, onClick }) {
  if (!day) return <div className="analytics-calendar-empty rounded"/>;
  const positive = day.pnl > 0, negative = day.pnl < 0;
  const active = day.trades > 0;
  const background = !active ? '#1e222d' : positive ? '#003a2b' : negative ? '#551b1b' : '#1d2d4b';
  const border = selected ? '#60a5fa' : !active ? '#2a2e39' : positive ? '#087b5a' : negative ? '#a33b3b' : '#4268ad';
  const primary = positive ? '#6ee7b7' : negative ? '#fca5a5' : '#bfdbfe';
  return <button type="button" onClick={onClick} title={day.trades + ' trades · click to open day journal'} className={`analytics-calendar-day ${!active ? 'analytics-day-empty' : positive ? 'analytics-day-positive' : negative ? 'analytics-day-negative' : 'analytics-day-neutral'} rounded border min-w-0 p-1 flex flex-col items-end overflow-hidden text-left hover:brightness-95 focus:outline-none focus:ring-1 focus:ring-blue-400`} style={{ background, borderColor: border, color: '#d1d5db' }}>
    <span style={{ color: '#9ca3af' }} className="text-[8px]">{day.day}</span>
    {active && <div className="mt-auto mb-auto w-full text-center min-w-0">
      <b style={{ color: primary }} className="block text-[10px] leading-3 truncate">{day.pnl >= 0 ? '' : '-'}{money(day.pnl)}</b>
      <span style={{ color: '#d1d5db' }} className="block text-[8px]">{day.trades} {day.trades === 1 ? 'trade' : 'trades'}</span>
      <span style={{ color: '#9ca3af' }} className="block text-[7px]">{Math.round(day.wins / day.trades * 100)}% win</span>
    </div>}
  </button>;
}
function Empty({ text }) {
  return <div className="h-full grid place-items-center text-[10px] text-gray-500">{text}</div>;
}
 + (v / 1000).toFixed(1) + 'k'}/>
                    <Tooltip contentStyle={{ background: surface, border: '1px solid ' + border, borderRadius: 8, fontSize: 11, color: primaryText }} labelStyle={{ color: mutedText }} formatter={v => [money(v), 'Account balance']}/>
                    <Area type="monotone" dataKey="accountBalance" stroke="#85858d" strokeWidth={2.2} fill="url(#hoboBalanceFill)" isAnimationActive={false}/>
                  </AreaChart>
                </ResponsiveContainer> : <Empty text="Close trades to build your account balance curve"/>}
              </div>
            </section>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <HoboInfoCard title="Most Active Day" value={mostActiveWeekday?.trades ? mostActiveWeekday.label : '—'} detail={mostActiveWeekday?.trades ? mostActiveWeekday.trades + ' trades' : 'No closed trades'} surface={surface} muted={mutedText}/>
              <HoboInfoCard title="Most Profitable Day" value={mostProfitableWeekday?.label || '—'} detail={mostProfitableWeekday ? money(mostProfitableWeekday.pnl) : 'No closed trades'} valueColor="#35d18a" surface={surface} muted={mutedText}/>
              <HoboInfoCard title="Least Profitable Day" value={leastProfitableWeekday?.label || '—'} detail={leastProfitableWeekday ? money(leastProfitableWeekday.pnl) : 'No closed trades'} valueColor={leastProfitableWeekday?.pnl < 0 ? '#f16a70' : primaryText} surface={surface} muted={mutedText}/>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <HoboInfoCard title="Total Number of Trades" value={trades.length} surface={surface} muted={mutedText}/>
              <HoboInfoCard title="Total Number of Losing Trades" value={losses.length} surface={surface} muted={mutedText}/>
              <HoboInfoCard title="Average Trade Duration" value={averageDurationLabel} surface={surface} muted={mutedText}/>
              <HoboInfoCard title="Maximum Drawdown" value={maxClosedDrawdown.toFixed(2) + '%'} valueColor="#f16a70" surface={surface} muted={mutedText}/>
            </div>
            <section className="rounded-xl p-4" style={{ background: surface, border: '1px solid ' + border }}>
              <div className="flex items-center justify-between gap-3 mb-3"><h3 className="text-xs font-semibold">Trading Details</h3><span className="text-[10px]" style={{ color: mutedText }}>{trades.length} closed trades</span></div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-2">
                <HoboDetail label="Gross profit" value={money(grossProfit)} positive/>
                <HoboDetail label="Gross loss" value={'-' + money(grossLoss)}/>
                <HoboDetail label="Largest win" value={money(largestWin)} positive/>
                <HoboDetail label="Largest loss" value={'-' + money(largestLoss)} negative/>
                <HoboDetail label="Consecutive wins" value={maxWins}/>
                <HoboDetail label="Consecutive losses" value={maxLosses}/>
                <HoboDetail label="Long trades" value={longTrades.length + ' · ' + (longTrades.length ? Math.round(longWins / longTrades.length * 100) : 0) + '% wins'}/>
                <HoboDetail label="Short trades" value={shortTrades.length + ' · ' + (shortTrades.length ? Math.round(shortWins / shortTrades.length * 100) : 0) + '% wins'}/>
                <HoboDetail label="Best session" value={bestSession ? bestSession.label + ' · ' + money(bestSession.pnl) : '—'}/>
                <HoboDetail label="Worst session" value={worstSession ? worstSession.label + ' · ' + money(worstSession.pnl) : '—'}/>
              </div>
            </section>
          </div>
        </div>
        {selectedDate && <TradeDayModal date={selectedDate} trades={selectedDayTrades} sessionId={sessionId} candles={rawData} timeframe={timeframe} onClose={() => setSelectedDate(null)} />}
      </div>
    );
  }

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
              <div className="grid grid-cols-[minmax(0,1fr)_74px] gap-1.5 h-full min-h-0">
                <div className="min-w-0 min-h-0 flex flex-col">
                  <div className="grid grid-cols-7 gap-1 h-5 shrink-0 mb-1">
                    {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => <div key={d} className="rounded bg-[#1e222d] text-center text-[9px] leading-5 font-semibold text-gray-400">{d}</div>)}
                  </div>
                  <div className="grid grid-cols-7 grid-rows-6 gap-1 flex-1 min-h-0">
                    {cells.map((d, i) => <CalendarDay key={d?.key || `empty-${i}`} day={d} selected={selectedDate === d?.key} onClick={() => d && setSelectedDate(d.key)}/>)}
                  </div>
                </div>
                <div className="min-h-0 flex flex-col pt-6 gap-1">
                  {weeks.map((w, i) => <div key={i} className="flex-1 min-h-0 rounded border border-[#2a2e39] bg-[#1e222d] px-1.5 py-1 flex flex-col justify-center">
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
  return <div className="h-[58px] min-w-0 rounded-md bg-[#1e222d] border border-[#2a2e39] px-2.5 py-1.5 flex items-center justify-between gap-1">
    <div className="min-w-0">
      <div className="text-[8px] text-gray-500 truncate">{title}</div>
      <div className="text-[15px] font-bold leading-5 truncate" style={{ color }}>{value}</div>
      <div className="text-[8px] text-gray-500 truncate">{detail}</div>
    </div>
    {gauge != null && <div className="w-8 h-8 rounded-full shrink-0 grid place-items-center" style={{ background: `conic-gradient(#20bd89 ${gauge}%, #ef5350 0)` }}><div className="w-6 h-6 rounded-full bg-[#1e222d]"/></div>}
    {ring != null && <div className="w-8 h-8 rounded-full shrink-0 border-[3px]" style={{ borderColor: ring >= 1 ? '#20bd89' : '#ef5350', opacity: 0.9 }}/>}
    {streak && <Activity size={20} className="shrink-0 text-emerald-400"/>}
  </div>;
}
function Stat({ label, value, color = 'text-gray-200' }) {
  return <div className="flex items-center justify-between gap-1 text-[9px] border-b border-[#2a2e39]/70 py-0.5"><span className="text-gray-500 truncate">{label}</span><b className={`font-mono ${color}`}>{value}</b></div>;
}
function CalendarDay({ day, selected, onClick }) {
  if (!day) return <div className="analytics-calendar-empty rounded"/>;
  const positive = day.pnl > 0, negative = day.pnl < 0;
  const active = day.trades > 0;
  const background = !active ? '#1e222d' : positive ? '#003a2b' : negative ? '#551b1b' : '#1d2d4b';
  const border = selected ? '#60a5fa' : !active ? '#2a2e39' : positive ? '#087b5a' : negative ? '#a33b3b' : '#4268ad';
  const primary = positive ? '#6ee7b7' : negative ? '#fca5a5' : '#bfdbfe';
  return <button type="button" onClick={onClick} title={day.trades + ' trades · click to open day journal'} className={`analytics-calendar-day ${!active ? 'analytics-day-empty' : positive ? 'analytics-day-positive' : negative ? 'analytics-day-negative' : 'analytics-day-neutral'} rounded border min-w-0 p-1 flex flex-col items-end overflow-hidden text-left hover:brightness-95 focus:outline-none focus:ring-1 focus:ring-blue-400`} style={{ background, borderColor: border, color: '#d1d5db' }}>
    <span style={{ color: '#9ca3af' }} className="text-[8px]">{day.day}</span>
    {active && <div className="mt-auto mb-auto w-full text-center min-w-0">
      <b style={{ color: primary }} className="block text-[10px] leading-3 truncate">{day.pnl >= 0 ? '' : '-'}{money(day.pnl)}</b>
      <span style={{ color: '#d1d5db' }} className="block text-[8px]">{day.trades} {day.trades === 1 ? 'trade' : 'trades'}</span>
      <span style={{ color: '#9ca3af' }} className="block text-[7px]">{Math.round(day.wins / day.trades * 100)}% win</span>
    </div>}
  </button>;
}
function Empty({ text }) {
  return <div className="h-full grid place-items-center text-[10px] text-gray-500">{text}</div>;
}

import { useEffect, useState } from 'react';
import { useStore } from '../store';
import { fmtMoney } from '../utils/format';
import { getPricePrecision } from '../utils/instrument';
import { X, Download } from 'lucide-react';

export default function HistoryModal() {
  const { isHistoryOpen, closeHistory, tradeHistory, symbol: activeSymbol, contractSpecs, analyticsDesign } = useStore();
  const [page, setPage] = useState(0);
  const [monthCursor, setMonthCursor] = useState(() => {
    const latest = (tradeHistory || []).reduce((max, trade) => Math.max(max, Number(trade.closeTime || trade.openTime || 0)), 0);
    const date = new Date(((latest || Date.now() / 1000) + 10800) * 1000);
    return new Date(date.getUTCFullYear(), date.getUTCMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(null);
  const pageSize = 10;
  const sortedTrades = [...tradeHistory].sort((a, b) =>
    (Number(b.closeTime || b.openTime) || 0) - (Number(a.closeTime || a.openTime) || 0)
  );
  const displayedTrades = selectedDate ? sortedTrades.filter(trade => {
    const timestamp = Number(trade.closeTime || trade.openTime || 0);
    if (!timestamp) return false;
    const date = new Date((timestamp + 10800) * 1000);
    const key = date.getUTCFullYear() + '-' + String(date.getUTCMonth() + 1).padStart(2, '0') + '-' + String(date.getUTCDate()).padStart(2, '0');
    return key === selectedDate;
  }) : sortedTrades;
  const pageCount = Math.max(1, Math.ceil(displayedTrades.length / pageSize));
  const visibleTrades = displayedTrades.slice(Math.min(page, pageCount - 1) * pageSize, (Math.min(page, pageCount - 1) + 1) * pageSize);
  useEffect(() => setPage(current => Math.min(current, pageCount - 1)), [pageCount]);

  if (!isHistoryOpen) return null;

  const formatTime = (t) => t ? new Date((t + 3 * 3600) * 1000).toLocaleString(undefined, { timeZone: 'UTC' }) : '-';
  const formatDuration = (trade) => {
    const seconds = Number(trade.closeTime) - Number(trade.openTime);
    if (!Number.isFinite(seconds) || seconds < 0) return '—';
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainder = Math.floor(seconds % 60);
    if (days) return `${days}d ${hours}h ${minutes}m`;
    if (hours) return `${hours}h ${minutes}m ${remainder}s`;
    if (minutes) return `${minutes}m ${remainder}s`;
    return `${remainder}s`;
  };

  // Symbol-aware price formatter: EURUSD gets 5 decimals, Gold gets 2.
  const fmtPrice = (value, symbol) => {
    if (value == null || Number.isNaN(value)) return '-';
    const precision = getPricePrecision(symbol, contractSpecs);
    return value.toFixed(precision);
  };

  const totalTrades = tradeHistory.length;
  const wins = tradeHistory.filter(t => t.pnl > 0).length;
  const losses = tradeHistory.filter(t => t.pnl < 0).length;
  const totalPnl = tradeHistory.reduce((sum, t) => sum + t.pnl, 0);
  const monthYear = monthCursor.getFullYear();
  const monthNumber = monthCursor.getMonth();
  const monthTitle = monthCursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const dailyTotals = {};
  tradeHistory.forEach(trade => {
    const timestamp = Number(trade.closeTime || trade.openTime || 0);
    if (!timestamp) return;
    const date = new Date((timestamp + 10800) * 1000);
    const key = date.getUTCFullYear() + '-' + String(date.getUTCMonth() + 1).padStart(2, '0') + '-' + String(date.getUTCDate()).padStart(2, '0');
    if (!dailyTotals[key]) dailyTotals[key] = { pnl: 0, trades: 0 };
    dailyTotals[key].pnl += Number(trade.pnl) || 0;
    dailyTotals[key].trades += 1;
  });
  const monthOffset = (new Date(monthYear, monthNumber, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(monthYear, monthNumber + 1, 0).getDate();
  const calendarCells = Array.from({ length: 42 }, (_, index) => {
    const day = index - monthOffset + 1;
    if (day < 1 || day > daysInMonth) return null;
    const key = monthYear + '-' + String(monthNumber + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    return { day, key, ...(dailyTotals[key] || { pnl: 0, trades: 0 }) };
  });
  const calendarWeeks = Array.from({ length: 6 }, (_, week) => {
    const row = calendarCells.slice(week * 7, week * 7 + 7).filter(Boolean);
    return { pnl: row.reduce((sum, day) => sum + day.pnl, 0), trades: row.reduce((sum, day) => sum + day.trades, 0) };
  });
  const monthDays = calendarCells.filter(Boolean);
  const monthPnl = monthDays.reduce((sum, day) => sum + day.pnl, 0);
  const monthTrades = monthDays.reduce((sum, day) => sum + day.trades, 0);


  const exportCsv = () => {
    if (!sortedTrades.length) return;
    const csvCell = value => {
      const text = value == null ? '' : String(value);
      return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
    };
    const headers = ['Trade ID', 'Symbol', 'Side', 'Entry', 'Exit', 'Stop Loss', 'Take Profit', 'Lots', 'Risk Amount', 'Risk %', 'PnL', 'Exit Reason', 'Opened (UTC+3)', 'Closed (UTC+3)', 'Duration'];
    const rows = [...sortedTrades].reverse().map(t => {
      const sym = t.symbol || activeSymbol || 'XAUUSD';
      return [
        t.id, sym, String(t.type || '').toUpperCase(),
        fmtPrice(t.entryPrice, sym), fmtPrice(t.exitPrice, sym),
        fmtPrice(t.sl, sym), fmtPrice(t.tp, sym), t.size,
        t.riskAmount, t.riskPercent, t.pnl, t.reason,
        formatTime(t.openTime), formatTime(t.closeTime), formatDuration(t),
      ];
    });
    const csv = '\uFEFF' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'tradepast-trade-history.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="history-modal-overlay fixed inset-0 bg-black/80 flex items-center justify-center z-[130] p-4">
      <div className="history-modal-shell bg-[#131722] text-white rounded-2xl w-full max-w-7xl border border-[#2a2e39] overflow-hidden flex flex-col h-[min(92dvh,850px)]">
        <div className="flex justify-between items-center p-3 border-b border-[#2a2e39]">
          <h2 className="text-lg font-bold">Trade History</h2>
          <div className="flex items-center gap-2">
            <button type="button" onClick={exportCsv} disabled={!totalTrades} className="theme-action-contrast inline-flex items-center gap-1.5 rounded bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"><Download size={13}/> Export CSV</button>
            <button onClick={closeHistory} className="p-1 hover:bg-[#2a2e39] rounded" aria-label="Close trade history"><X size={18}/></button>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2 p-3 border-b border-[#2a2e39]">
          <div className="bg-[#1e222d] p-2 rounded-lg">
            <p className="text-[10px] text-gray-400 uppercase">Total Trades</p>
            <p className="text-base font-bold">{totalTrades}</p>
          </div>
          <div className="bg-[#1e222d] p-2 rounded-lg">
            <p className="text-[10px] text-gray-400 uppercase">Wins / Losses</p>
            <p className="text-base font-bold"><span className="text-green-400">{wins}</span> / <span className="text-red-400">{losses}</span></p>
          </div>
          <div className="bg-[#1e222d] p-2 rounded-lg">
            <p className="text-[10px] text-gray-400 uppercase">Win Rate</p>
            <p className="text-base font-bold">{totalTrades ? ((wins / totalTrades) * 100).toFixed(1) : 0}%</p>
          </div>
          <div className="bg-[#1e222d] p-2 rounded-lg">
            <p className="text-[10px] text-gray-400 uppercase">Total PnL</p>
            <p className={`text-base font-bold ${totalPnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
              ${fmtMoney(totalPnl)}
            </p>
          </div>
        </div>

        
        {analyticsDesign === 'hobo' && (
          <section className="mx-3 mt-3 rounded-xl border p-3 sm:p-4" style={{ background: '#292a31', borderColor: '#3b3c44' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => { setMonthCursor(new Date(monthYear, monthNumber - 1, 1)); setSelectedDate(null); setPage(0); }} className="rounded px-2 py-1 text-gray-400 hover:bg-white/10" aria-label="Previous month">‹</button>
                <h3 className="min-w-[112px] text-center text-xs font-semibold text-gray-200">{monthTitle}</h3>
                <button type="button" onClick={() => { setMonthCursor(new Date(monthYear, monthNumber + 1, 1)); setSelectedDate(null); setPage(0); }} className="rounded px-2 py-1 text-gray-400 hover:bg-white/10" aria-label="Next month">›</button>
                <button type="button" onClick={() => { const latest = sortedTrades.reduce((max, trade) => Math.max(max, Number(trade.closeTime || trade.openTime || 0)), 0); const date = new Date(((latest || Date.now() / 1000) + 10800) * 1000); setMonthCursor(new Date(date.getUTCFullYear(), date.getUTCMonth(), 1)); setSelectedDate(null); }} className="ml-1 rounded border border-white/10 px-2 py-1 text-[9px] text-gray-400 hover:bg-white/10">Latest month</button>
              </div>
              <div className="text-right text-[10px]"><span className="text-gray-400">Monthly P&amp;L: </span><b className={monthPnl >= 0 ? 'text-green-400' : 'text-red-400'}>{(monthPnl < 0 ? '-' : '') + '
          {tradeHistory.length === 0 ? (
            <div className="p-10 text-center text-gray-500">No trades yet. Start trading to see your history!</div>
          ) : (
            <table className="w-full table-fixed text-[10px]">
              <thead className="bg-[#1e222d] text-gray-400 sticky top-0">
                <tr>
                  <th className="p-1 text-left">#</th>
                  <th className="p-1 text-left hidden sm:table-cell">Symbol</th>
                  <th className="p-1 text-left">Side</th>
                  <th className="p-1 text-right">Entry</th>
                  <th className="p-1 text-right">Exit</th>
                  <th className="p-1 text-right hidden xl:table-cell">SL</th>
                  <th className="p-1 text-right hidden xl:table-cell">TP</th>
                  <th className="p-1 text-right">Lots</th>
                  <th className="p-1 text-right hidden lg:table-cell">Risk</th>
                  <th className="p-1 text-right">PnL</th>
                  <th className="p-1 text-left hidden lg:table-cell">Exit</th>
                  <th className="p-1 text-left hidden xl:table-cell">Opened</th>
                  <th className="p-1 text-left hidden xl:table-cell">Closed</th>
                  <th className="p-1 text-right">Duration</th>
                </tr>
              </thead>
              <tbody>
                {visibleTrades.map((t, i) => {
                  // Fallback to the currently active symbol for legacy trades
                  // that don't have a `symbol` field (saved before this update).
                  const sym = t.symbol || activeSymbol || 'XAUUSD';
                  return (
                    <tr key={t.id ?? `${t.openTime}-${i}`} className="border-b border-[#2a2e39] hover:bg-[#1e222d]">
                      <td className="p-1">{page * pageSize + i + 1}</td>
                      <td className="p-1 font-bold text-white hidden sm:table-cell">{sym}</td>
                      <td className={`p-1 font-bold ${t.type === 'buy' ? 'text-green-400' : 'text-red-400'}`}>
                        {t.type.toUpperCase()}
                      </td>
                      <td className="p-1 text-right font-mono">{fmtPrice(t.entryPrice, sym)}</td>
                      <td className="p-1 text-right font-mono">{fmtPrice(t.exitPrice, sym)}</td>
                      <td className="p-1 text-right font-mono text-red-400 hidden xl:table-cell">{fmtPrice(t.sl, sym)}</td>
                      <td className="p-1 text-right font-mono text-green-400 hidden xl:table-cell">{fmtPrice(t.tp, sym)}</td>
                      <td className="p-1 text-right">{t.size}</td>
                      <td className="p-1 text-right font-mono text-yellow-400 hidden lg:table-cell">
                        {t.riskAmount ? `$${fmtMoney(t.riskAmount, 0)}` : '-'}
                        {t.riskPercent != null && (
                          <span className="text-gray-500 text-[10px] ml-1">({Number.isFinite(Number(t.riskPercent)) ? Number(t.riskPercent).toFixed(2) : '—'}%)</span>
                        )}
                      </td>
                      <td className={`p-1 text-right font-bold ${t.pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                        ${fmtMoney(t.pnl)}
                      </td>
                      <td className="p-2">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                          t.reason === 'TP' ? 'history-exit-tp bg-green-900/50 text-green-400' :
                          t.reason === 'SL' || t.reason === 'DAILY_LOSS' || t.reason === 'DRAWDOWN' ? 'history-exit-sl bg-red-900/50 text-red-400' :
                          'bg-gray-700 text-gray-300'
                        }`}>
                          {t.reason === 'DAILY_LOSS' ? 'Daily Loss' : t.reason === 'DRAWDOWN' ? 'Drawdown' : t.reason}
                        </span>
                      </td>
                      <td className="p-1 text-[9px] text-gray-400 font-mono hidden xl:table-cell">{formatTime(t.openTime)}</td>
                      <td className="p-1 text-[9px] text-gray-400 font-mono hidden xl:table-cell">{formatTime(t.closeTime)}</td>
                      <td className="p-1 text-right text-[9px] text-gray-300 font-mono">{formatDuration(t)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex items-center justify-between px-3 py-2 border-t border-[#2a2e39] shrink-0">
          <span className="text-[10px] text-gray-500">Page {Math.min(page + 1, pageCount)} of {pageCount} · {displayedTrades.length} trades</span>
          <div className="flex gap-2">
            <button disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))} className="history-page-button px-3 py-1 rounded bg-[#2a2e39] text-xs disabled:opacity-40">Previous</button>
            <button disabled={page + 1 >= pageCount} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} className="history-page-button px-3 py-1 rounded bg-[#2a2e39] text-xs disabled:opacity-40">Next</button>
          </div>
        </div>
      </div>
    </div>
  );
} + fmtMoney(Math.abs(monthPnl))}</b><span className="ml-2 text-gray-500">{monthTrades} trades</span></div>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_72px] gap-2">
              <div className="min-w-0">
                <div className="grid grid-cols-7 gap-1 mb-1">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day => <div key={day} className="py-1 text-center text-[9px] font-semibold text-gray-500">{day}</div>)}</div>
                <div className="grid grid-cols-7 grid-rows-6 gap-1 h-[250px] sm:h-[290px]">
                  {calendarCells.map((day, index) => day ? <button key={day.key} type="button" onClick={() => { setSelectedDate(selectedDate === day.key ? null : day.key); setPage(0); }}
                    className="min-w-0 rounded border p-1 flex flex-col items-center justify-center overflow-hidden transition-colors"
                    style={{ background: selectedDate === day.key ? '#233d65' : day.trades ? (day.pnl >= 0 ? '#164b37' : '#572c32') : '#202127', borderColor: selectedDate === day.key ? '#60a5fa' : '#3b3c44' }}>
                    <span className="text-[9px] text-gray-400 self-start">{day.day}</span>
                    {day.trades > 0 && <><b className={day.pnl >= 0 ? 'text-green-300' : 'text-red-300'} style={{ fontSize: 'clamp(8px, 1vw, 12px)' }}>{(day.pnl < 0 ? '-' : '') + '
          {tradeHistory.length === 0 ? (
            <div className="p-10 text-center text-gray-500">No trades yet. Start trading to see your history!</div>
          ) : (
            <table className="w-full table-fixed text-[10px]">
              <thead className="bg-[#1e222d] text-gray-400 sticky top-0">
                <tr>
                  <th className="p-1 text-left">#</th>
                  <th className="p-1 text-left hidden sm:table-cell">Symbol</th>
                  <th className="p-1 text-left">Side</th>
                  <th className="p-1 text-right">Entry</th>
                  <th className="p-1 text-right">Exit</th>
                  <th className="p-1 text-right hidden xl:table-cell">SL</th>
                  <th className="p-1 text-right hidden xl:table-cell">TP</th>
                  <th className="p-1 text-right">Lots</th>
                  <th className="p-1 text-right hidden lg:table-cell">Risk</th>
                  <th className="p-1 text-right">PnL</th>
                  <th className="p-1 text-left hidden lg:table-cell">Exit</th>
                  <th className="p-1 text-left hidden xl:table-cell">Opened</th>
                  <th className="p-1 text-left hidden xl:table-cell">Closed</th>
                  <th className="p-1 text-right">Duration</th>
                </tr>
              </thead>
              <tbody>
                {visibleTrades.map((t, i) => {
                  // Fallback to the currently active symbol for legacy trades
                  // that don't have a `symbol` field (saved before this update).
                  const sym = t.symbol || activeSymbol || 'XAUUSD';
                  return (
                    <tr key={t.id ?? `${t.openTime}-${i}`} className="border-b border-[#2a2e39] hover:bg-[#1e222d]">
                      <td className="p-1">{page * pageSize + i + 1}</td>
                      <td className="p-1 font-bold text-white hidden sm:table-cell">{sym}</td>
                      <td className={`p-1 font-bold ${t.type === 'buy' ? 'text-green-400' : 'text-red-400'}`}>
                        {t.type.toUpperCase()}
                      </td>
                      <td className="p-1 text-right font-mono">{fmtPrice(t.entryPrice, sym)}</td>
                      <td className="p-1 text-right font-mono">{fmtPrice(t.exitPrice, sym)}</td>
                      <td className="p-1 text-right font-mono text-red-400 hidden xl:table-cell">{fmtPrice(t.sl, sym)}</td>
                      <td className="p-1 text-right font-mono text-green-400 hidden xl:table-cell">{fmtPrice(t.tp, sym)}</td>
                      <td className="p-1 text-right">{t.size}</td>
                      <td className="p-1 text-right font-mono text-yellow-400 hidden lg:table-cell">
                        {t.riskAmount ? `$${fmtMoney(t.riskAmount, 0)}` : '-'}
                        {t.riskPercent != null && (
                          <span className="text-gray-500 text-[10px] ml-1">({Number.isFinite(Number(t.riskPercent)) ? Number(t.riskPercent).toFixed(2) : '—'}%)</span>
                        )}
                      </td>
                      <td className={`p-1 text-right font-bold ${t.pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                        ${fmtMoney(t.pnl)}
                      </td>
                      <td className="p-2">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                          t.reason === 'TP' ? 'history-exit-tp bg-green-900/50 text-green-400' :
                          t.reason === 'SL' || t.reason === 'DAILY_LOSS' || t.reason === 'DRAWDOWN' ? 'history-exit-sl bg-red-900/50 text-red-400' :
                          'bg-gray-700 text-gray-300'
                        }`}>
                          {t.reason === 'DAILY_LOSS' ? 'Daily Loss' : t.reason === 'DRAWDOWN' ? 'Drawdown' : t.reason}
                        </span>
                      </td>
                      <td className="p-1 text-[9px] text-gray-400 font-mono hidden xl:table-cell">{formatTime(t.openTime)}</td>
                      <td className="p-1 text-[9px] text-gray-400 font-mono hidden xl:table-cell">{formatTime(t.closeTime)}</td>
                      <td className="p-1 text-right text-[9px] text-gray-300 font-mono">{formatDuration(t)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex items-center justify-between px-3 py-2 border-t border-[#2a2e39] shrink-0">
          <span className="text-[10px] text-gray-500">Page {Math.min(page + 1, pageCount)} of {pageCount} · {totalTrades} trades</span>
          <div className="flex gap-2">
            <button disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))} className="history-page-button px-3 py-1 rounded bg-[#2a2e39] text-xs disabled:opacity-40">Previous</button>
            <button disabled={page + 1 >= pageCount} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} className="history-page-button px-3 py-1 rounded bg-[#2a2e39] text-xs disabled:opacity-40">Next</button>
          </div>
        </div>
      </div>
    </div>
  );
} + fmtMoney(Math.abs(day.pnl))}</b><span className="text-[8px] text-gray-400">{day.trades} {day.trades === 1 ? 'trade' : 'trades'}</span></>}
                  </button> : <div key={'empty-' + index} className="rounded bg-black/20"/>)}
                </div>
              </div>
              <div className="pt-6 flex flex-col gap-1">
                {calendarWeeks.map((week, index) => <div key={index} className="min-h-0 flex-1 rounded border border-white/10 bg-[#202127] px-1 py-2 flex flex-col justify-center">
                  <span className="text-[8px] text-gray-500">Week {index + 1}</span><b className={week.pnl >= 0 ? 'text-green-400' : 'text-red-400'} style={{ fontSize: 'clamp(8px, 1vw, 11px)' }}>{(week.pnl < 0 ? '-' : '') + '
          {tradeHistory.length === 0 ? (
            <div className="p-10 text-center text-gray-500">No trades yet. Start trading to see your history!</div>
          ) : (
            <table className="w-full table-fixed text-[10px]">
              <thead className="bg-[#1e222d] text-gray-400 sticky top-0">
                <tr>
                  <th className="p-1 text-left">#</th>
                  <th className="p-1 text-left hidden sm:table-cell">Symbol</th>
                  <th className="p-1 text-left">Side</th>
                  <th className="p-1 text-right">Entry</th>
                  <th className="p-1 text-right">Exit</th>
                  <th className="p-1 text-right hidden xl:table-cell">SL</th>
                  <th className="p-1 text-right hidden xl:table-cell">TP</th>
                  <th className="p-1 text-right">Lots</th>
                  <th className="p-1 text-right hidden lg:table-cell">Risk</th>
                  <th className="p-1 text-right">PnL</th>
                  <th className="p-1 text-left hidden lg:table-cell">Exit</th>
                  <th className="p-1 text-left hidden xl:table-cell">Opened</th>
                  <th className="p-1 text-left hidden xl:table-cell">Closed</th>
                  <th className="p-1 text-right">Duration</th>
                </tr>
              </thead>
              <tbody>
                {visibleTrades.map((t, i) => {
                  // Fallback to the currently active symbol for legacy trades
                  // that don't have a `symbol` field (saved before this update).
                  const sym = t.symbol || activeSymbol || 'XAUUSD';
                  return (
                    <tr key={t.id ?? `${t.openTime}-${i}`} className="border-b border-[#2a2e39] hover:bg-[#1e222d]">
                      <td className="p-1">{page * pageSize + i + 1}</td>
                      <td className="p-1 font-bold text-white hidden sm:table-cell">{sym}</td>
                      <td className={`p-1 font-bold ${t.type === 'buy' ? 'text-green-400' : 'text-red-400'}`}>
                        {t.type.toUpperCase()}
                      </td>
                      <td className="p-1 text-right font-mono">{fmtPrice(t.entryPrice, sym)}</td>
                      <td className="p-1 text-right font-mono">{fmtPrice(t.exitPrice, sym)}</td>
                      <td className="p-1 text-right font-mono text-red-400 hidden xl:table-cell">{fmtPrice(t.sl, sym)}</td>
                      <td className="p-1 text-right font-mono text-green-400 hidden xl:table-cell">{fmtPrice(t.tp, sym)}</td>
                      <td className="p-1 text-right">{t.size}</td>
                      <td className="p-1 text-right font-mono text-yellow-400 hidden lg:table-cell">
                        {t.riskAmount ? `$${fmtMoney(t.riskAmount, 0)}` : '-'}
                        {t.riskPercent != null && (
                          <span className="text-gray-500 text-[10px] ml-1">({Number.isFinite(Number(t.riskPercent)) ? Number(t.riskPercent).toFixed(2) : '—'}%)</span>
                        )}
                      </td>
                      <td className={`p-1 text-right font-bold ${t.pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                        ${fmtMoney(t.pnl)}
                      </td>
                      <td className="p-2">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                          t.reason === 'TP' ? 'history-exit-tp bg-green-900/50 text-green-400' :
                          t.reason === 'SL' || t.reason === 'DAILY_LOSS' || t.reason === 'DRAWDOWN' ? 'history-exit-sl bg-red-900/50 text-red-400' :
                          'bg-gray-700 text-gray-300'
                        }`}>
                          {t.reason === 'DAILY_LOSS' ? 'Daily Loss' : t.reason === 'DRAWDOWN' ? 'Drawdown' : t.reason}
                        </span>
                      </td>
                      <td className="p-1 text-[9px] text-gray-400 font-mono hidden xl:table-cell">{formatTime(t.openTime)}</td>
                      <td className="p-1 text-[9px] text-gray-400 font-mono hidden xl:table-cell">{formatTime(t.closeTime)}</td>
                      <td className="p-1 text-right text-[9px] text-gray-300 font-mono">{formatDuration(t)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex items-center justify-between px-3 py-2 border-t border-[#2a2e39] shrink-0">
          <span className="text-[10px] text-gray-500">Page {Math.min(page + 1, pageCount)} of {pageCount} · {totalTrades} trades</span>
          <div className="flex gap-2">
            <button disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))} className="history-page-button px-3 py-1 rounded bg-[#2a2e39] text-xs disabled:opacity-40">Previous</button>
            <button disabled={page + 1 >= pageCount} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} className="history-page-button px-3 py-1 rounded bg-[#2a2e39] text-xs disabled:opacity-40">Next</button>
          </div>
        </div>
      </div>
    </div>
  );
} + fmtMoney(Math.abs(week.pnl))}</b><span className="text-[8px] text-gray-500">{week.trades} trades</span>
                </div>)}
              </div>
            </div>
            {selectedDate && <div className="mt-2 flex items-center justify-between text-[10px] text-gray-400"><span>Showing trades for {selectedDate}</span><button type="button" onClick={() => { setSelectedDate(null); setPage(0); }} className="text-blue-400 hover:text-blue-300">Clear day filter</button></div>}
          </section>
        )}

        <div className="overflow-hidden flex-1 min-h-0">
          {tradeHistory.length === 0 ? (
            <div className="p-10 text-center text-gray-500">No trades yet. Start trading to see your history!</div>
          ) : (
            <table className="w-full table-fixed text-[10px]">
              <thead className="bg-[#1e222d] text-gray-400 sticky top-0">
                <tr>
                  <th className="p-1 text-left">#</th>
                  <th className="p-1 text-left hidden sm:table-cell">Symbol</th>
                  <th className="p-1 text-left">Side</th>
                  <th className="p-1 text-right">Entry</th>
                  <th className="p-1 text-right">Exit</th>
                  <th className="p-1 text-right hidden xl:table-cell">SL</th>
                  <th className="p-1 text-right hidden xl:table-cell">TP</th>
                  <th className="p-1 text-right">Lots</th>
                  <th className="p-1 text-right hidden lg:table-cell">Risk</th>
                  <th className="p-1 text-right">PnL</th>
                  <th className="p-1 text-left hidden lg:table-cell">Exit</th>
                  <th className="p-1 text-left hidden xl:table-cell">Opened</th>
                  <th className="p-1 text-left hidden xl:table-cell">Closed</th>
                  <th className="p-1 text-right">Duration</th>
                </tr>
              </thead>
              <tbody>
                {visibleTrades.map((t, i) => {
                  // Fallback to the currently active symbol for legacy trades
                  // that don't have a `symbol` field (saved before this update).
                  const sym = t.symbol || activeSymbol || 'XAUUSD';
                  return (
                    <tr key={t.id ?? `${t.openTime}-${i}`} className="border-b border-[#2a2e39] hover:bg-[#1e222d]">
                      <td className="p-1">{page * pageSize + i + 1}</td>
                      <td className="p-1 font-bold text-white hidden sm:table-cell">{sym}</td>
                      <td className={`p-1 font-bold ${t.type === 'buy' ? 'text-green-400' : 'text-red-400'}`}>
                        {t.type.toUpperCase()}
                      </td>
                      <td className="p-1 text-right font-mono">{fmtPrice(t.entryPrice, sym)}</td>
                      <td className="p-1 text-right font-mono">{fmtPrice(t.exitPrice, sym)}</td>
                      <td className="p-1 text-right font-mono text-red-400 hidden xl:table-cell">{fmtPrice(t.sl, sym)}</td>
                      <td className="p-1 text-right font-mono text-green-400 hidden xl:table-cell">{fmtPrice(t.tp, sym)}</td>
                      <td className="p-1 text-right">{t.size}</td>
                      <td className="p-1 text-right font-mono text-yellow-400 hidden lg:table-cell">
                        {t.riskAmount ? `$${fmtMoney(t.riskAmount, 0)}` : '-'}
                        {t.riskPercent != null && (
                          <span className="text-gray-500 text-[10px] ml-1">({Number.isFinite(Number(t.riskPercent)) ? Number(t.riskPercent).toFixed(2) : '—'}%)</span>
                        )}
                      </td>
                      <td className={`p-1 text-right font-bold ${t.pnl >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                        ${fmtMoney(t.pnl)}
                      </td>
                      <td className="p-2">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded ${
                          t.reason === 'TP' ? 'history-exit-tp bg-green-900/50 text-green-400' :
                          t.reason === 'SL' || t.reason === 'DAILY_LOSS' || t.reason === 'DRAWDOWN' ? 'history-exit-sl bg-red-900/50 text-red-400' :
                          'bg-gray-700 text-gray-300'
                        }`}>
                          {t.reason === 'DAILY_LOSS' ? 'Daily Loss' : t.reason === 'DRAWDOWN' ? 'Drawdown' : t.reason}
                        </span>
                      </td>
                      <td className="p-1 text-[9px] text-gray-400 font-mono hidden xl:table-cell">{formatTime(t.openTime)}</td>
                      <td className="p-1 text-[9px] text-gray-400 font-mono hidden xl:table-cell">{formatTime(t.closeTime)}</td>
                      <td className="p-1 text-right text-[9px] text-gray-300 font-mono">{formatDuration(t)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex items-center justify-between px-3 py-2 border-t border-[#2a2e39] shrink-0">
          <span className="text-[10px] text-gray-500">Page {Math.min(page + 1, pageCount)} of {pageCount} · {totalTrades} trades</span>
          <div className="flex gap-2">
            <button disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))} className="history-page-button px-3 py-1 rounded bg-[#2a2e39] text-xs disabled:opacity-40">Previous</button>
            <button disabled={page + 1 >= pageCount} onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))} className="history-page-button px-3 py-1 rounded bg-[#2a2e39] text-xs disabled:opacity-40">Next</button>
          </div>
        </div>
      </div>
    </div>
  );
}
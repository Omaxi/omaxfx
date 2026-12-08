import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { CalendarDays, BookOpen, ChevronLeft, ChevronRight } from 'lucide-react';
import { fmtMoney } from '../utils/format';

const UTC3 = 10800;
const dayKey = (stamp) => {
  const value = Number(stamp || 0);
  if (!value) return '';
  const date = new Date((value + UTC3) * 1000);
  return [date.getUTCFullYear(), String(date.getUTCMonth() + 1).padStart(2, '0'), String(date.getUTCDate()).padStart(2, '0')].join('-');
};

export default function MobileReplayJournalPanel() {
  const trades = useStore(state => state.tradeHistory);
  const symbol = useStore(state => state.symbol);
  const [tab, setTab] = useState('journal');
  const [month, setMonth] = useState(() => {
    const latest = trades.reduce((max, trade) => Math.max(max, Number(trade.closeTime || trade.openTime || 0)), 0);
    const date = new Date(((latest || Date.now() / 1000) + UTC3) * 1000);
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
  });
  const closedTrades = useMemo(() => [...trades].sort((a, b) => Number(b.closeTime || b.openTime || 0) - Number(a.closeTime || a.openTime || 0)), [trades]);
  const byDay = useMemo(() => {
    const result = {};
    for (const trade of trades) {
      const key = dayKey(trade.closeTime || trade.openTime);
      if (!key) continue;
      result[key] ||= { pnl: 0, count: 0 };
      result[key].pnl += Number(trade.pnl) || 0;
      result[key].count += 1;
    }
    return result;
  }, [trades]);
  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();
  const offset = (new Date(Date.UTC(year, monthIndex, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, i) => {
    const n = i - offset + 1;
    if (n < 1 || n > days) return null;
    const key = [year, String(monthIndex + 1).padStart(2, '0'), String(n).padStart(2, '0')].join('-');
    return { n, key, ...(byDay[key] || { pnl: 0, count: 0 }) };
  });
  const total = cells.reduce((sum, cell) => sum + (cell?.pnl || 0), 0);
  const monthName = month.toLocaleDateString(undefined, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const shiftMonth = (delta) => setMonth(value => new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + delta, 1)));

  return <aside className="tp-mobile-replay-journal" aria-label="Replay journal and calendar">
    <div className="tp-mobile-replay-journal-tabs">
      <button type="button" className={tab === 'journal' ? 'is-active' : ''} onClick={() => setTab('journal')}><BookOpen size={14}/> Journal</button>
      <button type="button" className={tab === 'calendar' ? 'is-active' : ''} onClick={() => setTab('calendar')}><CalendarDays size={14}/> Calendar</button>
    </div>
    {tab === 'journal' ? <div className="tp-mobile-replay-journal-content">
      <div className="tp-mobile-replay-panel-heading"><div><strong>Trade Journal</strong><small>{symbol} · UTC+3</small></div><b>{closedTrades.length} trades</b></div>
      {closedTrades.length ? closedTrades.slice(0, 18).map((trade, index) => {
        const pnl = Number(trade.pnl) || 0;
        const stamp = Number(trade.closeTime || trade.openTime || 0);
        const date = stamp ? new Date((stamp + UTC3) * 1000).toLocaleString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
        return <article className="tp-mobile-replay-trade" key={trade.id || index}>
          <span className={'side ' + (trade.type === 'buy' ? 'long' : 'short')}>{trade.type === 'buy' ? 'L' : 'S'}</span>
          <span className="details"><strong>{trade.symbol || symbol} · {Number(trade.size || 0).toFixed(2)} lot</strong><small>{date}</small></span>
          <b className={pnl >= 0 ? 'positive' : 'negative'}>{pnl >= 0 ? '+' : '-'}{fmtMoney(Math.abs(pnl), 0)}</b>
        </article>;
      }) : <div className="tp-mobile-replay-empty">No closed trades yet. Your results will appear here.</div>}
    </div> : <div className="tp-mobile-replay-calendar-content">
      <div className="tp-mobile-replay-panel-heading"><div><strong>Calendar</strong><small>Realized P&amp;L · UTC+3</small></div><b className={total >= 0 ? 'positive' : 'negative'}>{total >= 0 ? '+' : '-'}{fmtMoney(Math.abs(total), 0)}</b></div>
      <div className="tp-mobile-replay-month"><button type="button" onClick={() => shiftMonth(-1)} aria-label="Previous month"><ChevronLeft size={15}/></button><strong>{monthName}</strong><button type="button" onClick={() => shiftMonth(1)} aria-label="Next month"><ChevronRight size={15}/></button></div>
      <div className="tp-mobile-replay-days">{['M','T','W','T','F','S','S'].map((d, i) => <span className="weekday" key={i}>{d}</span>)}{cells.map((cell, i) => cell ? <span key={cell.key} className={'date ' + (cell.count ? cell.pnl > 0 ? 'profit' : cell.pnl < 0 ? 'loss' : 'flat' : '')}><small>{cell.n}</small>{cell.count > 0 && <b>{cell.pnl > 0 ? '+' : ''}{fmtMoney(cell.pnl, 0)}</b>}</span> : <span className="date empty" key={'empty-' + i}/>)}</div>
      <div className="tp-mobile-replay-calendar-foot"><span>{trades.length} closed trades in history</span><span>Green = profit · Red = loss</span></div>
    </div>}
  </aside>;
}

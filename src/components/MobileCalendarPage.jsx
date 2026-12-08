import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { fmtMoney } from '../utils/format';
const offset = 3 * 3600;
const dateKey = (unix) => {
  const value = Number(unix || 0);
  if (!value) return '';
  const d = new Date((value + offset) * 1000);
  return [d.getUTCFullYear(), String(d.getUTCMonth() + 1).padStart(2, '0'), String(d.getUTCDate()).padStart(2, '0')].join('-');
};
export default function MobileCalendarPage({ visible }) {
  const trades = useStore(state => state.tradeHistory);
  const symbol = useStore(state => state.symbol);
  const [month, setMonth] = useState(() => {
    const latest = trades.reduce((max, t) => Math.max(max, Number(t.closeTime || t.openTime || 0)), 0);
    const d = new Date(((latest || Date.now() / 1000) + offset) * 1000);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
  });
  const summary = useMemo(() => {
    const days = {};
    for (const trade of trades) {
      const key = dateKey(trade.closeTime || trade.openTime);
      if (!key) continue;
      if (!days[key]) days[key] = { pnl: 0, trades: 0 };
      days[key].pnl += Number(trade.pnl) || 0;
      days[key].trades += 1;
    }
    return days;
  }, [trades]);
  const year = month.getUTCFullYear();
  const monthIndex = month.getUTCMonth();
  const firstOffset = (new Date(Date.UTC(year, monthIndex, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((firstOffset + daysInMonth) / 7) * 7 }, (_, i) => {
    const day = i - firstOffset + 1;
    if (day < 1 || day > daysInMonth) return null;
    const key = [year, String(monthIndex + 1).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
    return { day, key, ...(summary[key] || { pnl: 0, trades: 0 }) };
  });
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7).filter(Boolean).reduce((a, d) => ({ pnl: a.pnl + d.pnl, trades: a.trades + d.trades }), { pnl: 0, trades: 0 }));
  const total = cells.filter(Boolean).reduce((sum, d) => sum + d.pnl, 0);
  const count = cells.filter(Boolean).reduce((sum, d) => sum + d.trades, 0);
  const monthLabel = month.toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const changeMonth = (delta) => setMonth(current => new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + delta, 1)));
  return <section className={'tp-mobile-calendar-page ' + (visible ? 'is-visible' : '')} aria-label="Trading calendar">
    <header className="tp-mobile-page-heading"><div><span>TRADE JOURNAL</span><h2>Calendar</h2><p>{symbol} · UTC+3</p></div><div className="tp-mobile-calendar-summary"><strong className={total >= 0 ? 'positive' : 'negative'}>{(total >= 0 ? '+' : '-') + '$' + fmtMoney(Math.abs(total))}</strong><small>{count} trades this month</small></div></header>
    <section className="tp-mobile-calendar-card">
      <div className="tp-mobile-calendar-month"><button onClick={() => changeMonth(-1)} aria-label="Previous month"><ChevronLeft size={19}/></button><strong>{monthLabel}</strong><button onClick={() => changeMonth(1)} aria-label="Next month"><ChevronRight size={19}/></button></div>
      <div className="tp-mobile-calendar-grid">
        {['M','T','W','T','F','S','S'].map((label, i) => <div className="weekday" key={i}>{label}</div>)}
        {cells.map((day, i) => day ? <div key={day.key} className={'day-cell ' + (day.trades ? day.pnl > 0 ? 'profit' : day.pnl < 0 ? 'loss' : 'flat' : '')}>
          <span className="day-number">{day.day}</span>
          {day.trades > 0 && <><strong>{(day.pnl > 0 ? '+' : day.pnl < 0 ? '-' : '') + fmtMoney(Math.abs(day.pnl), 0)}</strong><small>{day.trades}t</small></>}
        </div> : <div className="day-cell empty" key={'empty-' + i}/>)}
      </div>
      <div className="tp-mobile-calendar-legend"><span><i className="profit-dot"/> Profitable day</span><span><i className="loss-dot"/> Losing day</span><span>t = trades</span></div>
    </section>
    <section className="tp-mobile-weekly-card"><h3>Weekly P&amp;L</h3>{weeks.map((week, i) => <div className="week-row" key={i}><span>Week {i + 1} · {week.trades} trades</span><strong className={week.pnl > 0 ? 'positive' : week.pnl < 0 ? 'negative' : ''}>{(week.pnl > 0 ? '+' : week.pnl < 0 ? '-' : '') + '$' + fmtMoney(Math.abs(week.pnl), 0)}</strong></div>)}</section>
  </section>;
}
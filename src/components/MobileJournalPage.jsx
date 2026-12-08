import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { fmtMoney } from '../utils/format';
import { Search, SlidersHorizontal } from 'lucide-react';

const UTC3 = 10800;
const stampLabel = (value) => {
  const stamp = Number(value || 0);
  return stamp ? new Date((stamp + UTC3) * 1000).toLocaleString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
};
const money = value => (Number(value) < 0 ? '-$' : '+$') + fmtMoney(Math.abs(Number(value) || 0), 0);

export default function MobileJournalPage({ visible }) {
  const trades = useStore(state => state.tradeHistory);
  const positions = useStore(state => state.positions);
  const pendingOrders = useStore(state => state.pendingOrders);
  const symbol = useStore(state => state.symbol);
  const [filter, setFilter] = useState('All');
  const [query, setQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const rows = useMemo(() => [...trades].sort((a,b) => Number(b.closeTime || b.openTime || 0) - Number(a.closeTime || a.openTime || 0)), [trades]);
  const filtered = rows.filter(t => {
    const pnl = Number(t.pnl) || 0;
    if (filter === 'Wins' && pnl <= 0) return false;
    if (filter === 'Losses' && pnl >= 0) return false;
    const text = [t.symbol, t.type, t.size, t.reason].join(' ').toLowerCase();
    return text.includes(query.toLowerCase());
  });
  const wins = trades.filter(t => Number(t.pnl) > 0).length;
  const losses = trades.filter(t => Number(t.pnl) < 0).length;
  const total = trades.reduce((sum,t) => sum + (Number(t.pnl) || 0), 0);
  const pendingCount = positions.length + pendingOrders.length;
  const filters = ['All','Wins','Losses','Pending'];
  return <section className={'tp-mobile-journal-page ' + (visible ? 'is-visible' : '')} aria-label="Trade journal">
    <header className="tp-mobile-screen-heading">
      <div><h2>Trade log</h2><p>{symbol} · {trades.length} closed trades</p></div>
      <button type="button" onClick={() => setShowFilters(v => !v)} aria-label="Toggle trade filters"><SlidersHorizontal size={19}/></button>
    </header>
    <div className="tp-mobile-journal-summary"><span>{wins} wins</span><span>{losses} losses</span><strong className={total >= 0 ? 'positive' : 'negative'}>{money(total)}</strong></div>
    {showFilters && <label className="tp-mobile-journal-search"><Search size={16}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search symbol, side or result"/></label>}
    <div className="tp-mobile-journal-filters">{filters.map(item => <button key={item} type="button" className={filter === item ? 'active' : ''} onClick={() => setFilter(item)}>{item}{item === 'Pending' ? ` · ${pendingCount}` : ''}</button>)}</div>
    {filter === 'Pending' ? <div className="tp-mobile-journal-list">
      {positions.map((p,i) => <article className="tp-mobile-journal-card" key={p.id || 'position-'+i}><span className={'tp-mobile-journal-side '+(p.type === 'buy' ? 'long':'short')}>{p.type === 'buy' ? 'B' : 'S'}</span><span className="tp-mobile-journal-main"><strong>{p.type === 'buy' ? 'Long' : 'Short'} {p.symbol || symbol} · {Number(p.size || 0).toFixed(2)}</strong><small>Open position · Entry {Number(p.entryPrice || 0)}</small></span><b className="pending-label">OPEN</b></article>)}
      {pendingOrders.map((p,i) => <article className="tp-mobile-journal-card" key={p.id || 'pending-'+i}><span className={'tp-mobile-journal-side '+(p.type === 'buy' ? 'long':'short')}>{p.type === 'buy' ? 'B' : 'S'}</span><span className="tp-mobile-journal-main"><strong>{p.type === 'buy' ? 'Buy' : 'Sell'} {p.orderType || 'Limit'} {p.symbol || symbol}</strong><small>Pending order · {Number(p.entryPrice || p.price || 0)}</small></span><b className="pending-label">PENDING</b></article>)}
      {!pendingCount && <div className="tp-mobile-empty-state">No open positions or pending orders.</div>}
    </div> : <div className="tp-mobile-journal-list">
      {filtered.map((t,i) => { const pnl=Number(t.pnl)||0; const risk=Number(t.riskAmount)>0?Math.abs(pnl)/Number(t.riskAmount):null; return <article className="tp-mobile-journal-card" key={t.id || i}>
        <span className={'tp-mobile-journal-side '+(t.type === 'buy' ? 'long':'short')}>{t.type === 'buy' ? 'B' : 'S'}</span>
        <span className="tp-mobile-journal-main"><strong>{t.type === 'buy' ? 'Buy' : 'Sell'} {t.symbol || symbol} {Number(t.size || 0).toFixed(2)}</strong><small>{stampLabel(t.closeTime || t.openTime)}</small></span>
        <span className="tp-mobile-journal-result"><strong className={pnl >= 0 ? 'positive':'negative'}>{money(pnl)}</strong><small>{risk == null ? (t.reason || 'Closed') : (pnl >= 0 ? '+' : '-') + risk.toFixed(1) + 'R'}</small></span>
      </article>; })}
      {!filtered.length && <div className="tp-mobile-empty-state">No trades match this filter.</div>}
    </div>}
  </section>;
}

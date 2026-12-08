import { useMemo } from 'react';
import { useStore } from '../store';
import { fmtMoney } from '../utils/format';
import { Plus, Upload, CalendarDays, CandlestickChart, TrendingUp, TrendingDown, ArrowRight } from 'lucide-react';

export default function MobileHomePage({ visible, onNewBacktest, onImport, onCalendar, onPlay }) {
  const balance = useStore(state => state.balance);
  const startingBalance = useStore(state => state.startingBalance);
  const tradeHistory = useStore(state => state.tradeHistory);
  const positions = useStore(state => state.positions);
  const pendingOrders = useStore(state => state.pendingOrders);
  const symbol = useStore(state => state.symbol);
  const gameStarted = useStore(state => state.gameStarted);
  const stats = useMemo(() => {
    const pnl = tradeHistory.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
    const wins = tradeHistory.filter(trade => Number(trade.pnl) > 0).length;
    return { pnl, wins, count: tradeHistory.length, winRate: tradeHistory.length ? wins / tradeHistory.length * 100 : 0 };
  }, [tradeHistory]);
  const recent = [...tradeHistory].sort((a,b) => Number(b.closeTime || b.openTime || 0) - Number(a.closeTime || a.openTime || 0)).slice(0,4);
  return (
    <section className={"tp-mobile-home-page " + (visible ? "is-visible" : "")} aria-label="TradePast home dashboard">
      <header className="tp-mobile-home-heading"><div><span>YOUR TRADING WORKSPACE</span><h2>Welcome back</h2><p>{gameStarted ? 'Your backtest is ready to continue.' : 'Start a new replay or review your performance.'}</p></div><span className="tp-mobile-home-symbol">{symbol || 'MARKET'}</span></header>
      <div className="tp-mobile-home-balance"><span>Account balance</span><strong>${fmtMoney(balance)}</strong><small className={stats.pnl >= 0 ? 'positive' : 'negative'}>{stats.pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(stats.pnl))} closed P&amp;L</small></div>
      <div className="tp-mobile-home-stats">
        <article><span>Win rate</span><strong>{stats.winRate.toFixed(1)}%</strong></article>
        <article><span>Closed trades</span><strong>{stats.count}</strong></article>
        <article><span>Open positions</span><strong>{positions.length}</strong></article>
        <article><span>Pending orders</span><strong>{pendingOrders.length}</strong></article>
      </div>
      <div className="tp-mobile-home-actions">
        <button type="button" onClick={onPlay} className="primary"><CandlestickChart size={19}/><span>Continue Play</span><ArrowRight size={16}/></button>
        <button type="button" onClick={onNewBacktest}><Plus size={18}/><span>New Backtest</span></button>
        <button type="button" onClick={onImport}><Upload size={18}/><span>Import CSV</span></button>
        <button type="button" onClick={onCalendar}><CalendarDays size={18}/><span>Calendar</span></button>
      </div>
      <div className="tp-mobile-home-section-title"><strong>Recent trades</strong><button type="button" onClick={onCalendar}>View calendar <ArrowRight size={13}/></button></div>
      {recent.length ? <div className="tp-mobile-home-trades">{recent.map((trade,index) => {
        const pnl = Number(trade.pnl) || 0;
        return <article key={trade.id || index}><span className={pnl >= 0 ? 'trade-icon win' : 'trade-icon loss'}>{pnl >= 0 ? <TrendingUp size={16}/> : <TrendingDown size={16}/>}</span><span className="trade-main"><strong>{trade.symbol || symbol} · {String(trade.type || 'Trade').toUpperCase()}</strong><small>{trade.closeTime ? new Date(Number(trade.closeTime) * 1000).toLocaleDateString() : 'Trade record'}</small></span><strong className={pnl >= 0 ? 'positive' : 'negative'}>{pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(pnl))}</strong></article>;
      })}</div> : <div className="tp-mobile-home-empty">No closed trades yet. Start your first replay to build your journal.</div>}
    </section>
  );
}

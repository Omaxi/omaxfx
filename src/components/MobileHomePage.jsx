import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { fmtMoney } from '../utils/format';
import { listSavedBacktestSessions } from '../utils/savedBacktestSessions';
import { Plus, CandlestickChart, TrendingUp, TrendingDown, ArrowRight, FolderOpen } from 'lucide-react';

export default function MobileHomePage({ visible, onNewBacktest, onSavedSessions, onResumeSession, onDeleteSession, onCalendar, onPlay }) {
  const [savedSessions, setSavedSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  useEffect(() => {
    let active = true;
    setSessionsLoading(true);
    listSavedBacktestSessions().then(items => { if (active) setSavedSessions(items); })
      .catch(error => console.warn('[TradePast] Could not load recent sessions:', error))
      .finally(() => { if (active) setSessionsLoading(false); });
    return () => { active = false; };
  }, [visible]);
  const refreshSavedSessions = async () => {
    try { setSavedSessions(await listSavedBacktestSessions()); }
    catch (error) { console.warn('[TradePast] Could not refresh sessions:', error); }
  };
  const balance = useStore(state => state.balance);
  const startingBalance = useStore(state => state.startingBalance);
  const tradeHistory = useStore(state => state.tradeHistory);
  const symbol = useStore(state => state.symbol);
  const gameStarted = useStore(state => state.gameStarted);
  const stats = useMemo(() => {
    const pnl = tradeHistory.reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);
    const wins = tradeHistory.filter(t => Number(t.pnl) > 0).length;
    const grossProfit = tradeHistory.filter(t => Number(t.pnl) > 0).reduce((s,t) => s + Number(t.pnl), 0);
    const grossLoss = Math.abs(tradeHistory.filter(t => Number(t.pnl) < 0).reduce((s,t) => s + Number(t.pnl), 0));
    let equity = Number(startingBalance) || 100000, peak = equity, maxDd = 0;
    const ordered = [...tradeHistory].sort((a,b) => Number(a.closeTime || a.openTime || 0) - Number(b.closeTime || b.openTime || 0));
    const curve = [equity];
    ordered.forEach(t => { equity += Number(t.pnl) || 0; peak = Math.max(peak, equity); if (peak > 0) maxDd = Math.max(maxDd, (peak - equity) / peak * 100); curve.push(equity); });
    const min = Math.min(...curve), max = Math.max(...curve);
    const points = curve.map((v,i) => (curve.length < 2 ? 0 : i / (curve.length - 1) * 300) + ',' + (52 - ((v - min) / (max - min || 1)) * 42)).join(' ');
    return { pnl, count:tradeHistory.length, winRate:tradeHistory.length ? wins / tradeHistory.length * 100 : 0, profitFactor:grossLoss ? grossProfit / grossLoss : grossProfit ? Infinity : 0, maxDd, points, returnPct:startingBalance ? pnl / startingBalance * 100 : 0 };
  }, [tradeHistory, startingBalance]);
  const recent = [...tradeHistory].sort((a,b) => Number(b.closeTime || b.openTime || 0) - Number(a.closeTime || a.openTime || 0)).slice(0,3);
  return <section className={'tp-mobile-home-page ' + (visible ? 'is-visible' : '')} aria-label="TradePast home dashboard">
    <header className="tp-mobile-home-heading"><div><h2>Home</h2><p>{gameStarted ? 'Your trading workspace' : 'Start a backtest to get going'}</p></div><span className="tp-mobile-home-symbol">{symbol || 'MARKET'} · {useStore.getState().timeframe === 1 ? 'M1' : 'M' + useStore.getState().timeframe}</span></header>
    <div className="tp-mobile-home-equity"><div><span>Total equity</span><strong>{'$' + fmtMoney(balance)}</strong></div><b className={stats.returnPct >= 0 ? 'positive' : 'negative'}>{stats.returnPct >= 0 ? '+' : ''}{stats.returnPct.toFixed(1)}%</b><svg viewBox="0 0 300 60" preserveAspectRatio="none" role="img" aria-label="Equity curve"><polyline points={stats.points || '0,52 300,10'} fill="none" stroke="#5145e5" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
    <div className="tp-mobile-home-stats">
      <article><span>Win rate</span><strong>{stats.winRate.toFixed(0)}%</strong></article>
      <article><span>Profit factor</span><strong>{Number.isFinite(stats.profitFactor) ? stats.profitFactor.toFixed(2) : '∞'}</strong></article>
      <article><span>Trades</span><strong>{stats.count}</strong></article>
      <article><span>Max drawdown</span><strong className="negative">{stats.maxDd.toFixed(1)}%</strong></article>
    </div>
    <div className="tp-mobile-home-section-title"><strong>Recent trades</strong><button type="button" onClick={onCalendar}>Calendar <ArrowRight size={13}/></button></div>
    {recent.length ? <div className="tp-mobile-home-trades">{recent.map((trade,index) => {
      const pnl = Number(trade.pnl) || 0, stamp = Number(trade.closeTime || trade.openTime || 0);
      const date = stamp ? new Date((stamp + 10800) * 1000).toLocaleDateString(undefined, { timeZone:'UTC', month:'short', day:'numeric' }) : 'Trade';
      return <article key={trade.id || index}><span className={pnl >= 0 ? 'trade-icon win' : 'trade-icon loss'}>{pnl >= 0 ? <TrendingUp size={16}/> : <TrendingDown size={16}/>}</span><span className="trade-main"><strong>{String(trade.type || 'trade').toUpperCase()} {trade.symbol || symbol}</strong><small>{date} · {Number(trade.size || 0).toFixed(2)} lots</small></span><strong className={pnl >= 0 ? 'positive' : 'negative'}>{(pnl >= 0 ? '+' : '-') + '$' + fmtMoney(Math.abs(pnl))}</strong></article>;
    })}</div> : <div className="tp-mobile-home-empty">No closed trades yet. Start your first replay to build your journal.</div>}
    <div className="tp-mobile-home-actions">
      <button type="button" onClick={onNewBacktest} className="primary"><Plus size={18}/><span>New session</span></button>
      <button type="button" onClick={onPlay}><CandlestickChart size={18}/><span>Open Replay</span><ArrowRight size={16}/></button>
    </div>
    <div className="tp-mobile-home-section-title tp-mobile-home-sessions-heading">
      <strong>Recent sessions</strong>
      <button type="button" onClick={onSavedSessions}>See all <ArrowRight size={13}/></button>
    </div>
    {sessionsLoading && savedSessions.length === 0 ? (
      <div className="tp-mobile-home-empty">Your saved sessions will appear here.</div>
    ) : savedSessions.length ? (
      <div className="tp-mobile-home-sessions-list">
        {savedSessions.slice(0, 3).map(session => {
          const pnl = Number(session.netPnl) || 0;
          const date = session.currentTime
            ? new Date((Number(session.currentTime) + 10800) * 1000).toLocaleDateString(undefined, { timeZone:'UTC', month:'short', day:'numeric' })
            : 'Replay';
          const tf = Number(session.timeframe) === 1 ? 'M1' : `M${session.timeframe}`;
          return <div className="tp-mobile-home-session-row" key={session.id}>
            <button type="button" className="tp-mobile-home-session-open" onClick={() => onResumeSession(session.id)}>
              <span className="tp-mobile-home-session-main"><strong>{session.symbol} · {tf}</strong><small>{date} · {session.tradeCount} trades</small></span>
              <strong className={pnl >= 0 ? 'positive' : 'negative'}>{pnl >= 0 ? '+' : '-'}${fmtMoney(Math.abs(pnl))}</strong>
            </button>
            <button type="button" className="tp-mobile-home-session-delete" aria-label={`Delete ${session.name}`} onClick={async () => { await onDeleteSession(session.id); await refreshSavedSessions(); }}>×</button>
          </div>;
        })}
      </div>
    ) : (
      <div className="tp-mobile-home-empty">No saved sessions yet. Your backtests are saved automatically and will appear here.</div>
    )}
  </section>;
}

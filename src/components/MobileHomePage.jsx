import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { fmtMoney } from '../utils/format';
import { listSavedBacktestSessions } from '../utils/savedBacktestSessions';
import { Plus, Check } from 'lucide-react';
import { getMaxDrawdown, formatDrawdownDuration } from '../utils/drawdown';

export default function MobileHomePage({ visible, onNewBacktest, onSavedSessions, onResumeSession, onDeleteSession }) {
  const [savedSessions, setSavedSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionSort, setSessionSort] = useState('newest');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  useEffect(() => {
    let active = true;
    setSessionsLoading(true);
    listSavedBacktestSessions().then(items => { if (active) setSavedSessions(items); })
      .catch(error => console.warn('[TradePast] Could not load recent sessions:', error))
      .finally(() => { if (active) setSessionsLoading(false); });
    return () => { active = false; };
  }, [visible]);
  const sortedSessions = useMemo(() => [...savedSessions].sort((a, b) => {
    const getCreated = value => {
      const raw = value?.createdAt;
      const numeric = Number(raw);
      if (Number.isFinite(numeric) && numeric > 0) return numeric;
      const parsed = Date.parse(raw || '');
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const difference = getCreated(a) - getCreated(b);
    return sessionSort === 'newest' ? -difference : difference;
  }), [savedSessions, sessionSort]);
  const refreshSavedSessions = async () => {
    try { setSavedSessions(await listSavedBacktestSessions()); }
    catch (error) { console.warn('[TradePast] Could not refresh sessions:', error); }
  };
  const balance = useStore(state => state.balance);
  const startingBalance = useStore(state => state.startingBalance);
  const tradeHistory = useStore(state => state.tradeHistory);
  const symbol = useStore(state => state.symbol);
  const playerName = useStore(state => state.playerName);
  const sessionId = useStore(state => state.sessionId);
  const gameStarted = useStore(state => state.gameStarted);
  const activeSessionName = String(playerName || savedSessions.find(session => session.id === sessionId)?.name || symbol || 'MARKET').trim();
  const stats = useMemo(() => {
    const pnl = tradeHistory.reduce((sum, t) => sum + (Number(t.pnl) || 0), 0);
    const wins = tradeHistory.filter(t => Number(t.pnl) > 0).length;
    const grossProfit = tradeHistory.filter(t => Number(t.pnl) > 0).reduce((s,t) => s + Number(t.pnl), 0);
    const grossLoss = Math.abs(tradeHistory.filter(t => Number(t.pnl) < 0).reduce((s,t) => s + Number(t.pnl), 0));
    const ordered = [...tradeHistory].sort((a,b) => Number(a.closeTime || a.openTime || 0) - Number(b.closeTime || b.openTime || 0));
    const drawdown = getMaxDrawdown(ordered, startingBalance);
    let equity = Number(startingBalance) || 100000;
    const curve = [equity];
    ordered.forEach(t => { equity += Number(t.pnl) || 0; curve.push(equity); });
    const min = Math.min(...curve), max = Math.max(...curve);
    const points = curve.map((v,i) => (curve.length < 2 ? 0 : i / (curve.length - 1) * 300) + ',' + (52 - ((v - min) / (max - min || 1)) * 42)).join(' ');
    return { pnl, count:tradeHistory.length, winRate:tradeHistory.length ? wins / tradeHistory.length * 100 : 0, profitFactor:grossLoss ? grossProfit / grossLoss : grossProfit ? Infinity : 0, maxDd:drawdown.percentage, drawdownDuration:drawdown.durationMs, drawdownOngoing:drawdown.ongoing, points, returnPct:startingBalance ? pnl / startingBalance * 100 : 0 };
  }, [tradeHistory, startingBalance]);
  return <section className={'tp-mobile-home-page ' + (visible ? 'is-visible' : '')} aria-label="TradePast home dashboard">
    <header className="tp-mobile-home-heading"><div><h2>Home</h2><p>{gameStarted ? 'Your trading workspace' : 'Start a backtest to get going'}</p></div><span className="tp-mobile-home-symbol" title={activeSessionName}>{activeSessionName}</span></header>
    <div className="tp-mobile-home-equity"><div><span>Total equity</span><strong>{'$' + fmtMoney(balance)}</strong></div><b className={stats.returnPct >= 0 ? 'positive' : 'negative'}>{stats.returnPct >= 0 ? '+' : ''}{stats.returnPct.toFixed(1)}%</b><svg viewBox="0 0 300 60" preserveAspectRatio="none" role="img" aria-label="Equity curve"><polyline points={stats.points || '0,52 300,10'} fill="none" stroke="#5145e5" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg></div>
    <div className="tp-mobile-home-stats">
      <article><span>Win rate</span><strong>{stats.winRate.toFixed(0)}%</strong></article>
      <article><span>Profit factor</span><strong>{Number.isFinite(stats.profitFactor) ? stats.profitFactor.toFixed(2) : '∞'}</strong></article>
      <article><span>Trades</span><strong>{stats.count}</strong></article>
      <article className="tp-mobile-drawdown-card"><span>Max drawdown</span><strong className="negative">{stats.maxDd.toFixed(1)}%</strong><small>{stats.drawdownDuration == null ? 'Duration unavailable' : (stats.drawdownOngoing ? 'Ongoing · ' : 'Duration · ') + formatDrawdownDuration(stats.drawdownDuration)}</small></article>
    </div>
    <div className="tp-mobile-home-actions">
      <button type="button" onClick={onNewBacktest} className="primary"><Plus size={18}/><span>New session</span></button>
    </div>
    <div className="tp-mobile-home-section-title tp-mobile-home-sessions-heading">
      <strong>All sessions - {savedSessions.length}</strong>
      <div className="tp-mobile-home-sort">
        <button
          type="button"
          className="tp-mobile-home-sort-trigger"
          aria-label="Sort saved sessions"
          aria-expanded={sortMenuOpen}
          onClick={() => setSortMenuOpen(open => !open)}
        >Sort by</button>
        {sortMenuOpen && (
          <div className="tp-mobile-home-sort-menu" role="menu" aria-label="Sort sessions">
            <button type="button" role="menuitem" onClick={() => { setSessionSort('newest'); setSortMenuOpen(false); }}>
              <span>Newest first</span>{sessionSort === 'newest' && <Check size={16}/>}
            </button>
            <button type="button" role="menuitem" onClick={() => { setSessionSort('oldest'); setSortMenuOpen(false); }}>
              <span>Oldest first</span>{sessionSort === 'oldest' && <Check size={16}/>}
            </button>
          </div>
        )}
      </div>
    </div>
    {sessionsLoading && savedSessions.length === 0 ? (
      <div className="tp-mobile-home-empty">Your saved sessions will appear here.</div>
    ) : savedSessions.length ? (
      <div className="tp-mobile-home-sessions-list">
        {sortedSessions.map(session => {
          const pnl = Number(session.netPnl) || 0;
          const created = Number(session.createdAt);
          const date = Number.isFinite(created) && created > 0
            ? new Date(created).toLocaleDateString('en-GB').replaceAll('/', '.') + ' - ' + new Date(created).toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit', hour12:false })
            : 'Creation time unavailable';
          return <div className="tp-mobile-home-session-row" key={session.id}>
            <button type="button" className="tp-mobile-home-session-open" onClick={() => onResumeSession(session.id)}>
              <span className="tp-mobile-home-session-main"><strong>{session.name || session.symbol || 'Untitled session'}</strong><small>{date} · {session.tradeCount} trades</small></span>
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

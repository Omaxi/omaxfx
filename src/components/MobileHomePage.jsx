import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { fmtMoney } from '../utils/format';
import { listSavedBacktestSessions } from '../utils/savedBacktestSessions';
import { Plus, Check } from 'lucide-react';
import { getMaxDrawdown, formatDrawdownDuration } from '../utils/drawdown';

function buildSmoothEquityPath(points) {
  if (!points.length) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y} L 290 ${points[0].y}`;
  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const before = points[index - 2] || previous;
    const after = points[index + 1] || point;
    const cp1x = previous.x + (point.x - before.x) / 6;
    const cp1y = previous.y + (point.y - before.y) / 6;
    const cp2x = point.x - (after.x - previous.x) / 6;
    const cp2y = point.y - (after.y - previous.y) / 6;
    return path + ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${point.x} ${point.y}`;
  }, '');
}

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
  // Keep the account's initial balance as a first-class session value. Older saved
  // sessions fall back to the rules snapshot, then the standard account balance.
  const startingBalance = useStore(state => {
    const value = Number(state.startingBalance ?? state.rules?.startingBalance);
    return Number.isFinite(value) && value > 0 ? value : 100000;
  });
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
    // Anchor the curve to the live account equity so its final value matches the headline.
    if (curve.length > 1) curve[curve.length - 1] = Number(balance) || curve[curve.length - 1];
    const min = Math.min(...curve), max = Math.max(...curve);
    const range = max - min || Math.max(1, Math.abs(max) * 0.001);
    const chartPoints = curve.map((value, index) => ({
      x: 10 + (curve.length < 2 ? 280 : index / (curve.length - 1) * 280),
      y: 82 - ((value - min) / range) * 66
    }));
    const linePath = buildSmoothEquityPath(chartPoints);
    const areaPath = linePath ? linePath + ` L ${chartPoints[chartPoints.length - 1].x} 94 L ${chartPoints[0].x} 94 Z` : '';
    const liveEquity = Number(balance);
    const initialEquity = Number(startingBalance);
    const equityReturnPct = Number.isFinite(liveEquity) && Number.isFinite(initialEquity) && initialEquity > 0
      ? ((liveEquity / initialEquity) - 1) * 100
      : 0;
    return { pnl, count:tradeHistory.length, winRate:tradeHistory.length ? wins / tradeHistory.length * 100 : 0, profitFactor:grossLoss ? grossProfit / grossLoss : grossProfit ? Infinity : 0, maxDd:drawdown.percentage, drawdownDuration:drawdown.durationMs, drawdownOngoing:drawdown.ongoing, linePath, areaPath, returnPct:equityReturnPct };
  }, [tradeHistory, startingBalance, balance]);
  return <section className={'tp-mobile-home-page ' + (visible ? 'is-visible' : '')} aria-label="TradePast home dashboard">
    <header className="tp-mobile-home-heading"><div><h2>Home</h2><p>{gameStarted ? 'Your trading workspace' : 'Start a backtest to get going'}</p></div><span className="tp-mobile-home-symbol" title={activeSessionName}>{activeSessionName}</span></header>
    <div className="tp-mobile-home-equity"><div><span>Total equity</span><strong>{'$' + fmtMoney(balance)}</strong></div><b className={stats.returnPct >= 0 ? 'positive' : 'negative'}>{stats.returnPct >= 0 ? '+' : ''}{stats.returnPct.toFixed(2)}%</b><svg viewBox="0 0 300 100" preserveAspectRatio="none" role="img" aria-label="Equity curve">
      <defs><linearGradient id="tp-home-equity-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10a879" stopOpacity=".20"/><stop offset="100%" stopColor="#10a879" stopOpacity=".015"/></linearGradient></defs>
      {[16,36,56,76,94].map(y=><line key={y} x1="10" y1={y} x2="290" y2={y} stroke="#e9edf2" strokeWidth=".7"/>)}
      {[10,66,122,178,234,290].map(x=><line key={x} x1={x} y1="8" x2={x} y2="94" stroke="#eef1f5" strokeWidth=".7"/>)}
      {stats.areaPath && <path d={stats.areaPath} fill="url(#tp-home-equity-fill)"/>}
      <path d={stats.linePath || 'M 10 82 C 90 82 210 82 290 82'} fill="none" stroke="#10a879" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
    </svg></div>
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

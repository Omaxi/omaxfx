import { Home, CandlestickChart, BookOpen, ChartNoAxesCombined, MoreHorizontal, Play, Pause, SkipForward, ChevronDown } from 'lucide-react';
import { useStore } from '../store';

const tabs = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'play', label: 'Play', Icon: CandlestickChart },
  { id: 'journal', label: 'Journal', Icon: BookOpen },
  { id: 'stats', label: 'Stats', Icon: ChartNoAxesCombined },
  { id: 'more', label: 'More', Icon: MoreHorizontal },
];

export default function MobileNavigation({ activeTab, onTabChange, onMore }) {
  const isPlaying = useStore(state => state.isPlaying);
  const togglePlay = useStore(state => state.togglePlay);
  const stepForward = useStore(state => state.stepForward);
  const replaySpeed = useStore(state => state.replaySpeed);
  const setReplaySpeed = useStore(state => state.setReplaySpeed);
  const draftPosition = useStore(state => state.draftPosition);
  const isDrawingMode = useStore(state => state.isDrawingMode);
  const openOrderModal = useStore(state => state.openOrderModal);
  const timeframe = useStore(state => state.timeframe);
  const setTimeframe = useStore(state => state.setTimeframe);
  const hasCompletePosition = Boolean(draftPosition && ['entry', 'sl', 'tp'].every(key => draftPosition[key] != null && Number.isFinite(Number(draftPosition[key])) && Number(draftPosition[key]) > 0) && ['buy', 'sell'].includes(draftPosition.type));
  const symbol = useStore(state => state.symbol);
  const currentPrice = useStore(state => state.rawData[state.currentIndex]?.close || 0);
  const uiMode = useStore(state => state.uiMode);
  const isDark = uiMode !== 'light';

  const placeDraft = () => {
    if (!hasCompletePosition || isDrawingMode) return;
    openOrderModal(draftPosition.type);
  };

  return (
    <div className="tp-mobile-shell" data-mobile-theme={isDark ? 'dark' : 'light'}>
      <div className="tp-mobile-replaybar">
        <div className="tp-mobile-market">
          <strong>{symbol || 'MARKET'}</strong>
          <span>{currentPrice ? Number(currentPrice).toFixed(2) : '—'}</span>
        </div>
        <label className="tp-mobile-timeframe">
          <select value={timeframe} onChange={event => setTimeframe(Number(event.target.value))} aria-label="Chart timeframe">
            {[1,5,15,30,60,240,1440,10080].map(value => <option key={value} value={value}>{({1:'1m',5:'5m',15:'15m',30:'30m',60:'1h',240:'4h',1440:'1D',10080:'1W'})[value]}</option>)}
          </select>
          <ChevronDown size={11}/>
        </label>
        <div className="tp-mobile-replay-actions">
          <button type="button" onClick={togglePlay} aria-label={isPlaying ? 'Pause replay' : 'Play replay'} className="tp-mobile-play-button">
            {isPlaying ? <Pause size={19} fill="currentColor"/> : <Play size={19} fill="currentColor"/>}
          </button>
          <button type="button" onClick={() => stepForward()} aria-label="Next candle" className="tp-mobile-step-button">
            <SkipForward size={19}/>
          </button>
          <label className="tp-mobile-speed">
            <select value={String(replaySpeed)} onChange={event => setReplaySpeed(Number(event.target.value))} aria-label="Replay speed">
              {[0.25, 0.5, 1, 2, 5, 10, 25, 50, 100].map(speed => <option key={speed} value={speed}>{speed}x</option>)}
            </select>
            <ChevronDown size={12}/>
          </label>
        </div>
        <button type="button" onClick={placeDraft} disabled={!hasCompletePosition || isDrawingMode} className="tp-mobile-confirm-order">
          {hasCompletePosition ? 'Review Order' : 'Draw Position'}
        </button>
      </div>
      <nav className="tp-mobile-tabbar" aria-label="Mobile app navigation">
        {tabs.map(({ id, label, Icon }) => (
          <button key={id} type="button" onClick={() => id === 'more' ? onMore() : onTabChange(id)} className={activeTab === id ? 'is-active' : ''} aria-current={activeTab === id ? 'page' : undefined}>
            <Icon size={20} strokeWidth={activeTab === id ? 2.4 : 1.8}/>
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

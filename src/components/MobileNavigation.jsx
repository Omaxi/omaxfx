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
  const symbol = useStore(state => state.symbol);
  const currentPrice = useStore(state => state.rawData[state.currentIndex]?.close || 0);
  const uiMode = useStore(state => state.uiMode);
  const isDark = uiMode !== 'light';

  const placeDraft = () => {
    if (!draftPosition || isDrawingMode) return;
    const side = draftPosition.side || draftPosition.type || 'buy';
    openOrderModal(String(side).toLowerCase().includes('sell') ? 'sell' : 'buy');
  };

  return (
    <div className="tp-mobile-shell" data-mobile-theme={isDark ? 'dark' : 'light'}>
      <div className="tp-mobile-replaybar">
        <div className="tp-mobile-market">
          <strong>{symbol || 'MARKET'}</strong>
          <span>{currentPrice ? Number(currentPrice).toFixed(2) : '—'}</span>
        </div>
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
        <button type="button" onClick={placeDraft} disabled={!draftPosition || isDrawingMode} className="tp-mobile-confirm-order">
          {draftPosition ? 'Review Order' : 'Draw Position'}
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

import { useState } from 'react';
import { Home, CandlestickChart, BookOpen, ChartNoAxesCombined, MoreHorizontal, Play, Pause, SkipForward, ChevronDown, CalendarDays, Settings, Sun, Moon, X, ArrowUpDown } from 'lucide-react';
import { useStore } from '../store';

const tabs = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'play', label: 'Replay', Icon: CandlestickChart },
  { id: 'journal', label: 'Journal', Icon: BookOpen },
  { id: 'stats', label: 'Stats', Icon: ChartNoAxesCombined },
  { id: 'more', label: 'More', Icon: MoreHorizontal },
];

const JUMP_SESSIONS = [
  { key: 'asian', label: 'Asia' },
  { key: 'london', label: 'London' },
  { key: 'newyork', label: 'New York' },
];

export default function MobileNavigation({ activeTab, onTabChange, onCalendar, onSettings, onThemeToggle }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);
  const isPlaying = useStore(state => state.isPlaying);
  const togglePlay = useStore(state => state.togglePlay);
  const stepForward = useStore(state => state.stepForward);
  const replaySpeed = useStore(state => state.replaySpeed);
  const setReplaySpeed = useStore(state => state.setReplaySpeed);
  const draftPosition = useStore(state => state.draftPosition);
  const isDrawingMode = useStore(state => state.isDrawingMode);
  const drawingStep = useStore(state => state.drawingStep);
  const openOrderModal = useStore(state => state.openOrderModal);
  const timezone = useStore(state => state.timezone);
  const jumpToSession = useStore(state => state.jumpToSession);
  const hasCompletePosition = Boolean(draftPosition && ['entry', 'sl', 'tp'].every(key => draftPosition[key] != null && Number.isFinite(Number(draftPosition[key])) && Number(draftPosition[key]) > 0) && ['buy', 'sell'].includes(draftPosition.type));
  const symbol = useStore(state => state.symbol);
  const uiMode = useStore(state => state.uiMode);
  const isDark = uiMode !== 'light';
  const placeDraft = () => {
    if (!hasCompletePosition || isDrawingMode) return;
    openOrderModal(draftPosition.type);
  };

  return (
    <div className="tp-mobile-shell" data-mobile-theme={isDark ? 'dark' : 'light'} data-mobile-tab={activeTab}>
      {activeTab === 'play' && (
        <div className="tp-mobile-replaybar">
          <div className="tp-mobile-market" aria-label="Market and timezone">
            <strong>{symbol || 'MARKET'}</strong>
            <span>{timezone || 'UTC+3'}</span>
          </div>
          <div className="tp-mobile-playback-tools">
            <div className="tp-mobile-speed">
              <span>Speed</span>
              <div className="tp-mobile-speed-select-wrap">
                <button type="button" className="tp-mobile-speed-trigger" onClick={() => setSpeedOpen(value => !value)} aria-label="Replay speed" aria-haspopup="menu" aria-expanded={speedOpen}>
                  <span>{replaySpeed}x</span><ChevronDown size={12} className={speedOpen ? "rotate-180" : ""}/>
                </button>
                {speedOpen && (
                  <>
                    <button type="button" className="tp-mobile-speed-backdrop" aria-label="Close speed menu" onClick={() => setSpeedOpen(false)} />
                    <div className="tp-mobile-speed-menu theme-menu-surface replay-speed-menu timeframe-menu" role="menu" aria-label="Replay speed">
                      <div className="timeframe-menu-heading">Speed</div>
                      {[1,5,10,50,100,500].map(speed => (
                        <button key={speed} type="button" role="menuitemradio" aria-checked={replaySpeed === speed} className={"replay-speed-option timeframe-menu-option" + (replaySpeed === speed ? " is-selected" : "")} onClick={() => { setReplaySpeed(speed); setSpeedOpen(false); }}>
                          <span>{speed}x</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
            <span className="tp-mobile-toolbar-divider" aria-hidden="true" />
            <div className="tp-mobile-replay-actions">
              <button type="button" onClick={togglePlay} aria-label={isPlaying ? 'Pause replay' : 'Play replay'} className="tp-mobile-play-button">{isPlaying ? <Pause size={18} fill="currentColor"/> : <Play size={18} fill="currentColor"/>}</button>
              <button type="button" onClick={() => stepForward()} aria-label="Next candle" className="tp-mobile-step-button"><SkipForward size={18}/></button>
            </div>
            <span className="tp-mobile-toolbar-divider" aria-hidden="true" />
            <div className="tp-mobile-jump-wrap">
              <button type="button" className="tp-mobile-jump-button" onClick={() => setJumpOpen(value => !value)} aria-expanded={jumpOpen} aria-haspopup="menu">
                <ArrowUpDown size={13}/><span>Jump</span><ChevronDown size={11}/>
              </button>
              {jumpOpen && (
                <>
                  <button type="button" className="tp-mobile-jump-backdrop" aria-label="Close jump menu" onClick={() => setJumpOpen(false)} />
                  <div className="tp-mobile-jump-menu" role="menu" aria-label="Jump to session">
                    <strong>Jump to session <small>UTC+3</small></strong>
                    {JUMP_SESSIONS.map(session => (
                      <button key={session.key} type="button" role="menuitem" onClick={() => { jumpToSession(session.key); setJumpOpen(false); }}>
                        {session.label}<span>Jump</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
          <button type="button" onClick={placeDraft} disabled={!hasCompletePosition || isDrawingMode} className="tp-mobile-confirm-order" aria-label="Review order">
            {hasCompletePosition ? 'Review Order' : drawingStep ? 'Set ' + drawingStep.toUpperCase() : 'Draw Position'}
          </button>
        </div>
      )}
      <nav className="tp-mobile-tabbar" aria-label="Mobile app navigation">
        {tabs.map(({ id, label, Icon }) => <button key={id} type="button" onClick={() => id === 'more' ? setMoreOpen(value => !value) : onTabChange(id)} className={(activeTab === id || (id === 'more' && moreOpen)) ? 'is-active' : ''} aria-current={activeTab === id ? 'page' : undefined}><Icon size={20} strokeWidth={activeTab === id ? 2.4 : 1.8}/><span>{label}</span></button>)}
      </nav>
      {moreOpen && <div className="tp-mobile-more-backdrop" onClick={() => setMoreOpen(false)}>
        <section className="tp-mobile-more-sheet" role="dialog" aria-modal="true" aria-label="More pages and settings" onClick={event => event.stopPropagation()}>
          <div className="tp-mobile-more-heading"><strong>More</strong><button type="button" onClick={() => setMoreOpen(false)} aria-label="Close more menu"><X size={18}/></button></div>
          <button type="button" onClick={() => { setMoreOpen(false); onCalendar?.(); }}><CalendarDays size={19}/><span><strong>Calendar</strong><small>Daily and weekly P&amp;L</small></span><ChevronDown size={15}/></button>
          <button type="button" onClick={() => { setMoreOpen(false); onSettings?.(); }}><Settings size={19}/><span><strong>Settings</strong><small>Risk, chart and app preferences</small></span><ChevronDown size={15}/></button>
          <button type="button" onClick={() => { setMoreOpen(false); onThemeToggle?.(); }}>{isDark ? <Sun size={19}/> : <Moon size={19}/>}<span><strong>Appearance</strong><small>Switch to {isDark ? 'light' : 'dark'} theme</small></span><ChevronDown size={15}/></button>
        </section>
      </div>}
    </div>
  );
}

import ChartWorkspace from './components/ChartWorkspace';
import ControlPanel from './components/ControlPanel';
import OrderModal from './components/OrderModal';
import HistoryModal from './components/HistoryModal';
import AnalyticsModal from './components/AnalyticsModal';
import InfoModal from './components/InfoModal';
import SettingsModal from './components/SettingsModal';
import PeriodModal from './components/PeriodModal';
import GameOverModal from './components/GameOverModal';
import CelebrationOverlay from './components/CelebrationOverlay';
import LoadingScreen from './components/LoadingScreen';
import TradeScreenshotCapture from './components/TradeScreenshotCapture';
import SavedSessionsModal from './components/SavedSessionsModal';
import MobileSessionAutoSave from './components/MobileSessionAutoSave';
import DataImportModal from './components/DataImportModal';
import MobileNavigation from './components/MobileNavigation';
import MobileHomePage from './components/MobileHomePage';
import MobileJournalPage from './components/MobileJournalPage';
import MobileStatsPage from './components/MobileStatsPage';
import MobileCalendarPage from './components/MobileCalendarPage';
import { useStore } from './store';
import { useEffect, useRef, useState } from 'react';
import { startSoundtrack, stopSoundtrack } from './utils/audio';
import { fmtMoney } from './utils/format';
import { getSavedBacktestSession, deleteSavedBacktestSession } from './utils/savedBacktestSessions';
import { fetchDataCatalog, loadBundledCsvFiles } from './utils/dataCatalog';
import { getPnlMultiplier } from './utils/instrument';
import { AlertTriangle, Square, Columns2, CheckCircle2, TrendingUp, X, Settings, Plus, ChevronDown, CandlestickChart, ChartLine, Check, Bookmark } from 'lucide-react';

function restoreLegacyDarkCandlePalette(theme) {
  if (!theme || typeof theme !== 'object') return theme;
  return {
    ...theme,
    upBody: theme.upBody === '#53B483' ? '#089981' : theme.upBody,
    upWick: theme.upWick === '#53B483' ? '#089981' : theme.upWick,
    downBody: theme.downBody === '#CD3636' ? '#f23645' : theme.downBody,
    downWick: theme.downWick === '#CD3636' ? '#f23645' : theme.downWick,
  };
}

function ThreeChartLayoutIcon({ size = 14 }) { return <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="1" y="1" width="5.5" height="14" rx="1" stroke="currentColor" strokeWidth="1.5"/><rect x="9.5" y="1" width="5.5" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.5"/><rect x="9.5" y="9.5" width="5.5" height="5.5" rx="1" stroke="currentColor" strokeWidth="1.5"/></svg>; }

function startWithHistoricalContext(state) {
  const data = state.allRawDataBySymbol?.[state.symbol] || state.allRawData || [];
  if (!Array.isArray(data) || data.length < 2) {
    state.openPeriodModal();
    return;
  }
  const days = new Map();
  for (const candle of data) {
    const time = Number(candle.time);
    if (!Number.isFinite(time)) continue;
    const dayStart = Math.floor((time + 3 * 3600) / 86400) * 86400 - 3 * 3600;
    const bucket = days.get(dayStart) || { first: time, last: time, count: 0 };
    bucket.first = Math.min(bucket.first, time);
    bucket.last = Math.max(bucket.last, time);
    bucket.count += 1;
    days.set(dayStart, bucket);
  }
  const ordered = [...days.entries()].filter(([, bucket]) => bucket.count >= 2).sort((a, b) => a[0] - b[0]);
  if (!ordered.length) {
    state.openPeriodModal();
    return;
  }
  const [from, selected] = ordered[ordered.length - 1];
  const previous = ordered.length > 1 ? ordered[ordered.length - 2] : null;
  state.startGame(from, selected.last, state.rules, {
    contextFrom: previous?.[0],
    contextTo: previous?.[1]?.last,
    startAtEnd: !previous,
  });
}

function App() {
  const { 
    isPlaying, stepForward, currentIndex, rawData, replaySpeed, balance, positions,
    draftPosition, isDrawingMode,
    musicEnabled, gameStarted,
    gameState,
    loadingState, isInfoOpen, openInfo, openHistory, openAnalytics, theme,
    timeframe, setTimeframe, chartType, setChartType,
    enableFireworks, toggleFireworks, uiMode, setUiMode, setTheme,
    symbolWarning, clearSymbolWarning, tradeNotifications, dismissTradeNotification,
  } = useStore();
  const soundtrackStarted = useRef(false);
  const [placementToast, setPlacementToast] = useState('');
  useEffect(() => {
    const showToast = (event) => {
      setPlacementToast(event.detail?.message || 'Invalid position level. Check the correct side of entry.');
      window.clearTimeout(showToast.timer);
      showToast.timer = window.setTimeout(() => setPlacementToast(''), 2600);
    };
    window.addEventListener('tradepast:placement-toast', showToast);
    return () => { window.removeEventListener('tradepast:placement-toast', showToast); window.clearTimeout(showToast.timer); };
  }, []);
  const applyUiMode = (nextMode) => {
    if (!['pure-black', 'dark', 'light'].includes(nextMode) || nextMode === uiMode) return;
    const currentTheme = useStore.getState().theme || {};
    try { localStorage.setItem(`tradepast-chart-palette-${uiMode}`, JSON.stringify(currentTheme)); } catch {}

    let nextTheme = null;
    try { nextTheme = JSON.parse(localStorage.getItem(`tradepast-chart-palette-${nextMode}`) || 'null'); } catch {}
    if (!nextTheme || typeof nextTheme !== 'object') {
      if (nextMode === 'pure-black') {
        nextTheme = { background: '#000000', upBody: '#53B483', downBody: '#CD3636', upWick: '#53B483', downWick: '#CD3636' };
      } else if (nextMode === 'dark') {
        nextTheme = { background: '#000000', upBody: '#089981', downBody: '#f23645', upWick: '#089981', downWick: '#f23645' };
      } else {
        nextTheme = { background: '#f8fafc', upBody: '#16a34a', downBody: '#ef4444', upWick: '#16a34a', downWick: '#ef4444' };
      }
    }
    setTheme(nextMode === 'dark' ? restoreLegacyDarkCandlePalette(nextTheme) : nextTheme);
    setUiMode(nextMode);
  };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeMobileTab, setActiveMobileTab] = useState('home');
  const [isMobileViewport, setIsMobileViewport] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 600px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-height: 600px)');
    const update = () => setIsMobileViewport(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);
  const openMobileReplay = () => {
    setActiveMobileTab('play');
    if (!useStore.getState().gameStarted) startWithHistoricalContext(useStore.getState());
  };
  const toggleMobileTheme = () => applyUiMode(uiMode === 'light' ? 'dark' : 'light');
  const [savedSessionsOpen, setSavedSessionsOpen] = useState(false);
  const [timeframeMenuOpen, setTimeframeMenuOpen] = useState(false);
  const [timeframeMenuPosition, setTimeframeMenuPosition] = useState({ left: 0, top: 0 });
  const timeframeButtonRef = useRef(null);
  const openTimeframeMenu = () => {
    const rect = timeframeButtonRef.current?.getBoundingClientRect();
    if (rect) setTimeframeMenuPosition({ left: Math.max(8, rect.left), top: rect.bottom + 6 });
    setTimeframeMenuOpen(value => !value);
  };
  // Disable native browser hover tooltips across the entire application.
  // Watch the DOM so title attributes added by dynamically rendered controls are removed too.
  useEffect(() => {
    const stripTooltips = (root) => {
      if (root?.nodeType === 1 && root.hasAttribute?.('title')) root.removeAttribute('title');
      root?.querySelectorAll?.('[title]').forEach((element) => element.removeAttribute('title'));
    };
    stripTooltips(document.documentElement);
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes' && mutation.attributeName === 'title') {
          mutation.target.removeAttribute('title');
        } else {
          mutation.addedNodes.forEach(stripTooltips);
        }
      }
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['title'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    try {
      const isMobileViewport = window.matchMedia?.('(max-width: 767px)').matches;
      const mobileSavedMode = isMobileViewport ? localStorage.getItem('tradepast-mobile-ui-mode') : null;
      const savedMode = isMobileViewport ? (mobileSavedMode || 'light') : localStorage.getItem('tradepast-ui-mode');
      if (savedMode === 'light' || savedMode === 'dark' || savedMode === 'pure-black') {
        setUiMode(savedMode);
        if (isMobileViewport && !mobileSavedMode && savedMode === 'light') {
          setTheme({ background: '#f8fafc', upBody: '#16a34a', downBody: '#ef4444', upWick: '#16a34a', downWick: '#ef4444' });
          localStorage.setItem('tradepast-mobile-ui-mode', 'light');
        }
      }
      else if (isMobileViewport) {
        setUiMode('light');
        setTheme({ background: '#f8fafc', upBody: '#16a34a', downBody: '#ef4444', upWick: '#16a34a', downWick: '#ef4444' });
        localStorage.setItem('tradepast-mobile-ui-mode', 'light');
      }
    } catch {}
  }, [setUiMode]);

  useEffect(() => {
    document.documentElement.dataset.uiTheme = uiMode;
    document.documentElement.style.colorScheme = uiMode === 'light' ? 'light' : 'dark';
    try {
      localStorage.setItem('tradepast-ui-mode', uiMode);
      if (window.matchMedia?.('(max-width: 767px)').matches) localStorage.setItem('tradepast-mobile-ui-mode', uiMode);
    } catch {}
  }, [uiMode]);

  useEffect(() => {
    const key = 'tradepast-appearance-v2';
    try {
      const saved = JSON.parse(localStorage.getItem(key) || '{}');
      useStore.setState(state => ({
        ...(saved.theme && typeof saved.theme === 'object' ? { theme: { ...state.theme, ...(localStorage.getItem('tradepast-ui-mode') === 'dark' ? restoreLegacyDarkCandlePalette(saved.theme) : saved.theme) } } : {}),
        ...(saved.chartOptions && typeof saved.chartOptions === 'object' ? { chartOptions: { ...state.chartOptions, ...saved.chartOptions } } : {}),
        ...(saved.drawingStyles && typeof saved.drawingStyles === 'object' ? {
          drawingStyles: Object.fromEntries(Object.entries({ ...state.drawingStyles, ...saved.drawingStyles }).map(([name, style]) => [name, { ...(state.drawingStyles[name] || {}), ...style }]))
        } : {}),
        ...(saved.sessionColors && typeof saved.sessionColors === 'object' ? { sessionColors: { ...state.sessionColors, ...saved.sessionColors } } : {}),
        ...(saved.sessionTimes && typeof saved.sessionTimes === 'object' ? { sessionTimes: { ...state.sessionTimes, ...saved.sessionTimes } } : {}),
        ...(saved.sessionEndTimes && typeof saved.sessionEndTimes === 'object' ? { sessionEndTimes: { ...state.sessionEndTimes, ...saved.sessionEndTimes } } : {}),
        ...(typeof saved.sessionLabelsVisible === 'boolean' ? { sessionLabelsVisible: saved.sessionLabelsVisible } : {}),
        ...(saved.chartType ? { chartType: saved.chartType } : {}),
      }));
      // One-time rollout: the previous built-in default was grid ON. Apply the
      // requested clean-chart default once, while preserving the user's choice
      // after this version has initialized.
      const gridDefaultMarker = 'tradepast-grid-default-v1';
      if (localStorage.getItem(gridDefaultMarker) !== '1') {
        useStore.setState(state => ({ chartOptions: { ...state.chartOptions, gridVisible: false } }));
        localStorage.setItem(gridDefaultMarker, '1');
      }
    } catch {}
    const unsubscribe = useStore.subscribe((state, previous) => {
      if (state.theme !== previous.theme ||
          state.chartOptions !== previous.chartOptions ||
          state.drawingStyles !== previous.drawingStyles ||
          state.sessionColors !== previous.sessionColors ||
          state.sessionTimes !== previous.sessionTimes ||
          state.sessionEndTimes !== previous.sessionEndTimes ||
          state.sessionLabelsVisible !== previous.sessionLabelsVisible ||
          state.chartType !== previous.chartType) {
        try {
          localStorage.setItem(key, JSON.stringify({
            theme: state.theme,
            chartOptions: state.chartOptions,
            drawingStyles: state.drawingStyles,
            sessionColors: state.sessionColors,
            sessionTimes: state.sessionTimes,
            sessionEndTimes: state.sessionEndTimes,
            sessionLabelsVisible: state.sessionLabelsVisible,
            chartType: state.chartType,
          }));
        } catch {}
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!symbolWarning) return;
    const t = setTimeout(() => clearSymbolWarning(), 5000);
    return () => clearTimeout(t);
  }, [symbolWarning, clearSymbolWarning]);

  // Keep trade-management confirmations visible long enough to read, then dismiss.
  useEffect(() => {
    if (!tradeNotifications.length) return undefined;
    const timers = tradeNotifications.map(({ id }) =>
      window.setTimeout(() => dismissTradeNotification(id), 5500)
    );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [tradeNotifications, dismissTradeNotification]);

  useEffect(() => {
    if (!loadingState.isActive) {
      const t1 = setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
      const t2 = setTimeout(() => window.dispatchEvent(new Event('resize')), 300);
      return () => { clearTimeout(t1); clearTimeout(t2); };
    }
  }, [loadingState.isActive]);

  useEffect(() => {
    let cancelled = false;
    const initializeMarketData = async () => {
      const state = useStore.getState();
      if (state.allRawData?.length > 1) {
        state.setLoadingState({ isActive: false, loaded: 0, total: 0, error: null });
        startWithHistoricalContext(state);
        return;
      }

      state.setLoadingState({ isActive: true, loaded: 0, total: 100, error: null });
      try {
        const catalog = await fetchDataCatalog();
        const bundledFiles = catalog
          .filter(file => String(file.symbol || '').toUpperCase() === 'XAUUSD')
          .sort((a, b) => Number(a.year || 0) - Number(b.year || 0) || Number(a.month || 0) - Number(b.month || 0));
        if (!bundledFiles.length) throw new Error('The bundled XAUUSD market dataset is missing.');

        const loaded = await loadBundledCsvFiles(bundledFiles, progress => {
          if (!cancelled) {
            useStore.getState().setLoadingState({
              isActive: true,
              loaded: Number(progress.percent) || 0,
              total: 100,
              error: null,
            });
          }
        });
        if (cancelled) return;

        useStore.getState().setCustomSymbolData('XAUUSD', loaded.candles, {
          contractSize: 100,
          tickSize: 0.01,
          precision: 2,
          quoteCurrency: 'USD',
          quoteToAccountRate: 1,
        });
        useStore.getState().setLoadingState({ isActive: false, loaded: 100, total: 100, error: null });
        startWithHistoricalContext(useStore.getState());
      } catch (error) {
        if (cancelled) return;
        console.error('[startup] Unable to load bundled XAUUSD data:', error);
        useStore.getState().setLoadingState({ isActive: false, loaded: 0, total: 0, error: null });
        useStore.getState().openPeriodModal();
        window.dispatchEvent(new Event('omaxfx:open-data-import'));
      }
    };

    initializeMarketData();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (tag === 'BUTTON') return;
      
      const state = useStore.getState();

      if (e.code === 'Space') {
        e.preventDefault();
        state.togglePlay();
        return;
      }
      if (e.code === 'ArrowRight') {
        e.preventDefault();
        state.stepForward();
        return;
      }
      if (e.code === 'KeyM') {
        e.preventDefault();
        state.toggleMusic();
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let interval;
    if (isPlaying && currentIndex < rawData.length - 1 && !gameState.isOver) {
      const speed = Number(replaySpeed) || 1;
      // Up to 10 bars/s, advance one source minute at each interval.
      // Faster modes batch several 1m bars per 20ms tick to avoid hundreds
      // of React renders per second while preserving every source candle.
      if (speed <= 10) {
        interval = setInterval(() => { stepForward('minute', 1); }, 1000 / speed);
      } else {
        const batchSize = Math.max(1, Math.round(speed / 50));
        interval = setInterval(() => { stepForward('minute', batchSize); }, 20);
      }
    }
    return () => clearInterval(interval);
  }, [isPlaying, currentIndex, rawData, replaySpeed, stepForward, gameState.isOver]);



  useEffect(() => {
    const startAudio = () => {
      if (!soundtrackStarted.current && musicEnabled) {
        startSoundtrack();
        soundtrackStarted.current = true;
      }
    };
    window.addEventListener('click', startAudio, { once: true });
    window.addEventListener('keydown', startAudio, { once: true });
    return () => {
      window.removeEventListener('click', startAudio);
      window.removeEventListener('keydown', startAudio);
    };
  }, [musicEnabled]);

  useEffect(() => {
    if (musicEnabled && soundtrackStarted.current) startSoundtrack();
    else if (!musicEnabled) stopSoundtrack();
  }, [musicEnabled]);

  const currentPrice = rawData[currentIndex]?.close || 0;
  const unrealisedPnl = positions.reduce((sum, pos) => {
    const isBuy = pos.type === 'buy';
    const priceDiff = isBuy ? currentPrice - pos.entryPrice : pos.entryPrice - currentPrice;
    return sum + priceDiff * getPnlMultiplier(pos.symbol || useStore.getState().symbol, useStore.getState().contractSpecs) * pos.size;
  }, 0);

  return (
    <div className={`flex flex-col h-dvh overflow-hidden ${isInfoOpen ? 'quick-guide-open' : ''}`} style={{ backgroundColor: theme.background, color: uiMode === 'light' ? '#1e293b' : '#ffffff' }}>
      {/* Hidden audio element — preloaded by the browser at page load. */}
      <audio
        id="sfx-tphit"
        src={`${import.meta.env.BASE_URL}sounds/tphit.mp3`}
        preload="auto"
        style={{ display: 'none' }}
      />

      <header className="app-header px-2 py-1 bg-[#131722] border-b border-[#2a2e39] flex-shrink-0 flex items-center gap-4">
        <div className="flex min-w-0 items-center gap-2 flex-shrink-0 justify-self-start">
          <h1 className="flex items-center gap-2 whitespace-nowrap">
            <img
              src={`${import.meta.env.BASE_URL}tradepast-original-mark.svg?v=1`}
              alt="TradePast"
              className="h-9 w-9 object-contain"
              draggable="false"
            />
            <span className="hidden sm:inline text-sm font-bold tracking-wider brand-wordmark"><span className="brand-wordmark-trade font-semibold">TRADE</span><span className="brand-wordmark-past font-black">PAST</span><span className="ml-1.5 rounded border border-blue-400/40 bg-blue-500/15 px-1.5 py-0.5 text-[8px] font-extrabold tracking-[.16em] text-blue-300 align-middle">PRO</span></span>
          </h1>
        </div>

        {gameStarted && <div className="header-main-controls flex min-w-0 flex-1 items-center justify-between gap-4">
          <div className="header-primary-controls flex min-w-0 flex-1 items-center justify-start gap-5"><div className="hidden lg:flex items-center gap-1.5 flex-shrink-0">
            <button onClick={() => setSettingsOpen(true)} className="header-utility-action px-2.5 py-1.5 rounded border border-[#2a2e39] bg-[#1e222d] text-[10px] font-semibold text-gray-200 hover:bg-[#2a2e39] flex items-center gap-1.5">
              <Settings size={12}/> Settings
            </button>
            <button onClick={openHistory} className="header-utility-action px-2.5 py-1.5 rounded border border-[#2a2e39] bg-[#1e222d] text-[10px] font-semibold text-gray-200 hover:bg-[#2a2e39]">History</button>
            <button onClick={() => setSavedSessionsOpen(true)} className="header-utility-action px-2.5 py-1.5 rounded border border-[#2a2e39] bg-[#1e222d] text-[10px] font-semibold text-gray-200 hover:bg-[#2a2e39] flex items-center gap-1.5"><Bookmark size={12}/> Sessions</button>
            <button onClick={openAnalytics} className="header-utility-action px-2.5 py-1.5 rounded border border-[#2a2e39] bg-[#1e222d] text-[10px] font-semibold text-gray-200 hover:bg-[#2a2e39]">Analytics</button>
            <button onClick={() => window.dispatchEvent(new Event('omaxfx:reset-chart'))} className="header-utility-action px-2.5 py-1.5 rounded border border-[#2a2e39] bg-[#1e222d] text-[10px] font-semibold text-gray-200 hover:bg-[#2a2e39]">Reset Chart</button>
          </div>
          {(!isMobileViewport || activeMobileTab === 'play') && <div className="header-chart-tools flex items-center gap-3 flex-shrink-0">
            <button
              type="button"
              className="mobile-header-place-order"
              disabled={isDrawingMode || !draftPosition || !['buy', 'sell'].includes(draftPosition.type) || !['entry', 'sl', 'tp'].every(key => draftPosition[key] != null && Number.isFinite(Number(draftPosition[key])) && Number(draftPosition[key]) > 0)}
              onClick={() => {
                const state = useStore.getState();
                const draft = state.draftPosition;
                const complete = !state.isDrawingMode && draft && ['buy', 'sell'].includes(draft.type) &&
                  ['entry', 'sl', 'tp'].every(key => draft[key] != null && Number.isFinite(Number(draft[key])) && Number(draft[key]) > 0);
                if (complete) state.openOrderModal(draft.type);
              }}
              aria-label="Place order"
            >Place Order</button>
            <button ref={timeframeButtonRef} type="button" className="header-timeframe-trigger" onClick={openTimeframeMenu} aria-haspopup="menu" aria-expanded={timeframeMenuOpen} aria-label="Select chart timeframe">
              <span>{{1:"1m",5:"5m",15:"15m",30:"30m",60:"1h",240:"4h",1440:"1D",10080:"1W"}[timeframe] || "1m"}</span>
              <ChevronDown size={12} className={timeframeMenuOpen ? "rotate-180" : ""}/>
            </button>
            <button type="button" className="header-chart-type" onClick={() => setChartType(chartType === "candle" ? "line" : "candle")} title={`Chart type: ${chartType === "candle" ? "Candles" : "Line"}`} aria-label={`Switch to ${chartType === "candle" ? "line" : "candlestick"} chart`}>
              {chartType === "candle" ? <CandlestickChart size={19}/> : <ChartLine size={19}/>}
            </button>
            <div id="header-indicators-slot" className="flex items-center flex-shrink-0" aria-label="Chart indicators" />
          </div>}
          <div className="hidden md:flex items-center gap-1 flex-shrink-0" aria-label="Chart layout">
            {[{ value: 1, label: 'Single chart', Icon: Square }, { value: 2, label: 'Two charts', Icon: Columns2 }, { value: 3, label: 'Three charts', Icon: ThreeChartLayoutIcon }].map(({ value, label, Icon }) => (
              <button key={value} type="button" onClick={() => useStore.getState().setChartLayout(value)} title={label} aria-label={label} aria-pressed={useStore.getState().chartLayout === value}
                className={'flex h-7 w-7 items-center justify-center rounded ' + (useStore.getState().chartLayout === value ? 'bg-blue-600 text-white' : 'text-gray-400 hover:bg-[#2a2e39]')}>
                <Icon size={14}/>
              </button>
            ))}
          </div>
          </div>
        </div>}
        <div className="header-status-controls flex items-center gap-2 text-[11px] flex-shrink-0 whitespace-nowrap tabular-nums">
          <div className="flex items-baseline gap-1">
            <span className="text-gray-400">Bal:</span>
            <span className="inline-block text-left text-[#16a34a] font-bold tabular-nums">${fmtMoney(balance, 0)}</span>
          </div>
          <div className="flex items-baseline gap-1">
            <span className="text-gray-400 hidden sm:inline">PnL:</span>
            <span className={`inline-block text-left font-bold tabular-nums ${unrealisedPnl >= 0 ? 'text-[#16a34a]' : 'text-red-400'}`}>
              ${fmtMoney(unrealisedPnl)}
            </span>
          </div>
          <button type="button" onClick={() => useStore.getState().openPeriodModal()} className="header-utility-action px-2.5 py-1.5 rounded border border-transparent bg-transparent text-[10px] font-semibold text-current hover:bg-transparent flex items-center gap-1.5" title="New backtest" aria-label="Start a new backtest"><Plus size={12} strokeWidth={2.2}/>New Backtest</button>
        </div>
      </header>
      
      {timeframeMenuOpen && <>
        <div className="fixed inset-0" style={{ zIndex: 10001 }} onClick={() => setTimeframeMenuOpen(false)} />
        <div className="theme-menu-surface replay-speed-menu timeframe-menu fixed min-w-[140px] overflow-hidden rounded-lg border border-[#2a2e39] bg-[#1e222d] shadow-2xl" style={{ zIndex: 10002, left: timeframeMenuPosition.left, top: timeframeMenuPosition.top }} role="menu" aria-label="Chart timeframe">
          <div className="timeframe-menu-heading border-b border-[#2a2e39] px-3 py-1.5 text-[9px] font-bold uppercase tracking-wide text-gray-500">Timeframe</div>
          {[{label:"1m",value:1},{label:"5m",value:5},{label:"15m",value:15},{label:"30m",value:30},{label:"1h",value:60},{label:"4h",value:240},{label:"1D",value:1440},{label:"1W",value:10080}].map(tf => {
            const selected = timeframe === tf.value;
            return <button key={tf.value} type="button" role="menuitemradio" aria-checked={selected} onClick={() => { setTimeframe(tf.value); setTimeframeMenuOpen(false); }} className={`replay-speed-option timeframe-menu-option flex w-full items-center px-3 py-2 text-left text-xs cursor-pointer transition-colors ${selected ? "is-selected" : ""}`}>
              <span>{tf.label}</span>
            </button>;
          })}
        </div>
      </>}

      {/* Mobile tab-specific bottom spacing is defined in mobile.css. */}
      <main className={"tradepast-main-workspace flex flex-1 relative min-h-0 overflow-hidden" + (isMobileViewport ? ` tp-mobile-${activeMobileTab}-workspace` : "")}>
        {(!isMobileViewport || activeMobileTab === 'play') && gameStarted && <ChartWorkspace />}
        {isMobileViewport && activeMobileTab === 'home' && (
          <MobileHomePage
            visible
            onNewBacktest={() => useStore.getState().openPeriodModal()}
            onSavedSessions={() => setSavedSessionsOpen(true)}
            onResumeSession={async (id) => {
              const record = await getSavedBacktestSession(id);
              if (!record?.snapshot) return;
              const restored = useStore.getState().restoreBacktestSession(record.snapshot);
              if (restored) setActiveMobileTab('play');
            }}
            onDeleteSession={deleteSavedBacktestSession}
            onCalendar={() => setActiveMobileTab('calendar')}
            onPlay={openMobileReplay}
          />
        )}
        {isMobileViewport && activeMobileTab === 'journal' && <MobileJournalPage visible />}
        {isMobileViewport && activeMobileTab === 'stats' && <MobileStatsPage visible />}
        {isMobileViewport && activeMobileTab === 'calendar' && <MobileCalendarPage visible />}
        {isMobileViewport && activeMobileTab === 'play' && !gameStarted && (
          <section className="tp-mobile-replay-empty-screen">
            <div>
              <CandlestickChart size={34}/>
              <h2>Replay workspace</h2>
              <p>Start a backtest or import your own market CSV to begin replaying candles.</p>
              <button type="button" onClick={() => useStore.getState().openPeriodModal()}>New backtest</button>
              <button type="button" onClick={openMobileImport}>Import CSV</button>
            </div>
          </section>
        )}
        <OrderModal />
      </main>
      {isMobileViewport && (
        <MobileNavigation
          activeTab={activeMobileTab}
          onTabChange={setActiveMobileTab}
          onCalendar={() => setActiveMobileTab('calendar')}
          onSettings={() => setSettingsOpen(true)}
          onThemeToggle={toggleMobileTheme}
        />
      )}
      <TradeScreenshotCapture />
      <MobileSessionAutoSave enabled={isMobileViewport} />

      {tradeNotifications.length > 0 && (
        <div className="fixed top-[68px] right-4 z-[300] flex w-[min(380px,calc(100vw-32px))] flex-col gap-2 pointer-events-none" aria-live="polite" aria-atomic="false">
          {tradeNotifications.map((notification) => {
            const isPartial = notification.type === 'partial';
            const Icon = isPartial ? TrendingUp : CheckCircle2;
            const amount = Number(notification.amount) || 0;
            return (
              <div
                key={notification.id}
                role="status"
                className="pointer-events-auto flex items-start gap-3 rounded-xl border border-emerald-500/40 bg-[#111923]/[.98] px-4 py-3 shadow-2xl shadow-black/50 backdrop-blur-md animate-in slide-in-from-top-2"
              >
                <span className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
                  <Icon size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-emerald-300">
                    {isPartial ? 'Partial profit taken' : 'Breakeven set successfully'}
                  </p>
                  {isPartial ? (
                    <p className="mt-1 text-sm font-semibold text-white">
                      {amount < 0 ? '-' : '+'}${fmtMoney(Math.abs(amount))} <span className="font-normal text-gray-300">profit · {Number(notification.closePercent).toLocaleString(undefined, { maximumFractionDigits: 2 })}% of position closed</span>
                    </p>
                  ) : (
                    <p className="mt-1 text-xs text-gray-300">Stop loss moved to entry price.</p>
                  )}
                  {notification.symbol && <p className="mt-1 text-[10px] font-medium uppercase tracking-wider text-gray-500">{notification.symbol}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => dismissTradeNotification(notification.id)}
                  className="rounded p-1 text-gray-500 transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="Dismiss notification"
                >
                  <X size={14} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      
      {placementToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-20 left-1/2 z-[500] -translate-x-1/2 max-w-[min(92vw,560px)] rounded-xl border px-4 py-3 text-sm font-medium shadow-lg backdrop-blur-sm transition-colors duration-200 ${
            uiMode === 'light'
              ? 'border-slate-200 bg-white/95 text-slate-800 shadow-slate-900/10'
              : 'border-slate-700 bg-slate-900/95 text-slate-100 shadow-black/30'
          }`}
        >
          {placementToast}
        </div>
      )}
            <ControlPanel />
      <DataImportModal />
      <SavedSessionsModal open={savedSessionsOpen} onClose={() => setSavedSessionsOpen(false)} />

      <HistoryModal />
      <AnalyticsModal />
      <InfoModal />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} uiMode={uiMode} onThemeChange={applyUiMode} enableFireworks={enableFireworks} toggleFireworks={toggleFireworks} onOpenGuide={openInfo} />
      <PeriodModal />
      <GameOverModal />

      <CelebrationOverlay />

      {symbolWarning && (
        <div
          className="fixed left-1/2 -translate-x-1/2 z-[200] pointer-events-none"
          style={{ top: '56px' }}
        >
          <div className="flex items-center gap-2 px-4 py-2.5 bg-[#1e222d]/98 backdrop-blur border border-amber-500/60 rounded-lg shadow-2xl shadow-black/60">
            <AlertTriangle size={16} className="text-amber-400 flex-shrink-0" />
            <div className="flex flex-col">
              <span className="text-[11px] font-bold text-amber-300 uppercase tracking-wide">
                Symbol unavailable at this time
              </span>
              <span className="text-xs text-white font-mono">
                {symbolWarning.message}
              </span>
            </div>
          </div>
        </div>
      )}

      {loadingState.isActive && <LoadingScreen />}
    </div>
  );
}

export default App;
import { useEffect } from 'react';
import { useStore } from '../store';
import { createSnapshot } from './SavedSessionsModal';
import { saveBacktestSession } from '../utils/savedBacktestSessions';

/**
 * Mobile-only background persistence. Each replay has one stable IndexedDB
 * record which is updated as the user progresses; no manual Save is required.
 */
export default function MobileSessionAutoSave({ enabled = true }) {
  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    let saving = false;
    let saveAgain = false;

    const persist = async () => {
      if (saving) { saveAgain = true; return; }
      const state = useStore.getState();
      if (!state.gameStarted || !state.rawData?.length || !state.sessionId) return;
      saving = true;
      try {
        const snapshot = createSnapshot(state);
        const date = snapshot.currentTime
          ? new Date((Number(snapshot.currentTime) + 10800) * 1000).toISOString().slice(0, 10)
          : 'Replay';
        const name = String(state.playerName || '').trim() || `${state.symbol || 'Backtest'} · ${date}`;
        await saveBacktestSession(name, snapshot, state.sessionId);
      } catch (error) {
        console.warn('[TradePast] Automatic session save failed:', error);
      } finally {
        saving = false;
        if (saveAgain) {
          saveAgain = false;
          schedule();
        }
      }
    };

    const schedule = () => {
      // Throttle writes: market data can contain hundreds of thousands of candles,
      // so do not structured-clone the complete snapshot on every replay tick.
      if (timer) return;
      timer = window.setTimeout(() => { timer = null; void persist(); }, 5000);
    };

    const unsubscribe = useStore.subscribe((state, previous) => {
      if (!state.gameStarted || !state.rawData?.length) return;
      const changed =
        state.sessionId !== previous.sessionId ||
        state.currentIndex !== previous.currentIndex ||
        state.balance !== previous.balance ||
        state.peakBalance !== previous.peakBalance ||
        state.positions !== previous.positions ||
        state.pendingOrders !== previous.pendingOrders ||
        state.tradeHistory !== previous.tradeHistory ||
        state.drawings !== previous.drawings ||
        state.chartDrawings !== previous.chartDrawings ||
        state.drawingsPast !== previous.drawingsPast ||
        state.drawingsFuture !== previous.drawingsFuture ||
        state.pencilStrokes !== previous.pencilStrokes ||
        state.timeframe !== previous.timeframe ||
        state.chartOptions !== previous.chartOptions ||
        state.sessionTimes !== previous.sessionTimes ||
        state.sessionEndTimes !== previous.sessionEndTimes ||
        state.rules !== previous.rules ||
        state.gameState !== previous.gameState;
      if (changed) schedule();
    });

    const flush = () => {
      if (timer) { window.clearTimeout(timer); timer = null; }
      void persist();
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);

    // Save a restored or newly-created session once after the component mounts.
    schedule();
    return () => {
      unsubscribe();
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled]);

  return null;
}

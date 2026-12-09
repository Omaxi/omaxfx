import { useEffect, useState } from 'react';
import { Bookmark, FolderOpen, Trash2, Play, RefreshCw, AlertCircle, CheckCircle2, Download, Upload, ArrowRight } from 'lucide-react';
import { useStore } from '../store';
import {
  deleteSavedBacktestSession,
  getSavedBacktestSession,
  listSavedBacktestSessions,
  saveBacktestSession,
} from '../utils/savedBacktestSessions';
import { formatMarketDateTime } from '../utils/marketClock';

export function createSnapshot(state) {
  const candle = state.rawData?.[state.currentIndex];
  const symbolData = state.allRawDataBySymbol?.[state.symbol] || state.allRawData || state.rawData;
  return {
    version: 1,
    sessionId: state.sessionId || null,
    playerName: state.playerName || '',
    symbol: state.symbol,
    timezone: state.timezone,
    timeframe: state.timeframe,
    chartType: state.chartType,
    chartLayout: state.chartLayout,
    chartOptions: state.chartOptions,
    pencilColor: state.pencilColor,
    allRawData: symbolData,
    rawData: state.rawData,
    currentIndex: state.currentIndex,
    currentTime: candle?.time ?? null,
    gamePeriod: state.gamePeriod,
    rules: state.rules,
    startingBalance: Number(state.startingBalance ?? state.rules?.startingBalance) || 100000,
    balance: state.balance,
    positions: state.positions,
    pendingOrders: state.pendingOrders,
    tradeHistory: state.tradeHistory,
    peakBalance: state.peakBalance,
    dailyLoss: state.dailyLoss,
    gameState: state.gameState,
    drawings: state.drawings,
    chartDrawings: state.chartDrawings,
    drawingsPast: state.drawingsPast,
    drawingsFuture: state.drawingsFuture,
    pencilStrokes: state.pencilStrokes,
    sessionTimes: state.sessionTimes,
    sessionEndTimes: state.sessionEndTimes,
    sessionColors: state.sessionColors,
    sessionLabelsVisible: state.sessionLabelsVisible,
    drawingStyles: state.drawingStyles,
    theme: state.theme,
    uiMode: state.uiMode,
    contractSpec: state.contractSpecs?.[state.symbol] || null,
  };
}

function formatSavedTime(time) {
  if (!Number.isFinite(Number(time))) return 'Replay position unavailable';
  return formatMarketDateTime(Number(time));
}

export default function SavedSessionsModal({ open, onClose }) {
  const [sessions, setSessions] = useState([]);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [fileBusy, setFileBusy] = useState(false);

  const refresh = async () => {
    setLoading(true);
    setError('');
    try {
      setSessions(await listSavedBacktestSessions());
    } catch (err) {
      setError(err?.message || 'Unable to read saved sessions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const state = useStore.getState();
    const time = state.rawData?.[state.currentIndex]?.time;
    setName(`${state.symbol || 'Backtest'} · ${time ? formatMarketDateTime(time) : 'Replay'}`);
    setNotice('');
    refresh();
  }, [open]);

  if (!open) return null;

  const handleSave = async () => {
    const state = useStore.getState();
    if (!state.gameStarted || !state.rawData?.length) {
      setError('Start a backtest before saving a session.');
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const snapshot = createSnapshot(state);
      await saveBacktestSession(name, snapshot, snapshot.sessionId);
      await refresh();
      setNotice('Backtest saved on this device.');
    } catch (err) {
      setError(err?.name === 'QuotaExceededError'
        ? 'This device is running low on storage. Remove older saved sessions and try again.'
        : (err?.message || 'Unable to save this backtest.'));
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    const state = useStore.getState();
    if (!state.gameStarted || !state.rawData?.length) {
      setError('Start a backtest before exporting a session.');
      return;
    }
    setFileBusy(true);
    setError('');
    setNotice('');
    try {
      const snapshot = createSnapshot(state);
      const payload = {
        format: 'TradePastSession',
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        name: name.trim() || `${state.symbol || 'Backtest'} session`,
        snapshot,
      };
      const safeName = (payload.name.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'TradePast-session');
      const blob = new Blob([JSON.stringify(payload)], { type: 'application/vnd.tradepast.session+json' });
      if (typeof window.showSaveFilePicker === 'function') {
        const handle = await window.showSaveFilePicker({
          suggestedName: `${safeName}.tradepast`,
          startIn: 'documents',
          types: [{ description: 'TradePast backtest session', accept: { 'application/vnd.tradepast.session+json': ['.tradepast'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
        setNotice('Session file saved. Choose Documents in the file picker to keep it there.');
      } else {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${safeName}.tradepast`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        setNotice('Session file downloaded. Move it into your Documents folder.');
      }
    } catch (err) {
      if (err?.name !== 'AbortError') setError(err?.message || 'Could not export this session file.');
    } finally {
      setFileBusy(false);
    }
  };

  const handleImportFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFileBusy(true);
    setError('');
    setNotice('');
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      if (payload?.format !== 'TradePastSession' || payload?.formatVersion !== 1 ||
          !payload?.snapshot || !Array.isArray(payload.snapshot.rawData) ||
          payload.snapshot.rawData.length < 2) {
        throw new Error('This is not a valid TradePast session file, or its version is not supported.');
      }
      const snapshot = payload.snapshot;
      const restored = useStore.getState().restoreBacktestSession(snapshot);
      if (!restored) throw new Error('TradePast could not restore this session file.');
      try {
        await saveBacktestSession(payload.name || file.name.replace(/\\.tradepast$/i, ''), snapshot, useStore.getState().sessionId);
      } catch {
        // The imported file is already restored. Local browser storage is optional.
      }
      setNotice('Session imported and resumed successfully.');
      await refresh();
      onClose();
    } catch (err) {
      setError(err?.message || 'Could not import this session file.');
    } finally {
      setFileBusy(false);
    }
  };

  const handleResume = async (id) => {
    setLoading(true);
    setError('');
    try {
      const record = await getSavedBacktestSession(id);
      if (!record?.snapshot) throw new Error('This saved session is incomplete or unavailable.');
      const restored = useStore.getState().restoreBacktestSession(record.snapshot);
      if (!restored) throw new Error('This saved session could not be restored.');
      onClose();
    } catch (err) {
      setError(err?.message || 'Unable to resume this session.');
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id) => {
    setError('');
    try {
      await deleteSavedBacktestSession(id);
      await refresh();
    } catch (err) {
      setError(err?.message || 'Unable to delete this saved session.');
    }
  };

  return (
    <div className="fixed inset-0 z-[15000] flex items-center justify-center bg-black/60 p-4" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section role="dialog" aria-modal="true" aria-labelledby="saved-sessions-title" className="saved-sessions-modal-shell w-full max-w-2xl overflow-hidden rounded-xl border border-slate-300 bg-white text-slate-800 shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><Bookmark size={19}/></span>
            <div>
              <h2 id="saved-sessions-title" className="text-base font-bold">Saved Sessions</h2>
              <p className="text-xs text-slate-500">Your backtests save automatically on this device.</p>
            </div>
          </div>
        </header>

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-5 py-3">
          <button type="button" onClick={handleExport} disabled={fileBusy || !useStore.getState().gameStarted} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Download size={14}/> Save file to Documents</button>
          <label className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 ${fileBusy ? 'pointer-events-none opacity-50' : ''}`}>
            <Upload size={14}/> Import session file
            <input type="file" accept=".tradepast,.json,application/json,application/vnd.tradepast.session+json" className="hidden" disabled={fileBusy} onChange={handleImportFile}/>
          </label>
          <span className="text-[11px] text-slate-500">Offline backup file</span>
        </div>

        <div className="saved-sessions-list-area max-h-[65vh] overflow-y-auto p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Recent sessions ({sessions.length})</h3>
            <button type="button" onClick={refresh} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-800"><RefreshCw size={12}/> Refresh</button>
          </div>
          {loading && <p className="py-5 text-center text-sm text-slate-500">Checking saved sessions…</p>}
          {!loading && sessions.length === 0 && (
            <div className="rounded-lg border border-dashed border-slate-300 py-8 text-center">
              <FolderOpen size={25} className="mx-auto mb-2 text-slate-400"/>
              <p className="text-sm font-semibold text-slate-600">No saved sessions yet</p>
              <p className="mt-1 text-xs text-slate-500">Your sessions will appear here automatically.</p>
            </div>
          )}
          <div className="space-y-2">
            {sessions.map((session) => (
              <div key={session.id} className="saved-session-list-row">
                <button type="button" onClick={() => handleResume(session.id)} disabled={loading} className="saved-session-list-open">
                  <span className="saved-session-list-copy">
                    <strong>{session.name || session.symbol || "Untitled session"}</strong>
                    <small>{session.createdAt ? new Date(session.createdAt).toLocaleDateString("en-GB").replaceAll('/', '.') + " - " + new Date(session.createdAt).toLocaleTimeString("en-GB", { hour:"2-digit", minute:"2-digit", hour12:false }) : formatSavedTime(session.currentTime)} · {session.tradeCount || 0} trades</small>
                  </span>
                  <strong className={Number(session.netPnl) >= 0 ? "positive" : "negative"}>{Number(session.netPnl) >= 0 ? "+" : "-"}${Math.abs(Number(session.netPnl) || 0).toLocaleString(undefined, {minimumFractionDigits:0, maximumFractionDigits:2})}</strong>
                  <ArrowRight size={15}/>
                </button>
                <button type="button" onClick={() => handleDelete(session.id)} disabled={loading} className="saved-session-delete-button" aria-label={"Delete " + session.name}><Trash2 size={15}/></button>
              </div>
            ))}
          </div>
        </div>

        {(error || notice) && <div className={`mx-5 mb-5 flex items-start gap-2 rounded-lg px-3 py-2 text-xs ${error ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
          {error ? <AlertCircle size={14} className="mt-0.5 shrink-0"/> : <CheckCircle2 size={14} className="mt-0.5 shrink-0"/>}
          <span>{error || notice}</span>
        </div>}
        <footer className="flex justify-end border-t border-slate-200 px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Close</button>
        </footer>
      </section>
    </div>
  );
}

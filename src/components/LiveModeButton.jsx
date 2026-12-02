import { useEffect, useRef, useState } from 'react';
import { Radio, RadioTower, ChevronDown } from 'lucide-react';
import { useStore } from '../store';

const BRIDGE_URL = 'ws://127.0.0.1:8765';
const HISTORY_LIMIT = 500000;

function parseTimestamp(value) {
  if (value == null || value === '') return Math.floor(Date.now() / 1000);
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) return Math.floor(numeric > 1e12 ? numeric / 1000 : numeric);
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : Math.floor(Date.now() / 1000);
}

function normalizeTick(tick) {
  if (!tick || typeof tick !== 'object') return null;
  const bid = Number(tick.bid ?? tick.Bid ?? tick.price ?? tick.last ?? tick.close);
  const ask = Number(tick.ask ?? tick.Ask);
  const price = Number.isFinite(bid) && bid > 0 ? bid : Number.isFinite(ask) && ask > 0 ? ask : NaN;
  if (!Number.isFinite(price) || price <= 0) return null;
  const time = parseTimestamp(tick.time_msc ?? tick.timestamp_msc ?? tick.time ?? tick.timestamp ?? tick.datetime);
  return {
    symbol: String(tick.symbol ?? tick.Symbol ?? tick.instrument ?? ''),
    candle: { time: Math.floor(time / 60) * 60, open: price, high: price, low: price, close: price, volume: 1 },
  };
}

export default function LiveModeButton() {
  const liveMode = useStore(state => state.liveMode);
  const symbol = useStore(state => state.symbol);
  const liveSymbols = useStore(state => state.liveSymbols);
  const progress = useStore(state => state.liveHistoryProgress);
  const beginLiveMode = useStore(state => state.beginLiveMode);
  const appendLiveCandle = useStore(state => state.appendLiveCandle);
  const endLiveMode = useStore(state => state.endLiveMode);
  const setLiveSymbols = useStore(state => state.setLiveSymbols);
  const setLiveSymbol = useStore(state => state.setLiveSymbol);
  const setLiveHistoryProgress = useStore(state => state.setLiveHistoryProgress);
  const replaceLiveHistory = useStore(state => state.replaceLiveHistory);

  const socketRef = useRef(null);
  const candleRef = useRef(null);
  const startedRef = useRef(false);
  const selectedSymbolRef = useRef('');
  const historyRef = useRef([]);
  const historyTotalRef = useRef(0);
  const [status, setStatus] = useState('idle');

  useEffect(() => () => {
    try { socketRef.current?.close(); } catch {}
  }, []);

  const sendHistoryRequest = (code, action = 'history') => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    selectedSymbolRef.current = code;
    historyRef.current = [];
    historyTotalRef.current = 0;
    candleRef.current = null;
    setLiveSymbol(code);
    setLiveHistoryProgress({ loaded: 0, total: 0, complete: false });
    setStatus('loading');
    socket.send(JSON.stringify({ action, symbol: code, timeframe: 'M1', count: HISTORY_LIMIT }));
  };

  const stopLive = () => {
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket) {
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      try { socket.close(); } catch {}
    }
    candleRef.current = null;
    historyRef.current = [];
    startedRef.current = false;
    selectedSymbolRef.current = '';
    endLiveMode();
    setStatus('idle');
  };

  const startLive = () => {
    if (socketRef.current && socketRef.current.readyState < WebSocket.CLOSING) {
      stopLive();
      return;
    }
    setStatus('connecting');
    startedRef.current = false;
    historyRef.current = [];
    try {
      const socket = new WebSocket(BRIDGE_URL);
      socketRef.current = socket;
      socket.onopen = () => setStatus('waiting');
      socket.onmessage = (event) => {
        let message;
        try { message = JSON.parse(event.data); } catch { return; }
        if (!message || typeof message !== 'object') return;

        if (message.type === 'symbols') {
          const symbols = Array.isArray(message.symbols) ? message.symbols : [];
          setLiveSymbols(symbols);
          const preferred = symbols.includes(message.selected) ? message.selected
            : symbols.includes(symbol) ? symbol : symbols[0];
          if (preferred) sendHistoryRequest(preferred, 'history');
          return;
        }

        if (message.type === 'history_start') {
          if (message.symbol !== selectedSymbolRef.current) return;
          historyRef.current = [];
          historyTotalRef.current = Number(message.total || 0);
          setLiveHistoryProgress({ loaded: 0, total: historyTotalRef.current, complete: false });
          setStatus('loading');
          return;
        }

        if (message.type === 'history_chunk') {
          if (message.symbol !== selectedSymbolRef.current) return;
          if (Array.isArray(message.candles)) historyRef.current.push(...message.candles);
          setLiveHistoryProgress({
            loaded: Number(message.loaded || historyRef.current.length),
            total: Number(message.total || historyTotalRef.current),
            complete: false,
          });
          return;
        }

        if (message.type === 'history_end') {
          if (message.symbol !== selectedSymbolRef.current) return;
          const candles = historyRef.current;
          if (!startedRef.current && candles.length) {
            beginLiveMode(message.symbol, candles[candles.length - 1]);
            startedRef.current = true;
          }
          if (startedRef.current) {
            replaceLiveHistory(message.symbol, candles);
            if (candleRef.current && candleRef.current.time >= (candles[candles.length - 1]?.time || 0)) {
              appendLiveCandle(candleRef.current);
            }
          }
          setLiveHistoryProgress({ loaded: candles.length, total: candles.length, complete: true });
          setStatus('connected');
          return;
        }

        if (message.type === 'error') {
          setStatus('error');
          return;
        }

        if (message.type === 'tick') {
          const normalized = normalizeTick(message);
          if (!normalized || (selectedSymbolRef.current && normalized.symbol !== selectedSymbolRef.current)) return;
          const { symbol: tickSymbol, candle: incoming } = normalized;
          const current = candleRef.current;
          let candle;
          if (current && current.time === incoming.time) {
            candle = {
              ...current,
              high: Math.max(current.high, incoming.close),
              low: Math.min(current.low, incoming.close),
              close: incoming.close,
              volume: current.volume + 1,
            };
          } else {
            candle = incoming;
          }
          candleRef.current = candle;
          if (!startedRef.current) {
            beginLiveMode(tickSymbol, candle);
            startedRef.current = true;
            if (historyRef.current.length) replaceLiveHistory(tickSymbol, historyRef.current);
          } else {
            appendLiveCandle(candle);
          }
          setStatus(current ? 'connected' : 'loading');
        }
      };
      socket.onerror = () => setStatus('error');
      socket.onclose = () => {
        socketRef.current = null;
        if (startedRef.current) setStatus('disconnected');
        else setStatus('error');
      };
    } catch {
      socketRef.current = null;
      setStatus('error');
    }
  };

  const chooseSymbol = (event) => {
    const code = event.target.value;
    if (!code || code === selectedSymbolRef.current) return;
    sendHistoryRequest(code, 'select_symbol');
  };

  const active = status !== 'idle' && status !== 'error' && status !== 'disconnected' || liveMode;
  const percent = progress.total > 0 ? Math.min(100, Math.round(progress.loaded / progress.total * 100)) : 0;
  const label = status === 'connecting' ? 'CONNECTING…'
    : status === 'waiting' ? 'WAITING FOR MT5…'
    : status === 'loading' ? (progress.total ? `HISTORY ${percent}%` : 'LOADING HISTORY…')
    : status === 'connected' ? 'LIVE'
    : status === 'error' ? 'RETRY LIVE'
    : status === 'disconnected' ? 'RETRY LIVE'
    : 'Go Live';

  return (
    <div className="flex h-9 items-center gap-2 flex-shrink-0">
      <button
        type="button"
        onClick={() => {
          const socket = socketRef.current;
          if (socket && socket.readyState < WebSocket.CLOSING) stopLive();
          else startLive();
        }}
        className={`flex h-9 items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-bold tracking-wide transition-colors ${
          active
            ? 'border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-red-500/10 hover:text-red-300'
            : status === 'error' || status === 'disconnected'
              ? 'border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
              : 'border border-blue-500/40 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20'
        }`}
        aria-label={active ? 'Stop live chart and return to historical mode' : 'Connect to MetaTrader 5 live data'}
        aria-pressed={liveMode}
      >
        {active ? <RadioTower size={12} /> : <Radio size={12} />}
        <span>{label}</span>
        {active && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />}
      </button>
      {active && liveSymbols.length > 0 && (
        <label className="flex h-8 items-center gap-1 rounded border border-[#303746] bg-[#171d29] px-2 text-[11px] text-gray-200">
          <span className="sr-only">MT5 symbol</span>
          <select
            value={selectedSymbolRef.current || symbol}
            onChange={chooseSymbol}
            className="max-w-[112px] bg-transparent text-[11px] font-bold text-white outline-none"
            aria-label="Select MT5 symbol"
          >
            {liveSymbols.map(code => <option key={code} value={code} className="bg-[#171d29]">{code}</option>)}
          </select>
          <ChevronDown size={10} className="pointer-events-none text-gray-500" />
        </label>
      )}
      {status === 'loading' && progress.total > 0 && (
        <span className="hidden xl:inline text-[9px] tabular-nums text-gray-500">{progress.loaded.toLocaleString()} / {progress.total.toLocaleString()} M1</span>
      )}
    </div>
  );
}

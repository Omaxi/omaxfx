import { useEffect, useRef, useState } from 'react';
import { Radio, RadioTower } from 'lucide-react';
import { useStore } from '../store';

const BRIDGE_URL = 'ws://127.0.0.1:8765';

function parseTimestamp(value) {
  if (value == null || value === '') return Math.floor(Date.now() / 1000);
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.floor(numeric > 1e12 ? numeric / 1000 : numeric);
  }
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? Math.floor(parsed / 1000) : Math.floor(Date.now() / 1000);
}

function normalizeTick(payload) {
  let tick = payload;
  if (Array.isArray(tick)) tick = tick[tick.length - 1];
  if (tick && typeof tick === 'object') tick = tick.tick || tick.data || tick;
  if (!tick || typeof tick !== 'object') return null;

  const bid = Number(tick.bid ?? tick.Bid ?? tick.price ?? tick.last ?? tick.close);
  const ask = Number(tick.ask ?? tick.Ask);
  const price = Number.isFinite(bid) && bid > 0
    ? bid
    : Number.isFinite(ask) && ask > 0 ? ask : NaN;
  if (!Number.isFinite(price) || price <= 0) return null;

  const time = parseTimestamp(
    tick.time_msc ?? tick.timestamp_msc ?? tick.time ?? tick.timestamp ?? tick.datetime
  );
  const symbol = String(tick.symbol ?? tick.Symbol ?? tick.instrument ?? 'EURUSDz');
  const minute = Math.floor(time / 60) * 60;
  return {
    symbol,
    candle: { time: minute, open: price, high: price, low: price, close: price, volume: 1 },
  };
}

export default function LiveModeButton() {
  const liveMode = useStore(state => state.liveMode);
  const beginLiveMode = useStore(state => state.beginLiveMode);
  const appendLiveCandle = useStore(state => state.appendLiveCandle);
  const endLiveMode = useStore(state => state.endLiveMode);
  const socketRef = useRef(null);
  const candleRef = useRef(null);
  const startedRef = useRef(false);
  const [status, setStatus] = useState('idle');

  useEffect(() => () => {
    try { socketRef.current?.close(); } catch {}
  }, []);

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
    startedRef.current = false;
    endLiveMode();
    setStatus('idle');
  };

  const startLive = () => {
    if (socketRef.current) {
      stopLive();
      return;
    }
    if (socketRef.current && socketRef.current.readyState >= WebSocket.CLOSING) socketRef.current = null;
    setStatus('connecting');
    startedRef.current = false;
    try {
      const socket = new WebSocket(BRIDGE_URL);
      socketRef.current = socket;
      socket.onopen = () => setStatus('waiting');
      socket.onmessage = (event) => {
        let payload;
        try { payload = JSON.parse(event.data); } catch { return; }
        const normalized = normalizeTick(payload);
        if (!normalized) return;

        const { symbol, candle: incoming } = normalized;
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
          beginLiveMode(symbol, candle);
          startedRef.current = true;
        } else {
          appendLiveCandle(candle);
        }
        setStatus('connected');
      };
      socket.onerror = () => setStatus('error');
      socket.onclose = () => {
        socketRef.current = null;
        setStatus('disconnected');
      };
    } catch {
      socketRef.current = null;
      setStatus('error');
    }
  };

  const active = status === 'connected' || status === 'waiting' || liveMode;
  const label = status === 'connecting' ? 'CONNECTING…'
    : status === 'waiting' ? 'WAITING FOR MT5…'
    : status === 'connected' ? 'LIVE'
    : status === 'error' ? 'BRIDGE ERROR'
    : status === 'disconnected' ? 'RECONNECT LIVE'
    : status === 'error' ? 'RETRY LIVE'
    : 'LIVE';

  return (
    <button
      type="button"
      onClick={() => {
        const socket = socketRef.current;
        if (socket && socket.readyState < WebSocket.CLOSING) stopLive();
        else startLive();
      }}
      className={`flex h-7 items-center gap-1.5 rounded border px-2.5 text-[10px] font-extrabold tracking-wide transition-colors ${
        active
          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-red-500/15 hover:text-red-300'
          : status === 'error' || status === 'disconnected'
            ? 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
            : 'border-blue-500/40 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20'
      }`}
      aria-label={active ? 'Stop live chart and return to historical mode' : 'Connect to MetaTrader 5 live data'}
      aria-pressed={liveMode}
    >
      {active ? <RadioTower size={12} /> : <Radio size={12} />}
      <span>{label}</span>
      {active && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />}
    </button>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LineSeries, createSeriesMarkers } from 'lightweight-charts';
import { ChevronDown, Settings2, X } from 'lucide-react';
import { useStore } from '../store';
import ColorPickerField from './ColorPickerField';
import { aggregateData, getTimeframeBucketStart } from '../utils/timeframe';
import { detectFairValueGaps, formatFvgTimeframe, latestFairValueGapPair } from '../utils/fvg';
import { getPricePrecision, getPriceTickSize } from '../utils/instrument';
import { getMarketSession, toMarketDate } from '../utils/marketClock';

const INDICATORS = [
  { key: 'ma', label: 'Moving Average', color: '#f59e0b', pane: 'price' },
  { key: 'bb', label: 'Bollinger Bands', color: '#a78bfa', pane: 'price' },
  { key: 'rsi', label: 'RSI', color: '#38bdf8', pane: 'lower' },
  { key: 'atr', label: 'ATR', color: '#fb923c', pane: 'lower' },
  { key: 'adx', label: 'ADX', color: '#c084fc', pane: 'lower' },
  { key: 'vwap', label: 'VWAP', color: '#f59e0b', pane: 'price' },
  { key: 'fractals', label: 'Fractals', color: '#ef5350', pane: 'price' },
  { key: 'sessions', label: 'Sessions', color: '#64748b', pane: 'price' },
  { key: 'sessionBias', label: 'Session Bias (TradeSharpe)', color: '#22c55e', pane: 'price' },
  { key: 'fvg', label: 'Fair Value Gaps', color: '#38bdf8', pane: 'price' },
  { key: 'htfCandleViewer', label: 'HTF Candle Viewer', color: '#22c55e', pane: 'price' },
  { key: 'pdhPdl', label: 'Previous Candle High/Low', color: '#3b82f6', pane: 'price' },
  { key: 'ichimoku', label: 'Ichimoku Cloud', color: '#22c55e', pane: 'price' },
];

const DEFAULT_CONFIG = {
  ma: { instances: [{ id: 'ema9', period: 9, method: 'EMA', color: '#f59e0b' }, { id: 'ema21', period: 21, method: 'EMA', color: '#38bdf8' }] },
  bb: { instances: [{ id: 'bb20', period: 20, multiplier: 2, color: '#a78bfa' }] },
  rsi: { period: 14 },
  atr: { period: 14 },
  adx: { period: 14 },
  vwap: { showDeviationBands: false, color: '#f59e0b', upper1Color: '#f59e0b', lower1Color: '#f59e0b', upper2Color: '#c084fc', lower2Color: '#c084fc' },
  fractals: { leftBars: 2, rightBars: 2, highColor: '#ef5350', lowColor: '#26a69a' },
  fvg: { showCurrent: true, showHigher: true, higherTimeframe: 15 },
  htfCandleViewer: { timeframe: 240 },
  pdhPdl: { timeframe: 1440, showHigh: true, showLow: true, showOpen: false, showClose: true },
  sessionBias: { location: 'TOP LEFT' },
  ichimoku: { tenkan: 9, kijun: 26, senkouB: 52, displacement: 26, showTenkan: true, showKijun: true, showChikou: true, showCloud: true, showCloudOutlines: false },
};

function IndicatorSelect({ value, onChange, options, menuLabel = 'Timeframe' }) {
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(null);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 144, maxHeight: 220 });
  const selected = options.find(option => String(option.value) === String(value));
  const isLightTheme = typeof document !== 'undefined' && document.documentElement.getAttribute('data-ui-theme') === 'light';
  const palette = isLightTheme
    ? { surface: '#ffffff', border: '#cbd5e1', text: '#1f2937', muted: '#64748b', hover: '#f1f5f9', selected: '#dbeafe', selectedText: '#1d4ed8', divider: '#e2e8f0' }
    : { surface: '#171a23', border: '#343b49', text: '#e5e7eb', muted: '#9ca3af', hover: '#252b38', selected: '#172b4d', selectedText: '#60a5fa', divider: '#2a2e39' };

  useEffect(() => {
    if (!open) return undefined;
    const close = event => {
      if (event.type === 'keydown' && event.key === 'Escape') setOpen(false);
      if (event.type === 'pointerdown' && !buttonRef.current?.contains(event.target) && !menuRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);

  const toggle = () => {
    if (!open && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const width = Math.max(144, rect.width);
      const maxHeight = Math.min(220, window.innerHeight - 24);
      const below = window.innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const useBelow = below >= Math.min(140, maxHeight) || below >= above;
      const height = Math.max(96, Math.min(maxHeight, useBelow ? below : above));
      setPosition({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        top: useBelow ? rect.bottom + 4 : Math.max(8, rect.top - height - 4),
        width,
        maxHeight: height,
      });
    }
    setOpen(current => !current);
  };

  return (
    <>
      <button ref={buttonRef} type="button" onClick={toggle} aria-haspopup="listbox" aria-expanded={open}
        className="flex h-8 min-w-[144px] items-center justify-between gap-3 rounded-md border px-3 text-xs font-medium shadow-none transition-colors"
        style={{ background: palette.surface, borderColor: palette.border, color: palette.text }}>
        <span>{selected?.label ?? value}</span>
        <ChevronDown size={13} color={palette.muted} className={'transition-transform ' + (open ? 'rotate-180' : '')}/>
      </button>
      {open && createPortal(
        <div ref={menuRef} role="listbox" aria-label={menuLabel} data-indicator-select-menu
          className="fixed overflow-y-auto overscroll-contain rounded-lg border py-1 shadow-2xl"
          style={{ zIndex: 200010, left: position.left, top: position.top, width: position.width, maxHeight: position.maxHeight, background: palette.surface, borderColor: palette.border, color: palette.text, boxShadow: '0 12px 32px rgba(0,0,0,0.32)' }}>
          <div className="sticky top-0 px-3 py-2 text-[9px] font-semibold uppercase tracking-wider"
            style={{ background: palette.surface, color: palette.muted, borderBottom: '1px solid ' + palette.divider }}>{menuLabel}</div>
          {options.map(option => {
            const active = String(option.value) === String(value);
            const isHovered = String(option.value) === String(hovered);
            return <button key={option.value} type="button" role="option" aria-selected={active}
              onMouseEnter={() => setHovered(option.value)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => { onChange(option.value); setOpen(false); }}
              className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs transition-colors"
              style={{ color: active ? palette.selectedText : palette.text, background: active ? palette.selected : isHovered ? palette.hover : 'transparent', fontWeight: active ? 600 : 400 }}>
              <span>{option.label}</span>
              {active && <span aria-hidden="true" style={{ color: palette.selectedText }}>✓</span>}
            </button>;
          })}
        </div>,
        document.body
      )}
    </>
  );
}

const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function calculateIndicators(candles, config, active, timeframe, sessionCandles = candles) {
  // The last displayed candle is developing at every chart timeframe.
  // Keep indicator calculations on completed candles for consistent behavior.
  const completed = candles.slice(0, -1);
  const result = {};
  const closes = completed.map(c => c.close);
  const period = (key) => Math.max(2, Math.min(500, Number(config[key]?.period) || DEFAULT_CONFIG[key]?.period || 14));

  if (active.ma) {
    const instances = config.ma?.instances?.length ? config.ma.instances : [{ id: 'ma', period: config.ma?.period || 20, method: config.ma?.method || 'SMA' }];
    instances.forEach((instance, index) => {
      const p = Math.max(2, Math.min(500, Number(instance.period) || 20));
      const key = 'ma_' + instance.id;
      if (instance.method === 'EMA') {
        const alpha = 2 / (p + 1);
        let ema = null;
        result[key] = completed.map((c, i) => {
          if (i + 1 < p) return { time: c.time };
          if (ema == null) ema = average(closes.slice(0, p));
          else ema = (closes[i] * alpha) + (ema * (1 - alpha));
          return { time: c.time, value: ema };
        });
      } else {
        result[key] = completed.map((c, i) => i + 1 < p ? { time: c.time } : ({ time: c.time, value: average(closes.slice(i - p + 1, i + 1)) }));
      }
    });
  }

  if (active.bb) {
    const instances = config.bb?.instances?.length ? config.bb.instances : [{ id: 'bb', period: config.bb?.period || 20, multiplier: config.bb?.multiplier || 2 }];
    instances.forEach(instance => {
      const p = Math.max(2, Math.min(500, Number(instance.period) || 20));
      const multiplier = Math.max(0.1, Math.min(10, Number(instance.multiplier) || 2));
      const upper = [], middle = [], lower = [];
      completed.forEach((c, i) => {
        if (i + 1 < p) { upper.push({ time: c.time }); middle.push({ time: c.time }); lower.push({ time: c.time }); return; }
        const window = closes.slice(i - p + 1, i + 1);
        const mean = average(window);
        const deviation = Math.sqrt(average(window.map(value => (value - mean) ** 2)));
        middle.push({ time: c.time, value: mean });
        upper.push({ time: c.time, value: mean + multiplier * deviation });
        lower.push({ time: c.time, value: mean - multiplier * deviation });
      });
      result['bb_' + instance.id + '_upper'] = upper;
      result['bb_' + instance.id + '_middle'] = middle;
      result['bb_' + instance.id + '_lower'] = lower;
    });
  }

  if (active.ichimoku) {
    const ichi = { ...DEFAULT_CONFIG.ichimoku, ...(config.ichimoku || {}) };
    const tenkanPeriod = Math.max(2, Math.min(200, Number(ichi.tenkan) || 9));
    const kijunPeriod = Math.max(2, Math.min(300, Number(ichi.kijun) || 26));
    const senkouBPeriod = Math.max(2, Math.min(500, Number(ichi.senkouB) || 52));
    const displacement = Math.max(1, Math.min(200, Number(ichi.displacement) || 26));
    const interval = Math.max(60, Number(timeframe) * 60 || 60);
    const midpoint = (index, length) => {
      if (index + 1 < length) return null;
      let high = -Infinity, low = Infinity;
      for (let offset = index - length + 1; offset <= index; offset++) {
        high = Math.max(high, Number(completed[offset].high));
        low = Math.min(low, Number(completed[offset].low));
      }
      return (high + low) / 2;
    };
    const tenkan = [], kijun = [], senkouA = [], senkouB = [], chikou = [];
    completed.forEach((c, index) => {
      const conversion = midpoint(index, tenkanPeriod);
      const base = midpoint(index, kijunPeriod);
      const spanB = midpoint(index, senkouBPeriod);
      if (conversion != null) tenkan.push({ time: c.time, value: conversion });
      if (base != null) kijun.push({ time: c.time, value: base });
      const projectedTime = Number(c.time) + displacement * interval;
      senkouA.push(conversion != null && base != null
        ? { time: projectedTime, value: (conversion + base) / 2 }
        : { time: projectedTime });
      senkouB.push(spanB != null
        ? { time: projectedTime, value: spanB }
        : { time: projectedTime });
      const lagTime = Number(c.time) - displacement * interval;
      if (lagTime > 0) chikou.push({ time: lagTime, value: Number(c.close) });
    });
    result.ichimokuTenkan = tenkan;
    result.ichimokuKijun = kijun;
    result.ichimokuSenkouA = senkouA;
    result.ichimokuSenkouB = senkouB;
    result.ichimokuChikou = chikou;
  }

  if (active.vwap) {
    let day = null, cumulativePV = 0, cumulativeVolume = 0, cumulativeP2V = 0;
    const bands = { upper1: [], lower1: [], upper2: [], lower2: [] };
    result.vwap = completed.map(c => {
      const key = new Date((c.time + 3 * 3600) * 1000).toISOString().slice(0, 10);
      if (key !== day) { day = key; cumulativePV = 0; cumulativeVolume = 0; cumulativeP2V = 0; }
      const volume = Number(c.volume) > 0 ? Number(c.volume) : 1;
      const typicalPrice = (c.high + c.low + c.close) / 3;
      cumulativePV += typicalPrice * volume;
      cumulativeP2V += typicalPrice * typicalPrice * volume;
      cumulativeVolume += volume;
      const vwap = cumulativePV / cumulativeVolume;
      const deviation = Math.sqrt(Math.max(0, cumulativeP2V / cumulativeVolume - vwap * vwap));
      bands.upper1.push({ time: c.time, value: vwap + deviation });
      bands.lower1.push({ time: c.time, value: vwap - deviation });
      bands.upper2.push({ time: c.time, value: vwap + deviation * 2 });
      bands.lower2.push({ time: c.time, value: vwap - deviation * 2 });
      return { time: c.time, value: vwap };
    });
    result.vwapUpper1 = bands.upper1;
    result.vwapLower1 = bands.lower1;
    result.vwapUpper2 = bands.upper2;
    result.vwapLower2 = bands.lower2;
  }

  if (active.fractals) {
    const leftBars = Math.max(1, Math.min(10, Number(config.fractals?.leftBars) || 2));
    const rightBars = Math.max(1, Math.min(10, Number(config.fractals?.rightBars) || 2));
    const markers = [];
    for (let i = leftBars; i < completed.length - rightBars; i++) {
      const candle = completed[i];
      let isHigh = true;
      let isLow = true;
      for (let offset = 1; offset <= leftBars; offset++) {
        if (Number(completed[i - offset].high) >= Number(candle.high)) isHigh = false;
        if (Number(completed[i - offset].low) <= Number(candle.low)) isLow = false;
      }
      for (let offset = 1; offset <= rightBars; offset++) {
        if (Number(completed[i + offset].high) >= Number(candle.high)) isHigh = false;
        if (Number(completed[i + offset].low) <= Number(candle.low)) isLow = false;
      }
      if (isHigh) markers.push({ time: candle.time, position: 'aboveBar', color: config.fractals?.highColor || '#ef5350', shape: 'arrowDown', text: 'H' });
      if (isLow) markers.push({ time: candle.time, position: 'belowBar', color: config.fractals?.lowColor || '#26a69a', shape: 'arrowUp', text: 'L' });
    }
    result.fractalMarkers = markers.sort((a, b) => Number(a.time) - Number(b.time));
  }

  if (active.rsi || active.atr || active.adx) {
    const pRSI = period('rsi'), pATR = period('atr'), pADX = period('adx');
    const tr = [], gains = [], losses = [], plusDM = [], minusDM = [];
    completed.forEach((c, i) => {
      const prev = completed[i - 1];
      const change = prev ? c.close - prev.close : 0;
      gains.push(Math.max(change, 0)); losses.push(Math.max(-change, 0));
      tr.push(prev ? Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close)) : c.high - c.low);
      const up = prev ? c.high - prev.high : 0, down = prev ? prev.low - c.low : 0;
      plusDM.push(up > down && up > 0 ? up : 0);
      minusDM.push(down > up && down > 0 ? down : 0);
    });

    if (active.atr) {
      let smoothed = 0;
      result.atr = completed.map((c, i) => {
        if (i < pATR - 1) return { time: c.time };
        if (i === pATR - 1) smoothed = average(tr.slice(0, pATR));
        else smoothed = ((smoothed * (pATR - 1)) + tr[i]) / pATR;
        return { time: c.time, value: smoothed };
      });
    }

    if (active.rsi) {
      let avgGain = 0, avgLoss = 0;
      result.rsi = completed.map((c, i) => {
        if (i < pRSI) return { time: c.time };
        if (i === pRSI) { avgGain = average(gains.slice(1, pRSI + 1)); avgLoss = average(losses.slice(1, pRSI + 1)); }
        else { avgGain = ((avgGain * (pRSI - 1)) + gains[i]) / pRSI; avgLoss = ((avgLoss * (pRSI - 1)) + losses[i]) / pRSI; }
        const value = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - (100 / (1 + avgGain / avgLoss));
        return { time: c.time, value };
      });
    }

    if (active.adx) {
      let smoothTR = 0, smoothPlus = 0, smoothMinus = 0, adx = null;
      const dxValues = [];
      result.adx = completed.map((c, i) => {
        if (i < pADX) return { time: c.time };
        if (i === pADX) {
          smoothTR = tr.slice(1, pADX + 1).reduce((a, b) => a + b, 0);
          smoothPlus = plusDM.slice(1, pADX + 1).reduce((a, b) => a + b, 0);
          smoothMinus = minusDM.slice(1, pADX + 1).reduce((a, b) => a + b, 0);
        } else {
          smoothTR = smoothTR - smoothTR / pADX + tr[i];
          smoothPlus = smoothPlus - smoothPlus / pADX + plusDM[i];
          smoothMinus = smoothMinus - smoothMinus / pADX + minusDM[i];
        }
        const plusDI = smoothTR ? 100 * smoothPlus / smoothTR : 0;
        const minusDI = smoothTR ? 100 * smoothMinus / smoothTR : 0;
        const dx = (plusDI + minusDI) ? 100 * Math.abs(plusDI - minusDI) / (plusDI + minusDI) : 0;
        dxValues.push(dx);
        if (dxValues.length < pADX) return { time: c.time };
        if (adx == null) adx = average(dxValues.slice(-pADX));
        else adx = ((adx * (pADX - 1)) + dx) / pADX;
        return { time: c.time, value: adx };
      });
    }
  }

  if (active.sessions) {
    const sessionDefs = [{ key: 'asia' }, { key: 'london' }, { key: 'newyork' }];
    sessionDefs.forEach(session => {
      let sessionId = null, sessionHigh = null, sessionLow = null;
      const highs = [], lows = [];
      sessionCandles.forEach(c => {
        const info = getMarketSession(c.time);
        const nextId = info?.sessionDate + ':' + info?.key;
        if (!info || info.key !== session.key) {
          highs.push({ time: c.time }); lows.push({ time: c.time });
          return;
        }
        if (nextId !== sessionId) {
          sessionId = nextId; sessionHigh = null; sessionLow = null;
        }
        sessionHigh = sessionHigh == null ? c.high : Math.max(sessionHigh, c.high);
        sessionLow = sessionLow == null ? c.low : Math.min(sessionLow, c.low);
        highs.push({ time: c.time, value: sessionHigh });
        lows.push({ time: c.time, value: sessionLow });
      });
      result['session_' + session.key + '_high'] = highs;
      result['session_' + session.key + '_low'] = lows;
    });
  }
  return result;
}
export default function IndicatorsPanel({ onHtfDashboard, onIndicatorDashboard, chartRef, chartReady, visibleData, displayData, timeframe, priceSeriesRef, liveCandle, rawData, currentIndex, portalTargetId = 'header-indicators-slot' }) {
  const [open, setOpen] = useState(false);
  const uiMode = useStore(state => state.uiMode);
  const isPureBlack = uiMode === 'pure-black';
  const isLightTheme = typeof document !== 'undefined' && document.documentElement.getAttribute('data-ui-theme') === 'light';
  const [active, setActive] = useState(() => {
    try { return JSON.parse(localStorage.getItem('tradepast-indicator-active') || '{}'); }
    catch { return {}; }
  });
  const [config, setConfig] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('tradepast-indicator-config') || '{}');
      return {
        ...DEFAULT_CONFIG,
        ...saved,
        vwap: { ...DEFAULT_CONFIG.vwap, ...(saved.vwap || {}) },
        fractals: { ...DEFAULT_CONFIG.fractals, ...(saved.fractals || {}) },
        pdhPdl: { ...DEFAULT_CONFIG.pdhPdl, ...(saved.pdhPdl || {}) },
        sessionBias: {
          ...DEFAULT_CONFIG.sessionBias,
          ...(saved.sessionBias || {}),
          // Migrate the previous built-in TOP RIGHT default to TOP LEFT.
          location: !saved.sessionBias?.location || saved.sessionBias.location === 'TOP RIGHT' ? 'TOP LEFT' : saved.sessionBias.location,
        },
        ichimoku: { ...DEFAULT_CONFIG.ichimoku, ...(saved.ichimoku || {}) },
      };
    } catch { return DEFAULT_CONFIG; }
  });
  const seriesRef = useRef({});
  const readyRef = useRef(false);
  const sessionCanvasRef = useRef(null);
  const fvgCanvasRef = useRef(null);
  const ichimokuCanvasRef = useRef(null);
  const htfCandleCanvasRef = useRef(null);
  const fractalMarkersRef = useRef(null);
  const sessionColors = useStore(state => state.sessionColors);
  const sessionLabelsVisible = useStore(state => state.sessionLabelsVisible);
  const setSessionLabelsVisible = useStore(state => state.setSessionLabelsVisible);
  const setSessionColor = useStore(state => state.setSessionColor);
  const sessionTimes = useStore(state => state.sessionTimes);
  const sessionEndTimes = useStore(state => state.sessionEndTimes);
  const symbol = useStore(state => state.symbol);
  const allRawData = useStore(state => state.allRawData);
  const pdhTimeframe = Number(config.pdhPdl?.timeframe) || 1440;
  const pdhCandles = useMemo(() => aggregateData(allRawData || [], pdhTimeframe), [allRawData, pdhTimeframe]);
  // TradeSharpe Session Bias: previous completed daily and 4-hour candles only.
  const sessionBias = useMemo(() => {
    const replayCandles = Array.isArray(rawData) ? rawData.slice(0, Math.max(0, Number(currentIndex) + 1)) : [];
    const cursor = replayCandles[replayCandles.length - 1];
    if (!cursor) return { text: 'WAITING', color: '#808080' };
    const cutoff = Number(cursor.time) + 60;
    const previousCompleted = minutes => {
      const bars = aggregateData(replayCandles, minutes);
      for (let i = bars.length - 1; i >= 0; i--) {
        if (Number(bars[i].time) + minutes * 60 <= cutoff) return bars[i];
      }
      return null;
    };
    const daily = previousCompleted(1440);
    const fourHour = previousCompleted(240);
    if (!daily || !fourHour) return { text: 'WAITING', color: '#808080' };
    const dtype = daily.close > daily.open ? 1 : daily.close < daily.open ? 2 : 3;
    const ftype = fourHour.close > fourHour.open ? 11 : fourHour.close < fourHour.open ? 22 : 33;
    const bullish = dtype === 1 && ftype === 11;
    const bearish = dtype === 2 && ftype === 22;
    const text = bullish ? 'BULLISH' : bearish ? 'BEARISH' : (dtype === 3 ? 'MIXED1' : 'MIXED');
    return { text, color: bullish ? '#16a34a' : bearish ? '#dc2626' : '#808080' };
  }, [rawData, currentIndex]);
  const contractSpecs = useStore(state => state.contractSpecs);
  const previousDailyLinesRef = useRef([]);

  const selected = useMemo(() => INDICATORS.filter(item => active[item.key]), [active]);

  useEffect(() => {
    try {
      localStorage.setItem('tradepast-indicator-active', JSON.stringify(active));
      localStorage.setItem('tradepast-indicator-config', JSON.stringify(config));
    } catch {}
  }, [active, config]);

  // Previous-period levels use the selected candle timeframe. The developing
  // bucket is excluded; daily bars follow the simulator's UTC+3 market day.
  useEffect(() => {
    const priceSeries = priceSeriesRef?.current;
    if (!priceSeries) return undefined;
    previousDailyLinesRef.current.forEach(line => {
      try { priceSeries.removePriceLine(line); } catch {}
    });
    previousDailyLinesRef.current = [];
    if (!active.pdhPdl || !rawData?.[currentIndex]) return undefined;

    const cursor = rawData[currentIndex];
    const intervalSeconds = pdhTimeframe * 60;
    const marketOffset = pdhTimeframe === 1440 ? 3 * 3600 : 0;
    const currentBucketStart = Math.floor((Number(cursor.time) + marketOffset) / intervalSeconds) * intervalSeconds - marketOffset;
    let previousDay = null;
    for (let i = pdhCandles.length - 1; i >= 0; i--) {
      if (Number(pdhCandles[i].time) < currentBucketStart) {
        previousDay = pdhCandles[i];
        break;
      }
    }
    if (!previousDay) return undefined;

    const precision = getPricePrecision(symbol, contractSpecs);
    const pdConfig = config.pdhPdl || DEFAULT_CONFIG.pdhPdl;
    const levels = [
      ...(pdConfig.showHigh ? [{ price: Number(previousDay.high), title: 'Previous Candle High', color: '#3b82f6' }] : []),
      ...(pdConfig.showLow ? [{ price: Number(previousDay.low), title: 'Previous Candle Low', color: '#3b82f6' }] : []),
      ...(pdConfig.showOpen ? [{ price: Number(previousDay.open), title: 'Previous Candle Open', color: '#d946ef' }] : []),
      ...(pdConfig.showClose ? [{ price: Number(previousDay.close), title: 'Previous Candle Close', color: '#f59e0b' }] : []),
    ];
    previousDailyLinesRef.current = levels.filter(level => Number.isFinite(level.price)).map(level =>
      priceSeries.createPriceLine({
        price: level.price,
        color: level.color,
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: level.title,
        axisLabelColor: level.color,
        axisLabelTextColor: '#ffffff',
      })
    );
    return () => {
      previousDailyLinesRef.current.forEach(line => {
        try { priceSeries.removePriceLine(line); } catch {}
      });
      previousDailyLinesRef.current = [];
    };
  }, [active.pdhPdl, config.pdhPdl, pdhCandles, pdhTimeframe, rawData, currentIndex, priceSeriesRef, chartReady, symbol, contractSpecs]);


  // Session ranges always use the exact 1-minute source candles reached by
  // replay, regardless of the chart's displayed timeframe. This prevents
  // higher-timeframe candles that straddle session boundaries from inflating
  // the session's high/low range or exposing unreached future data.
  const sessionCandles = useMemo(() => {
    if (!Array.isArray(rawData) || !Number.isFinite(Number(currentIndex))) return [];
    return rawData.slice(0, Math.max(0, Number(currentIndex) + 1));
  }, [rawData, currentIndex]);

  const hourlyCandles = useMemo(() => {
    const replayCandles = (rawData || []).slice(0, Math.max(0, Number(currentIndex) + 1));
    return replayCandles.length ? aggregateData(replayCandles, 60) : [];
  }, [rawData, currentIndex]);
  const higherTimeframe = Number(config.fvg?.higherTimeframe) || 15;
  const htfViewerTimeframe = Number(config.htfCandleViewer?.timeframe) || 240;
  // Build the selected HTF candle strictly from replay-visible raw candles.
  // The last aggregate remains incomplete and therefore updates on every replay step.
  const htfViewerCandle = useMemo(() => {
    const current = rawData?.[currentIndex];
    if (!current) return null;
    const bucket = getTimeframeBucketStart(Number(current.time), htfViewerTimeframe);
    let first = currentIndex;
    while (first > 0 && Number(rawData[first - 1].time) >= bucket) first--;
    const candles = aggregateData(rawData.slice(first, currentIndex + 1), htfViewerTimeframe);
    return candles[0] || null;
  }, [rawData, currentIndex, htfViewerTimeframe]);
  const htfLevelOrigins = useMemo(() => {
    const current = rawData?.[currentIndex];
    if (!current) return null;
    const bucketStart = getTimeframeBucketStart(Number(current.time), htfViewerTimeframe);
    let firstIndex = currentIndex;
    while (firstIndex > 0 && Number(rawData[firstIndex - 1].time) >= bucketStart) firstIndex--;
    let highIndex = firstIndex;
    let lowIndex = firstIndex;
    for (let index = firstIndex + 1; index <= currentIndex; index++) {
      if (Number(rawData[index].high) > Number(rawData[highIndex].high)) highIndex = index;
      if (Number(rawData[index].low) < Number(rawData[lowIndex].low)) lowIndex = index;
    }
    return { openIndex: firstIndex, highIndex, lowIndex, closeIndex: currentIndex };
  }, [rawData, currentIndex, htfViewerTimeframe]);
  useEffect(() => {
    if (!active.htfCandleViewer || !htfViewerCandle || !rawData?.[currentIndex]) {
      onHtfDashboard?.(null);
      return;
    }
    const nextBoundary = Number(htfViewerCandle.time) + htfViewerTimeframe * 60;
    const replayBoundary = Number(rawData[currentIndex].time) + 60;
    const remaining = Math.max(0, nextBoundary - replayBoundary);
    const hours = Math.floor(remaining / 3600);
    const minutes = Math.floor((remaining % 3600) / 60);
    const seconds = Math.floor(remaining % 60);
    const countdown = hours > 0
      ? hours + 'h ' + String(minutes).padStart(2, '0') + 'm ' + String(seconds).padStart(2, '0') + 's'
      : minutes + 'm ' + String(seconds).padStart(2, '0') + 's';
    const precision = getPricePrecision(useStore.getState().symbol, useStore.getState().contractSpecs);
    const label = ({ 5: '5M', 15: '15M', 60: '1H', 240: '4H', 1440: '1D' })[htfViewerTimeframe] || '4H';
    onHtfDashboard?.({
      label,
      timeframe: label,
      range: (Number(htfViewerCandle.high) - Number(htfViewerCandle.low)).toFixed(precision),
      countdown,
    });
  }, [active.htfCandleViewer, htfViewerCandle, htfViewerTimeframe, rawData, currentIndex, onHtfDashboard]);

  const replayCutoff = rawData?.[currentIndex]
    ? Number(rawData[currentIndex].time) + 60
    : 0;

  // Precompute complete history only when the dataset or timeframe changes.
  // The replay cursor then reveals only zones that have actually formed, and
  // does not recalculate the entire history on every replay step.
  const currentFvgHistory = useMemo(
    () => detectFairValueGaps(displayData || [], timeframe),
    [displayData, timeframe]
  );
  const higherFvgHistory = useMemo(
    () => detectFairValueGaps(aggregateData(rawData || [], higherTimeframe), higherTimeframe),
    [rawData, higherTimeframe]
  );
  // Keep the newest active FVG and the newest mitigated FVG (iFVG)
  // independently for each source timeframe.
  const currentFvgZones = useMemo(() => {
    const completed = currentFvgHistory.filter(zone =>
      zone.startTime + Number(timeframe) * 60 <= replayCutoff
    );
    return latestFairValueGapPair(completed, replayCutoff);
  }, [currentFvgHistory, replayCutoff, timeframe]);
  const higherFvgZones = useMemo(() => {
    const completed = higherFvgHistory.filter(zone =>
      zone.startTime + higherTimeframe * 60 <= replayCutoff
    );
    return latestFairValueGapPair(completed, replayCutoff);
  }, [higherFvgHistory, replayCutoff, higherTimeframe]);

  useEffect(() => {
    const chart = chartReady ? chartRef.current : null;
    if (!chart) return undefined;
    const series = {};
    let lowerPane = 1;
    const add = (key, color, paneIndex = 0, lineWidth = 1.5, lineStyle = 0) => {
      series[key] = chart.addSeries(LineSeries, {
        color, lineWidth, lineStyle, priceLineVisible: false, lastValueVisible: false,
        crosshairMarkerVisible: false, title: key.toUpperCase(),
      }, paneIndex);
      if (paneIndex > 0) {
        // Give every oscillator its own independently resizable pane.
        try { chart.panes()[paneIndex].setHeight(112); } catch (e) {}
      }
    };

    selected.forEach(item => {
      if (item.key === 'ma') {
        (config.ma.instances || []).forEach(instance => add('ma_' + instance.id, instance.color || item.color, 0, 1.7));
      }
      if (item.key === 'bb') {
        (config.bb.instances || []).forEach(instance => {
          add('bb_' + instance.id + '_upper', instance.color || '#a78bfa', 0, 1);
          add('bb_' + instance.id + '_middle', instance.color || '#8b5cf6', 0, 1);
          add('bb_' + instance.id + '_lower', instance.color || '#a78bfa', 0, 1);
        });
      }
      if (item.key === 'ichimoku') {
        const ichi = { ...DEFAULT_CONFIG.ichimoku, ...(config.ichimoku || {}) };
        if (ichi.showTenkan) add('ichimokuTenkan', '#2962ff', 0, 1.4);
        if (ichi.showKijun) add('ichimokuKijun', '#f23645', 0, 1.4);
        if (ichi.showCloudOutlines) {
          add('ichimokuSenkouA', '#26a69a', 0, 1.2);
          add('ichimokuSenkouB', '#ef5350', 0, 1.2);
        }
        if (ichi.showChikou) add('ichimokuChikou', '#8e24aa', 0, 1.2);
      }
      if (item.key === 'vwap') {
        const vwap = config.vwap || DEFAULT_CONFIG.vwap;
        add('vwap', vwap.color || '#f59e0b', 0, 1.8);
        if (vwap.showDeviationBands) {
          add('vwapUpper1', vwap.upper1Color || '#f59e0b', 0, 1.2, 2);
          add('vwapLower1', vwap.lower1Color || '#f59e0b', 0, 1.2, 2);
          add('vwapUpper2', vwap.upper2Color || '#c084fc', 0, 1.2, 2);
          add('vwapLower2', vwap.lower2Color || '#c084fc', 0, 1.2, 2);
        }
      }
      if (item.key === 'rsi') add('rsi', item.color, lowerPane++);
      if (item.key === 'atr') add('atr', item.color, lowerPane++);
      if (item.key === 'adx') add('adx', item.color, lowerPane++);
    });
    seriesRef.current = series;
    readyRef.current = true;
    return () => {
      readyRef.current = false;
      Object.values(series).forEach(item => {
        try { chart.removeSeries(item); } catch (e) {}
      });
      seriesRef.current = {};
    };
  }, [chartRef, chartReady, selected, config]);

  useEffect(() => {
    if (!chartReady || !priceSeriesRef?.current) return undefined;
    const markerPlugin = createSeriesMarkers(priceSeriesRef.current, []);
    fractalMarkersRef.current = markerPlugin;
    return () => {
      try { markerPlugin.detach(); } catch {}
      if (fractalMarkersRef.current === markerPlugin) fractalMarkersRef.current = null;
    };
  }, [chartReady, priceSeriesRef]);

  useEffect(() => {
    if (!readyRef.current) return;
    const chart = chartRef.current;
    const completed = visibleData.slice(0, -1);
    if (!chart || completed.length < 2) {
      Object.values(seriesRef.current).forEach(series => { try { series.setData([]); } catch (e) {} });
      onIndicatorDashboard?.([]);
      return;
    }
    // Only show indicator values when the user has explicitly enabled that indicator.
    // ATR is calculated only from completed 1-hour bars.
    const calculated = calculateIndicators(visibleData, config, active, timeframe, sessionCandles);
    Object.entries(seriesRef.current).forEach(([key, series]) => {
      try { series.setData(calculated[key] || []); } catch (e) {}
    });
    try {
      fractalMarkersRef.current?.setMarkers(active.fractals ? (calculated.fractalMarkers || []) : []);
    } catch {}

    const latest = data => {
      if (!Array.isArray(data)) return null;
      for (let index = data.length - 1; index >= 0; index--) {
        if (Number.isFinite(Number(data[index]?.value))) return Number(data[index].value);
      }
      return null;
    };
    const dashboard = [];
    const rsiValue = latest(calculated.rsi);
    if (rsiValue != null) dashboard.push({ key: 'rsi', label: 'RSI', color: '#38bdf8', value: rsiValue });
    const hourlyAtrSeries = active.atr && hourlyCandles.length > 1
      ? calculateIndicators(hourlyCandles, config, { atr: true }, 60).atr
      : [];
    const hourlyAtr = latest(hourlyAtrSeries);
    if (active.atr && hourlyAtr != null) {
      // Stop distance is exactly 0.9 × 1H ATR, in the same native units.
      // Do not divide by pip size: that conversion inflated the displayed value.
      const stopLossPips = hourlyAtr * 0.9;
      dashboard.push({
        key: 'atr-1h',
        label: '1H ATR',
        color: '#fb923c',
        value: hourlyAtr,
        decimals: getPricePrecision(symbol, contractSpecs),
      });
      dashboard.push({
        key: 'atr-stop',
        label: 'Stop Loss (0.9×)',
        color: '#f97316',
        value: stopLossPips,
        unit: 'pips',
      });
    }
    const adxValue = latest(calculated.adx);
    if (adxValue != null) dashboard.push({ key: 'adx', label: 'ADX', color: '#c084fc', value: adxValue });
    onIndicatorDashboard?.(dashboard);
  }, [chartRef, visibleData, sessionCandles, hourlyCandles, config, active, chartReady, timeframe, onIndicatorDashboard, symbol, contractSpecs]);

  // Draw the Ichimoku cloud as replay-safe polygons between the two
  // projected Senkou spans. The spans themselves remain lightweight chart
  // line series; this canvas supplies the filled cloud without adding chart
  // series or affecting chart interaction.
  useEffect(() => {
    const canvas = ichimokuCanvasRef.current;
    const chart = chartReady ? chartRef.current : null;
    const priceSeries = priceSeriesRef?.current;
    if (!canvas || !chart || !priceSeries) return undefined;
    let frame = null;
    const draw = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, rect.width, rect.height);
        if (!active.ichimoku || config.ichimoku?.showCloud === false || visibleData.length < 2) return;
        const calculated = calculateIndicators(visibleData, config, active, timeframe, sessionCandles);
        const spanA = calculated.ichimokuSenkouA || [];
        const spanB = calculated.ichimokuSenkouB || [];
        if (spanA.length < 2 || spanB.length < 2) return;
        const timeScale = chart.timeScale();
        const xFor = time => timeScale.timeToCoordinate(time);
        const yFor = value => priceSeries.priceToCoordinate(value);
        let paneWidth = rect.width, paneHeight = rect.height;
        try {
          const axisWidth = chart.priceScale('right').width();
          const mainPaneHeight = chart.panes?.()?.[0]?.getHeight?.();
          const timeAxisHeight = timeScale.height();
          if (axisWidth > 0) paneWidth -= axisWidth;
          if (Number.isFinite(mainPaneHeight) && mainPaneHeight > 0) paneHeight = mainPaneHeight;
          else if (timeAxisHeight > 0) paneHeight -= timeAxisHeight;
        } catch {}
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, Math.max(0, paneWidth), Math.max(0, paneHeight));
        ctx.clip();
        const count = Math.min(spanA.length, spanB.length);
        for (let i = 1; i < count; i++) {
          const a0 = spanA[i - 1], a1 = spanA[i];
          const b0 = spanB[i - 1], b1 = spanB[i];
          if (![a0?.value, a1?.value, b0?.value, b1?.value].every(Number.isFinite)) continue;
          const x0 = xFor(a0.time), x1 = xFor(a1.time);
          const ya0 = yFor(a0.value), ya1 = yFor(a1.value);
          const yb0 = yFor(b0.value), yb1 = yFor(b1.value);
          if ([x0, x1, ya0, ya1, yb0, yb1].some(value => value == null || !Number.isFinite(value))) continue;
          ctx.beginPath();
          ctx.moveTo(x0, ya0);
          ctx.lineTo(x1, ya1);
          ctx.lineTo(x1, yb1);
          ctx.lineTo(x0, yb0);
          ctx.closePath();
          ctx.fillStyle = ((a0.value + a1.value) / 2) >= ((b0.value + b1.value) / 2)
            ? 'rgba(38, 166, 154, 0.16)'
            : 'rgba(239, 83, 80, 0.16)';
          ctx.fill();
        }
        ctx.restore();
      });
    };
    draw();
    const timeScale = chart.timeScale();
    const priceScale = chart.priceScale('right');
    timeScale.subscribeVisibleLogicalRangeChange(draw);
    priceScale.subscribeVisiblePriceRangeChange?.(draw);
    chart.subscribeSizeChange?.(draw);
    chart.subscribeCrosshairMove?.(draw);
    // Lightweight Charts does not emit a price-range event for every browser
    // drag/scale gesture in all versions. Track the active gesture too so the
    // cloud is redrawn on the same animation frame as vertical chart movement.
    window.addEventListener('pointermove', draw, { passive: true });
    window.addEventListener('pointerup', draw, { passive: true });
    window.addEventListener('wheel', draw, { passive: true });
    window.addEventListener('resize', draw);
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      timeScale.unsubscribeVisibleLogicalRangeChange(draw);
      priceScale.unsubscribeVisiblePriceRangeChange?.(draw);
      chart.unsubscribeSizeChange?.(draw);
      chart.unsubscribeCrosshairMove?.(draw);
      window.removeEventListener('pointermove', draw);
      window.removeEventListener('pointerup', draw);
      window.removeEventListener('wheel', draw);
      window.removeEventListener('resize', draw);
      observer.disconnect();
    };
  }, [active.ichimoku, config.ichimoku, visibleData, sessionCandles, timeframe, chartRef, chartReady, priceSeriesRef]);

  // Sessions are replay-aware price-range boxes. A session is not drawn until
  // the replay cursor reaches its configured start. While it is active, its
  // right edge and high/low bounds grow only from candles already reached.
  // Completed sessions retain their final intraday high-to-low range.
  useEffect(() => {
    const canvas = sessionCanvasRef.current;
    const chart = chartReady ? chartRef.current : null;
    const priceSeries = priceSeriesRef?.current;
    if (!canvas || !chart || !priceSeries) return undefined;
    let frame = null;
    const draw = () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, rect.width, rect.height);
        if (!active.sessions) return;

        const data = sessionCandles || [];
        if (!data.length) return;
        const cursorTime = Number(data[data.length - 1]?.time);
        if (!Number.isFinite(cursorTime)) return;
        const state = useStore.getState();
        const defs = [
          { key: 'asian', label: 'ASIA', color: state.sessionColors?.asia || '#f59e0b' },
          { key: 'london', label: 'LONDON', color: state.sessionColors?.london || '#38bdf8' },
          // New York is intentionally orange for clear visual distinction.
          { key: 'newyork', label: 'NEW YORK', color: '#f97316' },
        ];
        const starts = { asian: 3, london: 11, newyork: 16, ...(state.sessionTimes || {}) };
        const ends = { asian: 8, london: 13, newyork: 18, ...(state.sessionEndTimes || {}) };
        const firstDate = toMarketDate(Number(data[0].time));
        const cursorDate = toMarketDate(cursorTime);
        if (!firstDate || !cursorDate) return;
        const firstDay = Date.UTC(firstDate.getUTCFullYear(), firstDate.getUTCMonth(), firstDate.getUTCDate());
        const cursorDay = Date.UTC(cursorDate.getUTCFullYear(), cursorDate.getUTCMonth(), cursorDate.getUTCDate());

        const chartData = visibleData || [];
        if (!chartData.length) return;
        const timeScale = chart.timeScale();
        const barSpacing = Math.max(1, Number(timeScale.options().barSpacing) || 6);
        // Position the session box against actual displayed chart bars, while
        // its vertical bounds continue to come from source 1-minute candles.
        const timeToX = timestamp => {
          let lo = 0, hi = chartData.length - 1;
          if (timestamp <= Number(chartData[0].time)) hi = Math.min(1, chartData.length - 1);
          else if (timestamp >= Number(chartData[hi].time)) lo = Math.max(0, hi - 1);
          else {
            while (hi - lo > 1) {
              const mid = Math.floor((lo + hi) / 2);
              if (Number(chartData[mid].time) < timestamp) lo = mid;
              else hi = mid;
            }
          }
          if (lo === hi) {
            const x = timeScale.timeToCoordinate(Number(chartData[lo].time));
            return x == null || !Number.isFinite(x) ? null : x;
          }
          const t1 = Number(chartData[lo].time), t2 = Number(chartData[hi].time);
          const x1 = timeScale.timeToCoordinate(t1), x2 = timeScale.timeToCoordinate(t2);
          if ([x1, x2].some(value => value == null || !Number.isFinite(value)) || t2 === t1) return null;
          return x1 + (x2 - x1) * ((timestamp - t1) / (t2 - t1));
        };

        let paneWidth = rect.width, paneHeight = rect.height;
        try {
          const axisWidth = chart.priceScale('right').width();
          const mainPaneHeight = chart.panes?.()?.[0]?.getHeight?.();
          const timeAxisHeight = chart.timeScale().height();
          if (axisWidth > 0) paneWidth -= axisWidth;
          if (Number.isFinite(mainPaneHeight) && mainPaneHeight > 0) paneHeight = mainPaneHeight;
          else if (timeAxisHeight > 0) paneHeight -= timeAxisHeight;
        } catch {}

        const candleInterval = 60; // replay cursor advances in source 1-minute candles
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, paneWidth, paneHeight);
        ctx.clip();

        // Subtle day separators follow the broker's UTC+3 calendar midnight.
        // They are replay-aware and only appear for days reached by the cursor.
        const lightTheme = document.documentElement.getAttribute('data-ui-theme') === 'light';
        ctx.save();
        ctx.strokeStyle = lightTheme ? 'rgba(100,116,139,0.48)' : 'rgba(148,163,184,0.34)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 5]);
        for (let day = firstDay; day <= cursorDay; day += 86400000) {
          const midnightTime = day / 1000 - 3 * 3600;
          if (midnightTime > cursorTime) continue;
          const x = timeToX(midnightTime);
          if (x == null || !Number.isFinite(x) || x < 0 || x > paneWidth) continue;
          ctx.beginPath();
          ctx.moveTo(Math.round(x) + 0.5, 0);
          ctx.lineTo(Math.round(x) + 0.5, paneHeight);
          ctx.stroke();
        }
        ctx.restore();

        // Full calendar-date stamp centered at the top of each UTC+3 day range.
        ctx.save();
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = lightTheme ? '#475569' : '#a1a1aa';
        ctx.font = '600 12px Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (let day = firstDay; day <= cursorDay; day += 86400000) {
          const midnight = day / 1000 - 3 * 3600;
          const nextMidnight = midnight + 86400;
          const dayLeft = timeToX(midnight);
          const dayRight = timeToX(nextMidnight);
          if (dayLeft == null || dayRight == null || !Number.isFinite(dayLeft) || !Number.isFinite(dayRight)) continue;
          if (dayRight < 0 || dayLeft > paneWidth) continue;
          const centerX = (dayLeft + dayRight) / 2;
          const date = new Date(day);
          const stamp = date.toLocaleDateString('en-GB', {
            day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'
          });
          ctx.fillText(stamp, centerX, 3);
        }
        ctx.restore();

        for (let day = firstDay; day <= cursorDay; day += 86400000) {
          defs.forEach(session => {
            const startHour = Number(starts[session.key]);
            const endHour = Number(ends[session.key]);
            if (!Number.isFinite(startHour) || !Number.isFinite(endHour) || endHour <= startHour) return;

            const startTime = day / 1000 + startHour * 3600 - 3 * 3600;
            const endTime = day / 1000 + endHour * 3600 - 3 * 3600;

            // Do not render a future session, even as an empty shaded band.
            if (startTime > cursorTime) return;

            // Only candles reached by the replay cursor contribute to this
            // session's range. The current developing candle is included.
            const reachedCandles = data.filter(candle => {
              const time = Number(candle.time);
              return time >= startTime && time < endTime && time <= cursorTime;
            });
            if (!reachedCandles.length) return;

            let sessionHigh = -Infinity;
            let sessionLow = Infinity;
            reachedCandles.forEach(candle => {
              const high = Number(candle.high);
              const low = Number(candle.low);
              if (Number.isFinite(high)) sessionHigh = Math.max(sessionHigh, high);
              if (Number.isFinite(low)) sessionLow = Math.min(sessionLow, low);
            });
            if (!Number.isFinite(sessionHigh) || !Number.isFinite(sessionLow)) return;

            // A live session ends at the right edge of the current candle.
            // Once its configured end is reached, freeze the box at session end.
            const rangeEndTime = Math.min(endTime, cursorTime + candleInterval);
            const x1 = timeToX(startTime);
            const x2 = timeToX(rangeEndTime);
            const topY = priceSeries.priceToCoordinate(sessionHigh);
            const bottomY = priceSeries.priceToCoordinate(sessionLow);
            if ([x1, x2, topY, bottomY].some(value => value == null || !Number.isFinite(value))) return;

            const left = Math.max(0, Math.min(paneWidth, Math.min(x1, x2) - barSpacing / 2));
            const right = Math.max(0, Math.min(paneWidth, Math.max(x1, x2) - barSpacing / 2));
            // Intersect the true price-range rectangle with the pane. Do not
            // clamp both bounds independently: doing so stretches an off-screen
            // high/low to the chart edge and can make a session look full-height.
            const top = Math.max(0, Math.min(topY, bottomY));
            const bottom = Math.min(paneHeight, Math.max(topY, bottomY));
            if (right <= left || bottom <= top) return;

            ctx.save();
            // Keep the session fill visible, then outline the exact range with
            // a dotted border so adjacent session zones remain easy to distinguish.
            ctx.globalAlpha = 0.20;
            ctx.fillStyle = session.color;
            ctx.fillRect(left, top, right - left, Math.max(1, bottom - top));
            // Draw only the top and bottom edges. Round line caps plus a
            // short dash pattern create distinct dots (not long dashed segments).
            ctx.globalAlpha = 0.88;
            ctx.strokeStyle = session.color;
            ctx.lineWidth = 1.5;
            ctx.lineCap = 'round';
            ctx.setLineDash([1, 3]);
            const outlineLeft = Math.round(left);
            const outlineRight = Math.round(right);
            const outlineTop = Math.round(top) + 0.5;
            const outlineBottom = Math.round(bottom) - 0.5;
            ctx.beginPath();
            ctx.moveTo(outlineLeft, outlineTop);
            ctx.lineTo(outlineRight, outlineTop);
            ctx.moveTo(outlineLeft, outlineBottom);
            ctx.lineTo(outlineRight, outlineBottom);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.lineCap = 'butt';
            if (state.sessionLabelsVisible) {
              // Labels must remain readable independently of the very subtle
              // session-range fill. Use opaque, theme-aware high-contrast text.
              const lightTheme = document.documentElement.getAttribute('data-ui-theme') === 'light';
              const labelColors = lightTheme
                ? { asian: '#475569', london: '#0369a1', newyork: '#c2410c' }
                : { asian: '#e2e8f0', london: '#7dd3fc', newyork: '#fdba74' };
              ctx.globalAlpha = 0.74;
              ctx.fillStyle = labelColors[session.key] || (lightTheme ? '#334155' : '#f1f5f9');
              ctx.font = '400 12px Arial, sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'top';
              ctx.shadowColor = lightTheme ? 'rgba(255,255,255,0.9)' : 'rgba(15,23,42,0.9)';
              ctx.shadowBlur = 2;
              const labelY = Math.max(4, top - 18);
              ctx.fillText(session.label, (left + right) / 2, labelY);
              ctx.shadowBlur = 0;
            }
            ctx.restore();
          });
        }
        ctx.restore();
      });
    };

    draw();
    const timeScale = chart.timeScale();
    const priceScale = chart.priceScale('right');
    timeScale.subscribeVisibleLogicalRangeChange(draw);
    priceScale.subscribeVisiblePriceRangeChange?.(draw);
    chart.subscribeSizeChange?.(draw);
    window.addEventListener('pointermove', draw, { passive: true });
    window.addEventListener('wheel', draw, { passive: true });
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      timeScale.unsubscribeVisibleLogicalRangeChange(draw);
      priceScale.unsubscribeVisiblePriceRangeChange?.(draw);
      chart.unsubscribeSizeChange?.(draw);
      window.removeEventListener('pointermove', draw);
      window.removeEventListener('wheel', draw);
      observer.disconnect();
    };
  }, [active.sessions, chartRef, chartReady, priceSeriesRef, sessionCandles, visibleData, timeframe, sessionColors, sessionTimes, sessionEndTimes, sessionLabelsVisible]);

  // Include the developing HTF candle's full range in the chart autoscale.
  // The transparent one-point series contributes only the requested price range.
  useEffect(() => {
    const chart = chartReady ? chartRef.current : null;
    if (!chart || !active.htfCandleViewer || !htfViewerCandle || !visibleData?.length) return undefined;
    const low = Number(htfViewerCandle.low);
    const high = Number(htfViewerCandle.high);
    if (!Number.isFinite(low) || !Number.isFinite(high)) return undefined;
    let scaleSeries;
    try {
      scaleSeries = chart.addSeries(LineSeries, {
        color: 'rgba(0,0,0,0)', lineWidth: 1,
        priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        autoscaleInfoProvider: () => ({ priceRange: { minValue: low, maxValue: high } }),
      }, 0);
      scaleSeries.setData([{ time: visibleData[visibleData.length - 1].time, value: htfViewerCandle.close }]);
    } catch (error) {
      if (scaleSeries) { try { chart.removeSeries(scaleSeries); } catch {} }
      return undefined;
    }
    return () => { try { chart.removeSeries(scaleSeries); } catch {} };
  }, [active.htfCandleViewer, htfViewerCandle, visibleData, chartRef, chartReady]);

  // Draw the live-forming higher-timeframe candle in the chart's right-side space.
  useEffect(() => {
    const canvas = htfCandleCanvasRef.current;
    const chart = chartReady ? chartRef.current : null;
    const priceSeries = priceSeriesRef?.current;
    if (!canvas || !chart || !priceSeries) return undefined;
    let frame = 0;
    const draw = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, rect.width, rect.height);
        if (!active.htfCandleViewer || !htfViewerCandle || !visibleData?.length) return;

        let paneWidth = rect.width, paneHeight = rect.height;
        try {
          const axisWidth = chart.priceScale('right').width();
          const timeAxisHeight = chart.timeScale().height();
          if (axisWidth > 0) paneWidth -= axisWidth;
          if (timeAxisHeight > 0) paneHeight -= timeAxisHeight;
        } catch {}
        const timeScale = chart.timeScale();
        const last = visibleData[visibleData.length - 1];
        const lastX = timeScale.timeToCoordinate(last.time);
        if (lastX == null || !Number.isFinite(lastX)) return;
        const spacing = Math.max(3, Number(timeScale.options().barSpacing) || 6);
        // Keep a constant gap from the latest lower-timeframe candle. The chart
        // already reserves rightOffset space, so panning moves both together
        // without pinning the HTF drawing over historical candles.
        const candleX = lastX + spacing * 10;
        if (candleX < 12 || candleX > paneWidth - 18) return;
        const yHigh = priceSeries.priceToCoordinate(htfViewerCandle.high);
        const yLow = priceSeries.priceToCoordinate(htfViewerCandle.low);
        const yOpen = priceSeries.priceToCoordinate(htfViewerCandle.open);
        const yClose = priceSeries.priceToCoordinate(htfViewerCandle.close);
        if ([yHigh, yLow, yOpen, yClose].some(value => value == null || !Number.isFinite(value))) return;

        const bullish = Number(htfViewerCandle.close) >= Number(htfViewerCandle.open);
        const color = bullish ? '#26a69a' : '#ef4444';
        const bodyTop = Math.min(yOpen, yClose);
        const bodyHeight = Math.max(1.5, Math.abs(yClose - yOpen));
        const bodyWidth = 18;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, paneWidth, paneHeight);
        ctx.clip();

        // Dashed OHLC guides run from the latest lower-timeframe candle to
        // the corresponding level on the developing HTF candle.
        const guideEndX = candleX - bodyWidth / 2 - 2;
        const precision = getPricePrecision(useStore.getState().symbol, useStore.getState().contractSpecs);
        const fmt = value => Number(value).toFixed(precision);
        // Resolve each 1-minute source event to the actual displayed candle
        // that contains it. This keeps the guide attached to the visible wick
        // when the chart is switched to 5m/15m/1h rather than using an
        // off-grid 1-minute timestamp on the higher-timeframe chart.
        const chartInterval = Math.max(1, Number(timeframe) || 1) * 60;
        const originX = index => {
          const sourceTime = rawData?.[htfLevelOrigins?.[index]]?.time;
          if (sourceTime == null) return null;
          const sourceBucket = Math.floor(Number(sourceTime) / chartInterval) * chartInterval;
          const sourceBar = visibleData.find(bar => Number(bar.time) === sourceBucket)
            || visibleData.find(bar => Number(bar.time) <= Number(sourceTime)
              && Number(sourceTime) < Number(bar.time) + chartInterval);
          if (!sourceBar) return null;
          const x = timeScale.timeToCoordinate(sourceBar.time);
          return x == null || !Number.isFinite(x) ? null : x + spacing / 2;
        };
        const levels = [
          { value: Number(htfViewerCandle.high), y: yHigh, x: originX('highIndex'), color: '#94a3b8', label: 'H' },
          { value: Number(htfViewerCandle.open), y: yOpen, x: originX('openIndex'), color: '#f59e0b', label: 'O' },
          { value: Number(htfViewerCandle.close), y: yClose, x: originX('closeIndex'), color, label: 'C' },
          { value: Number(htfViewerCandle.low), y: yLow, x: originX('lowIndex'), color: '#94a3b8', label: 'L' },
        ];
        // Render literal 1x1 CSS-pixel dots instead of Canvas dash patterns.
        // Dashed strokes can be antialiased into long-looking segments at
        // fractional Y coordinates or non-1 device-pixel ratios. Integer
        // pixel dots keep the HTF guides visibly dotted at every zoom level.
        levels.forEach(level => {
          // Start exactly at the source candle's right wick/body edge and
          // finish at the HTF candle's left body edge. Do not draw a detached
          // stub if the originating candle is outside the visible viewport.
          if (level.x == null || level.x >= guideEndX) return;
          ctx.fillStyle = level.color;
          ctx.globalAlpha = 0.82;
          const dotY = Math.round(level.y);
          for (let dotX = Math.ceil(level.x); dotX <= guideEndX; dotX += 4) {
            ctx.fillRect(dotX, dotY, 1, 1);
          }
        });
        ctx.globalAlpha = 1;

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(candleX, yHigh);
        ctx.lineTo(candleX, yLow);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.fillRect(candleX - bodyWidth / 2, bodyTop, bodyWidth, bodyHeight);

        const labelX = candleX + 16;
        ctx.font = '10px Arial';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        levels.forEach(level => {
          ctx.fillStyle = level.color;
          ctx.fillText(fmt(level.value), labelX + 7, level.y);
        });

        // Dashboard details are rendered in the unified HTML Live Information card.
        ctx.restore();
      });
    };
    draw();
    const timeScale = chart.timeScale();
    const priceScale = chart.priceScale('right');
    timeScale.subscribeVisibleLogicalRangeChange(draw);
    priceScale.subscribeVisiblePriceRangeChange?.(draw);
    chart.subscribeSizeChange?.(draw);
    // lightweight-charts v5 does not expose a stable axis-drag callback across
    // all interactions; pointer/wheel redraws keep the overlay in sync while
    // traders scale the price axis or zoom the chart.
    window.addEventListener('pointermove', draw, { passive: true });
    window.addEventListener('wheel', draw, { passive: true });
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      timeScale.unsubscribeVisibleLogicalRangeChange(draw);
      priceScale.unsubscribeVisiblePriceRangeChange?.(draw);
      chart.unsubscribeSizeChange?.(draw);
      window.removeEventListener('pointermove', draw);
      window.removeEventListener('wheel', draw);
      observer.disconnect();
    };
  }, [active.htfCandleViewer, htfViewerCandle, htfViewerTimeframe, htfLevelOrigins, rawData, currentIndex, visibleData, timeframe, chartRef, chartReady, priceSeriesRef]);

  // Draw chart-timeframe and configured higher-timeframe FVGs on a dedicated
  // canvas so both remain anchored to market timestamps after timeframe changes.
  useEffect(() => {
    const canvas = fvgCanvasRef.current;
    const chart = chartReady ? chartRef.current : null;
    const priceSeries = priceSeriesRef?.current;
    if (!canvas || !chart || !priceSeries) return undefined;
    let frame = 0;
    const draw = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, rect.width, rect.height);
        if (!active.fvg) return;

        let paneWidth = rect.width, paneHeight = rect.height;
        try {
          const axisWidth = chart.priceScale('right').width();
          const timeAxisHeight = chart.timeScale().height();
          if (axisWidth > 0) paneWidth -= axisWidth;
          if (timeAxisHeight > 0) paneHeight -= timeAxisHeight;
        } catch {}
        const data = visibleData || [];
        if (data.length < 2) return;
        const timeScale = chart.timeScale();
        const timeToX = (time) => {
          let lo = 0, hi = data.length - 1;
          if (time <= Number(data[0].time)) hi = 1;
          else if (time >= Number(data[hi].time)) lo = hi - 1;
          else {
            while (hi - lo > 1) {
              const mid = Math.floor((lo + hi) / 2);
              if (Number(data[mid].time) < time) lo = mid;
              else hi = mid;
            }
          }
          const t1 = Number(data[lo].time), t2 = Number(data[hi].time);
          const x1 = timeScale.timeToCoordinate(t1), x2 = timeScale.timeToCoordinate(t2);
          if ([x1, x2].some(value => value == null || !Number.isFinite(value)) || t2 === t1) return null;
          return x1 + (x2 - x1) * ((Number(time) - t1) / (t2 - t1));
        };
        const zones = [
          ...(config.fvg?.showHigher && Number(config.fvg?.higherTimeframe) !== Number(timeframe) ? higherFvgZones.map(zone => ({ ...zone, source: 'higher' })) : []),
          ...(config.fvg?.showCurrent ? currentFvgZones.map(zone => ({ ...zone, source: 'current' })) : []),
        ];
        let visibleFrom = -Infinity, visibleTo = Infinity;
        try {
          const range = timeScale.getVisibleRange();
          if (typeof range?.from === 'number') visibleFrom = range.from;
          if (typeof range?.to === 'number') visibleTo = range.to;
        } catch {}
        const visibleZones = zones.filter(zone =>
          zone.startTime <= visibleTo && (zone.mitigatedAt == null || zone.mitigatedAt >= visibleFrom)
        );
        if (!visibleZones.length) return;

        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, paneWidth, paneHeight);
        ctx.clip();
        visibleZones.forEach(zone => {
          const startX = timeToX(zone.anchorTime ?? zone.startTime);
          const endX = zone.mitigatedAt == null ? paneWidth : timeToX(zone.mitigatedAt);
          const topY = priceSeries.priceToCoordinate(zone.top);
          const bottomY = priceSeries.priceToCoordinate(zone.bottom);
          if ([startX, endX, topY, bottomY].some(value => value == null || !Number.isFinite(value))) return;
          const left = Math.max(0, Math.min(startX, endX));
          const right = Math.min(paneWidth, Math.max(startX, endX));
          const top = Math.min(topY, bottomY);
          const bottom = Math.max(topY, bottomY);
          if (right - left < 2 || bottom < 0 || top > paneHeight) return;
          // Active zones retain source colors: higher TF green, chart TF red.
          // Once mitigated, the zone becomes a neutral grey iFVG.
          const isIFVG = zone.isIFVG === true;
          const color = isIFVG ? '148,163,184' : (zone.source === 'higher' ? '34,197,94' : '239,68,68');
          const alpha = isIFVG ? 0.16 : (zone.source === 'higher' ? 0.20 : 0.18);
          ctx.fillStyle = 'rgba(' + color + ',' + alpha + ')';
          ctx.fillRect(left, top, right - left, Math.max(2, bottom - top));
          // Borderless FVG fill; keep the timeframe label as plain text.
          const label = formatFvgTimeframe(zone.timeframe) + (isIFVG ? ' iFVG' : ' FVG');
          ctx.font = '600 9px Arial';
          const labelX = Math.max(left + 4, Math.min(right - ctx.measureText(label).width - 4, left + 5));
          const labelY = Math.max(10, Math.min(paneHeight - 5, top + 11));
          ctx.fillStyle = isIFVG ? '#cbd5e1' : (zone.source === 'higher' ? '#4ade80' : '#f87171');
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, labelX, labelY);
        });
        ctx.restore();
      });
    };
    draw();
    const timeScale = chart.timeScale();
    const priceScale = chart.priceScale('right');
    timeScale.subscribeVisibleLogicalRangeChange(draw);
    priceScale.subscribeVisiblePriceRangeChange?.(draw);
    chart.subscribeSizeChange?.(draw);
    window.addEventListener('pointermove', draw, { passive: true });
    window.addEventListener('wheel', draw, { passive: true });
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      timeScale.unsubscribeVisibleLogicalRangeChange(draw);
      priceScale.unsubscribeVisiblePriceRangeChange?.(draw);
      chart.unsubscribeSizeChange?.(draw);
      window.removeEventListener('pointermove', draw);
      window.removeEventListener('wheel', draw);
      observer.disconnect();
    };
  }, [active.fvg, config.fvg, currentFvgZones, higherFvgZones, visibleData, timeframe, chartRef, chartReady, priceSeriesRef]);

  const panelButtonRef = useRef(null);
  const panelRef = useRef(null);
  const [panelPosition, setPanelPosition] = useState({ left: 8, top: 64, maxHeight: 500 });
  const calculatePanelPosition = () => {
    const rect = panelButtonRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const width = Math.min(320, window.innerWidth - 16);
    const padding = 8;
    const preferredTop = rect.bottom + 6;
    const below = Math.max(0, window.innerHeight - preferredTop - padding);
    const above = Math.max(0, rect.top - 14);
    const placeAbove = below < Math.min(360, above) && above > below;
    const available = placeAbove ? above : below;
    const maxHeight = Math.max(120, Math.min(560, available));
    const top = placeAbove ? Math.max(padding, rect.top - maxHeight - 6) : Math.min(preferredTop, window.innerHeight - maxHeight - padding);
    return { left: Math.max(padding, Math.min(rect.left, window.innerWidth - width - padding)), top, maxHeight };
  };
  const togglePanel = () => {
    if (!open) {
      // Set the anchor position in the same event as opening. The first
      // visible frame is therefore already below the toolbar button.
      const nextPosition = calculatePanelPosition();
      if (nextPosition) setPanelPosition(nextPosition);
    }
    setOpen(value => !value);
  };
  useEffect(() => {
    if (!open) return undefined;
    const close = event => {
      if (event.type === 'keydown' && event.key === 'Escape') setOpen(false);
      if (event.type === 'pointerdown' && !panelButtonRef.current?.contains(event.target) && !panelRef.current?.contains(event.target) && !event.target.closest?.('[data-indicator-select-menu]')) setOpen(false);
    };
    const reposition = () => {
      const nextPosition = calculatePanelPosition();
      if (nextPosition) setPanelPosition(nextPosition);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [open]);
  const toggle = (key) => setActive(current => ({ ...current, [key]: !current[key] }));
  const updateConfig = (key, field, value) => setConfig(current => ({
    ...current,
    [key]: { ...current[key], [field]: value },
  }));
  const addInstance = (key) => setConfig(current => {
    const instances = current[key].instances || [];
    const id = key + '_' + Date.now().toString(36);
    return { ...current, [key]: { ...current[key], instances: [...instances, key === 'ma'
      ? { id, period: 50, method: 'EMA', color: '#22c55e' }
      : { id, period: 20, multiplier: 2.5, color: '#c084fc' }] } };
  });
  const updateInstance = (key, id, field, value) => setConfig(current => ({
    ...current, [key]: { ...current[key], instances: current[key].instances.map(instance =>
      instance.id === id ? { ...instance, [field]: value } : instance) },
  }));
  const removeInstance = (key, id) => setConfig(current => ({
    ...current, [key]: { ...current[key], instances: current[key].instances.filter(instance => instance.id !== id) },
  }));

  return (
    <>
    <div className="absolute inset-0 z-10 pointer-events-none">
      <canvas ref={fvgCanvasRef} className="absolute inset-0 h-full w-full pointer-events-none" aria-hidden="true"/>
      <canvas ref={ichimokuCanvasRef} className="absolute inset-0 h-full w-full pointer-events-none" aria-hidden="true"/>
      <canvas ref={htfCandleCanvasRef} className="absolute inset-0 h-full w-full pointer-events-none" aria-hidden="true"/>
      <canvas ref={sessionCanvasRef} className="absolute inset-0 h-full w-full pointer-events-none" aria-hidden="true"/>
      {active.sessionBias && (() => {
        const location = config.sessionBias?.location || 'TOP LEFT';
        // The chart's left drawing toolbar overlays the plot edge. Keep the
        // bias table clear of that rail so its full label remains visible.
        const placement = location === 'TOP RIGHT' ? { top: 12, right: 12 } : location === 'BOTTOM RIGHT' ? { bottom: 28, right: 12 } : location === 'BOTTOM LEFT' ? { bottom: 28, left: 64 } : { top: 12, left: 64 };
        const background = isLightTheme ? '#ffffff' : isPureBlack ? '#090909' : '#171a23';
        const labelBackground = isLightTheme ? '#f1f5f9' : isPureBlack ? '#111111' : '#202532';
        const foreground = isLightTheme ? '#334155' : '#e5e7eb';
        const border = isLightTheme ? '#cbd5e1' : '#343b49';
        return <div className="absolute z-20 pointer-events-none" style={placement}>
          <table style={{ borderCollapse: 'collapse', background, color: foreground, border: `1px solid ${border}`, fontFamily: 'Arial, sans-serif', fontSize: 12 }}>
            <tbody><tr>
              <td style={{ padding: '7px 9px', color: foreground, background: labelBackground, border: `1px solid ${border}`, fontWeight: 400, whiteSpace: 'nowrap' }}>SESSION BIAS</td>
              <td style={{ padding: '7px 9px', color: '#ffffff', background: sessionBias.color, border: `1px solid ${border}`, fontWeight: 600, whiteSpace: 'nowrap' }}>{sessionBias.text}</td>
            </tr></tbody>
          </table>
        </div>;
      })()}
    </div>
    {typeof document !== 'undefined' && document.getElementById(portalTargetId) && createPortal(
      <div className="flex items-center pointer-events-auto" onPointerDown={event => event.stopPropagation()}>
      <button ref={panelButtonRef} onClick={togglePanel} aria-expanded={open} aria-haspopup="dialog" className="header-timeframe-trigger flex items-center gap-1 px-1 text-[10px] font-semibold text-gray-400 shadow-none">
        Indicators <ChevronDown size={11} className={open ? 'rotate-180' : ''}/>
        {selected.length > 0 && <span className="indicator-count-badge rounded bg-blue-600 px-1 text-white">{selected.length}</span>}
      </button>
      {open && createPortal(
        <div ref={panelRef} role="dialog" aria-label="Chart indicators" className={`indicators-panel ${isPureBlack ? 'pure-black-indicators' : ''} ${isLightTheme ? 'light-theme-indicators' : ''} fixed w-80 max-w-[calc(100vw-16px)] overflow-y-auto overscroll-contain rounded-lg border p-2 shadow-2xl`}
          style={{ zIndex: 100000, left: panelPosition.left, top: panelPosition.top, maxHeight: panelPosition.maxHeight, background: isLightTheme ? '#ffffff' : isPureBlack ? '#050505' : '#131722', borderColor: isLightTheme ? '#cbd5e1' : '#2a2e39', color: isLightTheme ? '#1f2937' : '#e5e7eb' }}>
          <style>{'.light-theme-indicators .indicators-panel-header{background:#fff;border-color:#e2e8f0!important}.light-theme-indicators .text-gray-400{color:#64748b!important}.light-theme-indicators .text-gray-300{color:#475569!important}.light-theme-indicators .text-gray-500{color:#64748b!important}.light-theme-indicators [class~="bg-[#1e222d]"],.light-theme-indicators [class~="bg-[#0b0e11]"]{background:#f8fafc!important}.light-theme-indicators [class~="border-[#343b49]"],.light-theme-indicators [class~="border-[#2a2e39]"]{border-color:#cbd5e1!important}.light-theme-indicators .text-white{color:#1f2937!important}.light-theme-indicators .indicator-option{background:#f8fafc!important;border-color:#cbd5e1!important;color:#475569!important}.light-theme-indicators .indicator-option-selected{background:#dbeafe!important;border-color:#60a5fa!important;color:#1d4ed8!important}.light-theme-indicators input:not([type=checkbox]){background:#fff!important;color:#1f2937!important;border-color:#cbd5e1!important}'}</style>
          <div className="indicators-panel-header sticky top-0 z-20 -mx-2 mb-1 flex items-center justify-between border-b px-2 py-1">
            <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">Chart indicators</span>
            <button onClick={() => setOpen(false)} className="rounded p-1 text-gray-500 hover:text-white"><X size={12}/></button>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {INDICATORS.map(item => (
              <button key={item.key} onClick={() => toggle(item.key)} className={`indicator-option ${active[item.key] ? 'indicator-option-selected border-blue-500 bg-blue-600/20 text-blue-400' : 'border-[#2a2e39] bg-[#1e222d] text-gray-400 hover:text-white'} rounded border px-2 py-1.5 text-left text-[10px]`}>
                {active[item.key] ? '✓ ' : '+ '}{item.label}
              </button>
            ))}
          </div>
          {selected.some(item => ['ma', 'bb', 'rsi', 'atr', 'adx', 'vwap', 'fractals', 'fvg', 'htfCandleViewer', 'pdhPdl', 'sessions', 'sessionBias', 'ichimoku'].includes(item.key)) && (
            <div className="mt-2 border-t border-[#2a2e39] pt-2">
              <div className="mb-1 flex items-center gap-1 text-[10px] font-bold text-gray-400"><Settings2 size={11}/> Indicator instances</div>
              {selected.some(item => item.key === 'vwap') && <div className="mb-2 rounded bg-[#1e222d] p-2">
                <div className="mb-2 text-[10px] font-semibold text-white">VWAP</div>
                <ColorPickerField label="VWAP main line" value={config.vwap?.color || '#f59e0b'} onChange={color => updateConfig('vwap', 'color', color)} className="mb-2"/>
                <label className="mb-2 flex items-center gap-2 text-[10px] text-gray-300">
                  <input type="checkbox" checked={!!config.vwap?.showDeviationBands} onChange={event => updateConfig('vwap', 'showDeviationBands', event.target.checked)} className="accent-blue-500"/>
                  Show deviation bands
                </label>
                {[
                  ['upper1Color', 'Upper +1σ', '#f59e0b'],
                  ['lower1Color', 'Lower -1σ', '#f59e0b'],
                  ['upper2Color', 'Upper +2σ', '#c084fc'],
                  ['lower2Color', 'Lower -2σ', '#c084fc'],
                ].map(([field, label, fallback]) => <ColorPickerField key={field} label={label} value={config.vwap?.[field] || fallback} disabled={!config.vwap?.showDeviationBands} onChange={color => updateConfig('vwap', field, color)} className="mb-1"/> )}
              </div>}
              {selected.some(item => item.key === 'fractals') && <div className="mb-2 rounded bg-[#1e222d] p-2">
                <div className="mb-2 text-[10px] font-semibold text-white">Fractal swing points</div>
                <label className="mb-2 flex items-center justify-between gap-2 text-[10px] text-gray-300">
                  Bars left
                  <input type="number" min="1" max="10" value={config.fractals?.leftBars || 2} onChange={event => updateConfig('fractals', 'leftBars', Math.max(1, Math.min(10, Number(event.target.value) || 2)))} className="w-14 rounded bg-[#0b0e11] px-1.5 py-1 text-right text-white"/>
                </label>
                <label className="mb-2 flex items-center justify-between gap-2 text-[10px] text-gray-300">
                  Bars right
                  <input type="number" min="1" max="10" value={config.fractals?.rightBars || 2} onChange={event => updateConfig('fractals', 'rightBars', Math.max(1, Math.min(10, Number(event.target.value) || 2)))} className="w-14 rounded bg-[#0b0e11] px-1.5 py-1 text-right text-white"/>
                </label>
                <ColorPickerField label="Swing high color" value={config.fractals?.highColor || '#ef5350'} onChange={color => updateConfig('fractals', 'highColor', color)} className="mb-1"/>
                <ColorPickerField label="Swing low color" value={config.fractals?.lowColor || '#26a69a'} onChange={color => updateConfig('fractals', 'lowColor', color)}/>
                <p className="mt-1 text-[9px] leading-4 text-gray-500">A swing is marked only after the selected number of candles to its right have closed.</p>
              </div>}
              {selected.some(item => item.key === 'sessionBias') && <div className="mb-2 rounded border border-[#343b49] bg-[#1e222d] p-2">
                 <div className={`mb-2 text-[10px] font-semibold ${isLightTheme ? 'text-gray-800' : 'text-white'}`}>Session Bias — TradeSharpe</div>
                 <label className="flex items-center justify-between gap-2 text-[10px] text-gray-300">
                   Table location
                   <IndicatorSelect value={config.sessionBias?.location || 'TOP LEFT'} onChange={value => updateConfig('sessionBias', 'location', value)} menuLabel="Table location" options={[{ value: 'TOP LEFT', label: 'Top left' }, { value: 'TOP RIGHT', label: 'Top right' }, { value: 'BOTTOM LEFT', label: 'Bottom left' }, { value: 'BOTTOM RIGHT', label: 'Bottom right' }]}/>
                 </label>
                 <p className="mt-1 text-[9px] leading-4 text-gray-500">Uses only the previous completed daily and 4-hour candles. The table updates as replay advances.</p>
               </div>}
               {selected.some(item => item.key === 'sessions') && <div className="mb-2 rounded bg-[#1e222d] p-2">
                <div className="mb-2 text-[10px] font-semibold text-white">Session Ranges</div>
                <label className="mb-2 flex items-center gap-2 text-[10px] text-gray-300">
                  <input type="checkbox" checked={sessionLabelsVisible} onChange={event => setSessionLabelsVisible(event.target.checked)} className="accent-blue-500"/>
                  Show session labels
                </label>
                {[
                  ['asia', 'Asia'],
                  ['london', 'London'],
                  ['newyork', 'New York'],
                ].map(([key, label]) => <ColorPickerField key={key} label={label + ' range color'} value={sessionColors?.[key] || '#64748b'} onChange={color => setSessionColor(key, color)} className="mb-1"/> )}
                <p className="mt-1 text-[9px] leading-4 text-gray-500">Labels are hidden by default. Session colors are saved automatically.</p>
              </div>}
              {selected.some(item => item.key === 'pdhPdl') && <div className="mb-2 rounded bg-[#1e222d] p-2">
                <div className="mb-2 text-[10px] font-semibold text-white">Previous Candle Levels</div>
                <label className="mb-2 flex items-center justify-between gap-2 text-[10px] text-gray-300">
                  Candle timeframe
                  <IndicatorSelect value={pdhTimeframe} onChange={value => updateConfig('pdhPdl', 'timeframe', Number(value))} options={[{ value: 5, label: '5m' }, { value: 15, label: '15m' }, { value: 60, label: '1h' }, { value: 240, label: '4h' }, { value: 1440, label: 'Daily' }]}/>
                </label>
                {[
                  ['showHigh', 'P.D High', '#3b82f6'],
                  ['showLow', 'P.D Low', '#3b82f6'],
                  ['showOpen', 'P.D Open', '#d946ef'],
                  ['showClose', 'P.D Close', '#f59e0b'],
                ].map(([field, label, color]) => <label key={field} className="mb-1 flex items-center gap-2 text-[10px] text-gray-300">
                  <input type="checkbox" checked={config.pdhPdl?.[field] ?? DEFAULT_CONFIG.pdhPdl[field]} onChange={event => updateConfig('pdhPdl', field, event.target.checked)} className="accent-blue-500"/>
                  <span style={{ color }}>{label}</span>
                </label>)}
                <p className="mt-1 text-[9px] leading-4 text-gray-500">Levels are calculated from the previous completed candle on the selected timeframe.</p>
              </div>}
              {selected.some(item => item.key === 'htfCandleViewer') && <div className="mb-2 rounded bg-[#1e222d] p-2">
                <div className="mb-2 text-[10px] font-semibold text-white">HTF Candle Viewer</div>
                <label className="flex items-center justify-between gap-2 text-[10px] text-gray-300">
                  Higher timeframe candle
                  <IndicatorSelect value={config.htfCandleViewer.timeframe} onChange={value => updateConfig('htfCandleViewer', 'timeframe', Number(value))} options={[{ value: 5, label: '5m' }, { value: 15, label: '15m' }, { value: 60, label: '1h' }, { value: 240, label: '4h' }, { value: 1440, label: 'Daily' }]}/>
                </label>
                <p className="mt-2 text-[9px] leading-4 text-gray-500">The candle is built only from candles reached by the replay cursor. Its OHLC, body, and wicks update live with each replay step.</p>
              </div>}
              {selected.some(item => item.key === 'ichimoku') && <div className="mb-2 rounded bg-[#1e222d] p-2">
                <div className="mb-2 text-[10px] font-semibold text-white">Ichimoku Cloud</div>
                {[
                  ['tenkan', 'Conversion line (Tenkan-sen)', 9, 2, 200],
                  ['kijun', 'Base line (Kijun-sen)', 26, 2, 300],
                  ['senkouB', 'Leading span B period', 52, 2, 500],
                  ['displacement', 'Cloud / Chikou displacement', 26, 1, 200],
                ].map(([field, label, fallback, min, max]) => <label key={field} className="mb-1 flex items-center justify-between gap-2 text-[10px] text-gray-300">
                  <span>{label}</span>
                  <input aria-label={label} type="number" min={min} max={max} value={config.ichimoku?.[field] ?? fallback}
                    onChange={event => updateConfig('ichimoku', field, Math.max(min, Math.min(max, Number(event.target.value) || fallback)))}
                    className="w-16 rounded border border-transparent bg-[#0b0e11] px-1.5 py-1 text-right text-white outline-none ring-0 focus:border-transparent focus:outline-none focus:ring-0 focus-visible:border-transparent focus-visible:outline-none focus-visible:ring-0"/>
                </label>)}
                {[
                  ['showTenkan', 'Show Tenkan-sen'],
                  ['showKijun', 'Show Kijun-sen'],
                  ['showCloud', 'Show Senkou cloud fill'],
                  ['showCloudOutlines', 'Show cloud outlines'],
                  ['showChikou', 'Show Chikou span'],
                ].map(([field, label]) => <label key={field} className="mb-1 flex items-center gap-2 text-[10px] text-gray-300">
                  <input type="checkbox" checked={field === 'showCloudOutlines' ? !!config.ichimoku?.[field] : (config.ichimoku?.[field] ?? true)} onChange={event => updateConfig('ichimoku', field, event.target.checked)} className="accent-blue-500"/>
                  {label}
                </label>)}
                <p className="mt-1 text-[9px] leading-4 text-gray-500">Uses completed candles only. Senkou spans project forward and Chikou is plotted backward by the selected displacement.</p>
              </div>}
              {selected.some(item => item.key === 'fvg') && <div className="mb-2 rounded bg-[#1e222d] p-2">
                <div className="mb-2 text-[10px] font-semibold text-white">Fair Value Gaps</div>
                <label className="mb-1 flex items-center gap-2 text-[10px] text-gray-300">
                  <input type="checkbox" checked={config.fvg.showCurrent} onChange={event => updateConfig('fvg', 'showCurrent', event.target.checked)} className="accent-blue-500"/>
                  Current chart timeframe ({formatFvgTimeframe(timeframe)})
                </label>
                <label className="mb-1 flex items-center gap-2 text-[10px] text-gray-300">
                  <input type="checkbox" checked={config.fvg.showHigher} onChange={event => updateConfig('fvg', 'showHigher', event.target.checked)} className="accent-blue-500"/>
                  Higher timeframe FVG
                </label>
                <label className="flex items-center justify-between gap-2 text-[10px] text-gray-300">
                  Higher timeframe
                  <IndicatorSelect value={config.fvg.higherTimeframe} onChange={value => updateConfig('fvg', 'higherTimeframe', Number(value))} options={[{ value: 5, label: '5m' }, { value: 15, label: '15m' }, { value: 30, label: '30m' }, { value: 60, label: '1h' }, { value: 240, label: '4h' }, { value: 1440, label: '1D' }, { value: 10080, label: '1W' }]}/>
                </label>
                <p className="mt-2 text-[9px] leading-4 text-gray-500">Only the latest unmitigated FVG is shown per timeframe. A newly formed gap replaces the previous one. Higher-timeframe zones remain anchored to their original market times when you switch chart timeframes.</p>
              </div>}
              {selected.some(item => item.key === 'ma') && <div className="mb-2 rounded bg-[#1e222d] p-2">
                <div className="mb-1 flex items-center justify-between text-[10px] font-semibold text-white">Moving averages <button onClick={() => addInstance('ma')} className="text-blue-400">+ Add</button></div>
                {(config.ma.instances || []).map(instance => <div key={instance.id} className="mb-2 flex flex-wrap items-center gap-1">
                  <input aria-label="MA period" type="number" min="2" max="500" value={instance.period} onChange={e => updateInstance('ma', instance.id, 'period', Math.max(2, Math.min(500, Number(e.target.value) || 2)))} className="w-14 rounded bg-[#0b0e11] px-1.5 py-1 text-[10px] text-white"/>
                  <select value={instance.method} onChange={e => updateInstance('ma', instance.id, 'method', e.target.value)} className="flex-1 rounded bg-[#0b0e11] px-1.5 py-1 text-[10px] text-white"><option>EMA</option><option>SMA</option></select>
                  <button onClick={() => removeInstance('ma', instance.id)} className="px-1 text-red-400">×</button>
                  <ColorPickerField label="MA line color" value={instance.color} onChange={color => updateInstance('ma', instance.id, 'color', color)} className="basis-full"/>
                </div>)}
              </div>}
              {selected.some(item => item.key === 'bb') && <div className="rounded bg-[#1e222d] p-2">
                <div className="mb-1 flex items-center justify-between text-[10px] font-semibold text-white">Bollinger bands <button onClick={() => addInstance('bb')} className="text-blue-400">+ Add</button></div>
                {(config.bb.instances || []).map(instance => <div key={instance.id} className="mb-2 flex flex-wrap items-center gap-1">
                  <input aria-label="BB period" type="number" min="2" max="500" value={instance.period} onChange={e => updateInstance('bb', instance.id, 'period', Math.max(2, Math.min(500, Number(e.target.value) || 2)))} className="w-14 rounded bg-[#0b0e11] px-1.5 py-1 text-[10px] text-white"/>
                  <input aria-label="BB deviation" type="number" min="0.1" max="10" step="0.1" value={instance.multiplier} onChange={e => updateInstance('bb', instance.id, 'multiplier', Math.max(0.1, Math.min(10, Number(e.target.value) || 2)))} className="w-14 rounded bg-[#0b0e11] px-1.5 py-1 text-[10px] text-white"/>
                  <button onClick={() => removeInstance('bb', instance.id)} className="px-1 text-red-400">×</button>
                  <ColorPickerField label="Bollinger band color" value={instance.color} onChange={color => updateInstance('bb', instance.id, 'color', color)} className="basis-full"/>
                </div>)}
              </div>}
              {selected.filter(item => ['rsi', 'atr', 'adx'].includes(item.key)).map(item => (
                <label key={item.key} className="mt-2 flex items-center justify-between rounded bg-[#1e222d] px-2 py-1.5 text-[10px] text-gray-300">
                  {item.label} period
                  <input type="number" min="2" max="500" value={config[item.key]?.period || DEFAULT_CONFIG[item.key].period}
                    onChange={event => updateConfig(item.key, 'period', Math.max(2, Math.min(500, Number(event.target.value) || 2)))}
                    className="w-16 rounded border border-[#343b49] bg-[#0b0e11] px-2 py-1 text-right text-white"/>
                </label>
              ))}
            </div>
          )}
        </div>
      , document.body
      )}
      </div>, document.getElementById(portalTargetId))}
    </>
  );
}

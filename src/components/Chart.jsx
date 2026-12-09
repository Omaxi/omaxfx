import { useEffect, useLayoutEffect, useRef, useMemo, useState, useCallback } from 'react';
import { createChart, CandlestickSeries, LineSeries, LineStyle } from 'lightweight-charts';
import { useStore } from '../store';
import { getPricePrecision, getPriceTickSize, getPnlMultiplier } from '../utils/instrument';
import { aggregateData, getTimeframeBucketStart } from '../utils/timeframe';
import { toMarketDate, formatMarketDateTime, formatMarketTick } from '../utils/marketClock';
import { X, Trash2, Lock, ChevronDown, Minus } from 'lucide-react';
import IndicatorsPanel from './IndicatorsPanel';
import DrawingToolbar from './DrawingToolbar';
import StylePanel from './StylePanel';
import ColorPickerField, { applyColorOpacity, getColorOpacity } from './ColorPickerField';

// The Live Information panel must be an opaque surface so chart layers never show through it.
const getOpaquePanelBackground = (color) => {
  const value = String(color || '#171a27').trim();
  const hex = value.match(/^#([0-9a-f]{8})$/i);
  if (hex) return `#${hex[1].slice(0, 6)}`;
  const shortHex = value.match(/^#([0-9a-f]{4})$/i);
  if (shortHex) return `#${shortHex[1].slice(0, 3)}`;
  const rgba = value.match(/^rgba?\(\s*([^,]+)\s*,\s*([^,]+)\s*,\s*([^,)]+)(?:\s*,\s*[^)]+)?\)$/i);
  if (rgba) return `rgb(${rgba[1].trim()}, ${rgba[2].trim()}, ${rgba[3].trim()})`;
  if (value.toLowerCase() === 'transparent') return '#171a27';
  return value;
};

const colorToRgba = (color, alpha, fallback) => {
  const match = String(color || '').trim().match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (!match) return fallback;
  const value = match[1];
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);
  const colorAlpha = match[2] ? parseInt(match[2], 16) / 255 : 1;
  return `rgba(${red}, ${green}, ${blue}, ${colorAlpha.toFixed(3)})`;
};

const calcRRR = (entry, sl, tp) => {
  if (entry == null || sl == null || tp == null) return null;
  const risk = Math.abs(entry - sl);
  const reward = Math.abs(tp - entry);
  if (risk === 0) return null;
  return (reward / risk).toFixed(1);
};

const distToSegment = (px, py, x1, y1, x2, y2) => {
  const A = px - x1, B = py - y1;
  const C = x2 - x1, D = y2 - y1;
  const dot = A * C + B * D;
  const lenSq = C * C + D * D;
  let param = -1;
  if (lenSq !== 0) param = dot / lenSq;
  let xx, yy;
  if (param < 0) { xx = x1; yy = y1; }
  else if (param > 1) { xx = x2; yy = y2; }
  else { xx = x1 + param * C; yy = y1 + param * D; }
  return Math.hypot(px - xx, py - yy);
};

const safeAddDrawing = (store, drawing) => {
  try {
    if (!drawing || typeof drawing.type !== 'string' || !Array.isArray(drawing.points)) return false;
    if (drawing.points.length < 1 || drawing.points.length > 10000) return false;
    const validPoints = drawing.points.every(point =>
      point && Number.isFinite(Number(point.time)) && Number.isFinite(Number(point.price))
    );
    if (!validPoints) {
      console.warn('[TradePast] Ignored drawing with invalid chart coordinates.');
      return false;
    }
    store.addDrawing(drawing);
    return true;
  } catch (error) {
    console.error('[TradePast] Could not add drawing safely:', error);
    try {
      window.dispatchEvent(new CustomEvent('tradepast:placement-toast', {
        detail: { message: 'This drawing could not be placed. Please try again.' }
      }));
    } catch (_) {}
    return false;
  }
};

const drawShape = (ctx, drawing, pointToXY, isDraft, isSelected) => {
  try {
    if (!ctx || !drawing || !Array.isArray(drawing.points) || drawing.points.length > 10000) return;
  const borderColor = drawing.borderColor || drawing.color || '#3b82f6';
  const fillColor = drawing.fillColor || applyColorOpacity(borderColor, 20);
  const lineWidth = drawing.lineWidth ?? 1;
  const showBorder = drawing.showBorder === true;
  const pts = drawing.points.map(p => pointToXY(p)).filter(Boolean);
  if (pts.length === 0) return;
  
  ctx.strokeStyle = borderColor;
  ctx.fillStyle = fillColor;
  ctx.lineWidth = isDraft ? 1.5 : lineWidth;
  ctx.setLineDash(isDraft ? [5, 5] : drawing.lineStyle === 'dashed' ? [7, 5] : drawing.lineStyle === 'dotted' ? [2, 4] : []);
  const canvasW = ctx.canvas.clientWidth || ctx.canvas.width;
  const canvasH = ctx.canvas.clientHeight || ctx.canvas.height;

  if (drawing.type === 'text' && pts.length === 1) {
    ctx.font = `${drawing.fontSize || 14}px ${drawing.fontFamily || 'sans-serif'}`;
    ctx.fillStyle = borderColor;
    ctx.textBaseline = 'bottom';
    ctx.fillText(drawing.text, pts[0].x, pts[0].y);
  } else if (drawing.type === 'horizontal') {
    const { y } = pts[0];
    {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvasW, y);
      ctx.stroke();
    }
  } else if (drawing.type === 'vertical') {
    const { x } = pts[0];
    {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvasH);
      ctx.stroke();
    }
  } else if (drawing.type === 'trendline' && pts.length === 2) {
    {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.stroke();
    }
  } else if (drawing.type === 'arrow' && pts.length >= 2) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
    const end = pts[pts.length - 1];
    const before = pts[pts.length - 2];
    const angle = Math.atan2(end.y - before.y, end.x - before.x);
    const headLength = 13;
    const headAngle = Math.PI / 7;
    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - headLength * Math.cos(angle - headAngle), end.y - headLength * Math.sin(angle - headAngle));
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(end.x - headLength * Math.cos(angle + headAngle), end.y - headLength * Math.sin(angle + headAngle));
    ctx.stroke();
  } else if (drawing.type === 'rectangle' && pts.length === 2) {
    const x = Math.min(pts[0].x, pts[1].x);
    const y = Math.min(pts[0].y, pts[1].y);
    const w = Math.abs(pts[1].x - pts[0].x);
    const h = Math.abs(pts[1].y - pts[0].y);
    ctx.fillRect(x, y, w, h);
    if (showBorder) ctx.strokeRect(x, y, w, h);
  } else if (drawing.type === 'fibonacci' && pts.length === 2) {
    const levels = (Array.isArray(drawing.levels) ? drawing.levels : [0, 0.5, 1])
      .map(Number).filter(level => Number.isFinite(level) && level >= 0 && level <= 1)
      .sort((a, b) => a - b);
    const y1 = pts[0].y, y2 = pts[1].y;
    const xMin = Math.min(pts[0].x, pts[1].x);
    const xMax = Math.max(pts[0].x, pts[1].x);
    // No fill: Fibonacci is rendered as clean retracement lines only.
    levels.forEach(level => {
      const y = y1 + (y2 - y1) * level;
      ctx.beginPath();
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = drawing.lineWidth || 1;
      ctx.setLineDash([]);
      ctx.moveTo(xMin, y);
      ctx.lineTo(xMax, y);
      ctx.stroke();
      ctx.fillStyle = borderColor;
      ctx.font = 'bold 10px monospace';
      const price = drawing.points[0].price + (drawing.points[1].price - drawing.points[0].price) * level;
      ctx.fillText(`${Number(level.toFixed(4))}  ${price.toFixed(getPricePrecision(useStore.getState().symbol, useStore.getState().contractSpecs))}`, xMax + 4, y + 3);
    });
  }

  // Rectangle and Fibonacci edit states use their resize handles as the
  // selection affordance; do not draw an extra dashed bounding outline.
  if (isSelected && !['rectangle', 'fibonacci', 'trendline', 'horizontal', 'vertical'].includes(drawing.type)) {
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;

    if (drawing.type === 'text' && pts.length === 1) {
      ctx.font = `${drawing.fontSize || 14}px ${drawing.fontFamily || 'sans-serif'}`;
      const metrics = ctx.measureText(drawing.text);
      const width = metrics.width;
      const height = drawing.fontSize || 14;
      ctx.strokeRect(pts[0].x - 2, pts[0].y - height - 2, width + 4, height + 6);
    } else if (drawing.type === 'horizontal') {
      const { y } = pts[0];
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvasW, y);
      ctx.stroke();
    } else if (drawing.type === 'vertical') {
      const { x } = pts[0];
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvasH);
      ctx.stroke();
    } else if ((drawing.type === 'trendline' || drawing.type === 'arrow') && pts.length >= 2) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    } else if (pts.length === 2) {
      const x1 = Math.min(pts[0].x, pts[1].x);
      const x2 = Math.max(pts[0].x, pts[1].x);
      const y1 = Math.min(pts[0].y, pts[1].y);
      const y2 = Math.max(pts[0].y, pts[1].y);
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

      // Selected rectangle resize controls are rendered as DOM buttons above
      // the chart so they stay crisp, white, and reliably pointer-interactive.
    }

    ctx.setLineDash([]);
  }
  } catch (error) {
    console.error('[TradePast] Skipped an invalid drawing render:', error);
    try { ctx?.setLineDash?.([]); } catch (_) {}
  }
};

// Reduce small hand/mouse tremors in screen space before drawing. The original
// market-coordinate samples remain untouched, so saved strokes stay anchored
// to the same candles and prices when the chart is panned or zoomed.
const PENCIL_PANEL_STORAGE_KEY = 'tradepast:pencil-settings-panel-position';
const DEFAULT_DRAWING_PANEL_POSITION = { x: 36, y: 72 };

const readFloatingPanelPosition = (key, fallback, panelWidth = 220) => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) || 'null');
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      return {
        x: Math.max(0, Math.min(Math.max(0, window.innerWidth - panelWidth), saved.x)),
        y: Math.max(0, Math.min(Math.max(0, window.innerHeight - 100), saved.y)),
      };
    }
  } catch (_) {}
  return fallback;
};

const smoothPencilScreenPoints = (inputPoints) => {
  if (inputPoints.length < 3) return inputPoints;

  // First resample by travelled screen distance. Pointer events are not evenly
  // spaced, so smoothing raw event indices can leave visible bumps whenever
  // the browser delivers a burst of coalesced events.
  const spacing = 4;
  const points = [inputPoints[0]];
  let carry = 0;
  let previous = inputPoints[0];

  for (let i = 1; i < inputPoints.length; i++) {
    const target = inputPoints[i];
    let dx = target.x - previous.x;
    let dy = target.y - previous.y;
    let segmentLength = Math.hypot(dx, dy);
    if (segmentLength < 0.001) {
      previous = target;
      continue;
    }

    while (carry + segmentLength >= spacing) {
      const distance = spacing - carry;
      const ratio = distance / segmentLength;
      const next = {
        x: previous.x + dx * ratio,
        y: previous.y + dy * ratio,
      };
      points.push(next);
      previous = next;
      dx = target.x - previous.x;
      dy = target.y - previous.y;
      segmentLength = Math.hypot(dx, dy);
      carry = 0;
      if (segmentLength < 0.001) break;
    }
    carry += segmentLength;
    previous = target;
  }

  const last = inputPoints[inputPoints.length - 1];
  const tail = points[points.length - 1];
  if (Math.hypot(last.x - tail.x, last.y - tail.y) > 0.5) points.push(last);
  if (points.length < 4) return points;

  // Three distance-based low-pass passes suppress hand/mouse tremor over a
  // wider window. The stroke endpoints remain exactly where the user placed
  // them, while the middle follows the intended broad direction of the drag.
  const weights = [1, 2, 3, 4, 5, 4, 3, 2, 1];
  let smoothed = points;
  for (let pass = 0; pass < 3; pass++) {
    const source = smoothed;
    smoothed = source.map((point, index) => {
      if (index === 0 || index === source.length - 1) return point;
      let total = 0;
      let x = 0;
      let y = 0;
      for (let offset = -4; offset <= 4; offset++) {
        const sample = source[Math.max(0, Math.min(source.length - 1, index + offset))];
        const weight = weights[offset + 4];
        total += weight;
        x += sample.x * weight;
        y += sample.y * weight;
      }
      return { x: x / total, y: y / total };
    });
  }
  return smoothed;
};

const drawPencilStroke = (ctx, stroke, pointToXY) => {
  if (!stroke.points || stroke.points.length < 2) return;
  const rawPoints = stroke.points
    .map(p => Number.isFinite(p.time) && Number.isFinite(p.price) ? pointToXY(p) : p)
    .filter(Boolean);
  if (rawPoints.length < 2) return;
  const points = smoothPencilScreenPoints(rawPoints);
  ctx.strokeStyle = stroke.color || '#3b82f6';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  if (points.length === 2) {
    ctx.lineTo(points[1].x, points[1].y);
  } else {
    // Quadratic segments create a continuous, rounded path without the
    // angular joins that make a freehand stroke look like a zigzag.
    for (let i = 1; i < points.length - 1; i++) {
      const current = points[i];
      const next = points[i + 1];
      const midX = (current.x + next.x) / 2;
      const midY = (current.y + next.y) / 2;
      ctx.quadraticCurveTo(current.x, current.y, midX, midY);
    }
    const last = points[points.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
};

const DOUBLE_TAP_TIME = 500;
const DOUBLE_TAP_DIST = 50;

const PENCIL_COLORS = [
  '#ffffff', '#ef5350', '#26a69a', '#3b82f6',
  '#f59e0b', '#a855f7', '#22c55e', '#06b6d4',
];

const TRADE_ACTION_SIZE = 22;


class TradeFillPanePrimitive {
  constructor() {
    this._data = null;
    this._requestUpdate = null;
    this._renderer = { draw: target => target.useMediaCoordinateSpace(({ context, mediaSize }) => this._draw(context, mediaSize)) };
    this._view = { zOrder: () => 'top', renderer: () => this._renderer };
    this._views = [this._view];
  }
  attached({ requestUpdate }) { this._requestUpdate = requestUpdate; }
  detached() { this._requestUpdate = null; }
  updateAllViews() {}
  paneViews() { return this._views; }
  setData(data) { this._data = data; this._requestUpdate?.(); }
  _draw(ctx, mediaSize) {
    const data = this._data;
    if (!data) return;
    const { pendingOrders = [], positions = [], tradeHistory = [], latestTradeCandle,
      chartOptions = {}, timeToX, findClosestCandleTime, priceToY } = data;
    if (typeof timeToX !== 'function' || typeof priceToY !== 'function') return;
    const lossColor = chartOptions.positionLossColor || '#ef5350';
    const profitColor = chartOptions.positionProfitColor || '#22c55e';
    const latestPrice = Number(latestTradeCandle?.close ?? latestTradeCandle?.value);
    ctx.save();
    try {
      ctx.beginPath(); ctx.rect(0, 0, mediaSize.width, mediaSize.height); ctx.clip();
      const drawActiveFill = (tool, target) => {
        const entry = Number(target === 'draft' ? tool.entry : tool.entryPrice);
        if (!Number.isFinite(entry)) return;
        const startTime = Number(tool.startTime ?? tool.openTime ?? latestTradeCandle?.time);
        const endTime = Number(latestTradeCandle?.time);
        const startX = Number.isFinite(startTime) ? timeToX(startTime) : null;
        const endX = Number.isFinite(endTime) ? timeToX(endTime) : null;
        const entryY = priceToY(entry);
        if (!Number.isFinite(startX) || !Number.isFinite(endX) || !Number.isFinite(entryY)) return;
        // A newly placed order can share the current replay candle's timestamp,
        // which otherwise creates a zero-width fill that is invisible. Keep a
        // small visible minimum width while preserving the real time span.
        const rawLeft = Math.min(startX, endX);
        const rawRight = Math.max(startX, endX);
        const left = Math.max(0, Math.min(mediaSize.width, rawLeft));
        const right = Math.max(0, Math.min(mediaSize.width, Math.max(rawRight, rawLeft + 24)));
        if (right <= left) return;
        const slY = tool.sl == null ? null : priceToY(Number(tool.sl));
        const tpY = tool.tp == null ? null : priceToY(Number(tool.tp));
        if (Number.isFinite(slY)) {
          ctx.fillStyle = colorToRgba(lossColor, 0.24, 'rgba(239, 83, 80, 0.240)');
          ctx.fillRect(left, Math.min(entryY, slY), right - left, Math.max(1, Math.abs(slY - entryY)));
        }
        if (Number.isFinite(tpY)) {
          ctx.fillStyle = colorToRgba(profitColor, 0.24, 'rgba(34, 197, 94, 0.240)');
          ctx.fillRect(left, Math.min(entryY, tpY), right - left, Math.max(1, Math.abs(tpY - entryY)));
        }
        if (target === 'position' && Number.isFinite(latestPrice)) {
          const liveY = priceToY(latestPrice);
          if (Number.isFinite(liveY) && Math.abs(liveY - entryY) > 0.5) {
            const long = tool.type === 'buy';
            const inProfit = (long ? latestPrice - entry : entry - latestPrice) > 0;
            ctx.fillStyle = colorToRgba(inProfit ? profitColor : lossColor, 0.34,
              inProfit ? 'rgba(34, 197, 94, 0.340)' : 'rgba(239, 83, 80, 0.340)');
            ctx.fillRect(left, Math.min(entryY, liveY), right - left, Math.max(1, Math.abs(liveY - entryY)));
          }
        }
      };
      pendingOrders.forEach(order => drawActiveFill(order, 'pending'));
      positions.forEach(position => drawActiveFill(position, 'position'));
      tradeHistory.forEach(trade => {
        const openTime = findClosestCandleTime ? findClosestCandleTime(trade.openTime) : Number(trade.openTime);
        const closeTime = findClosestCandleTime ? findClosestCandleTime(trade.closeTime) : Number(trade.closeTime);
        const x1 = timeToX(openTime), x2 = timeToX(closeTime);
        const yEntry = priceToY(Number(trade.entryPrice)), yExit = priceToY(Number(trade.exitPrice));
        if (!Number.isFinite(x1) || !Number.isFinite(x2) || !Number.isFinite(yEntry) || !Number.isFinite(yExit)) return;
        if ((x1 > mediaSize.width && x2 > mediaSize.width) || (x1 < 0 && x2 < 0)) return;
        const minX = Math.min(x1, x2), maxX = Math.max(x1, x2), width = Math.max(2, maxX - minX);
        const ySL = trade.sl != null ? priceToY(Number(trade.sl)) : null;
        const yTP = trade.tp != null ? priceToY(Number(trade.tp)) : null;
        if (Number.isFinite(ySL)) {
          ctx.fillStyle = colorToRgba(lossColor, 0.24, 'rgba(239, 83, 80, 0.240)');
          ctx.fillRect(minX, Math.min(yEntry, ySL), width, Math.max(2, Math.abs(ySL - yEntry)));
        }
        if (Number.isFinite(yTP)) {
          ctx.fillStyle = colorToRgba(profitColor, 0.24, 'rgba(34, 197, 94, 0.240)');
          ctx.fillRect(minX, Math.min(yEntry, yTP), width, Math.max(2, Math.abs(yTP - yEntry)));
        }
        const won = trade.pnl >= 0;
        const resultColor = won ? profitColor : lossColor;
        const risk = Math.abs(Number(trade.entryPrice) - Number(trade.sl));
        const move = Math.abs(Number(trade.exitPrice) - Number(trade.entryPrice));
        const progress = Number.isFinite(risk) && risk > 0 && Number.isFinite(move) ? Math.max(0, Math.min(1, move / risk)) : 0;
        const alpha = 0.24 + 0.08 * progress;
        ctx.fillStyle = colorToRgba(resultColor, alpha,
          won ? 'rgba(34, 197, 94, ' + alpha + ')' : 'rgba(239, 83, 80, ' + alpha + ')');
        ctx.fillRect(minX, Math.min(yEntry, yExit), width, Math.max(2, Math.abs(yExit - yEntry)));
      });
    } finally { ctx.restore(); }
  }
}

export default function Chart({ chartId = 'main' }) {
  const chartContainerRef = useRef();
  const canvasRef = useRef();
  const pencilCanvasRef = useRef();
  const tradeFillPrimitiveRef = useRef(null);
  const crosshairCanvasRef = useRef();
  const chartRef = useRef();
  const seriesRef = useRef();
  const lineSeriesRef = useRef();
  const linesRef = useRef([]);
  const dragRef = useRef(null);
  const draftRef = useRef(null);
  const dragDrawRef = useRef(null);
  const visibleDataRef = useRef([]);
  const lastRenderedDataRef = useRef([]);
  const lastTimeframeRef = useRef(1);
  const lastRecenterRef = useRef(0);
  const activePointersRef = useRef(new Set());
  const lastTapRef = useRef({ time: 0, x: 0, y: 0 });
  const touchDownPosRef = useRef({ x: 0, y: 0 });
  const chartLockedRef = useRef(false);
  const selectedItemRef = useRef(null);
  const currentPencilRef = useRef(null);
  const scheduleDrawRef = useRef(() => {});
  const lastCrosshairParamRef = useRef(null);

  const [pendingBtnPos, setPendingBtnPos] = useState([]);
  const [positionBtnPos, setPositionBtnPos] = useState([]);
  const [draftLevelBtnPos, setDraftLevelBtnPos] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [drawingHandleTick, setDrawingHandleTick] = useState(0);
  const [chartReady, setChartReady] = useState(false);
  const [startupViewReady, setStartupViewReady] = useState(false);
  const [textInput, setTextInput] = useState(null);
  const [htfDashboard, setHtfDashboard] = useState(null);
  const [indicatorDashboard, setIndicatorDashboard] = useState([]);
  const [dashboardCollapsed, setDashboardCollapsed] = useState(false);
  const [pencilPanelPosition, setPencilPanelPosition] = useState(() => readFloatingPanelPosition(PENCIL_PANEL_STORAGE_KEY, DEFAULT_DRAWING_PANEL_POSITION));
  const pencilPanelDragRef = useRef(null);
  useEffect(() => {
    try { window.localStorage.setItem(PENCIL_PANEL_STORAGE_KEY, JSON.stringify(pencilPanelPosition)); } catch (_) {}
  }, [pencilPanelPosition]);

  const [chartUiPanelsHidden, setChartUiPanelsHidden] = useState(false);
  const cancelTextEditRef = useRef(false);

  const { 
    rawData, displayData, currentIndex, positions, pendingOrders,
    draftPosition, timeframe, cancelPendingOrder, closePosition, activeDrawingTool,
    isDrawingMode, isPlaying, togglePlay, stepForward, removeDrawing, gameStarted,
    theme, uiMode, snapshotDrawings, recenterToken, drawings,
    isPencilMode, pencilColor, setPencilColor,
    chartType, symbol, contractSpecs, sessionTimes, sessionEndTimes, chartOptions
  } = useStore();

  const lockChart = useCallback((locked) => {
    if (!chartRef.current) return;
    if (chartLockedRef.current === locked) return;
    try {
      chartRef.current.applyOptions({
        handleScroll: !locked,
        handleScale: !locked,
      });
      chartLockedRef.current = locked;
    } catch (e) {}
  }, []);

  useEffect(() => {
    const handlePanelShortcut = (event) => {
      if (event.key?.toLowerCase() !== 'h' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target?.tagName)) return;
      event.preventDefault();
      setChartUiPanelsHidden(hidden => !hidden);
    };
    window.addEventListener('keydown', handlePanelShortcut);
    return () => window.removeEventListener('keydown', handlePanelShortcut);
  }, []);
  useEffect(() => { selectedItemRef.current = selectedItem; }, [selectedItem]);

  useEffect(() => {
    if (!selectedItem) return;
    if (selectedItem.type === 'drawing') {
      const d = useStore.getState().drawings.find(x => x.id === selectedItem.id);
      if (!d) { setSelectedItem(null); lockChart(false); return; }
    } else if (selectedItem.type === 'trade') {
      const state = useStore.getState();
      let exists = false;
      if (selectedItem.target === 'position') {
        exists = state.positions.some(p => p.id === selectedItem.positionId);
      } else if (selectedItem.target === 'pending') {
        exists = state.pendingOrders.some(o => o.id === selectedItem.orderId);
      } else if (selectedItem.target === 'draft') {
        exists = !!state.draftPosition;
      }
      if (!exists) { setSelectedItem(null); lockChart(false); }
    }
  }, [positions, pendingOrders, selectedItem]);

  useEffect(() => {
    const shouldLock = !!activeDrawingTool || !!isDrawingMode || !!selectedItem || !!isPencilMode || !!textInput;
    lockChart(shouldLock);
  }, [activeDrawingTool, isDrawingMode, selectedItem, isPencilMode, textInput, lockChart]);

  useEffect(() => {
    if (!gameStarted) {
      setSelectedItem(null);
      lockChart(false);
    }
  }, [gameStarted, lockChart]);

  useEffect(() => {
    if (!chartContainerRef.current) return;
    const t = useStore.getState().theme;
    const ct = useStore.getState().chartType;
    
    chartRef.current = createChart(chartContainerRef.current, {
      layout: {
        // Transparent chart surface lets the dedicated trade-fill canvas sit behind candles.
      background: { type: 'solid', color: 'rgba(0, 0, 0, 0)' },
        textColor: uiMode === 'light' ? '#64748b' : '#6b7280',
        fontSize: 9,
        attributionLogo: false,
        panes: {
          separatorColor: uiMode === 'light' ? '#dbe2ea' : '#2a2e39',
          separatorHoverColor: '#3b82f6',
          enableResize: true,
        },
      },
      // Lightweight Charts formats Unix timestamps as UTC by default. The CSV
      // is broker wall-clock time UTC+3, stored internally as UTC-3 for replay.
      // Apply the same +3 offset to axis and crosshair labels as the candle panel.
      localization: {
        locale: 'en-GB',
        timeFormatter: (time) => formatMarketDateTime(time),
      },
      grid: { vertLines: { visible: useStore.getState().chartOptions?.gridVisible ?? false, color: uiMode === 'light' ? '#e8edf3' : '#202433' }, horzLines: { visible: useStore.getState().chartOptions?.gridVisible ?? false, color: uiMode === 'light' ? '#e8edf3' : '#202433' } },
      timeScale: { 
        timeVisible: true, secondsVisible: false,
        borderVisible: true,
        borderColor: uiMode === 'light' ? '#dbe2ea' : '#2a2e39',
        barSpacing: 6, rightOffset: 60,
        tickMarkFormatter: (time, tickMarkType) => formatMarketTick(time, tickMarkType),
      },
      rightPriceScale: { borderVisible: true, borderColor: uiMode === 'light' ? '#dbe2ea' : '#2a2e39' },
      crosshair: {
        mode: 1,
        vertLine: { visible: false, labelVisible: false },
        horzLine: { visible: false, labelVisible: false },
      },
    });

    setChartReady(true);

    // Per-symbol price format: EURUSD 5 decimals, Gold 2 decimals.
    const initialState = useStore.getState();
    const initialPrecision = getPricePrecision(initialState.symbol, initialState.contractSpecs);
    const initialMinMove = getPriceTickSize(initialState.symbol, initialState.contractSpecs);

    seriesRef.current = chartRef.current.addSeries(CandlestickSeries, {
      upColor: t.upBody, downColor: t.downBody, borderVisible: false,
      wickUpColor: t.upWick, wickDownColor: t.downWick,
      priceLineVisible: false, lastValueVisible: true,
      visible: ct === 'candle',
      priceFormat: {
        type: 'price',
        precision: initialPrecision,
        minMove: initialMinMove,
      },
    });

    lineSeriesRef.current = chartRef.current.addSeries(LineSeries, {
      color: t.upBody,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
      crosshairMarkerVisible: true,
      crosshairMarkerRadius: 4,
      visible: ct === 'line',
      priceFormat: {
        type: 'price',
        precision: initialPrecision,
        minMove: initialMinMove,
      },
    });

    const mainPane = chartRef.current.panes?.()[0];
    const tradeFillPrimitive = new TradeFillPanePrimitive();
    if (mainPane?.attachPrimitive) {
      mainPane.attachPrimitive(tradeFillPrimitive);
      tradeFillPrimitiveRef.current = tradeFillPrimitive;
    }

    const resizeObserver = new ResizeObserver(entries => {
      const rect = entries[0]?.contentRect;
      if (!rect || !chartRef.current) return;
      chartRef.current.applyOptions({ width: Math.max(1, Math.floor(rect.width)), height: Math.max(1, Math.floor(rect.height)) });
    });
    resizeObserver.observe(chartContainerRef.current);
    // Do not call fitContent here: it briefly pins the first candle to the
    // left before the replay viewport is centered. The data effect and startup
    // layout observer apply the final centered logical range after measurement.
    return () => {
      resizeObserver.disconnect();
      try { mainPane?.detachPrimitive?.(tradeFillPrimitive); } catch (e) {}
      tradeFillPrimitiveRef.current = null;
      setChartReady(false);
      chartRef.current.remove();
    };
  }, []);

  // Update price format when the active symbol changes.
  // EURUSD shows five decimals (e.g. 1.11987), XAUUSD shows two (e.g. 4325.80).
  useEffect(() => {
    if (!seriesRef.current || !lineSeriesRef.current) return;
    const precision = getPricePrecision(symbol, useStore.getState().contractSpecs);
    const minMove = getPriceTickSize(symbol, useStore.getState().contractSpecs);
    try {
      seriesRef.current.applyOptions({
        priceFormat: { type: 'price', precision, minMove },
      });
      lineSeriesRef.current.applyOptions({
        priceFormat: { type: 'price', precision, minMove },
      });
    } catch (e) {}
  }, [symbol, contractSpecs]);

  useEffect(() => {
    if (!chartRef.current) return;
    const light = uiMode === 'light';
    try {
      chartRef.current.applyOptions({
        layout: { textColor: light ? '#64748b' : '#6b7280', panes: { separatorColor: light ? '#dbe2ea' : '#2a2e39' } },
        rightPriceScale: { borderVisible: true, borderColor: light ? '#dbe2ea' : '#2a2e39' },
        timeScale: { borderVisible: true, borderColor: light ? '#dbe2ea' : '#2a2e39' },
        grid: {
          vertLines: { visible: chartOptions?.gridVisible ?? false, color: light ? '#e8edf3' : '#202433' },
          horzLines: { visible: chartOptions?.gridVisible ?? false, color: light ? '#e8edf3' : '#202433' },
        },
      });
    } catch (e) {}
  }, [uiMode]);

  useEffect(() => {
    if (!chartRef.current) return;
    const gridColor = uiMode === 'light' ? '#e2e8f0' : '#202433';
    try {
      chartRef.current.applyOptions({
        grid: {
          vertLines: { visible: chartOptions?.gridVisible ?? false, color: gridColor },
          horzLines: { visible: chartOptions?.gridVisible ?? false, color: gridColor },
        },
        layout: {
          panes: {
            separatorColor: uiMode === 'light' ? '#dbe2ea' : '#2a2e39',
            separatorHoverColor: '#3b82f6',
          },
        },
      });
    } catch (e) {}
  }, [chartOptions?.gridVisible, uiMode]);

  useEffect(() => {
    if (!chartRef.current) return;
    // The mobile light appearance must control the actual chart surface too.
    // Older saved chart palettes can contain a dark background even when the
    // app UI is light, so do not let that stale value override light mode.
    const background = uiMode === 'light' ? '#f8fafc' : (theme.background || '#171a27');
    try {
      chartRef.current.applyOptions({ layout: { background: { type: 'solid', color: 'rgba(0, 0, 0, 0)' } } });
      if (chartContainerRef.current) chartContainerRef.current.style.backgroundColor = background;
    } catch (e) {}
  }, [theme.background, uiMode]);

  useEffect(() => {
    if (!seriesRef.current || !lineSeriesRef.current) return;
    try {
      const light = uiMode === 'light';
      const upColor = light ? '#16a34a' : theme.upBody;
      const downColor = light ? '#ef4444' : theme.downBody;
      seriesRef.current.applyOptions({
        upColor,
        downColor,
        wickUpColor: light ? '#16a34a' : theme.upWick,
        wickDownColor: light ? '#ef4444' : theme.downWick,
      });
      lineSeriesRef.current.applyOptions({ color: upColor });
    } catch (e) {}
  }, [theme, uiMode]);

  useEffect(() => {
    if (!seriesRef.current || !lineSeriesRef.current) return;
    try {
      seriesRef.current.applyOptions({ visible: chartType === 'candle' });
      lineSeriesRef.current.applyOptions({ visible: chartType === 'line' });
    } catch (e) {}
  }, [chartType]);

  const timeToX = useCallback((time) => {
    const chart = chartRef.current;
    if (!chart) return null;
    const data = visibleDataRef.current;
    if (data.length < 2) return null;
    // A drawing is anchored to its original market timestamp, not to the
    // candle index/timeframe on which it was created. Interpolate against the
    // actual chart data so changing 1m -> 15m cannot shift it to an edge.
    // Resolve drawing timestamps through the chart's own time-scale points.
    // This keeps 1m drawings aligned when the visible series is re-aggregated
    // to 5m/15m and avoids logical-index offsets that can pin them to the edge.
    const timeScale = chart.timeScale();
    const firstTime = Number(data[0].time);
    const lastTime = Number(data[data.length - 1].time);
    let lo, hi;
    if (time <= firstTime) { lo = 0; hi = 1; }
    else if (time >= lastTime) { lo = data.length - 2; hi = data.length - 1; }
    else {
      lo = 0; hi = data.length - 1;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (Number(data[mid].time) < time) lo = mid; else hi = mid;
      }
    }
    try {
      const t1 = Number(data[lo].time), t2 = Number(data[hi].time);
      const x1 = timeScale.timeToCoordinate(t1);
      const x2 = timeScale.timeToCoordinate(t2);
      if (x1 == null || x2 == null || !Number.isFinite(x1) || !Number.isFinite(x2) || t2 === t1) return null;
      const x = x1 + (x2 - x1) * ((time - t1) / (t2 - t1));
      return Number.isFinite(x) ? x : null;
    } catch (e) { return null; }
  }, []);

  const xyToPoint = useCallback((x, y) => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    if (!chart || !series || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    const price = series.coordinateToPrice(y);
    if (price == null || !Number.isFinite(price)) return null;

    const data = visibleDataRef.current;
    if (data.length < 2) return null;
    const tf = useStore.getState().timeframe;
    const step = tf * 60;
    const timeScale = chart.timeScale();

    // Invert the same timeToCoordinate mapping used when rendering drawings.
    // coordinateToLogical() is a chart-wide index: indicators can add earlier
    // or intermediate timestamps, so treating it as a candle-array index
    // shifts newly placed drawings horizontally. Search the candle timestamps
    // themselves and interpolate between their actual screen coordinates.
    const candleX = index => {
      try {
        return timeScale.timeToCoordinate(Number(data[index].time));
      } catch (_) {
        return null;
      }
    };

    const firstX = candleX(0);
    const secondX = candleX(1);
    const lastIndex = data.length - 1;
    const penultimateX = candleX(lastIndex - 1);
    const lastX = candleX(lastIndex);
    if (![firstX, secondX, penultimateX, lastX].every(Number.isFinite)) return null;

    let lo;
    let hi;
    if (x <= firstX) {
      const dx = secondX - firstX;
      if (Math.abs(dx) < 0.0001) return null;
      const time = Number(data[0].time) + ((x - firstX) / dx) *
        (Number(data[1].time) - Number(data[0].time));
      return Number.isFinite(time) ? { time, price } : null;
    }
    if (x >= lastX) {
      const dx = lastX - penultimateX;
      if (Math.abs(dx) < 0.0001) return null;
      const time = Number(data[lastIndex].time) + ((x - lastX) / dx) *
        (Number(data[lastIndex].time) - Number(data[lastIndex - 1].time));
      return Number.isFinite(time) ? { time, price } : null;
    }

    lo = 0;
    hi = lastIndex;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      const midX = candleX(mid);
      if (!Number.isFinite(midX)) return null;
      if (midX < x) lo = mid;
      else hi = mid;
    }

    const x1 = candleX(lo);
    const x2 = candleX(hi);
    const dx = x2 - x1;
    if (!Number.isFinite(dx) || Math.abs(dx) < 0.0001) return null;
    const t1 = Number(data[lo].time);
    const t2 = Number(data[hi].time);
    const time = t1 + ((x - x1) / dx) * (t2 - t1);
    return Number.isFinite(time) ? { time, price } : null;
  }, []);

  // Convert stored market coordinates into canvas pixels for drawing render,
  // selection hit-testing, and pencil-stroke rendering. Keep this conversion
  // separate from xyToPoint, which performs the inverse operation.
  const pointToXY = useCallback((point) => {
    if (!point) return null;
    const time = Number(point.time);
    const price = Number(point.price);
    if (!Number.isFinite(time) || !Number.isFinite(price)) return null;

    const x = timeToX(time);
    const y = seriesRef.current?.priceToCoordinate(price);
    if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  }, [timeToX]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const pencilCanvas = pencilCanvasRef.current;
    const container = chartContainerRef.current;
    if (!canvas || !pencilCanvas || !container) return;
    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      [canvas, pencilCanvas].forEach(target => {
        target.width = Math.round(rect.width * dpr);
        target.height = Math.round(rect.height * dpr);
        target.style.width = `${rect.width}px`;
        target.style.height = `${rect.height}px`;
      });
    };
    resizeCanvas();
    let ro;

    const findClosestCandleTime = (targetTime) => {
      const data = visibleDataRef.current;
      if (data.length === 0) return targetTime;
      if (targetTime <= data[0].time) return data[0].time;
      if (targetTime >= data[data.length - 1].time) return data[data.length - 1].time;
      let lo = 0, hi = data.length - 1;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (data[mid].time < targetTime) lo = mid; else hi = mid;
      }
      return (targetTime - data[lo].time) < (data[hi].time - targetTime) ? data[lo].time : data[hi].time;
    };

    let rafId = null;
    let disposed = false;
    const draw = () => {
      rafId = null;
      if (disposed) return;
      const ctx = canvas.getContext('2d');
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, rect.width, rect.height);
      let paneW = rect.width, paneH = rect.height;
      if (chartRef.current) {
        try {
          const priceAxisW = chartRef.current.priceScale('right').width();
          const timeAxisH = chartRef.current.timeScale().height();
          if (priceAxisW > 0) paneW = rect.width - priceAxisW;
          if (timeAxisH > 0) paneH = rect.height - timeAxisH;
        } catch (e) {}
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, paneW, paneH);
      ctx.clip();
      const state = useStore.getState();

      // Trade fills are rendered by a native pane primitive at zOrder 'top':
      // keep pending and active risk/reward areas visible over the candle layer.
      const latestTradeCandle = state.rawData?.[state.currentIndex] ?? visibleDataRef.current[visibleDataRef.current.length - 1];
      tradeFillPrimitiveRef.current?.setData({
        pendingOrders: state.pendingOrders || [],
        positions: state.positions || [],
        tradeHistory: state.tradeHistory || [],
        latestTradeCandle,
        chartOptions: state.chartOptions || {},
        timeToX,
        findClosestCandleTime,
        priceToY: price => seriesRef.current?.priceToCoordinate(Number(price)),
      });

      // Draw Entry / SL / TP as full-width, directly draggable horizontal levels.
      // This is the classic chart-level interaction: users grab the price line
      // anywhere in the chart instead of trying to drag the filled risk box.
      const drawPositionLevels = (tool, target, prefix) => {
        if (!seriesRef.current) return;
        const entry = Number(target === 'draft' ? tool.entry : tool.entryPrice);
        if (!Number.isFinite(entry)) return;
        const long = tool.type === 'buy';
        const precision = getPricePrecision(state.symbol, state.contractSpecs);
        const size = Math.max(0, Number(tool.size) || 0);
        const multiplier = Number(getPnlMultiplier(tool.symbol || state.symbol, state.contractSpecs)) || 1;
        const pnlAt = price => (long ? Number(price) - entry : entry - Number(price)) * multiplier * size;
        const formatSize = size.toLocaleString('en-US', { maximumFractionDigits: 3 });
        const rrrValue = calcRRR(entry, tool.sl, tool.tp);
        const rrrText = rrrValue == null ? 'RRR —' : `RRR 1:${Number(rrrValue).toFixed(1).replace(/\.0$/, '')}`;
        const levels = [
          { type: 'entry', price: entry, color: target === 'pending' ? '#f59e0b' : '#2962ff', label: `${rrrText} Stop`, dash: target === 'pending' ? [7, 5] : [2, 3] },
          { type: 'sl', price: tool.sl == null ? NaN : Number(tool.sl), color: '#ef4444', label: 'Stop loss', dash: [2, 3] },
          { type: 'tp', price: tool.tp == null ? NaN : Number(tool.tp), color: '#22c55e', label: 'Take profit', dash: [2, 3] },
        ];
        levels.forEach(level => {
          if (!Number.isFinite(level.price)) return;
          const y = seriesRef.current.priceToCoordinate(level.price);
          if (y == null || !Number.isFinite(y) || y < -2 || y > paneH + 2) return;
          ctx.save();
          ctx.strokeStyle = level.color;
          ctx.lineWidth = 1;
          ctx.setLineDash(level.dash);
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(paneW, y);
          ctx.stroke();

          const levelPnl = level.type === 'sl' || level.type === 'tp' ? pnlAt(level.price) : null;
          const badgeText = level.type === 'entry'
            ? `${formatSize}  |  ${level.label}`
            : `${formatSize}  |  ${levelPnl >= 0 ? '+' : '-'}${Math.abs(levelPnl).toFixed(2)} USD`;
          ctx.font = '500 10px Arial';
          const badgeWidth = Math.ceil(ctx.measureText(badgeText).width) + 22;
          const badgeHeight = 22;
          const sideLabelWidth = level.type === 'entry' ? 48 : 0;
          const badgeX = Math.max(4, paneW - badgeWidth - 4); // Anchor trade labels to the right edge, immediately beside the price scale.
          const badgeY = Math.max(2, Math.min(paneH - badgeHeight - 2, y - badgeHeight / 2));
          const radius = 5;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(badgeX + radius, badgeY);
          ctx.lineTo(badgeX + badgeWidth - radius - 7, badgeY);
          ctx.lineTo(badgeX + badgeWidth, badgeY + badgeHeight / 2);
          ctx.lineTo(badgeX + badgeWidth - radius - 7, badgeY + badgeHeight);
          ctx.lineTo(badgeX + radius, badgeY + badgeHeight);
          ctx.quadraticCurveTo(badgeX, badgeY + badgeHeight, badgeX, badgeY + badgeHeight - radius);
          ctx.lineTo(badgeX, badgeY + radius);
          ctx.quadraticCurveTo(badgeX, badgeY, badgeX + radius, badgeY);
          ctx.closePath();
          ctx.fillStyle = 'rgba(0, 0, 0, 0.92)';
          ctx.fill();
          ctx.strokeStyle = level.color;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = level.color;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badgeText, badgeX + badgeWidth / 2 - 3, badgeY + badgeHeight / 2);
          if (level.type === 'entry') {
            const sideLabel = long ? 'Buy' : 'Sell';
            const sideX = badgeX - 46;
            ctx.fillStyle = level.color;
            ctx.beginPath();
            ctx.roundRect(sideX, badgeY, 42, badgeHeight, 10);
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.font = '600 10px Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(sideLabel, sideX + 21, badgeY + badgeHeight / 2);
          }
          ctx.restore();
        });

      };
      (state.pendingOrders || []).forEach(order => drawPositionLevels(order, 'pending', ''));
      (state.positions || []).forEach(position => drawPositionLevels(position, 'position', ''));
      // 1. Draw trade history (Entry/Exit boxes + SL area + TP area)
      const tradeHistory = state.tradeHistory || [];
      tradeHistory.forEach(trade => {
        const openTime = findClosestCandleTime(trade.openTime);
        const closeTime = findClosestCandleTime(trade.closeTime);

        const x1 = timeToX(openTime);
        const x2 = timeToX(closeTime);
        const yEntry = seriesRef.current?.priceToCoordinate(trade.entryPrice);
        const yExit = seriesRef.current?.priceToCoordinate(trade.exitPrice);
        // Include the complete risk/reward marker when positioning the PnL label.
        // These coordinates must be calculated locally for each historical trade.
        const ySL = trade.sl != null ? seriesRef.current?.priceToCoordinate(Number(trade.sl)) : null;
        const yTP = trade.tp != null ? seriesRef.current?.priceToCoordinate(Number(trade.tp)) : null;

        if (x1 == null || x2 == null || yEntry == null || yExit == null) return;
        
        if (x1 > paneW && x2 > paneW) return;
        if (x1 < 0 && x2 < 0) return;

        const isWin = trade.pnl >= 0;
        const resultColor = isWin ? '#22c55e' : '#ef5350';
        const minX = Math.min(x1, x2);
        const maxX = Math.max(x1, x2);
        const w = Math.max(2, maxX - minX);

        if (w > 12) {
          ctx.save();
          ctx.fillStyle = resultColor;
          ctx.font = 'bold 10px monospace';
          ctx.textBaseline = 'middle';
          const pnlText = `${trade.pnl >= 0 ? '+' : '-'}${Math.abs(Number(trade.pnl) || 0).toFixed(2)}`;
          const labelGap = 14;
          const markerTop = Math.min(yEntry, yExit, ySL ?? yEntry, yTP ?? yEntry);
          const markerBottom = Math.max(yEntry, yExit, ySL ?? yEntry, yTP ?? yEntry);
          const aboveY = markerTop - labelGap;
          const belowY = markerBottom + labelGap;
          // Place realized PnL outside the full SL/TP risk-reward marker,
          // not merely outside the entry-to-exit result fill. Center it on the
          // marker and flip sides when the preferred side reaches the pane edge.
          const preferredY = trade.pnl >= 0 ? aboveY : belowY;
          const alternateY = trade.pnl >= 0 ? belowY : aboveY;
          const labelY = preferredY >= 10 && preferredY <= paneH - 10
            ? preferredY
            : alternateY >= 10 && alternateY <= paneH - 10
              ? alternateY
              : Math.max(10, Math.min(paneH - 10, preferredY));
          const labelX = Math.max(4, Math.min(paneW - 4, (minX + maxX) / 2));
          ctx.textAlign = 'center';
          ctx.fillText(pnlText, labelX, labelY);
          ctx.restore();
        }
      });

      // Draw draft Entry / SL / TP as full-width horizontal draggable levels.
      if (state.draftPosition?.entry != null) {
        drawPositionLevels(state.draftPosition, 'draft', '');
      }

      // 3. Draw user drawings
      const sel = selectedItemRef.current;
      const selectedId = sel?.type === 'drawing' ? sel.id : null;
      state.drawings.forEach(d => {
        if (d.symbol && d.symbol !== state.symbol) return;
        drawShape(ctx, d, pointToXY, false, d.id === selectedId);
      });
      if (draftRef.current) drawShape(ctx, draftRef.current, pointToXY, true, false);

      // Pencil strokes are rendered separately to preserve normal drawing layers.
      ctx.restore();

      // Freehand pencil gets a dedicated layer above the HTF viewer/indicators.
      // The main toolbar and information dashboard remain above this canvas.
      const pencilCtx = pencilCanvas.getContext('2d');
      if (pencilCtx) {
        pencilCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
        pencilCtx.clearRect(0, 0, rect.width, rect.height);
        pencilCtx.save();
        pencilCtx.beginPath();
        pencilCtx.rect(0, 0, paneW, paneH);
        pencilCtx.clip();
        state.pencilStrokes.forEach(stroke => drawPencilStroke(pencilCtx, stroke, pointToXY));
        if (currentPencilRef.current) drawPencilStroke(pencilCtx, currentPencilRef.current, pointToXY);
        pencilCtx.restore();
      }

      // Trade levels also receive outlined price tags on the right price scale.
      const axisWidth = Math.max(0, rect.width - paneW);
      const drawTradeAxisTag = (price, color) => {
        if (!Number.isFinite(Number(price)) || axisWidth < 28) return;
        const y = seriesRef.current?.priceToCoordinate(Number(price));
        if (!Number.isFinite(y) || y < -12 || y > paneH + 12) return;
        const tagHeight = 21;
        const tagX = paneW + 1;
        const tagWidth = Math.max(0, axisWidth - 2);
        ctx.save();
        ctx.fillStyle = state.uiMode === 'light' ? '#ffffff' : '#000000';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.fillRect(tagX, y - tagHeight / 2, tagWidth, tagHeight);
        ctx.strokeRect(tagX + 0.5, y - tagHeight / 2 + 0.5, Math.max(0, tagWidth - 1), tagHeight - 1);
        ctx.fillStyle = color;
        ctx.font = '600 11px Arial';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(Number(price).toFixed(getPricePrecision(state.symbol, state.contractSpecs)), tagX + tagWidth / 2, y);
        ctx.restore();
      };
      (state.pendingOrders || []).forEach(tool => {
        drawTradeAxisTag(tool.entryPrice ?? tool.entry, '#f59e0b');
        drawTradeAxisTag(tool.sl, '#ef4444');
        drawTradeAxisTag(tool.tp, '#22c55e');
      });
      (state.positions || []).forEach(tool => {
        drawTradeAxisTag(tool.entryPrice ?? tool.entry, '#2962ff');
        drawTradeAxisTag(tool.sl, '#ef4444');
        drawTradeAxisTag(tool.tp, '#22c55e');
      });

      // Axis labels for user-placed price/time lines (TradingView-style tags).
      const precision = getPricePrecision(state.symbol, state.contractSpecs);
      (state.drawings || []).forEach(drawing => {
        if (drawing.symbol && drawing.symbol !== state.symbol) return;
        const point = drawing.points?.[0];
        if (!point) return;
        const color = drawing.borderColor || drawing.color || '#3b82f6';
        ctx.save();
        ctx.font = '500 9px Arial';
        ctx.textBaseline = 'middle';
        if (drawing.type === 'horizontal') {
          const y = seriesRef.current?.priceToCoordinate(Number(point.price));
          if (y != null && y >= 0 && y <= paneH) {
            const axisWidth = Math.max(0, rect.width - paneW);
            ctx.fillStyle = color;
            ctx.fillRect(paneW, y - 7, axisWidth, 14);
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.fillText(Number(point.price).toFixed(precision), paneW + axisWidth / 2, y);
          }
        } else if (drawing.type === 'vertical') {
          const x = timeToX(Number(point.time));
          if (x != null && x >= 0 && x <= paneW) {
            const label = formatMarketDateTime(Number(point.time));
            const width = Math.ceil(ctx.measureText(label).width) + 8;
            const axisHeight = Math.max(18, rect.height - paneH);
            const left = Math.max(0, Math.min(paneW - width, x - width / 2));
            ctx.fillStyle = color;
            ctx.fillRect(left, paneH, width, axisHeight);
            ctx.fillStyle = '#ffffff';
            ctx.textAlign = 'center';
            ctx.fillText(label, left + width / 2, paneH + axisHeight / 2);
          }
        }
        ctx.restore();
      });
    };
    const scheduleDraw = () => {
      if (disposed || rafId !== null) return;
      rafId = requestAnimationFrame(draw);
    };
    scheduleDrawRef.current = scheduleDraw;

    // Redraw every chart-attached layer while the viewport is moving. Chart
    // scrolling can continue with kinetic momentum after pointerup, and wheel
    // zoom can update the chart after the wheel event itself. Do not stop on
    // pointerup: watch the actual time/price ranges and stop only after they
    // have remained unchanged for several rendered frames.
    let interactionRafId = null;
    let interactionActive = false;
    let interactionEnded = false;
    let pointerIsDown = false;
    let stableViewportFrames = 0;
    let lastViewportSignature = '';
    const getViewportSignature = () => {
      try {
        const chart = chartRef.current;
        if (!chart) return '';
        const logical = chart.timeScale().getVisibleLogicalRange();
        const price = chart.priceScale('right').getVisibleRange?.();
        const rect = container.getBoundingClientRect();
        return [
          logical?.from, logical?.to,
          price?.from, price?.to,
          rect.width, rect.height,
        ].map(value => Number.isFinite(Number(value)) ? Number(value).toFixed(4) : String(value)).join('|');
      } catch (error) {
        return '';
      }
    };
    const paintDuringInteraction = () => {
      if (!interactionActive || disposed) {
        interactionRafId = null;
        return;
      }

      // Recompute every drawing from market time/price coordinates on every
      // frame of active viewport movement. This covers user drawings, pencil
      // strokes, trade-history regions, pending orders, open positions and
      // their price-axis tags through the same rendering path.
      draw();

      const signature = getViewportSignature();
      if (interactionEnded && signature === lastViewportSignature) {
        stableViewportFrames += 1;
      } else {
        stableViewportFrames = 0;
      }
      lastViewportSignature = signature;

      if (interactionEnded && stableViewportFrames >= 5) {
        interactionActive = false;
        interactionRafId = null;
        scheduleDraw();
        return;
      }
      interactionRafId = requestAnimationFrame(paintDuringInteraction);
    };
    const startInteractionPaint = () => {
      if (disposed) return;
      pointerIsDown = true;
      interactionEnded = false;
      stableViewportFrames = 0;
      if (!interactionActive) {
        interactionActive = true;
        lastViewportSignature = getViewportSignature();
      }
      if (interactionRafId === null) {
        interactionRafId = requestAnimationFrame(paintDuringInteraction);
      }
    };
    const finishPointerInteraction = () => {
      pointerIsDown = false;
      interactionEnded = true;
      stableViewportFrames = 0;
      if (!interactionActive) {
        interactionActive = true;
        lastViewportSignature = getViewportSignature();
      }
      if (interactionRafId === null) {
        interactionRafId = requestAnimationFrame(paintDuringInteraction);
      }
    };
    const handleOverlayWheel = () => {
      // Wheel zoom is frequently applied by the chart after this event. Keep
      // painting until the actual visible ranges settle, not just one frame.
      if (!interactionActive) {
        interactionActive = true;
        lastViewportSignature = getViewportSignature();
      }
      interactionEnded = !pointerIsDown;
      stableViewportFrames = 0;
      if (interactionRafId === null) {
        interactionRafId = requestAnimationFrame(paintDuringInteraction);
      }
    };

    container.addEventListener('pointerdown', startInteractionPaint, { passive: true });
    window.addEventListener('pointerup', finishPointerInteraction, { passive: true });
    window.addEventListener('pointercancel', finishPointerInteraction, { passive: true });
    window.addEventListener('blur', finishPointerInteraction, { passive: true });
    container.addEventListener('wheel', handleOverlayWheel, { passive: true });

    ro = new ResizeObserver(() => { resizeCanvas(); scheduleDraw(); });
    ro.observe(container);
    const unsubscribeStore = useStore.subscribe((state, previous) => {
      if (state.drawings !== previous.drawings ||
          state.pencilStrokes !== previous.pencilStrokes ||
          state.tradeHistory !== previous.tradeHistory ||
          state.positions !== previous.positions ||
          state.pendingOrders !== previous.pendingOrders ||
          state.draftPosition !== previous.draftPosition ||
          state.timeframe !== previous.timeframe ||
          state.symbol !== previous.symbol ||
          state.currentIndex !== previous.currentIndex ||
          state.sessionTimes !== previous.sessionTimes ||
          state.sessionEndTimes !== previous.sessionEndTimes ||
          state.sessionColors !== previous.sessionColors) scheduleDraw();
    });
    const timeScale = chartRef.current?.timeScale();
    const priceScale = chartRef.current?.priceScale('right');
    timeScale?.subscribeVisibleLogicalRangeChange(scheduleDraw);
    priceScale?.subscribeVisiblePriceRangeChange?.(scheduleDraw);
    chartRef.current?.subscribeSizeChange?.(scheduleDraw);
    draw();
    return () => {
      disposed = true;
      scheduleDrawRef.current = () => {};
      if (rafId !== null) cancelAnimationFrame(rafId);
      interactionActive = false;
      if (interactionRafId !== null) cancelAnimationFrame(interactionRafId);
      container.removeEventListener('pointerdown', startInteractionPaint);
      window.removeEventListener('pointerup', finishPointerInteraction);
      window.removeEventListener('pointercancel', finishPointerInteraction);
      window.removeEventListener('blur', finishPointerInteraction);
      container.removeEventListener('wheel', handleOverlayWheel);
      unsubscribeStore();
      timeScale?.unsubscribeVisibleLogicalRangeChange(scheduleDraw);
      priceScale?.unsubscribeVisiblePriceRangeChange?.(scheduleDraw);
      chartRef.current?.unsubscribeSizeChange?.(scheduleDraw);
      ro?.disconnect();
    };
  }, [pointToXY, timeToX, selectedItem]);

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;
    container.style.touchAction = 'none';

    const hitTestDrawings = (x, y) => {
      const state = useStore.getState();
      const HANDLE_TOL = 22;
      const BODY_TOL = 14;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      for (let i = state.drawings.length - 1; i >= 0; i--) {
        const d = state.drawings[i];
        if (d.symbol && d.symbol !== state.symbol) continue;
        const pts = d.points.map(pointToXY).filter(Boolean);
        if (pts.length === 0) continue;
        
        if (d.type === 'text' && pts[0]) {
          ctx.font = `${d.fontSize || 14}px ${d.fontFamily || 'sans-serif'}`;
          const metrics = ctx.measureText(d.text);
          const width = metrics.width;
          const height = d.fontSize || 14;
          const left = pts[0].x;
          const right = pts[0].x + width;
          const top = pts[0].y - height;
          const bottom = pts[0].y + 4;
          const padding = 12;
          if (x >= left - padding && x <= right + padding && y >= top - padding && y <= bottom + padding) {
            return { drawingId: d.id, mode: 'drag-body' };
          }
        }

        // A selected rectangle has four visible corner grips. Each grip
        // edits the appropriate time and price anchors independently, so the
        // diagonally opposite corner remains stationary.
        const selectedDrawingId = selectedItemRef.current?.type === 'drawing'
          ? selectedItemRef.current.id : null;
        if (d.type === 'rectangle' && pts.length === 2 && selectedDrawingId === d.id) {
          const leftIndex = pts[0].x <= pts[1].x ? 0 : 1;
          const rightIndex = 1 - leftIndex;
          const topIndex = pts[0].y <= pts[1].y ? 0 : 1;
          const bottomIndex = 1 - topIndex;
          const midX = (pts[0].x + pts[1].x) / 2;
          const midY = (pts[0].y + pts[1].y) / 2;
          const handles = [
            { mode: 'resize-corner', corner: 'top-left', x: pts[leftIndex].x, y: pts[topIndex].y, timeIndex: leftIndex, priceIndex: topIndex },
            { mode: 'resize-edge', edge: 'top', x: midX, y: pts[topIndex].y, priceIndex: topIndex },
            { mode: 'resize-corner', corner: 'top-right', x: pts[rightIndex].x, y: pts[topIndex].y, timeIndex: rightIndex, priceIndex: topIndex },
            { mode: 'resize-edge', edge: 'right', x: pts[rightIndex].x, y: midY, timeIndex: rightIndex },
            { mode: 'resize-corner', corner: 'bottom-right', x: pts[rightIndex].x, y: pts[bottomIndex].y, timeIndex: rightIndex, priceIndex: bottomIndex },
            { mode: 'resize-edge', edge: 'bottom', x: midX, y: pts[bottomIndex].y, priceIndex: bottomIndex },
            { mode: 'resize-corner', corner: 'bottom-left', x: pts[leftIndex].x, y: pts[bottomIndex].y, timeIndex: leftIndex, priceIndex: bottomIndex },
            { mode: 'resize-edge', edge: 'left', x: pts[leftIndex].x, y: midY, timeIndex: leftIndex },
          ];
          for (const handle of handles) {
            if (Math.hypot(x - handle.x, y - handle.y) <= 14) {
              return { drawingId: d.id, ...handle };
            }
          }
        }

        if (selectedDrawingId === d.id && d.type === 'horizontal' && pts[0]) {
          const paneWidth = container.clientWidth - (chartRef.current?.priceScale('right').width() || 0);
          if (Math.hypot(x - paneWidth / 2, y - pts[0].y) <= 14) {
            return { drawingId: d.id, mode: 'drag-point', pointIndex: 0 };
          }
        } else if (selectedDrawingId === d.id && d.type === 'vertical' && pts[0]) {
          const paneHeight = container.clientHeight - (chartRef.current?.timeScale().height() || 0);
          if (Math.hypot(x - pts[0].x, y - paneHeight / 2) <= 14) {
            return { drawingId: d.id, mode: 'drag-point', pointIndex: 0 };
          }
        }

        if (d.type !== 'rectangle' || selectedDrawingId !== d.id) {
          for (let j = 0; j < pts.length; j++) {
            if (Math.hypot(x - pts[j].x, y - pts[j].y) < HANDLE_TOL) {
              return { drawingId: d.id, mode: 'drag-point', pointIndex: j };
            }
          }
        }
        if (d.type === 'horizontal' && pts[0]) {
          if (Math.abs(y - pts[0].y) < BODY_TOL) return { drawingId: d.id, mode: 'drag-body' };
        } else if (d.type === 'vertical' && pts[0]) {
          if (Math.abs(x - pts[0].x) < BODY_TOL) return { drawingId: d.id, mode: 'drag-body' };
        } else if ((d.type === 'trendline' && pts.length === 2) || (d.type === 'arrow' && pts.length >= 2)) {
          for (let j = 1; j < pts.length; j++) {
            if (distToSegment(x, y, pts[j - 1].x, pts[j - 1].y, pts[j].x, pts[j].y) < BODY_TOL)
              return { drawingId: d.id, mode: 'drag-body' };
          }
        } else if ((d.type === 'rectangle' || d.type === 'fibonacci') && pts.length === 2) {
          const x1 = Math.min(pts[0].x, pts[1].x), x2 = Math.max(pts[0].x, pts[1].x);
          const y1 = Math.min(pts[0].y, pts[1].y), y2 = Math.max(pts[0].y, pts[1].y);
          const onEdge =
            (Math.abs(y - y1) < BODY_TOL && x >= x1 - BODY_TOL && x <= x2 + BODY_TOL) ||
            (Math.abs(y - y2) < BODY_TOL && x >= x1 - BODY_TOL && x <= x2 + BODY_TOL) ||
            (Math.abs(x - x1) < BODY_TOL && y >= y1 - BODY_TOL && y <= y2 + BODY_TOL) ||
            (Math.abs(x - x2) < BODY_TOL && y >= y1 - BODY_TOL && y <= y2 + BODY_TOL);
          const inside = x >= x1 && x <= x2 && y >= y1 && y <= y2;
          if (onEdge || inside) return { drawingId: d.id, mode: 'drag-body' };
        }
      }
      return null;
    };

    const detectTradeHit = (x, y) => {
      if (!seriesRef.current) return null;
      const state = useStore.getState();
      const PIXEL_TOL = 14;
      const candidates = [];
      const addLevel = (tool, target, id, type, rawPrice) => {
        if (rawPrice == null) return;
        // Active position entries are fixed after triggering; only SL/TP move.
        const price = Number(rawPrice);
        const lineY = seriesRef.current.priceToCoordinate(price);
        if (!Number.isFinite(price) || lineY == null || !Number.isFinite(lineY)) return;
        candidates.push({
          target,
          ...(target === 'position' ? { positionId: id } : target === 'pending' ? { orderId: id } : {}),
          type, price, lineY,
        });
      };
      (state.positions || []).forEach(pos => {
        addLevel(pos, 'position', pos.id, 'sl', pos.sl);
        addLevel(pos, 'position', pos.id, 'tp', pos.tp);
      });
      (state.pendingOrders || []).forEach(order => {
        addLevel(order, 'pending', order.id, 'entry', order.entryPrice);
        addLevel(order, 'pending', order.id, 'sl', order.sl);
        addLevel(order, 'pending', order.id, 'tp', order.tp);
      });
      if (state.draftPosition) {
        const draft = state.draftPosition;
        addLevel(draft, 'draft', null, 'entry', draft.entry);
        addLevel(draft, 'draft', null, 'sl', draft.sl);
        addLevel(draft, 'draft', null, 'tp', draft.tp);
      }
      if (!candidates.length) return null;
      let closest = null;
      let closestDist = Infinity;
      for (const candidate of candidates) {
        const distance = Math.abs(y - candidate.lineY);
        if (distance < closestDist) {
          closestDist = distance;
          closest = candidate;
        }
      }
      return closestDist <= PIXEL_TOL ? closest : null;
    };

    const getLocalXY = (e) => {
      const rect = container.getBoundingClientRect();
      // PointerEvent coordinates are viewport CSS pixels, while Lightweight
      // Charts uses the chart element's untransformed layout coordinates.
      // Convert through the rendered/layout-size ratio so drawing stays
      // attached to the cursor even if a parent layout scales the chart.
      const scaleX = rect.width > 0 ? container.clientWidth / rect.width : 1;
      const scaleY = rect.height > 0 ? container.clientHeight / rect.height : 1;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY,
      };
    };

    const resetTapTimer = () => { lastTapRef.current = { time: 0, x: 0, y: 0 }; };
    const tradeKey = (t) => `${t.target}:${t.positionId ?? t.orderId}:${t.type}`;

    // Preserve the exact point where the user grabbed a handle. Without this
    // offset, clicking anywhere inside the generous hit area immediately moves
    // the handle to the cursor and makes the drawing appear to jump.
    const getDrawingGrabOffset = (hit, drawing, x, y) => {
      if (!hit || !drawing || !['drag-point', 'resize-corner', 'resize-edge'].includes(hit.mode)) {
        return { x: 0, y: 0 };
      }
      let handleXY = Number.isFinite(hit.x) && Number.isFinite(hit.y)
        ? { x: hit.x, y: hit.y }
        : Number.isInteger(hit.pointIndex)
          ? pointToXY(drawing.points[hit.pointIndex])
          : null;

      if (drawing.type === 'horizontal' && handleXY) {
        handleXY = { x, y: handleXY.y };
      } else if (drawing.type === 'vertical' && handleXY) {
        handleXY = { x: handleXY.x, y };
      }
      return handleXY
        ? { x: x - handleXY.x, y: y - handleXY.y }
        : { x: 0, y: 0 };
    };

    const handlePointerDown = (e) => {
      if (e.button === 2) return;
      activePointersRef.current.add(e.pointerId);

      if (activePointersRef.current.size > 1) {
        resetTapTimer();
        dragRef.current = null;
        return;
      }

      const state = useStore.getState();
      const { x, y } = getLocalXY(e);
      touchDownPosRef.current = { x, y };

      // Keep price-scale gestures native: clicking or dragging the Y-axis must never hit-select a drawing.
      const chartBounds = container.getBoundingClientRect();
      const priceScaleWidth = chartRef.current?.priceScale('right').width() || 0;
      if (priceScaleWidth > 0 && e.clientX >= chartBounds.right - priceScaleWidth - 2) {
        resetTapTimer();
        return;
      }

      if (state.isPencilMode) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        currentPencilRef.current = {
          color: state.pencilColor,
          points: [xyToPoint(x, y)].filter(Boolean),
          lastScreen: { x, y },
        };
        try { container.setPointerCapture(e.pointerId); } catch (error) {}
        scheduleDrawRef.current();
        return;
      }

      if (state.activeDrawingTool) {
        const point = xyToPoint(x, y);
        if (!point) return;
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        const tool = state.activeDrawingTool;

        if (tool === 'arrow') {
          const now = Date.now();
          const previousTap = lastTapRef.current;
          const isArrowDoubleClick = previousTap.time > 0 &&
            now - previousTap.time <= 400 &&
            Math.hypot(x - previousTap.x, y - previousTap.y) <= 14;
          const fixedPoints = draftRef.current?.fixedPoints || [];
          if (!fixedPoints.length) {
            draftRef.current = { type: 'arrow', fixedPoints: [point], points: [point, point] };
            lastTapRef.current = { time: now, x, y };
          } else if (isArrowDoubleClick) {
            const finalPoints = [...fixedPoints];
            const last = finalPoints[finalPoints.length - 1];
            if (Math.hypot(x - lastTapRef.current.x, y - lastTapRef.current.y) > 3) finalPoints.push(point);
            if (finalPoints.length >= 2) safeAddDrawing(state, { type: 'arrow', points: finalPoints });
            draftRef.current = null;
            lastTapRef.current = { time: 0, x: 0, y: 0 };
            state.setActiveDrawingTool(null);
          } else {
            const last = fixedPoints[fixedPoints.length - 1];
            if (Math.hypot(x - lastTapRef.current.x, y - lastTapRef.current.y) > 3) fixedPoints.push(point);
            draftRef.current = { type: 'arrow', fixedPoints, points: [...fixedPoints, point] };
            lastTapRef.current = { time: now, x, y };
          }
          scheduleDrawRef.current();
          return;
        }

        if (tool === 'text') {
          setTextInput({ x, y, time: point.time, price: point.price, value: '' });
          return;
        }

        if (tool === 'horizontal' || tool === 'vertical') {
          safeAddDrawing(state, { type: tool, points: [point] });
          state.setActiveDrawingTool(null);
          return;
        }
        if (draftRef.current && !dragDrawRef.current) {
          safeAddDrawing(state, {
            type: draftRef.current.type,
            points: [draftRef.current.points[0], point],
          });
          draftRef.current = null;
          state.setActiveDrawingTool(null);
          return;
        }
        dragDrawRef.current = { tool, startPoint: point };
        draftRef.current = { type: tool, points: [point, point] };
        return;
      }

      if (state.isDrawingMode && seriesRef.current) {
        const price = seriesRef.current.coordinateToPrice(y);
        if (price != null) {
          const placingStop = state.drawingStep === 'sl';
          const placingTarget = state.drawingStep === 'tp';
          const stepBefore = state.drawingStep;
          state.setDraftPrice(price);
          const updated = useStore.getState();
          if (updated.drawingStep === stepBefore) {
            const side = updated.drawingSide || updated.draftPosition?.type || 'buy';
            const message = stepBefore === 'sl'
              ? (side === 'buy' ? 'For a LONG position, place Stop Loss below the Entry.' : 'For a SHORT position, place Stop Loss above the Entry.')
              : (side === 'buy' ? 'For a LONG position, place Take Profit above the Entry.' : 'For a SHORT position, place Take Profit below the Entry.');
            window.dispatchEvent(new CustomEvent('tradepast:placement-toast', { detail: { message } }));
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
            return;
          }
          if (stepBefore === 'entry') {
            state.updateDraftPosition({ entryTime: xyToPoint(x, y)?.time ?? null });
          } else if (placingStop) {
            // Invalid SL levels are rejected by the store. Keep drawing mode
            // active so the user can choose a valid level instead.
            if (updated.drawingStep === 'sl') {
              e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
              return;
            }
            const side = updated.drawingSide || updated.draftPosition?.type || 'buy';
            const entry = Number(updated.draftPosition?.entry);
            const stop = Number(updated.draftPosition?.sl);
            // Replay execution is driven by the current underlying candle.
            // currentIndex indexes rawData (the source 1-minute candles), not displayData.
            const market = Number(updated.rawData?.[updated.currentIndex]?.close);
            const isStop = Number.isFinite(entry) && Number.isFinite(market) && (side === 'buy' ? entry > market : entry < market);
            const risk = Math.abs(entry - stop);
            const target = side === 'buy' ? entry + risk * 2 : entry - risk * 2;
            useStore.setState({
              isDrawingMode: false,
              drawingStep: null,
              draftPosition: updated.draftPosition ? { ...updated.draftPosition, tp: target, orderType: isStop ? 'stop' : 'limit' } : null,
            });
          }
          e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        }
        return;
      }

      const now = Date.now();
      const last = lastTapRef.current;
      const isDoubleTap = (now - last.time) < DOUBLE_TAP_TIME 
                       && Math.hypot(x - last.x, y - last.y) < DOUBLE_TAP_DIST;

      const drawingHit = hitTestDrawings(x, y);
      const tradeHit = !drawingHit ? detectTradeHit(x, y) : null;
      const tradeBodyHit = null;
      const sel = selectedItemRef.current;
      const tradeTargetMatches = (item, hit) => !!item && item.type === 'trade' &&
        item.target === hit.target &&
        (hit.target === 'position' ? item.positionId === hit.positionId :
          hit.target === 'pending' ? item.orderId === hit.orderId : true);

      // Once the position box has been selected with a double-click, a single
      // click-drag on one of its levels edits that level. Entry is intentionally
      // absent from live-position hit testing, so it cannot move after trigger.
      if (tradeHit) {
        // A level grab always starts a drag, even if the user has not selected
        // the tool first. This avoids a dead first click and makes the colored
        // entry/SL/TP boundaries reliably editable.
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
        const toolSelection = {
          type: 'trade',
          key: `${tradeHit.target}:${tradeHit.positionId ?? tradeHit.orderId ?? 'draft'}:tool`,
          target: tradeHit.target,
          positionId: tradeHit.positionId,
          orderId: tradeHit.orderId,
          lineType: tradeHit.type,
        };
        selectedItemRef.current = toolSelection;
        setSelectedItem(toolSelection);
        dragRef.current = { type: 'trade', data: tradeHit };
        lockChart(true);
        try { container.setPointerCapture(e.pointerId); } catch (error) {}
        return;
      }

      if (tradeBodyHit) {
        if (isDoubleTap) {
          e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
          resetTapTimer();
          const toolSelection = {
            type: 'trade',
            key: `${tradeBodyHit.target}:${tradeBodyHit.positionId ?? tradeBodyHit.orderId ?? 'draft'}:tool`,
            target: tradeBodyHit.target,
            positionId: tradeBodyHit.positionId,
            orderId: tradeBodyHit.orderId,
            lineType: 'tool',
          };
          selectedItemRef.current = toolSelection;
          setSelectedItem(toolSelection);
          lockChart(true);
        } else {
          lastTapRef.current = { time: now, x, y };
        }
        return;
      }

      // Rectangles can be moved directly from their filled interior with a
      // single click-drag. Corner hits on an already-selected rectangle are
      // still handled by the selected-item path below as resize-corner.
      if (drawingHit?.mode === 'drag-body') {
        const hitDrawing = state.drawings.find(d => d.id === drawingHit.drawingId);
        if (hitDrawing?.type === 'rectangle') {
          const point = xyToPoint(x, y);
          if (point) {
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
            snapshotDrawings();
            const drawingSelection = { type: 'drawing', id: hitDrawing.id };
            selectedItemRef.current = drawingSelection;
            setSelectedItem(drawingSelection);
            dragRef.current = {
              type: 'drawing',
              drawingType: hitDrawing.type,
              ...drawingHit,
              startMouse: point,
              startScreen: { x, y },
              originalPoints: hitDrawing.points.map(p => ({ ...p })),
            };
            lockChart(true);
            try { container.setPointerCapture(e.pointerId); } catch (error) {}
            lastTapRef.current = { time: now, x, y };
            return;
          }
        }
      }

      if (sel) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();

        if (isDoubleTap) {
          resetTapTimer();
          if (drawingHit && drawingHit.drawingId !== sel.id) {
            setSelectedItem({ type: 'drawing', id: drawingHit.drawingId });
            lockChart(true);
          } else if (tradeHit && sel.type !== 'trade') {
            setSelectedItem({
              type: 'trade',
              key: tradeKey(tradeHit),
              price: tradeHit.price,
              target: tradeHit.target,
              positionId: tradeHit.positionId,
              orderId: tradeHit.orderId,
              lineType: tradeHit.type,
            });
            lockChart(true);
          } else {
            setSelectedItem(null);
            lockChart(false);
          }
          return;
        }

        lastTapRef.current = { time: now, x, y };

        if (sel.type === 'drawing') {
          if (drawingHit && drawingHit.drawingId === sel.id) {
            const drawing = state.drawings.find(d => d.id === sel.id);
            const point = xyToPoint(x, y);
            if (drawing && point) {
              snapshotDrawings();
              dragRef.current = {
                type: 'drawing',
                drawingType: drawing.type,
                ...drawingHit,
                grabOffset: getDrawingGrabOffset(drawingHit, drawing, x, y),
                startMouse: point,
                startScreen: { x, y },
                originalPoints: drawing.points.map(p => ({ ...p })),
              };
              try { container.setPointerCapture(e.pointerId); } catch (error) {}
            }
          }
        } else if (sel.type === 'trade') {
          if (tradeHit && tradeKey(tradeHit) === sel.key) {
            dragRef.current = { type: 'trade', data: tradeHit };
          }
        }
        return;
      }

      // An unselected text label remains unselected on a single press so a
      // double-click can select it. Single-click dragging still works.
      if (drawingHit && !isDoubleTap) {
        const hitDrawing = state.drawings.find(d => d.id === drawingHit.drawingId);
        if (hitDrawing?.type === 'text') {
          const point = xyToPoint(x, y);
          if (point) {
            e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
            snapshotDrawings();
            dragRef.current = {
              type: 'drawing',
              ...drawingHit,
              startMouse: point,
              originalPoints: hitDrawing.points.map(p => ({ ...p })),
            };
            lastTapRef.current = { time: now, x, y };
            return;
          }
        }
      }

      if (isDoubleTap) {
        resetTapTimer();

        if (drawingHit) {
          e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
          lockChart(true);
          setSelectedItem({ type: 'drawing', id: drawingHit.drawingId });
          return;
        }

        if (tradeHit) {
          e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
          lockChart(true);
          setSelectedItem({
            type: 'trade',
            key: tradeKey(tradeHit),
            price: tradeHit.price,
            target: tradeHit.target,
            positionId: tradeHit.positionId,
            orderId: tradeHit.orderId,
            lineType: tradeHit.type,
          });
          return;
        }
        return;
      }

      lastTapRef.current = { time: now, x, y };
    };

    const handlePointerMove = (e) => {
      const state = useStore.getState();
      const { x, y } = getLocalXY(e);

      const chartRect = container.getBoundingClientRect();
      const priceAxisWidth = chartRef.current?.priceScale('right').width() || 0;
      if (priceAxisWidth > 0 && e.clientX >= chartRect.right - priceAxisWidth - 8) {
        scheduleDrawRef.current();
      }
      if (state.isPencilMode && currentPencilRef.current) {
        e.preventDefault();
        const stroke = currentPencilRef.current;
        const samples = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
        for (const sample of samples) {
          const local = getLocalXY(sample);
          if (Math.hypot(local.x - stroke.lastScreen.x, local.y - stroke.lastScreen.y) < 2) continue;
          const marketPoint = xyToPoint(local.x, local.y);
          if (marketPoint) {
            stroke.points.push(marketPoint);
            stroke.lastScreen = local;
          }
        }
        scheduleDrawRef.current();
        return;
      }

      if (state.activeDrawingTool === 'arrow' && draftRef.current?.fixedPoints?.length) {
        const point = xyToPoint(x, y);
        if (point) {
          draftRef.current = {
            ...draftRef.current,
            points: [...draftRef.current.fixedPoints, point],
          };
          scheduleDrawRef.current();
        }
        container.style.cursor = 'crosshair';
        return;
      }

      if (activePointersRef.current.size > 1) return;

      const dx = x - touchDownPosRef.current.x;
      const dy = y - touchDownPosRef.current.y;
      if (activePointersRef.current.size === 1 && Math.hypot(dx, dy) > 25) resetTapTimer();

      if (dragRef.current) {
        e.preventDefault();
        const drag = dragRef.current;
        if (drag.type === 'trade') {
          const price = seriesRef.current?.coordinateToPrice(y);
          if (price != null && Number.isFinite(price)) {
            const d = drag.data;
            if (d.target === 'position') {
              if (d.type === 'sl') state.updatePositionSl(d.positionId, price);
              else if (d.type === 'tp') state.updatePositionTp(d.positionId, price);
            } else if (d.target === 'pending') {
              state.updatePendingOrder(d.orderId, d.type, price);
            } else if (d.target === 'draft' && state.draftPosition) {
              if (d.type === 'entry') {
                const delta = price - Number(state.draftPosition.entry);
                state.updateDraftPosition({
                  entry: price,
                  sl: state.draftPosition.sl == null ? null : Number(state.draftPosition.sl) + delta,
                  tp: state.draftPosition.tp == null ? null : Number(state.draftPosition.tp) + delta,
                });
              } else {
                state.updateDraftPosition({ [d.type]: price });
              }
            }
          }
        } else if (drag.type === 'drawing') {
          const isHandleDrag = ['drag-point', 'resize-corner', 'resize-edge'].includes(drag.mode);
          const adjustedX = isHandleDrag ? x - (drag.grabOffset?.x || 0) : x;
          const adjustedY = isHandleDrag ? y - (drag.grabOffset?.y || 0) : y;
          let point = xyToPoint(adjustedX, adjustedY);
          if (point) {
            const shiftSnap = e.shiftKey && drag.drawingType === 'trendline';
            if (drag.mode === 'drag-point') {
              if (shiftSnap && drag.originalPoints.length === 2) {
                // Shift constrains a trendline endpoint to the nearest chart axis:
                // horizontal (same price) or vertical (same timestamp).
                const anchorIndex = drag.pointIndex === 0 ? 1 : 0;
                const anchor = drag.originalPoints[anchorIndex];
                const anchorXY = pointToXY(anchor);
                if (anchorXY) {
                  const dx = adjustedX - anchorXY.x;
                  const dy = adjustedY - anchorXY.y;
                  point = xyToPoint(Math.abs(dx) >= Math.abs(dy) ? adjustedX : anchorXY.x,
                                    Math.abs(dx) >= Math.abs(dy) ? anchorXY.y : adjustedY) || point;
                }
              }
              const newPoints = drag.originalPoints.map((p, i) => i === drag.pointIndex ? point : p);
              state.updateDrawing(drag.drawingId, newPoints);
            } else if (drag.mode === 'resize-corner' && drag.drawingType === 'rectangle' &&
                       drag.originalPoints.length === 2) {
              const newPoints = drag.originalPoints.map(p => ({ ...p }));
              newPoints[drag.timeIndex] = { ...newPoints[drag.timeIndex], time: point.time };
              newPoints[drag.priceIndex] = { ...newPoints[drag.priceIndex], price: point.price };
              state.updateDrawing(drag.drawingId, newPoints);
            } else if (drag.mode === 'resize-edge' && drag.drawingType === 'rectangle' &&
                       drag.originalPoints.length === 2) {
              const newPoints = drag.originalPoints.map(p => ({ ...p }));
              if (drag.edge === 'top' || drag.edge === 'bottom') {
                newPoints[drag.priceIndex] = { ...newPoints[drag.priceIndex], price: point.price };
              } else if (drag.edge === 'left' || drag.edge === 'right') {
                newPoints[drag.timeIndex] = { ...newPoints[drag.timeIndex], time: point.time };
              }
              state.updateDrawing(drag.drawingId, newPoints);
            } else if (drag.mode === 'drag-body') {
              let dTime = point.time - drag.startMouse.time;
              let dPrice = point.price - drag.startMouse.price;
              if (shiftSnap && drag.startScreen) {
                // For whole-line moves, Shift locks the translation to X or Y.
                const dx = x - drag.startScreen.x;
                const dy = y - drag.startScreen.y;
                if (Math.abs(dx) >= Math.abs(dy)) dPrice = 0;
                else dTime = 0;
              }
              const newPoints = drag.originalPoints.map(p => ({
                time: p.time + dTime,
                price: p.price + dPrice,
              }));
              state.updateDrawing(drag.drawingId, newPoints);
            }
          }
        }
        return;
      }

      if (dragDrawRef.current && draftRef.current) {
        let point = xyToPoint(x, y);
        if (point && e.shiftKey && dragDrawRef.current.tool === 'trendline') {
          const anchor = dragDrawRef.current.startPoint;
          const anchorXY = pointToXY(anchor);
          if (anchorXY) {
            const dx = x - anchorXY.x;
            const dy = y - anchorXY.y;
            point = xyToPoint(Math.abs(dx) >= Math.abs(dy) ? x : anchorXY.x,
                              Math.abs(dx) >= Math.abs(dy) ? anchorXY.y : y) || point;
          }
        }
        if (point) {
          draftRef.current = {
            ...draftRef.current,
            points: [dragDrawRef.current.startPoint, point],
          };
          scheduleDrawRef.current();
        }
        container.style.cursor = 'crosshair';
        return;
      }

      const selected = selectedItemRef.current;
      if (selected?.type === 'drawing') {
        const selectedDrawing = state.drawings.find(d => d.id === selected.id);
        if (selectedDrawing?.type === 'rectangle') {
          const hit = hitTestDrawings(x, y);
          if (hit?.drawingId === selected.id && hit.mode === 'resize-corner') {
            container.style.cursor = hit.corner === 'top-left' || hit.corner === 'bottom-right'
              ? 'nwse-resize' : 'nesw-resize';
          } else if (hit?.drawingId === selected.id && hit.mode === 'resize-edge') {
            container.style.cursor = hit.edge === 'top' || hit.edge === 'bottom'
              ? 'ns-resize' : 'ew-resize';
          } else if (hit?.drawingId === selected.id) {
            container.style.cursor = 'move';
          } else {
            container.style.cursor = 'default';
          }
        }
      } else if (state.activeDrawingTool || state.isDrawingMode || state.isPencilMode) {
        container.style.cursor = 'crosshair';
      }
    };

    const handlePointerUp = (e) => {
      const state = useStore.getState();
      activePointersRef.current.delete(e.pointerId);

      if (state.isPencilMode && currentPencilRef.current) {
        const stroke = currentPencilRef.current;
        const { x, y } = getLocalXY(e);
        if (Math.hypot(x - stroke.lastScreen.x, y - stroke.lastScreen.y) >= 1) {
          const finalPoint = xyToPoint(x, y);
          if (finalPoint) stroke.points.push(finalPoint);
        }
        currentPencilRef.current = null;
        if (stroke.points.length > 1) {
          delete stroke.lastScreen;
          useStore.getState().addPencilStroke(stroke);
        }
        scheduleDrawRef.current();
        return;
      }

      const completedTradeDrag = dragRef.current?.type === 'trade';
      dragRef.current = null;
      if (completedTradeDrag) {
        setSelectedItem(null);
        lockChart(false);
      }

      if (dragDrawRef.current && draftRef.current) {
        const pts = draftRef.current.points;
        const p1 = pointToXY(pts[0]);
        const p2 = pointToXY(pts[1]);
        const moved = p1 && p2 && Math.hypot(p1.x - p2.x, p1.y - p2.y) > 10;
        if (moved) {
          safeAddDrawing(state, {
            type: draftRef.current.type,
            points: draftRef.current.points,
          });
          draftRef.current = null;
          state.setActiveDrawingTool(null);
        }
        dragDrawRef.current = null;
      }
    };

    const handleTouchStart = (e) => {
      if (e.touches.length !== 1) return;
      const state = useStore.getState();
      if (state.isPencilMode) return;
      if (selectedItemRef.current || textInput) {
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
      }
    };

    const handleOverlayWheel = () => scheduleDrawRef.current();

    const handleContextMenu = (e) => {
      const state = useStore.getState();
      if (state.activeDrawingTool || state.isPencilMode) return;
      const { x, y } = getLocalXY(e);
      const hit = hitTestDrawings(x, y);
      if (hit) {
        e.preventDefault();
        state.removeDrawing(hit.drawingId);
      }
    };

    container.addEventListener('touchstart', handleTouchStart, { capture: true, passive: false });
    container.addEventListener('pointerdown', handlePointerDown, true);
    container.addEventListener('contextmenu', handleContextMenu);
    container.addEventListener('wheel', handleOverlayWheel, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: false });
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      container.removeEventListener('touchstart', handleTouchStart, { capture: true });
      container.removeEventListener('pointerdown', handlePointerDown, true);
      container.removeEventListener('contextmenu', handleContextMenu);
      container.removeEventListener('wheel', handleOverlayWheel);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [xyToPoint, pointToXY, lockChart, snapshotDrawings, timeToX, textInput]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName))) return;
      const state = useStore.getState();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        state.undoDrawings();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        state.redoDrawings();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedItemRef.current?.type === 'drawing') {
        e.preventDefault();
        state.removeDrawing(selectedItemRef.current.id);
        setSelectedItem(null);
        lockChart(false);
        return;
      }
      if (e.key === 'Escape') {
        draftRef.current = null;
        lastTapRef.current = { time: 0, x: 0, y: 0 };
        dragDrawRef.current = null;
        setSelectedItem(null);
        setTextInput(null);
        lockChart(false);
        if (state.activeDrawingTool) state.setActiveDrawingTool(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lockChart]);

  useEffect(() => { draftRef.current = null; dragDrawRef.current = null; }, [activeDrawingTool]);

  // A new replay session / explicit recenter must be hidden until its
  // measured viewport has been centered. useLayoutEffect prevents one paint
  // with the previous session's left-pinned range.
  useLayoutEffect(() => {
    setStartupViewReady(false);
  }, [recenterToken]);

  const visibleData = useMemo(() => {
    if (!rawData[currentIndex]) return [];
    if (Number(timeframe) <= 1) return rawData.slice(0, currentIndex + 1);

    // Show all completed chart-timeframe candles plus the currently forming
    // candle aggregated only from 1m bars reached by the replay cursor.
    const currentBucket = getTimeframeBucketStart(rawData[currentIndex].time, timeframe);
    let lo = 0, hi = displayData.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (Number(displayData[mid].time) < currentBucket) lo = mid + 1;
      else hi = mid;
    }
    const completed = displayData.slice(0, lo);

    let firstInBucket = currentIndex;
    while (firstInBucket > 0 &&
      getTimeframeBucketStart(rawData[firstInBucket - 1].time, timeframe) === currentBucket) {
      firstInBucket--;
    }
    const forming = aggregateData(rawData.slice(firstInBucket, currentIndex + 1), timeframe);
    if (forming.length) completed.push(forming[forming.length - 1]);
    return completed;
  }, [displayData, rawData, currentIndex, timeframe]);

  // Use the exact final candle from the data rendered on the chart. Reading
  // visibleDataRef here caused a one-render lag because that ref is updated by
  // the data effect below, so the dotted last-price line could keep the prior
  // candle's color when the latest candle changed direction.
  useEffect(() => {
    const candle = visibleData[visibleData.length - 1];
    const isUp = candle ? Number(candle.close) >= Number(candle.open) : true;
    const currentColor = isUp ? theme.upBody : theme.downBody;
    const options = {
      priceLineVisible: chartOptions?.lastPriceLineVisible !== false,
      priceLineColor: currentColor,
      priceLineStyle: LineStyle.Dotted,
      priceLineWidth: 1,
      lastValueVisible: true,
    };
    try {
      seriesRef.current?.applyOptions(options);
      lineSeriesRef.current?.applyOptions({ ...options, priceLineColor: currentColor });
    } catch (e) {}
  }, [chartOptions?.lastPriceLineVisible, visibleData, theme]);

  useEffect(() => {
    if (!seriesRef.current || !lineSeriesRef.current || !chartRef.current) return;
    if (visibleData.length === 0) {
      try {
        seriesRef.current.setData([]);
        lineSeriesRef.current.setData([]);
      } catch (e) {}
      visibleDataRef.current = [];
      lastRenderedDataRef.current = [];
      return;
    }
    
    const timeScale = chartRef.current.timeScale();
    const tfChanged = lastTimeframeRef.current !== timeframe;
    const jumpChanged = lastRecenterRef.current !== recenterToken;
    
    visibleDataRef.current = visibleData;
    const previous = lastRenderedDataRef.current;
    const firstDataLoad = previous.length === 0;
    const canAppend = !tfChanged && !jumpChanged && previous.length > 0 &&
      visibleData.length >= previous.length &&
      visibleData[0]?.time === previous[0]?.time &&
      visibleData[previous.length - 1]?.time === previous[previous.length - 1]?.time;

    if (canAppend) {
      const start = Math.max(0, previous.length - 1);
      for (let i = start; i < visibleData.length; i++) {
        const candle = visibleData[i];
        seriesRef.current.update(candle);
        lineSeriesRef.current.update({ time: candle.time, value: candle.close });
      }
    } else {
      seriesRef.current.setData(visibleData);
      lineSeriesRef.current.setData(visibleData.map(d => ({ time: d.time, value: d.close })));
    }
    lastRenderedDataRef.current = visibleData;

    if (tfChanged || jumpChanged || firstDataLoad) {
      try {
        const container = chartContainerRef.current;
        const chartWidth = container ? container.clientWidth : 800;
        const priceAxisW = chartRef.current.priceScale('right').width();
        const paneWidth = Math.max(100, chartWidth - priceAxisW);
        const len = visibleData.length;

        if (firstDataLoad || jumpChanged) {
          // On startup/new backtest, show the complete preceding broker day
          // as chart context. Market-day boundaries follow the app's UTC+3 clock.
          const lastTime = Number(visibleData[len - 1]?.time);
          const marketDayStart = Math.floor((lastTime + 3 * 3600) / 86400) * 86400 - 3 * 3600;
          const contextDayStart = marketDayStart - 86400;
          let lo = 0, hi = len;
          while (lo < hi) {
            const mid = Math.floor((lo + hi) / 2);
            if (Number(visibleData[mid]?.time) < contextDayStart) lo = mid + 1;
            else hi = mid;
          }

          // Fit one full market day into the available chart width while
          // preserving a small right-side breathing space after the cursor.
          const contextBars = Math.max(1, len - lo);
          const rightPadding = Math.max(4, Math.round(contextBars * 0.04));
          const barSpacing = Math.max(0.8, paneWidth / (contextBars + rightPadding));
          timeScale.applyOptions({
            barSpacing,
            rightOffset: rightPadding,
            fixLeftEdge: false,
            fixRightEdge: false,
          });
          timeScale.setVisibleLogicalRange({
            from: lo,
            to: len - 1 + rightPadding,
          });
        } else {
          const targetBarSpacing = 6;
          const visibleBars = Math.max(20, Math.floor(paneWidth / targetBarSpacing));
          const halfBars = Math.floor(visibleBars / 2);
          timeScale.applyOptions({
            barSpacing: targetBarSpacing,
            rightOffset: halfBars,
            fixLeftEdge: false,
            fixRightEdge: false,
          });
          timeScale.setVisibleLogicalRange({
            from: len - 1 - halfBars,
            to: len - 1 + halfBars,
          });
        }

        chartRef.current.priceScale('right').applyOptions({ autoScale: true });
      } catch (e) {
        try { timeScale.fitContent(); } catch (e2) {}
      }
    }

    lastTimeframeRef.current = timeframe;
    lastRecenterRef.current = recenterToken;
  }, [visibleData, timeframe, recenterToken, chartReady]);

  useEffect(() => {
    if (!seriesRef.current) return;
    let rafId;
    const update = () => {
      if (seriesRef.current) {
        const axisWidth = chartRef.current?.priceScale('right').width() || 0;
        const paneWidth = Math.max(0, (chartContainerRef.current?.clientWidth || 0) - axisWidth);
        const paneHeight = chartContainerRef.current?.clientHeight || 0;
        const measureCanvas = document.createElement('canvas');
        const measureCtx = measureCanvas.getContext('2d');
        if (measureCtx) measureCtx.font = '500 10px Arial';

        // Keep the circular minus controls beside the matching right-edge trade
        // labels. Their X positions use the same text measurement and badge
        // geometry as the canvas renderer above, so they stay aligned on resize.
        const buildActionPositions = (tool, target, id) => {
          if (!tool || !seriesRef.current) return [];
          const entry = Number(target === 'draft' ? tool.entry : tool.entryPrice);
          if (!Number.isFinite(entry)) return [];
          const size = Math.max(0, Number(tool.size) || 0);
          const formatSize = size.toLocaleString('en-US', { maximumFractionDigits: 3 });
          const rrrValue = calcRRR(entry, tool.sl, tool.tp);
          const rrrText = rrrValue == null ? 'RRR —' : `RRR 1:${Number(rrrValue).toFixed(1).replace(/\.0$/, '')}`;
          const multiplier = Number(getPnlMultiplier(tool.symbol || symbol, contractSpecs)) || 1;
          const long = tool.type === 'buy';
          const pnlAt = price => (long ? Number(price) - entry : entry - Number(price)) * multiplier * size;
          const levels = [
            { level: 'entry', price: entry, text: `${formatSize}  |  ${rrrText} Stop`, side: true },
            ...(tool.sl == null ? [] : [{ level: 'sl', price: Number(tool.sl), text: `${formatSize}  |  ${pnlAt(Number(tool.sl)) >= 0 ? '+' : '-'}${Math.abs(pnlAt(Number(tool.sl))).toFixed(2)} USD` }]),
            ...(tool.tp == null ? [] : [{ level: 'tp', price: Number(tool.tp), text: `${formatSize}  |  ${pnlAt(Number(tool.tp)) >= 0 ? '+' : '-'}${Math.abs(pnlAt(Number(tool.tp))).toFixed(2)} USD` }]),
          ];
          return levels.map(level => {
            const y = seriesRef.current.priceToCoordinate(level.price);
            if (!Number.isFinite(y) || y < -2 || y > paneHeight + 2) return null;
            const badgeWidth = Math.ceil(measureCtx ? measureCtx.measureText(level.text).width : level.text.length * 5.6) + 22;
            const badgeX = Math.max(4, paneWidth - badgeWidth - 4);
            const badgeY = Math.max(2, Math.min(paneHeight - 24, y - 11));
            const sideLabelWidth = level.side ? 46 : 0;
            const gap = 4;
            const x = Math.max(2, badgeX - sideLabelWidth - gap - TRADE_ACTION_SIZE - (level.side ? 0 : 2));
            return { id: target === 'draft' ? level.level : id, level: level.level, y: badgeY + 11, x };
          }).filter(Boolean);
        };

        const pendPos = pendingOrders.flatMap(order => buildActionPositions(order, 'pending', order.id));
        const posBtn = positions.flatMap(position => buildActionPositions(position, 'position', position.id));
        const draftLevels = draftPosition && draftPosition.entry != null
          ? buildActionPositions(draftPosition, 'draft', 'draft')
          : [];
        setPendingBtnPos(prev => {
          if (prev.length !== pendPos.length) return pendPos;
          for (let i = 0; i < prev.length; i++) {
            if (prev[i].id !== pendPos[i].id || prev[i].level !== pendPos[i].level || Math.abs(prev[i].y - pendPos[i].y) > 0.5 || prev[i].x !== pendPos[i].x) return pendPos;
          }
          return prev;
        });
        setPositionBtnPos(prev => {
          if (prev.length !== posBtn.length) return posBtn;
          for (let i = 0; i < prev.length; i++) {
            if (prev[i].id !== posBtn[i].id || prev[i].level !== posBtn[i].level || Math.abs(prev[i].y - posBtn[i].y) > 0.5 || prev[i].x !== posBtn[i].x) return posBtn;
          }
          return prev;
        });
        setDraftLevelBtnPos(prev => {
          if (prev.length !== draftLevels.length) return draftLevels;
          for (let i = 0; i < prev.length; i++) {
            if (prev[i].id !== draftLevels[i].id || Math.abs(prev[i].y - draftLevels[i].y) > 0.5 || prev[i].x !== draftLevels[i].x) return draftLevels;
          }
          return prev;
        });
      }
      rafId = requestAnimationFrame(update);
    };
    update();
    return () => cancelAnimationFrame(rafId);
  }, [pendingOrders, positions, draftPosition]);

  // Entry, SL and TP are displayed only inside the position-tool box.
  // Do not create native price lines: they stretch across the entire chart.
  useEffect(() => {
    if (!seriesRef.current) return;
    linesRef.current.forEach(line => seriesRef.current.removePriceLine(line));
    linesRef.current = [];
  }, [positions, pendingOrders, draftPosition]);

  const commitText = () => {
    if (!textInput || cancelTextEditRef.current) { cancelTextEditRef.current = false; return; }
    const { time, price, value, id } = textInput;
    const state = useStore.getState();
    if (value.trim()) {
      if (id) {
        state.updateDrawing(id, { text: value.trim() });
      } else {
        safeAddDrawing(state, {
          type: 'text',
          points: [{ time, price }],
          text: value.trim(),
          fontSize: 14,
          color: '#ffffff',
          borderColor: '#ffffff',
        });
      }
    }
    setTextInput(null);
    state.setActiveDrawingTool(null);
  };

  const currentCandle = visibleData[visibleData.length - 1] || null;
  const candleClock = currentCandle ? toMarketDate(Number(currentCandle.time)) : null;
  const candleHour = candleClock ? candleClock.getUTCHours() : -1;
  const candleSession = (() => {
    const sessions = [
      { key: 'asian', label: 'Asia' },
      { key: 'london', label: 'London' },
      { key: 'newyork', label: 'New York' },
    ];
    return sessions.find(session => candleHour >= Number(sessionTimes?.[session.key] ?? 0) && candleHour < Number(sessionEndTimes?.[session.key] ?? 0))?.label || 'Outside Sessions';
  })();
  const candleDate = currentCandle ? formatMarketDateTime(Number(currentCandle.time)) : '—';
  const candlePrice = value => Number.isFinite(Number(value)) ? Number(value).toFixed(getPricePrecision(symbol, contractSpecs)) : '—';

  const resetChartView = useCallback(() => {
    const chart = chartRef.current;
    if (!chart || !visibleData.length) return;
    const timeScale = chart.timeScale();
    const width = chartContainerRef.current?.clientWidth || 800;
    const axisWidth = chart.priceScale('right').width();
    const paneWidth = Math.max(120, width - axisWidth);
    const halfBars = Math.max(20, Math.floor(paneWidth / 12));
    const last = visibleData.length - 1;
    const lastCandle = visibleData[last];
    const visiblePrices = visibleData.slice(Math.max(0, last - halfBars), last + 1);
    const high = Math.max(...visiblePrices.map(c => Number(c.high)));
    const low = Math.min(...visiblePrices.map(c => Number(c.low)));
    const center = Number(lastCandle.close);
    const span = Math.max(high - low, Math.abs(center) * 0.0005, 0.0001) * 1.25;
    timeScale.applyOptions({ barSpacing: 6, rightOffset: halfBars, fixLeftEdge: false, fixRightEdge: false });
    timeScale.setVisibleLogicalRange({ from: last - halfBars, to: last + halfBars });
    chart.priceScale('right').applyOptions({ autoScale: false });
    chart.priceScale('right').setVisibleRange({ from: center - span / 2, to: center + span / 2 });
    scheduleDrawRef.current?.();
  }, [visibleData]);

  useEffect(() => {
    const reset = () => resetChartView();
    window.addEventListener('omaxfx:reset-chart', reset);
    window.addEventListener(`omaxfx:reset-chart:${chartId}`, reset);
    return () => {
      window.removeEventListener('omaxfx:reset-chart', reset);
      window.removeEventListener(`omaxfx:reset-chart:${chartId}`, reset);
    };
  }, [resetChartView, chartId]);

  // Keep the chart hidden during startup until its container has completed
  // its first real measurement. Then apply the exact Reset Chart viewport
  // before revealing it, so users never see the temporary left-pinned frame.
  useEffect(() => {
    if (!chartReady || visibleData.length === 0 || startupViewReady) return undefined;
    const container = chartContainerRef.current;
    const chart = chartRef.current;
    if (!container || !chart) return undefined;

    let disposed = false;
    let frameOne = 0;
    let frameTwo = 0;
    const finishInitialLayout = () => {
      if (disposed || startupViewReady) return;
      const rect = container.getBoundingClientRect();
      const timeScaleWidth = chart.timeScale().width();
      if (rect.width < 100 || rect.height < 100 || timeScaleWidth < 100) return;

      frameOne = requestAnimationFrame(() => {
        if (disposed) return;
        // Re-check after the browser has committed the measured chart size.
        const latest = container.getBoundingClientRect();
        if (latest.width < 100 || latest.height < 100) return;
        resetChartView();
        frameTwo = requestAnimationFrame(() => {
          if (!disposed) setStartupViewReady(true);
        });
      });
    };

    const observer = new ResizeObserver(finishInitialLayout);
    observer.observe(container);
    finishInitialLayout();

    return () => {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(frameOne);
      cancelAnimationFrame(frameTwo);
    };
  }, [chartReady, visibleData.length, startupViewReady, resetChartView, recenterToken]);

  useEffect(() => {
    const chart = chartReady ? chartRef.current : null;
    const canvas = crosshairCanvasRef.current;
    const container = chartContainerRef.current;
    if (!chart || !canvas || !container) return undefined;
    let frame = 0;
    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
    };
    const drawCrosshair = (param) => {
      lastCrosshairParamRef.current = param;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const rect = container.getBoundingClientRect();
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, rect.width, rect.height);
        if (!param?.point || param.time == null || param.point.x < 0 || param.point.y < 0) return;
        let paneWidth = rect.width, paneHeight = rect.height;
        try {
          paneWidth -= chart.priceScale('right').width();
          paneHeight -= chart.timeScale().height();
        } catch {}
        const x = param.point.x, y = param.point.y;
        if (x > paneWidth || y > paneHeight) return;
        const candle = param.seriesData?.get(seriesRef.current) || param.seriesData?.get(lineSeriesRef.current);
        const price = Number(candle?.close ?? candle?.value);
        const precision = getPricePrecision(useStore.getState().symbol, useStore.getState().contractSpecs);
        const dateLabel = typeof param.time === 'number' ? formatMarketDateTime(param.time) : '';
        ctx.save();
        ctx.strokeStyle = 'rgba(190,198,210,0.78)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 4]);
        const crosshairOptions = useStore.getState().chartOptions || {};
        if (crosshairOptions.crosshairVerticalVisible) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, paneHeight); ctx.stroke();
        }
        if (crosshairOptions.crosshairHorizontalVisible) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(paneWidth, y); ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.font = '500 9px Arial';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        if (Number.isFinite(price)) {
          const text = price.toFixed(precision);
          ctx.fillStyle = '#374151';
          ctx.fillRect(paneWidth, y - 7, rect.width - paneWidth, 14);
          ctx.fillStyle = '#f9fafb';
          ctx.fillText(text, paneWidth + (rect.width - paneWidth) / 2, y);
        }
        if (dateLabel) {
          const w = Math.ceil(ctx.measureText(dateLabel).width) + 8;
          const axisHeight = Math.max(18, rect.height - paneHeight);
          const left = Math.max(0, Math.min(paneWidth - w, x - w / 2));
          ctx.fillStyle = '#374151';
          ctx.fillRect(left, paneHeight, w, axisHeight);
          ctx.fillStyle = '#f9fafb';
          ctx.fillText(dateLabel, left + w / 2, paneHeight + axisHeight / 2);
        }
        ctx.restore();
      });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    chart.subscribeCrosshairMove(drawCrosshair);
    if (lastCrosshairParamRef.current) drawCrosshair(lastCrosshairParamRef.current);
    return () => {
      cancelAnimationFrame(frame);
      chart.unsubscribeCrosshairMove(drawCrosshair);
      observer.disconnect();
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [chartReady, timeframe, symbol, chartOptions?.crosshairVerticalVisible, chartOptions?.crosshairHorizontalVisible]);

  const selectedRectangleDrawing = selectedItem?.type === 'drawing'
    ? drawings.find(d => d.id === selectedItem.id && d.type === 'rectangle' && d.points?.length === 2)
    : null;
  const selectedFibonacciDrawing = selectedItem?.type === 'drawing'
    ? drawings.find(d => d.id === selectedItem.id && d.type === 'fibonacci' && d.points?.length === 2)
    : null;
  const selectedSimpleDrawing = selectedItem?.type === 'drawing'
    ? drawings.find(d => d.id === selectedItem.id && (
        (d.type === 'trendline' && d.points?.length === 2) ||
        (d.type === 'horizontal' && d.points?.length === 1) ||
        (d.type === 'vertical' && d.points?.length === 1)
      ))
    : null;

  useEffect(() => {
    if ((!selectedRectangleDrawing && !selectedFibonacciDrawing && !selectedSimpleDrawing) || !chartRef.current) return;
    const refreshHandles = () => setDrawingHandleTick(value => value + 1);
    const timeScale = chartRef.current.timeScale();
    const priceScale = chartRef.current.priceScale('right');
    timeScale?.subscribeVisibleLogicalRangeChange(refreshHandles);
    priceScale?.subscribeVisiblePriceRangeChange?.(refreshHandles);
    chartRef.current.subscribeSizeChange?.(refreshHandles);
    window.addEventListener('resize', refreshHandles);
    return () => {
      timeScale?.unsubscribeVisibleLogicalRangeChange(refreshHandles);
      priceScale?.unsubscribeVisiblePriceRangeChange?.(refreshHandles);
      chartRef.current?.unsubscribeSizeChange?.(refreshHandles);
      window.removeEventListener('resize', refreshHandles);
    };
  }, [selectedRectangleDrawing?.id, selectedFibonacciDrawing?.id, selectedSimpleDrawing?.id, chartReady]);

  return (
    <div className="chart-root relative w-full h-full" style={{ backgroundColor: theme.background, visibility: startupViewReady ? 'visible' : 'hidden' }}>
      <div ref={chartContainerRef} className="absolute inset-0 chart-no-touch" style={{ zIndex: 1, backgroundColor: 'transparent', touchAction: 'none', cursor: isPencilMode ? 'crosshair' : 'default' }} />
      {/* Drawings and trade levels must sit above indicator canvases (z-index 80), but below chart controls and panels. */}
      <canvas ref={canvasRef} className="absolute inset-0 pointer-events-none" style={{ width: '100%', height: '100%', zIndex: 120 }} />
      <canvas ref={pencilCanvasRef} className="absolute inset-0 pointer-events-none" style={{ width: '100%', height: '100%', zIndex: 130 }} aria-hidden="true" />
      <canvas ref={crosshairCanvasRef} className="absolute inset-0 pointer-events-none" style={{ width: '100%', height: '100%', zIndex: 25 }} aria-hidden="true" />

      {selectedSimpleDrawing && !isPencilMode && (() => {
        const points = selectedSimpleDrawing.points.map(pointToXY);
        if (points.some(point => !point)) return null;
        const container = chartContainerRef.current;
        const paneWidth = container
          ? container.clientWidth - (chartRef.current?.priceScale('right').width() || 0)
          : 0;
        const paneHeight = container
          ? container.clientHeight - (chartRef.current?.timeScale().height() || 0)
          : 0;
        const handles = selectedSimpleDrawing.type === 'trendline'
          ? points.map((point, index) => ({ key: `endpoint-${index}`, x: point.x, y: point.y, pointIndex: index, cursor: 'move' }))
          : selectedSimpleDrawing.type === 'horizontal'
            ? [{ key: 'middle', x: paneWidth / 2, y: points[0].y, pointIndex: 0, cursor: 'ns-resize' }]
            : [{ key: 'middle', x: points[0].x, y: paneHeight / 2, pointIndex: 0, cursor: 'ew-resize' }];
        return (
          <div className="simple-line-edit-handles" style={{ position: 'absolute', inset: 0, zIndex: 1000, pointerEvents: 'none' }}>
            {handles.map(handle => (
              <button
                key={handle.key}
                type="button"
                aria-label={selectedSimpleDrawing.type === 'trendline' ? `Move trendline endpoint ${handle.pointIndex + 1}` : `Move ${selectedSimpleDrawing.type} line`}
                title="Drag to edit line"
                onPointerDown={e => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = chartContainerRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  const x = e.clientX - rect.left;
                  const y = e.clientY - rect.top;
                  const point = xyToPoint(x, y);
                  if (!point) return;
                  snapshotDrawings();
                  const selection = { type: 'drawing', id: selectedSimpleDrawing.id };
                  selectedItemRef.current = selection;
                  setSelectedItem(selection);
                  lockChart(true);
                  dragRef.current = {
                    type: 'drawing',
                    drawingType: selectedSimpleDrawing.type,
                    drawingId: selectedSimpleDrawing.id,
                    mode: 'drag-point',
                    pointIndex: handle.pointIndex,
                    startMouse: point,
                    startScreen: { x, y },
                    originalPoints: selectedSimpleDrawing.points.map(p => ({ ...p })),
                  };
                  try { chartContainerRef.current?.setPointerCapture(e.pointerId); } catch (error) {}
                }}
                style={{
                  display: 'block',
                  position: 'absolute',
                  left: handle.x,
                  top: handle.y,
                  width: 9,
                  height: 9,
                  transform: 'translate(-50%, -50%)',
                  zIndex: 30,
                  cursor: handle.cursor,
                  background: '#ffffff',
                  border: '1px solid #2563eb',
                  borderRadius: '50%',
                  boxShadow: 'none',
                  outline: 'none',
                  padding: 0,
                  touchAction: 'none',
                  pointerEvents: 'auto',
                }}
              />
            ))}
          </div>
        );
      })()}
      {selectedRectangleDrawing && !isPencilMode && (() => {
        const pts = selectedRectangleDrawing.points.map(pointToXY);
        if (pts.some(point => !point)) return null;
        const leftIndex = pts[0].x <= pts[1].x ? 0 : 1;
        const rightIndex = 1 - leftIndex;
        const topIndex = pts[0].y <= pts[1].y ? 0 : 1;
        const bottomIndex = 1 - topIndex;
        const handles = [
          { key: 'top-left', x: pts[leftIndex].x, y: pts[topIndex].y, mode: 'resize-corner', corner: 'top-left', timeIndex: leftIndex, priceIndex: topIndex, cursor: 'nwse-resize' },
          { key: 'top', x: (pts[0].x + pts[1].x) / 2, y: pts[topIndex].y, mode: 'resize-edge', edge: 'top', priceIndex: topIndex, cursor: 'ns-resize' },
          { key: 'top-right', x: pts[rightIndex].x, y: pts[topIndex].y, mode: 'resize-corner', corner: 'top-right', timeIndex: rightIndex, priceIndex: topIndex, cursor: 'nesw-resize' },
          { key: 'right', x: pts[rightIndex].x, y: (pts[0].y + pts[1].y) / 2, mode: 'resize-edge', edge: 'right', timeIndex: rightIndex, cursor: 'ew-resize' },
          { key: 'bottom-right', x: pts[rightIndex].x, y: pts[bottomIndex].y, mode: 'resize-corner', corner: 'bottom-right', timeIndex: rightIndex, priceIndex: bottomIndex, cursor: 'nwse-resize' },
          { key: 'bottom', x: (pts[0].x + pts[1].x) / 2, y: pts[bottomIndex].y, mode: 'resize-edge', edge: 'bottom', priceIndex: bottomIndex, cursor: 'ns-resize' },
          { key: 'bottom-left', x: pts[leftIndex].x, y: pts[bottomIndex].y, mode: 'resize-corner', corner: 'bottom-left', timeIndex: leftIndex, priceIndex: bottomIndex, cursor: 'nesw-resize' },
          { key: 'left', x: pts[leftIndex].x, y: (pts[0].y + pts[1].y) / 2, mode: 'resize-edge', edge: 'left', timeIndex: leftIndex, cursor: 'ew-resize' },
        ];
        return (
          <div
            className="rectangle-resize-handles"
            style={{ position: 'absolute', inset: 0, zIndex: 1000, pointerEvents: 'none' }}
          >
            {handles.map(handle => (
          <button
            key={handle.key}
            type="button"
            aria-label={`Resize rectangle ${handle.key}`}
            title={`Drag to extend rectangle ${handle.key}`}
            data-handle-tick={drawingHandleTick}
            onPointerDown={e => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              const rect = chartContainerRef.current?.getBoundingClientRect();
              if (!rect) return;
              const x = e.clientX - rect.left;
              const y = e.clientY - rect.top;
              const point = xyToPoint(x, y);
              if (!point) return;
              snapshotDrawings();
              const selection = { type: 'drawing', id: selectedRectangleDrawing.id };
              selectedItemRef.current = selection;
              setSelectedItem(selection);
              lockChart(true);
              dragRef.current = {
                type: 'drawing',
                drawingType: 'rectangle',
                drawingId: selectedRectangleDrawing.id,
                mode: handle.mode,
                edge: handle.edge,
                corner: handle.corner,
                timeIndex: handle.timeIndex,
                priceIndex: handle.priceIndex,
                startMouse: point,
                startScreen: { x, y },
                originalPoints: selectedRectangleDrawing.points.map(p => ({ ...p })),
              };
              try { chartContainerRef.current?.setPointerCapture(e.pointerId); } catch (error) {}
            }}
            style={{
              display: 'block',
              position: 'absolute',
              left: handle.x,
              top: handle.y,
              width: 8,
              height: 8,
              transform: 'translate(-50%, -50%)',
              zIndex: 28,
              cursor: handle.cursor,
              background: '#ffffff',
              border: '1px solid #2563eb',
              borderRadius: 0,
              boxShadow: 'none',
              padding: 0,
              touchAction: 'none',
              pointerEvents: 'auto',
            }}
          />
            ))}
          </div>
        );
      })()}
      {selectedFibonacciDrawing && !isPencilMode && (() => {
        const pts = selectedFibonacciDrawing.points.map(pointToXY);
        if (pts.some(point => !point)) return null;
        // Fibonacci keeps its two original anchors, like a rectangle's two
        // opposite corners. Dragging either square changes that endpoint.
        return (
          <div
            className="fibonacci-resize-handles"
            style={{ position: 'absolute', inset: 0, zIndex: 1000, pointerEvents: 'none' }}
          >
            {pts.map((point, index) => (
              <button
                key={index}
                type="button"
                aria-label={`Resize Fibonacci endpoint ${index + 1}`}
                title={`Drag to resize Fibonacci endpoint ${index + 1}`}
                data-handle-tick={drawingHandleTick}
                onPointerDown={e => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = chartContainerRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  const x = e.clientX - rect.left;
                  const y = e.clientY - rect.top;
                  const point = xyToPoint(x, y);
                  if (!point) return;
                  snapshotDrawings();
                  const selection = { type: 'drawing', id: selectedFibonacciDrawing.id };
                  selectedItemRef.current = selection;
                  setSelectedItem(selection);
                  lockChart(true);
                  dragRef.current = {
                    type: 'drawing',
                    drawingType: 'fibonacci',
                    drawingId: selectedFibonacciDrawing.id,
                    mode: 'drag-point',
                    pointIndex: index,
                    startMouse: point,
                    startScreen: { x, y },
                    originalPoints: selectedFibonacciDrawing.points.map(p => ({ ...p })),
                  };
                  try { chartContainerRef.current?.setPointerCapture(e.pointerId); } catch (error) {}
                }}
                style={{
                  display: 'block',
                  position: 'absolute',
                  left: point.x,
                  top: point.y,
                  width: 8,
                  height: 8,
                  transform: 'translate(-50%, -50%)',
                  zIndex: 29,
                  cursor: 'move',
                  background: '#ffffff',
                  border: '1px solid #2563eb',
                  borderRadius: 0,
                  boxShadow: 'none',
                  padding: 0,
                  touchAction: 'none',
                  pointerEvents: 'auto',
                }}
              />
            ))}
          </div>
        );
      })()}

      {gameStarted && !chartUiPanelsHidden && <div className="live-information-panel absolute top-2 right-[72px] left-auto z-[200] w-[min(230px,calc(100%-5rem))] rounded-lg border border-[#343b49] p-3 text-[9px] leading-4 text-gray-300 shadow-lg pointer-events-auto font-mono" style={{ position: 'absolute', backgroundColor: getOpaquePanelBackground(theme.background), backgroundImage: 'none', opacity: 1, isolation: 'isolate', zIndex: 200 }}>
        <button type="button" onClick={() => setDashboardCollapsed(value => !value)}
          aria-expanded={!dashboardCollapsed}
          className="mb-1 flex w-full items-center justify-between gap-2 rounded text-left hover:text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-blue-500">
          <span className="font-sans text-[11px] font-bold tracking-wide text-gray-100">LIVE INFORMATION</span>
          <span className="flex items-center gap-2">
            <span className="font-sans text-[10px] text-blue-400">{{ 1: '1m', 5: '5m', 15: '15m', 30: '30m', 60: '1H', 240: '4H', 1440: '1D', 10080: '1W' }[timeframe] || `${timeframe}m`}</span>
            <ChevronDown size={12} className={dashboardCollapsed ? '' : 'rotate-180'} />
          </span>
        </button>
        {!dashboardCollapsed && <>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5">
            <span className="text-gray-500">Open</span><span className="text-right text-white">{candlePrice(currentCandle?.open)}</span>
            <span className="text-gray-500">High</span><span className="text-right text-white">{candlePrice(currentCandle?.high)}</span>
            <span className="text-gray-500">Low</span><span className="text-right text-white">{candlePrice(currentCandle?.low)}</span>
            <span className="text-gray-500">Close</span><span className="text-right text-white">{candlePrice(currentCandle?.close)}</span>
            <span className="text-gray-500">Datetime</span><span className="text-right text-white">{candleDate}</span>
            <span className="text-gray-500">Session</span><span className="text-right text-white">{candleSession}</span>
            <span className="text-gray-500 whitespace-nowrap">Open positions</span><span className="text-right font-semibold text-emerald-400">{positions.length}</span>
            <span className="text-gray-500 whitespace-nowrap">Pending orders</span><span className="text-right font-semibold text-amber-400">{pendingOrders.length}</span>
          </div>
          {htfDashboard && <div className="mt-2 border-t border-[#2a2e39] pt-2">
            <div className="mb-1 flex items-center justify-between">
              <span className="font-sans text-[11px] font-bold tracking-wide text-gray-100">{htfDashboard.label} CANDLE</span>
              <span className="font-sans text-[10px] text-blue-400">{htfDashboard.timeframe}</span>
            </div>
            <div className="flex items-center justify-between"><span className="text-gray-500">Range</span><span className="text-white">{htfDashboard.range}</span></div>
            <div className="flex items-center justify-between"><span className="text-gray-500">Open time</span><span className="text-right text-white tabular-nums">{htfDashboard.openTime || '—'}</span></div>
            <div className="mt-1 font-sans text-[11px] font-semibold text-green-400">{htfDashboard.countdown} left</div>
          </div>}
          {indicatorDashboard.length > 0 && <div className="mt-2 border-t border-[#2a2e39] pt-2">
            <div className="live-information-indicators-title mb-1 font-sans text-[11px] font-bold tracking-wide">INDICATORS</div>
            <div className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
              {indicatorDashboard.map(item => (
                <div key={item.key} className="contents">
                  <span className="truncate" style={{ color: item.color }}>{item.label}</span>
                  <span className="text-right text-white tabular-nums">{item.unit === 'pips' ? `${Number(item.value).toFixed(2)} pips` : Number(item.value).toFixed(Number.isInteger(item.decimals) ? item.decimals : 2)}</span>
                </div>
              ))}
            </div>
          </div>}
        </>}
      </div>}

      {isPencilMode && (
        <div 
          className="main-chart-pencil-toolbar fixed right-auto z-[10000] flex flex-col gap-1.5 bg-[#1e222d]/95 backdrop-blur border border-[#2a2e39] rounded-lg shadow-2xl p-2"
          style={{ left: pencilPanelPosition.x, top: pencilPanelPosition.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            className="text-[9px] text-gray-300 font-bold uppercase tracking-wide text-center px-1 cursor-move select-none"
            title="Drag to move this panel"
            style={{ touchAction: 'none' }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.stopPropagation();
              pencilPanelDragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: pencilPanelPosition.x, originY: pencilPanelPosition.y };
              try { event.currentTarget.setPointerCapture(event.pointerId); } catch (_) {}
            }}
            onPointerMove={(event) => {
              const drag = pencilPanelDragRef.current;
              if (!drag || drag.pointerId !== event.pointerId) return;
              setPencilPanelPosition({
                x: Math.min(Math.max(0, window.innerWidth - 220), Math.max(0, drag.originX + event.clientX - drag.startX)),
                y: Math.min(Math.max(0, window.innerHeight - 100), Math.max(0, drag.originY + event.clientY - drag.startY)),
              });
            }}
            onPointerUp={(event) => { if (pencilPanelDragRef.current?.pointerId === event.pointerId) pencilPanelDragRef.current = null; }}
            onPointerCancel={() => { pencilPanelDragRef.current = null; }}
          >Pencil <span className="font-normal text-gray-500">· drag to move</span></div>
          <div className="grid grid-cols-2 gap-1">
            {PENCIL_COLORS.map(c => (
              <button
                key={c}
                onClick={() => setPencilColor(applyColorOpacity(c, getColorOpacity(pencilColor)))}
                className={`w-6 h-6 rounded border-2 transition-transform hover:scale-110 ${
                  pencilColor === c ? 'border-white' : 'border-transparent'
                }`}
                style={{ backgroundColor: c }}
                title={c}
              />
            ))}
          </div>
          <ColorPickerField label="Pencil color" value={pencilColor} onChange={setPencilColor} className="!bg-transparent !px-0 !py-1"/>
          <div className="text-[8px] text-gray-500 text-center pt-1 border-t border-[#2a2e39]">
            Exit pencil to clear
          </div>
        </div>
      )}

      {selectedItem?.type === 'drawing' && !isPencilMode && (
        <StylePanel
          selectedId={selectedItem.id}
          onClose={() => { setSelectedItem(null); lockChart(false); }}
          onDelete={() => { removeDrawing(selectedItem.id); setSelectedItem(null); lockChart(false); }}
        />
      )}


      {selectedItem && !isPencilMode && (
        <div className="main-chart-locked-pill absolute top-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-[#1e222d]/90 backdrop-blur border border-white/20 px-3 py-1 rounded-full text-[10px] text-white font-bold pointer-events-none shadow-lg">
          <Lock size={10} />
          <span>Locked — double-tap chart to unlock</span>
        </div>
      )}

      {/* Keep the drawing toolbar above both drawing canvases (z-index 120/130). */}
      <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 200 }}>
        <div className="relative h-full w-full pointer-events-none">
          <div className="pointer-events-auto">
            <DrawingToolbar />
          </div>
        </div>
      </div>
      <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 80 }}>
        <div className="pointer-events-none h-full w-full">
          {!chartUiPanelsHidden && <div className="relative h-full w-full pointer-events-none" style={{ zIndex: 80 }}>
            <IndicatorsPanel onHtfDashboard={setHtfDashboard} onIndicatorDashboard={setIndicatorDashboard} chartRef={chartRef} chartReady={chartReady} visibleData={visibleData} displayData={displayData} timeframe={timeframe} priceSeriesRef={seriesRef} liveCandle={rawData[currentIndex] || null} rawData={rawData} currentIndex={currentIndex} />
          </div>}
        </div>

        {pendingBtnPos.map(p => (
          <button key={`p-${p.id}-${p.level}`} type="button" onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
            onClick={() => p.level === 'entry' ? cancelPendingOrder(p.id) : useStore.getState().clearPendingOrderLevel(p.id, p.level)}
            style={{ top: p.y, left: p.x, width: TRADE_ACTION_SIZE, height: TRADE_ACTION_SIZE, borderRadius: '50%', backgroundColor: uiMode === 'light' ? '#ffffff' : '#000000', borderColor: p.level === 'entry' ? '#ef4444' : p.level === 'sl' ? '#f5a623' : '#14b8a6', color: p.level === 'entry' ? '#ef4444' : p.level === 'sl' ? '#f5a623' : '#14b8a6' }}
            className="absolute pointer-events-auto -translate-y-1/2 flex items-center justify-center border transition-colors hover:brightness-150 active:scale-95"
            title={p.level === 'entry' ? 'Cancel this pending order' : `Remove pending order ${p.level === 'sl' ? 'stop loss' : 'take profit'}`}
            aria-label={p.level === 'entry' ? 'Cancel pending order' : `Remove pending order ${p.level}`}>
            <Minus size={13} strokeWidth={2.5} />
          </button>
        ))}

        {positionBtnPos.map(p => (
          <button key={`pos-${p.id}-${p.level}`} type="button" onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
            onClick={() => p.level === 'entry' ? closePosition(p.id) : useStore.getState().clearPositionLevel(p.id, p.level)}
            style={{ top: p.y, left: p.x, width: TRADE_ACTION_SIZE, height: TRADE_ACTION_SIZE, borderRadius: '50%', backgroundColor: uiMode === 'light' ? '#ffffff' : '#000000', borderColor: p.level === 'entry' ? '#2962ff' : p.level === 'sl' ? '#f5a623' : '#14b8a6', color: p.level === 'entry' ? '#2962ff' : p.level === 'sl' ? '#f5a623' : '#14b8a6' }}
            className="absolute pointer-events-auto -translate-y-1/2 flex items-center justify-center border transition-colors hover:brightness-150 active:scale-95"
            title={p.level === 'entry' ? 'Stop this position' : `Remove position ${p.level === 'sl' ? 'stop loss' : 'take profit'}`}
            aria-label={p.level === 'entry' ? 'Stop position' : `Remove position ${p.level}`}>
            <Minus size={13} strokeWidth={2.5} />
          </button>
        ))}

        {draftLevelBtnPos.map(p => (
          <button key={`draft-${p.id}`} type="button"
            onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }}
            onClick={event => { event.preventDefault(); event.stopPropagation(); p.id === 'entry' ? useStore.getState().clearDraft() : useStore.getState().clearDraftLevel(p.id); }}
            className="absolute pointer-events-auto -translate-y-1/2 flex items-center justify-center border transition-colors hover:brightness-150 active:scale-95"
            style={{ top: p.y, left: p.x, width: TRADE_ACTION_SIZE, height: TRADE_ACTION_SIZE, borderRadius: '50%', backgroundColor: uiMode === 'light' ? '#ffffff' : '#000000', borderColor: p.id === 'entry' ? '#2962ff' : p.id === 'sl' ? '#f5a623' : '#14b8a6', color: p.id === 'entry' ? '#2962ff' : p.id === 'sl' ? '#f5a623' : '#14b8a6' }}
            title={p.id === 'entry' ? 'Cancel position setup' : `Remove draft ${p.id === 'sl' ? 'stop loss' : 'take profit'}`}
            aria-label={p.id === 'entry' ? 'Cancel position setup' : `Remove draft ${p.id}`}>
            <Minus size={13} strokeWidth={2.5} />
          </button>
        ))}
      </div>

      {textInput && (
        <div style={{ position: 'absolute', top: textInput.y, left: textInput.x, zIndex: 100 }}>
          <input
            autoFocus
            type="text"
            value={textInput.value}
            onChange={(e) => setTextInput({ ...textInput, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
              if (e.key === 'Escape') { cancelTextEditRef.current = true; e.currentTarget.blur(); setTextInput(null); }
            }}
            onBlur={commitText}
            className="bg-[#1e222d] border-2 border-blue-500 text-white px-2 py-1 text-sm outline-none rounded shadow-xl min-w-[150px]"
            placeholder="Type note..."
          />
        </div>
      )}

    </div>
  );
}
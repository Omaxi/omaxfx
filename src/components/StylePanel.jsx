import { useState, useRef, useEffect } from 'react';
import { useStore } from '../store';
import { createPortal } from 'react-dom';
import { X, Trash2, Check } from 'lucide-react';

// Helpers for preserving fill transparency when selecting a preset color.
const getColorOpacity = (color) => {
  const value = String(color || '').trim();
  if (/^#[0-9a-fA-F]{8}$/.test(value)) return parseInt(value.slice(7, 9), 16) / 255;
  if (/^#[0-9a-fA-F]{4}$/.test(value)) return parseInt(value.slice(4, 5).repeat(2), 16) / 255;
  return 1;
};

const applyColorOpacity = (color, opacity) => {
  const value = String(color || '#3b82f6').trim();
  let hex = value;
  if (/^#[0-9a-fA-F]{3}$/.test(value)) {
    hex = '#' + value.slice(1).split('').map((digit) => digit + digit).join('');
  } else if (!/^#[0-9a-fA-F]{6}$/.test(value)) {
    hex = '#3b82f6';
  }
  const alpha = Math.round(Math.max(0, Math.min(1, Number(opacity))) * 255)
    .toString(16).padStart(2, '0');
  return hex + alpha;
};

const PRESET_COLORS = [
  '#ffffff', '#ef5350', '#26a69a', '#3b82f6',
  '#f59e0b', '#a855f7', '#22c55e', '#06b6d4',
  '#eab308', '#f43f5e', '#84cc16', '#ec4899',
];

const STYLE_PANEL_STORAGE_KEY = 'tradepast:drawing-style-panel-position';
const DEFAULT_DRAWING_PANEL_POSITION = { x: 36, y: 72 };

const readPanelPosition = (key, fallback) => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) || 'null');
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      return {
        x: Math.max(0, Math.min(Math.max(0, window.innerWidth - 224), saved.x)),
        y: Math.max(0, Math.min(Math.max(0, window.innerHeight - 48), saved.y)),
      };
    }
  } catch (_) {}
  return fallback;
};

export default function StylePanel({ selectedId, onClose, onDelete }) {
  const { drawings, updateDrawing, snapshotDrawings, setDrawingToolStyle } = useStore();
  const [newFibLevel, setNewFibLevel] = useState('0.618');
  const [panelPosition, setPanelPosition] = useState(() => readPanelPosition(STYLE_PANEL_STORAGE_KEY, DEFAULT_DRAWING_PANEL_POSITION));
  const dragState = useRef(null);
  useEffect(() => {
    try { window.localStorage.setItem(STYLE_PANEL_STORAGE_KEY, JSON.stringify(panelPosition)); } catch (_) {}
  }, [panelPosition]);

  const drawing = drawings.find(d => d.id === selectedId);
  if (!drawing) return null;

  const currentBorder = drawing.borderColor || drawing.color || '#3b82f6';
  const currentFill = drawing.fillColor || (currentBorder + '33');
  const currentWidth = drawing.lineWidth ?? 1;
  const lineStyle = drawing.lineStyle || 'solid';
  const isLineDrawing = ['horizontal', 'vertical', 'trendline', 'arrow'].includes(drawing.type);
  const showBorder = drawing.showBorder === true;
  const isText = drawing.type === 'text';
  const fontSize = drawing.fontSize || 14;

  const supportsFill = ['rectangle', 'volumeProfile'].includes(drawing.type);

  const commit = (patch) => {
    snapshotDrawings();
    updateDrawing(selectedId, patch);
    setDrawingToolStyle?.(drawing.type, patch);
  };

  return createPortal(
    <div 
      className="drawing-style-panel fixed z-[10000] w-56 max-h-[calc(100vh-24px)] bg-[#131722]/98 border border-[#2a2e39] rounded-lg shadow-none overflow-y-auto"
      style={{ left: panelPosition.x, top: panelPosition.y, touchAction: 'pan-y' }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div
        className="flex justify-between items-center px-3 py-2 border-b border-[#2a2e39] cursor-move select-none"
        title="Drag to move this panel"
        style={{ touchAction: 'none' }}
        onPointerDown={(event) => {
          if (event.button !== 0 || event.target.closest('button')) return;
          event.preventDefault();
          event.stopPropagation();
          dragState.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: panelPosition.x, originY: panelPosition.y };
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch (_) {}
        }}
        onPointerMove={(event) => {
          const drag = dragState.current;
          if (!drag || drag.pointerId !== event.pointerId) return;
          const maxX = Math.max(0, window.innerWidth - 224);
          const maxY = Math.max(0, window.innerHeight - 48);
          setPanelPosition({
            x: Math.min(maxX, Math.max(0, drag.originX + event.clientX - drag.startX)),
            y: Math.min(maxY, Math.max(0, drag.originY + event.clientY - drag.startY)),
          });
        }}
        onPointerUp={(event) => {
          if (dragState.current?.pointerId === event.pointerId) dragState.current = null;
        }}
        onPointerCancel={() => { dragState.current = null; }}
      >
        <div className="text-[11px] font-bold text-white uppercase tracking-wide">Style <span className="ml-1 text-[9px] font-normal text-gray-500 normal-case">· drag to move</span></div>
        <button 
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
          className="p-0.5 hover:bg-[#2a2e39] rounded"
        >
          <X size={12} className="text-gray-400" />
        </button>
      </div>

      <div className="p-3 space-y-3">
        {isText ? (
          <>
            {/* Text Color */}
            <div>
              <div className="text-[10px] text-gray-400 uppercase font-bold mb-1.5">Text Color</div>
              <div className="grid grid-cols-6 gap-1">
                {PRESET_COLORS.map(c => (
                  <button
                    key={c}
                    onClick={() => commit({ borderColor: c, color: c })}
                    className={`w-full aspect-square rounded border-2 transition-transform hover:scale-110 ${
                      currentBorder.toLowerCase() === c.toLowerCase() ? 'border-white' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                    title={c}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="color"
                  value={currentBorder}
                  onChange={(e) => commit({ borderColor: e.target.value, color: e.target.value })}
                  className="w-8 h-7 rounded bg-transparent cursor-pointer"
                />
                <input
                  type="text"
                  value={currentBorder}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (/^#[0-9a-fA-F]{0,6}$/.test(v)) {
                      commit({ borderColor: v, color: v });
                    }
                  }}
                  className="flex-1 bg-[#1e222d] text-white text-[11px] font-mono px-2 py-1 rounded border border-[#2a2e39] outline-none"
                />
              </div>
            </div>

            {/* Font Size */}
            <div>
              <div className="text-[10px] text-gray-400 uppercase font-bold mb-1.5">
                Font Size — {fontSize}px
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min="10"
                  max="48"
                  step="1"
                  value={fontSize}
                  onChange={(e) => commit({ fontSize: Number(e.target.value) })}
                  className="flex-1 accent-blue-500"
                />
                <span className="text-[11px] text-gray-300 font-mono w-6 text-right">{fontSize}</span>
              </div>
              <div className="flex gap-1 mt-2">
                {[12, 14, 18, 24].map(sz => (
                  <button
                    key={sz}
                    onClick={() => commit({ fontSize: sz })}
                    className={`flex-1 py-1 rounded text-[10px] font-bold transition-colors ${
                      fontSize === sz 
                        ? 'bg-blue-600 text-white' 
                        : 'bg-[#1e222d] text-gray-400 hover:bg-[#2a2e39]'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Show Border Toggle — only applies to filled shapes */}
            {!isLineDrawing && drawing.type !== 'fibonacci' && <div className="flex items-center justify-between">
              <div className="text-[10px] text-gray-400 uppercase font-bold">Show Border Line</div>
              <button
                onClick={() => commit({ showBorder: !showBorder })}
                className={`drawing-style-border-toggle w-8 h-4 rounded-full transition-colors relative ${showBorder ? 'is-active bg-blue-600' : 'bg-[#2a2e39]'}`}
                aria-label="Show border line"
                aria-pressed={showBorder}
              >
                <div className={`drawing-style-border-toggle-knob absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform ${showBorder ? 'left-4' : 'left-0.5'}`} />
              </button>
            </div>}

            {/* Border/Line color */}
            <div>
              <div className="text-[10px] text-gray-400 uppercase font-bold mb-1.5">Line Color</div>
              <div className="grid grid-cols-6 gap-1">
                {PRESET_COLORS.map(c => (
                  <button
                    key={c}
                    onClick={() => commit({ borderColor: c, color: c })}
                    className={`w-full aspect-square rounded border-2 transition-transform hover:scale-110 ${
                      currentBorder.toLowerCase() === c.toLowerCase() ? 'border-white' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: c }}
                    title={c}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2 mt-2">
                <input
                  type="color"
                  value={currentBorder}
                  onChange={(e) => commit({ borderColor: e.target.value, color: e.target.value })}
                  className="w-8 h-7 rounded bg-transparent cursor-pointer"
                />
                <input
                  type="text"
                  value={currentBorder}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (/^#[0-9a-fA-F]{0,6}$/.test(v)) {
                      commit({ borderColor: v, color: v });
                    }
                  }}
                  className="flex-1 bg-[#1e222d] text-white text-[11px] font-mono px-2 py-1 rounded border border-[#2a2e39] outline-none"
                />
              </div>
            </div>

            {/* Trendline, horizontal and vertical line controls */}
            {isLineDrawing && (
              <div>
                <div className="text-[10px] text-gray-400 uppercase font-bold mb-1.5">Line Style</div>
                <div className="grid grid-cols-3 gap-1">
                  {[
                    { value: 'solid', label: 'Solid', dash: 'none' },
                    { value: 'dashed', label: 'Dashed', dash: '7 4' },
                    { value: 'dotted', label: 'Dotted', dash: '2 3' },
                  ].map(option => (
                    <button
                      key={option.value}
                      onClick={() => commit({ lineStyle: option.value })}
                      className={`py-1.5 rounded text-[10px] font-bold transition-colors ${
                        lineStyle === option.value
                          ? 'bg-blue-600 text-white'
                          : 'bg-[#1e222d] text-gray-400 hover:bg-[#2a2e39]'
                      }`}
                      title={option.label}
                    >
                      <svg viewBox="0 0 36 8" className="w-full h-2 mb-1" aria-hidden="true">
                        <line x1="1" y1="4" x2="35" y2="4" stroke="currentColor" strokeWidth="1.8" strokeDasharray={option.dash} />
                      </svg>
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Fill color — only for shapes */}
            {supportsFill && (
              <div>
                <div className="text-[10px] text-gray-400 uppercase font-bold mb-1.5">Fill Color</div>
                <div className="grid grid-cols-6 gap-1">
                  {PRESET_COLORS.map(c => {
                    const fillVariant = applyColorOpacity(c, getColorOpacity(currentFill));
                    return (
                      <button
                        key={c}
                        onClick={() => commit({ fillColor: fillVariant })}
                        className={`w-full aspect-square rounded border-2 transition-transform hover:scale-110 relative overflow-hidden ${
                          currentFill.toLowerCase() === fillVariant.toLowerCase() ? 'border-white' : 'border-transparent'
                        }`}
                      >
                        <div className="absolute inset-0" style={{ backgroundColor: c + '55' }} />
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 mt-2">
                  <input
                    type="color"
                    value={currentFill.substring(0, 7)}
                    onChange={(e) => commit({ fillColor: e.target.value + '33' })}
                    className="w-8 h-7 rounded bg-transparent cursor-pointer"
                  />
                  <input
                    type="text"
                    value={currentFill}
                    onChange={(e) => {
                      const v = e.target.value;
                      if (/^#[0-9a-fA-F]{0,8}$/.test(v)) {
                        commit({ fillColor: v });
                      }
                    }}
                    className="flex-1 bg-[#1e222d] text-white text-[11px] font-mono px-2 py-1 rounded border border-[#2a2e39] outline-none"
                  />
                </div>
              </div>
            )}

            {drawing.type === 'fibonacci' && (
              <div>
                <div className="mb-1.5 text-[10px] font-bold uppercase text-gray-400">Retracement Levels</div>
                <div className="space-y-1">
                  {(drawing.levels || [0, 0.5, 1]).map((level, index) => (
                    <div key={index} className="flex items-center gap-1">
                      <input aria-label="Fibonacci level" type="number" min="0" max="1" step="0.001" value={level}
                        onChange={event => {
                          const levels = [...(drawing.levels || [0, 0.5, 1])];
                          levels[index] = Math.max(0, Math.min(1, Number(event.target.value) || 0));
                          commit({ levels });
                        }}
                        className="min-w-0 flex-1 rounded border border-[#2a2e39] bg-[#1e222d] px-2 py-1 text-[10px] font-mono text-white"/>
                      <button type="button" onClick={() => commit({ levels: (drawing.levels || [0, 0.5, 1]).filter((_, i) => i !== index) })}
                        className="px-1 text-red-400" title="Remove level">×</button>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex items-center gap-1">
                  <input aria-label="New Fibonacci level" type="number" min="0" max="1" step="0.001" value={newFibLevel}
                    onChange={event => setNewFibLevel(event.target.value)}
                    className="min-w-0 flex-1 rounded border border-[#2a2e39] bg-[#1e222d] px-2 py-1 text-[10px] font-mono text-white"/>
                  <button type="button" onClick={() => {
                    const value = Number(newFibLevel);
                    if (!Number.isFinite(value) || value < 0 || value > 1) return;
                    const levels = drawing.levels || [0, 0.5, 1];
                    if (!levels.some(level => Math.abs(Number(level) - value) < 0.000001)) commit({ levels: [...levels, value].sort((a, b) => a - b) });
                  }} className="rounded bg-blue-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-blue-500">Add level</button>
                </div>
                <p className="mt-1 text-[9px] text-gray-500">Default levels: 0, 0.5, 1. No background fill.</p>
              </div>
            )}

            {/* Line width — only show if border is enabled */}
            {(showBorder || isLineDrawing) && (
              <div>
                <div className="text-[10px] text-gray-400 uppercase font-bold mb-1.5">
                  Line Thickness — {currentWidth}px
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="range"
                    min="1"
                    max="6"
                    step="1"
                    value={currentWidth}
                    onChange={(e) => commit({ lineWidth: Number(e.target.value) })}
                    className="flex-1 accent-blue-500"
                  />
                  <span className="text-[11px] text-gray-300 font-mono w-6 text-right">{currentWidth}</span>
                </div>
                <div className="flex gap-1 mt-2">
                  {[1, 2, 3, 4].map(w => (
                    <button
                      key={w}
                      onClick={() => commit({ lineWidth: w })}
                      className={`flex-1 py-1 rounded text-[10px] font-bold transition-colors ${
                        currentWidth === w 
                          ? 'bg-blue-600 text-white' 
                          : 'bg-[#1e222d] text-gray-400 hover:bg-[#2a2e39]'
                      }`}
                    >
                      {w}px
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Selection actions stay attached to the style/color panel instead of floating over the chart. */}
      <div className="drawing-style-panel-footer flex items-center justify-between gap-2 border-t border-[#2a2e39] px-3 py-2">
        <span className="text-[10px] font-bold uppercase tracking-wide text-gray-400">✦ Selected</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onDelete}
            className="flex h-7 w-8 items-center justify-center rounded bg-red-600 text-white transition-colors hover:bg-red-500"
            title="Delete drawing"
            aria-label="Delete drawing"
          >
            <Trash2 size={13} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="drawing-style-panel-confirm flex h-7 w-8 items-center justify-center rounded bg-[#2a2e39] text-gray-200 transition-colors hover:bg-[#3a3e49]"
            title="Deselect drawing"
            aria-label="Deselect drawing"
          >
            <Check size={14} />
          </button>
        </div>
      </div>
    </div>, document.body);
}
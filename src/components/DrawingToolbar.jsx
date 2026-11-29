import { useStore } from '../store';
import { Minus, Square, MoveVertical, Trash2, Undo2, Redo2, Pencil, Type, ArrowUpRight, X } from 'lucide-react';

const TrendlineIcon = ({ size = 14 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="5" cy="19" r="2" fill="currentColor" stroke="none" />
    <circle cx="19" cy="5" r="2" fill="currentColor" stroke="none" />
    <line x1="6.5" y1="17.5" x2="17.5" y2="6.5" />
  </svg>
);

const FibonacciIcon = ({ size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="M4 5h16M4 11h16M4 19h16" />
    <path d="M6 19 18 5" strokeWidth="1.5" />
    <circle cx="6" cy="19" r="1.2" fill="currentColor" stroke="none" />
    <circle cx="18" cy="5" r="1.2" fill="currentColor" stroke="none" />
  </svg>
);

const LongPositionIcon = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 32 36" fill="none" aria-hidden="true">
    <circle cx="4.5" cy="5.5" r="2.7" stroke="currentColor" strokeWidth="1.6"/>
    <path d="M8 5.5H29" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
    <circle cx="4.5" cy="30" r="2.7" stroke="currentColor" strokeWidth="1.6"/>
    <path d="M8 30H29" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
    <path d="M8 18H12.2M21 18H29" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
    <text x="16.5" y="21.5" textAnchor="middle" fill="currentColor" stroke="none" fontSize="11" fontWeight="800" fontFamily="Arial, sans-serif">L</text>
    <path d="M13 25.5H20" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity=".55"/>
  </svg>
);

const ShortPositionIcon = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 32 36" fill="none" aria-hidden="true">
    <circle cx="4.5" cy="5.5" r="2.7" stroke="currentColor" strokeWidth="1.6"/>
    <path d="M8 5.5H29" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
    <circle cx="4.5" cy="30" r="2.7" stroke="currentColor" strokeWidth="1.6"/>
    <path d="M8 30H29" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
    <path d="M8 18H12.2M21 18H29" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
    <text x="16.5" y="21.5" textAnchor="middle" fill="currentColor" stroke="none" fontSize="11" fontWeight="800" fontFamily="Arial, sans-serif">S</text>
    <path d="M13 25.5H20" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity=".55"/>
  </svg>
);

const TOOLS = [
  { key: 'horizontal',    label: 'Horizontal',     icon: Minus },
  { key: 'vertical',      label: 'Vertical',       icon: MoveVertical },
  { key: 'trendline',     label: 'Trendline',      icon: TrendlineIcon },
  { key: 'arrow',         label: 'Continuous Arrow', icon: ArrowUpRight },
  { key: 'rectangle',     label: 'Rectangle',      icon: Square },
  { key: 'fibonacci',     label: 'Fibonacci',      icon: FibonacciIcon },
  { key: 'text',          label: 'Text Note',      icon: Type },
];

export default function DrawingToolbar({ positionClassName = 'absolute inset-y-0 left-0' }) {
  const { 
    activeDrawingTool, setActiveDrawingTool, clearDrawings, drawings, startDrawing, draftPosition, isDrawingMode, drawingStep, clearDraft,
    drawingsPast, drawingsFuture, undoDrawings, redoDrawings,
    isPencilMode, setPencilMode
  } = useStore();

  const canUndo = drawingsPast.length > 0;
  const canRedo = drawingsFuture.length > 0;
  const locked = isPencilMode; // when pencil active, other tools locked

  return (
    <div className={`${positionClassName} z-30 flex max-h-[calc(100%-12px)] flex-col gap-0.5 overflow-y-auto overflow-x-hidden md:gap-1 drawing-toolbar bg-[#131722]/95 rounded-md md:rounded-lg p-0.5 md:p-1 shadow-none`}>
      <div className="drawing-trade-tools flex flex-col gap-1 pb-1 mb-1 border-b border-[#2a2e39]">
        <button type="button" onClick={() => startDrawing('buy')} aria-label="Draw long position" title="Long position tool" className={`drawing-trade-tool drawing-trade-long ${draftPosition?.type === 'buy' || (isDrawingMode && useStore.getState().draftPosition?.type === 'buy') ? 'is-active' : ''}`}>
          <LongPositionIcon size={26}/>
        </button>
        <button type="button" onClick={() => startDrawing('sell')} aria-label="Draw short position" title="Short position tool" className={`drawing-trade-tool drawing-trade-short ${draftPosition?.type === 'sell' || (isDrawingMode && useStore.getState().draftPosition?.type === 'sell') ? 'is-active' : ''}`}>
          <ShortPositionIcon size={26}/>
        </button>
        {(isDrawingMode || draftPosition) && <button type="button" onClick={clearDraft} className="drawing-trade-cancel" title="Cancel entry setup" aria-label="Cancel entry setup"><X size={13} strokeWidth={2.2}/></button>}
      </div>

      {/* Pencil — top priority button */}
      <button
        onClick={() => setPencilMode(!isPencilMode)}
        title={isPencilMode ? 'Exit pencil (clears strokes)' : 'Freehand pencil'}
        className={`p-1 md:p-1.5 rounded transition-colors ${
          isPencilMode
            ? 'bg-blue-600 text-white'
            : 'text-gray-300 hover:text-white hover:bg-[#2a2e39]'
        }`}
      >
        <Pencil size={12} />
      </button>

      <div className="border-t border-[#2a2e39] my-0.5" />

      {/* Undo / Redo */}
      <button
        onClick={undoDrawings}
        disabled={!canUndo || locked}
        title="Undo (Ctrl+Z)"
        className={`p-1 md:p-1.5 rounded transition-colors ${
          !canUndo || locked ? 'text-gray-700 cursor-not-allowed' : 'text-gray-300 hover:text-white hover:bg-[#2a2e39]'
        }`}
      >
        <Undo2 size={12} />
      </button>
      <button
        onClick={redoDrawings}
        disabled={!canRedo || locked}
        title="Redo (Ctrl+Y)"
        className={`p-1 md:p-1.5 rounded transition-colors ${
          !canRedo || locked ? 'text-gray-700 cursor-not-allowed' : 'text-gray-300 hover:text-white hover:bg-[#2a2e39]'
        }`}
      >
        <Redo2 size={12} />
      </button>

      <div className="border-t border-[#2a2e39] my-0.5" />

      {TOOLS.map(({ key, label, icon: Icon }) => (
        <button
          key={label}
          onClick={() => setActiveDrawingTool(key)}
          disabled={locked}
          title={locked ? 'Exit pencil mode first' : label}
          className={`p-1 md:p-1.5 rounded transition-colors ${
            locked
              ? 'text-gray-700 cursor-not-allowed'
              : activeDrawingTool === key
                ? 'bg-blue-600 text-white'
                : 'text-gray-400 hover:text-white hover:bg-[#2a2e39]'
          }`}
        >
          <Icon size={12} />
        </button>
      ))}
      
      <button
        onClick={clearDrawings}
        disabled={!drawings.length || locked}
        title={drawings.length ? `Delete all drawings (${drawings.length})` : 'No drawings to delete'}
        aria-label="Delete all drawings"
        className="drawing-toolbar-clear mt-auto flex shrink-0 items-center justify-center rounded p-1 md:p-1.5 text-red-500 hover:bg-red-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}
import { useStore } from '../store';
import {
  Minus, MoveVertical, Trash2, Undo2, Redo2, Pencil, Type,
  Square, ArrowUpRight
} from 'lucide-react';

const ICON_SIZE = 18;
const ICON_STROKE = 1.7;

const HorizontalLineIcon = ({ size = ICON_SIZE }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
    <path d="M3 12h18" />
    <circle cx="4" cy="12" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="20" cy="12" r="1.6" fill="currentColor" stroke="none" />
  </svg>
);

const VerticalLineIcon = ({ size = ICON_SIZE }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
    <path d="M12 3v18" />
    <circle cx="12" cy="4" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="12" cy="20" r="1.6" fill="currentColor" stroke="none" />
  </svg>
);

const TrendlineIcon = ({ size = ICON_SIZE }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 19 19 5" />
    <circle cx="4" cy="19" r="2" fill="currentColor" stroke="none" />
    <circle cx="19" cy="5" r="2" fill="currentColor" stroke="none" />
  </svg>
);

const RayArrowIcon = ({ size = ICON_SIZE }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 19 19 5M9 5h10v10" />
    <circle cx="5" cy="19" r="1.6" fill="currentColor" stroke="none" />
  </svg>
);

const RectangleIcon = ({ size = ICON_SIZE }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="4" y="4" width="16" height="16" rx="1.2" />
    <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" strokeWidth="1.2" />
  </svg>
);

const FibonacciIcon = ({ size = ICON_SIZE }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" aria-hidden="true">
    <path d="M4 5h16M4 9.7h16M4 14.3h16M4 19h16" />
    <path d="m6 19 12-14" strokeWidth="1.3" />
  </svg>
);

const LongPositionIcon = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 32 36" fill="none" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <circle cx="4.5" cy="5.5" r="2.7" />
      <path d="M8 5.5H29" />
      <circle cx="4.5" cy="30" r="2.7" />
      <path d="M8 30H29" />
    </g>
    <text x="18.5" y="21" fill="currentColor" fontSize="11" fontWeight="500" textAnchor="middle" fontFamily="Arial, sans-serif">L</text>
  </svg>
);

const ShortPositionIcon = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 32 36" fill="none" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
      <circle cx="4.5" cy="5.5" r="2.7" />
      <path d="M8 5.5H29" />
      <circle cx="4.5" cy="30" r="2.7" />
      <path d="M8 30H29" />
    </g>
    <text x="18.5" y="21" fill="currentColor" fontSize="11" fontWeight="500" textAnchor="middle" fontFamily="Arial, sans-serif">S</text>
  </svg>
);

const TOOLS = [
  { key: 'horizontal', label: 'Horizontal', icon: HorizontalLineIcon },
  { key: 'vertical', label: 'Vertical', icon: VerticalLineIcon },
  { key: 'trendline', label: 'Trendline', icon: TrendlineIcon },
  { key: 'arrow', label: 'Continuous Arrow', icon: RayArrowIcon },
  { key: 'rectangle', label: 'Rectangle', icon: RectangleIcon },
  { key: 'fibonacci', label: 'Fibonacci', icon: FibonacciIcon },
  { key: 'text', label: 'Text Note', icon: Type },
];

export default function DrawingToolbar({ positionClassName = 'absolute inset-y-0 left-0' }) {
  const {
    activeDrawingTool, setActiveDrawingTool, clearDrawings, drawings, startDrawing,
    drawingsPast, drawingsFuture, undoDrawings, redoDrawings,
    isPencilMode, setPencilMode
  } = useStore();

  const canUndo = drawingsPast.length > 0;
  const canRedo = drawingsFuture.length > 0;
  const locked = isPencilMode;

  return (
    <div className={`${positionClassName} z-30 flex max-h-[calc(100%-12px)] flex-col gap-0.5 overflow-y-auto overflow-x-hidden md:gap-1 drawing-toolbar bg-[#131722]/95 rounded-md md:rounded-lg p-0.5 md:p-1 shadow-none`}>
      <div className="drawing-trade-tools flex flex-col gap-1 pb-1 mb-1 border-b border-[#2a2e39]">
        <button type="button" onClick={() => startDrawing('buy')} aria-label="Draw long position" title="Long position tool" className="drawing-trade-tool drawing-trade-long">
          <LongPositionIcon size={28} />
        </button>
        <button type="button" onClick={() => startDrawing('sell')} aria-label="Draw short position" title="Short position tool" className="drawing-trade-tool drawing-trade-short">
          <ShortPositionIcon size={28} />
        </button>
      </div>

      <button
        onClick={() => setPencilMode(!isPencilMode)}
        title={isPencilMode ? 'Exit pencil (clears strokes)' : 'Freehand pencil'}
        aria-label="Freehand pencil"
        className={`p-1 md:p-1.5 rounded transition-colors ${
          isPencilMode
            ? 'tp-selected-toolbar-item bg-blue-600 text-white'
            : 'text-gray-300 hover:text-white hover:bg-[#2a2e39]'
        }`}
      >
        <Pencil size={ICON_SIZE} strokeWidth={ICON_STROKE} />
      </button>

      <div className="border-t border-[#2a2e39] my-0.5" />

      <button
        onClick={undoDrawings}
        disabled={!canUndo || locked}
        title="Undo (Ctrl+Z)"
        aria-label="Undo drawing"
        className={`p-1 md:p-1.5 rounded transition-colors ${
          !canUndo || locked ? 'text-gray-700 cursor-not-allowed' : 'text-gray-300 hover:text-white hover:bg-[#2a2e39]'
        }`}
      >
        <Undo2 size={ICON_SIZE} strokeWidth={ICON_STROKE} />
      </button>
      <button
        onClick={redoDrawings}
        disabled={!canRedo || locked}
        title="Redo (Ctrl+Y)"
        aria-label="Redo drawing"
        className={`p-1 md:p-1.5 rounded transition-colors ${
          !canRedo || locked ? 'text-gray-700 cursor-not-allowed' : 'text-gray-300 hover:text-white hover:bg-[#2a2e39]'
        }`}
      >
        <Redo2 size={ICON_SIZE} strokeWidth={ICON_STROKE} />
      </button>

      <div className="border-t border-[#2a2e39] my-0.5" />

      {TOOLS.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          onClick={() => setActiveDrawingTool(key)}
          disabled={locked}
          title={locked ? 'Exit pencil mode first' : label}
          aria-label={label}
          className={`p-1 md:p-1.5 rounded transition-colors ${
            locked
              ? 'text-gray-700 cursor-not-allowed'
              : activeDrawingTool === key
                ? 'tp-selected-toolbar-item bg-blue-600 text-white'
                : 'text-gray-400 hover:text-white hover:bg-[#2a2e39]'
          }`}
        >
          <Icon size={ICON_SIZE} strokeWidth={ICON_STROKE} />
        </button>
      ))}

      <button
        onClick={clearDrawings}
        disabled={!drawings.length || locked}
        title={drawings.length ? `Delete all drawings (${drawings.length})` : 'No drawings to delete'}
        aria-label="Delete all drawings"
        className="drawing-toolbar-clear mt-auto flex shrink-0 items-center justify-center rounded p-1 md:p-1.5 text-red-500 hover:bg-red-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
      >
        <Trash2 size={17} strokeWidth={1.7} />
      </button>
    </div>
  );
}

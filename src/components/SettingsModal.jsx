import { X, RotateCcw, Sparkles, Info } from 'lucide-react';
import SoundToggle from './SoundToggle';
import { useStore } from '../store';
import ColorPickerField from './ColorPickerField';

const Toggle = ({ label, description, checked, onChange }) => (
  <label className="flex items-center justify-between gap-4 rounded-lg bg-[#1e222d] px-3 py-2.5 cursor-pointer">
    <span className="min-w-0">
      <span className="block text-xs font-semibold text-gray-200">{label}</span>
      {description && <span className="mt-0.5 block text-[10px] text-gray-500">{description}</span>}
    </span>
    <input type="checkbox" checked={!!checked} onChange={e => onChange(e.target.checked)}
      className="h-4 w-4 shrink-0 accent-blue-500" />
  </label>
);

export default function SettingsModal({ open, onClose, onThemeChange, enableFireworks = false, toggleFireworks, onOpenGuide }) {
  const uiMode = useStore(state => state.uiMode);
  const theme = useStore(state => state.theme);
  const setTheme = useStore(state => state.setTheme);
  const chartOptions = useStore(state => state.chartOptions);
  const analyticsDesign = useStore(state => state.analyticsDesign || 'basic');
  const setAnalyticsDesign = useStore(state => state.setAnalyticsDesign);
  const setChartOptions = useStore(state => state.setChartOptions);
  if (!open) return null;

  const reset = () => {
    if (uiMode === 'pure-black') {
      setTheme({ background: '#000000', upBody: '#53B483', downBody: '#CD3636', upWick: '#53B483', downWick: '#CD3636' });
    } else if (uiMode === 'light') {
      setTheme({ background: '#f8fafc', upBody: '#16a34a', downBody: '#ef4444', upWick: '#16a34a', downWick: '#ef4444' });
    } else {
      setTheme({ background: '#000000', upBody: '#089981', downBody: '#f23645', upWick: '#089981', downWick: '#f23645' });
    }
    setChartOptions({ gridVisible: false, lastPriceLineVisible: true, crosshairVerticalVisible: false, crosshairHorizontalVisible: false, positionProfitColor: '#22c55e3D', positionLossColor: '#ef53503D', autoTakeProfitR: '2' });
  };

  return (
    <div className="fixed inset-0 z-[16000] flex items-center justify-center bg-black/65 p-3" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="chart-settings-title"
        className="flex max-h-[min(88vh,760px)] w-full max-w-[620px] flex-col overflow-hidden rounded-xl border border-[#343b4b] bg-[#131722] text-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-[#2a2e39] px-4 py-3">
          <div>
            <h2 id="chart-settings-title" className="text-base font-bold">Chart settings</h2>
            <p className="mt-0.5 text-[10px] text-gray-500">Customize chart colors, grid, price line and crosshair</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close settings" className={`!bg-transparent rounded p-1.5 transition-colors ${uiMode === 'light' ? 'text-slate-500 hover:!bg-slate-100 hover:text-slate-900' : 'text-gray-400 hover:!bg-[#2a2e39] hover:text-white'}`}><X size={18}/></button>
        </header>
        <div className="min-h-0 space-y-4 overflow-y-auto p-4">
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-blue-400">Interface</h3>
            <div className="rounded-lg bg-[#1e222d] p-3">
              <div className="mb-2 text-xs font-semibold text-gray-200">Color theme</div>
              <div className="grid grid-cols-3 gap-2">
                {[{ label: 'Pure black', value: 'pure-black' }, { label: 'Dark', value: 'dark' }, { label: 'Light', value: 'light' }].map(option => (
                  <button key={option.value} type="button" aria-pressed={uiMode === option.value} onClick={() => onThemeChange?.(option.value)}
                    className={`rounded-md border px-2 py-2 text-xs font-semibold transition-colors ${uiMode === option.value ? 'border-blue-500 bg-blue-600/20 text-blue-300' : 'border-[#343b49] bg-[#0b0e11] text-gray-300 hover:bg-[#2a2e39] hover:text-white'}`}>
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-[#1e222d] px-3 py-2.5">
              <div>
                <div className="text-xs font-semibold text-gray-200">Sound effects and music</div>
                <div className="mt-0.5 text-[10px] text-gray-500">Control chart sounds and background music</div>
              </div>
              <SoundToggle />
            </div>
            <button type="button" onClick={toggleFireworks} aria-pressed={enableFireworks} className="flex w-full items-center justify-between rounded-lg bg-[#1e222d] px-3 py-2.5 text-left transition-colors hover:bg-[#2a2e39]">
              <span>
                <span className="block text-xs font-semibold text-gray-200">Fireworks</span>
                <span className="mt-0.5 block text-[10px] text-gray-500">Toggle celebration effects</span>
              </span>
              <span className={`flex items-center gap-2 text-xs font-semibold ${enableFireworks ? 'text-yellow-400' : 'text-gray-500'}`}><Sparkles size={14}/>{enableFireworks ? 'On' : 'Off'}</span>
            </button>
            <button type="button" onClick={onOpenGuide} className="flex w-full items-center gap-2 rounded-lg bg-[#1e222d] px-3 py-2.5 text-left text-xs font-semibold text-gray-200 transition-colors hover:bg-[#2a2e39]">
              <Info size={14} className="text-blue-400"/> Open quick guide
            </button>
          </section>
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-blue-400">Analytics &amp; Reporting design</h3>
            <p className="text-[10px] text-gray-500">Choose the layout used by both the Analytics dashboard and Reporting / Trade History pages. Your choice is saved automatically.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {[
                { value: 'basic', label: 'Basic', description: 'Keep the current TradePast layouts.' },
                { value: 'hobo', label: 'Hobo', description: 'Use the new dashboard and calendar-led report design.' },
                { value: 'xxxx', label: 'XXXX', description: 'Reserved for a future design.', disabled: true },
              ].map(option => (
                <button key={option.value} type="button" disabled={option.disabled} aria-pressed={analyticsDesign === option.value}
                  onClick={() => setAnalyticsDesign?.(option.value)}
                  className={`rounded-lg border px-3 py-3 text-left transition-colors ${analyticsDesign === option.value ? 'border-blue-500 bg-blue-600/20' : 'border-[#343b49] bg-[#0b0e11] hover:border-[#526078]'} ${option.disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'}`}>
                  <span className={`block text-xs font-bold ${analyticsDesign === option.value ? 'text-blue-300' : 'text-gray-200'}`}>{option.label}{analyticsDesign === option.value ? ' · Selected' : ''}</span>
                  <span className="mt-1 block text-[10px] leading-relaxed text-gray-500">{option.description}</span>
                </button>
              ))}
            </div>
          </section>
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-blue-400">Candlestick colors</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <ColorPickerField label="Bullish candle body" value={theme.upBody} onChange={v => setTheme({ upBody: v })}/>
              <ColorPickerField label="Bearish candle body" value={theme.downBody} onChange={v => setTheme({ downBody: v })}/>
              <ColorPickerField label="Bullish candle wick" value={theme.upWick} onChange={v => setTheme({ upWick: v })}/>
              <ColorPickerField label="Bearish candle wick" value={theme.downWick} onChange={v => setTheme({ downWick: v })}/>
            </div>
          </section>
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-blue-400">Long / Short position colors</h3>
            <p className="text-[10px] text-gray-500">Customize the profit and risk areas shown on Long Position and Short Position drawings. These colors are shared by buys and sells.</p>
            <ColorPickerField label="Profit area (TP)" value={chartOptions?.positionProfitColor ?? '#22c55e'} onChange={v => setChartOptions({ positionProfitColor: v })}/>
            <ColorPickerField label="Risk area (SL)" value={chartOptions?.positionLossColor ?? '#ef5350'} onChange={v => setChartOptions({ positionLossColor: v })}/>
          </section>
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-blue-400">Order defaults</h3>
            <div className="rounded-lg bg-[#1e222d] px-3 py-2.5">
              <label htmlFor="auto-take-profit-r" className="block text-xs font-semibold text-gray-200">Automatic Take Profit</label>
              <p className="mt-0.5 text-[10px] text-gray-500">Automatically set TP from the entry-to-stop-loss distance for every new order</p>
              <select
                id="auto-take-profit-r"
                value={String(chartOptions?.autoTakeProfitR ?? '2')}
                onChange={e => setChartOptions({ autoTakeProfitR: e.target.value })}
                className="mt-2 w-full rounded-md border border-[#343b49] bg-[#0b0e11] px-3 py-2 text-xs text-white outline-none transition-colors hover:border-[#4b5563] focus:border-blue-500"
              >
                <option value="1">1:1 (1R)</option>
                <option value="1.5">1:1.5 (1.5R)</option>
                <option value="2">1:2 (2R)</option>
                <option value="3">1:3 (3R)</option>
                <option value="4">1:4 (4R)</option>
                <option value="5">1:5 (5R)</option>
                <option value="none">Off</option>
              </select>
            </div>
          </section>
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-blue-400">Chart appearance</h3>
            <ColorPickerField label="Background color" value={theme.background} onChange={v => setTheme({ background: v })}/>
            <Toggle label="Background grid" description="Show horizontal and vertical chart grid lines" checked={chartOptions?.gridVisible ?? false} onChange={v => setChartOptions({ gridVisible: v })}/>
            <Toggle label="Last price line" description="Dotted line from the latest candle to the price axis" checked={chartOptions?.lastPriceLineVisible ?? true} onChange={v => setChartOptions({ lastPriceLineVisible: v })}/>
          </section>
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-blue-400">Crosshair</h3>
            <p className="text-[10px] text-gray-500">Axis price and date labels remain available. Toggle the dotted guide lines independently.</p>
            <Toggle label="Vertical dotted line" checked={chartOptions?.crosshairVerticalVisible ?? false} onChange={v => setChartOptions({ crosshairVerticalVisible: v })}/>
            <Toggle label="Horizontal dotted line" checked={chartOptions?.crosshairHorizontalVisible ?? false} onChange={v => setChartOptions({ crosshairHorizontalVisible: v })}/>
          </section>
        </div>
        <footer className="flex items-center justify-between border-t border-[#2a2e39] px-4 py-3">
          <button type="button" onClick={reset} className="flex items-center gap-2 rounded-lg bg-[#1e222d] px-3 py-2 text-xs font-semibold text-gray-300 hover:bg-[#2a2e39]"><RotateCcw size={13}/> Reset defaults</button>
          <button type="button" onClick={onClose} className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700">Done</button>
        </footer>
      </section>
    </div>
  );
}

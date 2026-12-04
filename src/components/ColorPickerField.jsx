const expandHex = (value) => {
  const raw = String(value || '#000000').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) return raw.split('').map(char => char + char).join('');
  if (/^[0-9a-f]{4}$/i.test(raw)) return raw.split('').map(char => char + char).join('');
  if (/^[0-9a-f]{6}$/i.test(raw) || /^[0-9a-f]{8}$/i.test(raw)) return raw;
  return '000000ff';
};

export const getColorOpacity = value => {
  const hex = expandHex(value);
  return hex.length === 8 ? Math.round(parseInt(hex.slice(6, 8), 16) / 255 * 100) : 100;
};

export const applyColorOpacity = (value, opacity) => {
  const hex = expandHex(value);
  const alpha = Math.round(Math.max(0, Math.min(100, Number(opacity))) * 255 / 100);
  return alpha >= 255 ? `#${hex.slice(0, 6)}` : `#${hex.slice(0, 6)}${alpha.toString(16).padStart(2, '0')}`;
};

const isValidHex = value => /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(String(value || ''));

export default function ColorPickerField({ label, value, onChange, className = '', disabled = false }) {
  const hex = `#${expandHex(value).slice(0, 6)}`;
  const opacity = getColorOpacity(value);
  return (
    <div className={`rounded-lg bg-[#1e222d] px-3 py-2 ${className}`}>
      <div className="flex items-center justify-between gap-3">
        {label ? <span className="min-w-0 text-xs text-gray-300">{label}</span> : <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Color</span>}
        <div className="flex min-w-0 items-center gap-2">
          <input type="color" aria-label={label || 'Choose color'} value={hex}
            onChange={event => onChange?.(applyColorOpacity(event.target.value, opacity))} disabled={disabled}
            className="h-7 w-9 shrink-0 cursor-pointer rounded bg-transparent p-0"/>
          <input type="text" aria-label={`${label || 'Color'} hex value`} value={value || '#000000'}
            onChange={event => { if (isValidHex(event.target.value)) onChange?.(event.target.value); }} disabled={disabled}
            className="w-[88px] min-w-0 rounded border border-[#343b49] bg-[#131722] px-2 py-1 text-right font-mono text-[10px] text-gray-400 outline-none focus:border-blue-500"/>
        </div>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="w-12 shrink-0 text-[10px] text-gray-500">Opacity</span>
        <input aria-label={`${label || 'Color'} opacity`} type="range" min="0" max="100" step="1"
          value={opacity} onChange={event => onChange?.(applyColorOpacity(value, Number(event.target.value)))} disabled={disabled}
          className="min-w-0 flex-1 accent-blue-500"/>
        <span className="w-9 text-right font-mono text-[10px] text-gray-400">{opacity}%</span>
      </div>
    </div>
  );
}

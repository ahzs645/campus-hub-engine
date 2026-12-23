import { useState } from 'react';
import {
  contrastRatio,
  themeTone,
  widgetTheme,
  type ThemeTone,
  type WidgetAppearance,
} from '@firstform/campus-hub-widget-sdk';
import type { EngineTheme } from '../lib/ThemeContext';

const FIELDS = [
  ['background', 'Background'],
  ['primary', 'Main'],
  ['accent', 'Accent'],
] as const;

interface WidgetColorsProps {
  /** The display's colours as the canvas shows them. */
  theme: EngineTheme;
  counterTheme?: EngineTheme;
  value?: WidgetAppearance;
  onChange: (value: WidgetAppearance | undefined) => void;
}

/** Light or dark for one widget, and its own colours for each. */
export function WidgetColors({ theme, counterTheme, value = {}, onChange }: WidgetColorsProps) {
  const [custom, setCustom] = useState(Boolean(value.light || value.dark));
  const tones: ThemeTone[] = value.mode ? [value.mode] : themeTone(theme) === 'light' ? ['light', 'dark'] : ['dark', 'light'];

  const report = (next: WidgetAppearance) => {
    const kept = Object.fromEntries(Object.entries(next).filter(([, part]) => part !== undefined));
    onChange(Object.keys(kept).length > 0 ? kept : undefined);
  };

  return (
    <div className="rounded-lg border border-[color:var(--ui-item-border)] bg-[var(--ui-item-bg)]">
      <label className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 p-3">
        <span className="text-sm font-medium text-[var(--ui-text)]">Light or dark</span>
        <select
          value={value.mode ?? ''}
          onChange={(event) => report({ ...value, mode: (event.target.value || undefined) as ThemeTone | undefined })}
          className="min-w-0 rounded-lg border border-[color:var(--ui-item-border)] bg-[var(--ui-panel-solid,white)] px-3 py-2 text-sm text-[var(--ui-text)] outline-none focus:border-[var(--color-accent)]"
        >
          <option value="">Follow the display</option>
          <option value="light">Always light</option>
          <option value="dark">Always dark</option>
        </select>
      </label>

      <div className="flex items-center justify-between gap-4 border-t border-[color:var(--ui-item-border)] p-3">
        <div>
          <div className="text-sm font-medium text-[var(--ui-text)]">Own colours</div>
          <div className="text-xs text-[var(--ui-text-muted)]">Change this widget only</div>
        </div>
        <button
          type="button"
          role="switch"
          aria-label="Own colours"
          aria-checked={custom}
          onClick={() => {
            if (custom) report({ mode: value.mode });
            setCustom(!custom);
          }}
          className="relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors"
          style={{ backgroundColor: custom ? 'var(--ui-switch-on)' : 'var(--ui-switch-off)' }}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${custom ? 'translate-x-6' : 'translate-x-1'}`}
          />
        </button>
      </div>

      {custom && tones.map((tone) => {
        const colors = widgetTheme(theme, { ...value, mode: tone }, counterTheme);
        const label = tone === 'light' ? 'Light colours' : 'Dark colours';
        return (
          <fieldset key={tone} className="border-t border-[color:var(--ui-item-border)] p-3">
            <legend className="sr-only">{label}</legend>
            <div className="mb-2 flex min-h-6 items-center justify-between text-xs text-[var(--ui-text-muted)]">
              <span aria-hidden="true">{label}</span>
              {value[tone] && (
                <button
                  type="button"
                  aria-label={`Reset ${label.toLowerCase()}`}
                  onClick={() => report({ ...value, [tone]: undefined })}
                  className="rounded px-2 py-1 font-medium text-[var(--ui-text)] hover:bg-[var(--ui-item-hover)]"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {FIELDS.map(([key, name]) => (
                <label key={key} className="text-xs text-[var(--ui-text)]">
                  {name}
                  <input
                    type="color"
                    value={colors[key]}
                    onChange={(event) => report({ ...value, [tone]: { ...value[tone], [key]: event.target.value } })}
                    className="mt-1 h-10 w-full cursor-pointer rounded-lg border border-[color:var(--ui-item-border)] bg-transparent p-1"
                  />
                </label>
              ))}
            </div>
            {(contrastRatio(colors.accent, colors.background) ?? 21) < 3 && (
              <p role="status" className="mt-2 text-xs text-[var(--ui-text)]">
                Accent text is hard to read on this background.
              </p>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}

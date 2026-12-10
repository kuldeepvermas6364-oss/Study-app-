import { Contrast, Moon, Sun, Type } from 'lucide-react';
import type { TextScaleOption, ThemeMode } from '../../shared/types/accessibility.ts';

interface ThemeAndTextControlsProps {
  theme: ThemeMode;
  textScale: TextScaleOption;
  highContrastBorders: boolean;
  onThemeChange: (next: ThemeMode) => void;
  onTextScaleChange: (next: TextScaleOption) => void;
  onToggleHighContrast: () => void;
  variant?: 'bar' | 'menu';
}

export function ThemeAndTextControls({
  theme,
  textScale,
  highContrastBorders,
  onThemeChange,
  onTextScaleChange,
  onToggleHighContrast,
  variant = 'menu',
}: ThemeAndTextControlsProps) {
  if (variant === 'menu') {
    return (
      <div
        role="region"
        aria-label="Display and accessibility preferences"
        className="space-y-3"
      >
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Accessibility Display
        </p>

        {/* Theme Switcher */}
        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Color Theme
          </span>
          <div
            role="group"
            aria-label="Color theme"
            className="grid grid-cols-2 gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-1"
          >
            <button
              type="button"
              onClick={() => onThemeChange('light')}
              aria-pressed={theme === 'light'}
              className={`inline-flex items-center justify-center gap-1.5 min-h-10 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Sun className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Light</span>
            </button>
            <button
              type="button"
              onClick={() => onThemeChange('dark')}
              aria-pressed={theme === 'dark'}
              className={`inline-flex items-center justify-center gap-1.5 min-h-10 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'bg-blue-500 text-slate-950 font-semibold shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Moon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Dark</span>
            </button>
          </div>
        </div>

        {/* Text Scale */}
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            <Type className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            <span>Text Size</span>
          </span>
          <div
            role="group"
            aria-label="Text size"
            className="grid grid-cols-3 gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-1"
          >
            {(
              [
                { key: 'standard', label: '100%' },
                { key: 'large', label: '112%' },
                { key: 'xlarge', label: '125%' },
              ] as const
            ).map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => onTextScaleChange(option.key)}
                aria-pressed={textScale === option.key}
                aria-label={`Set text size to ${option.label}`}
                className={`min-h-10 px-2.5 py-1.5 rounded-md text-xs font-mono tabular-nums whitespace-nowrap transition-colors cursor-pointer ${
                  textScale === option.key
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 font-semibold shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {/* High-Contrast Borders */}
        <button
          type="button"
          onClick={onToggleHighContrast}
          aria-pressed={highContrastBorders}
          className={`w-full inline-flex items-center justify-center gap-2 min-h-11 px-3 py-2 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
            highContrastBorders
              ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-950 dark:border-slate-100'
              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-800'
          }`}
        >
          <Contrast className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>High-Contrast Borders: {highContrastBorders ? 'On' : 'Off'}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="region"
      aria-label="Display and accessibility preferences"
      className="flex flex-wrap items-center justify-between gap-2 sm:gap-4 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/80 px-4 sm:px-6 lg:px-8 py-2 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <span className="sr-only sm:not-sr-only text-xs font-medium text-slate-600 dark:text-slate-300">
          Accessibility Display
        </span>

        {/* Theme Switcher */}
        <div
          role="group"
          aria-label="Color theme"
          className="inline-flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5"
        >
          <button
            type="button"
            onClick={() => onThemeChange('light')}
            aria-pressed={theme === 'light'}
            className={`inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              theme === 'light'
                ? 'bg-blue-700 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Sun className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Light</span>
          </button>
          <button
            type="button"
            onClick={() => onThemeChange('dark')}
            aria-pressed={theme === 'dark'}
            className={`inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              theme === 'dark'
                ? 'bg-blue-500 text-slate-950 font-semibold'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Moon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Dark</span>
          </button>
        </div>

        {/* Text Scale */}
        <div
          role="group"
          aria-label="Text size"
          className="inline-flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5"
        >
          <span className="inline-flex items-center gap-1 px-2 text-xs text-slate-500 dark:text-slate-400">
            <Type className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="sr-only">Text size</span>
          </span>
          {(
            [
              { key: 'standard', label: '100%' },
              { key: 'large', label: '112%' },
              { key: 'xlarge', label: '125%' },
            ] as const
          ).map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => onTextScaleChange(option.key)}
              aria-pressed={textScale === option.key}
              aria-label={`Set text size to ${option.label}`}
              className={`min-h-9 px-2.5 py-1.5 rounded-md text-xs font-mono tabular-nums whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                textScale === option.key
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 font-semibold'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={onToggleHighContrast}
        aria-pressed={highContrastBorders}
        className={`inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
          highContrastBorders
            ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-950 dark:border-slate-100'
            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100 dark:bg-slate-950 dark:text-slate-200 dark:border-slate-700 dark:hover:bg-slate-800'
        }`}
      >
        <Contrast className="w-3.5 h-3.5" aria-hidden="true" />
        <span>High-Contrast Borders: {highContrastBorders ? 'On' : 'Off'}</span>
      </button>
    </div>
  );
}

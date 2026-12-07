'use client';

import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Download, RefreshCw, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ChartExportFormat, TextElementStyle } from '@/lib/chart-style';
import { VisualStyleControls } from './VisualStyleControls';
import {
  DEFAULT_EXPORT_FORMATS,
  MAX_TITLE_LENGTH,
  fontOptionsFor,
  resolveTitle,
  targetOptionsFor,
  withTitleOverride,
  type ChartFormat,
  type ChartFormatSpec,
} from './format';

const EXPORT_ORDER: ChartExportFormat[] = ['png', 'pdf', 'svg'];
const EXPORT_LABELS: Record<ChartExportFormat, string> = { png: 'PNG', pdf: 'PDF', svg: 'SVG' };

const checkboxLabelClass = 'flex items-center gap-2 text-sm text-gray-700 cursor-pointer';
const checkboxClass = 'rounded border-gray-300 text-indigo-600 focus:ring-indigo-500';
const fieldLabelClass = 'block text-sm font-medium text-gray-700 mb-2';

export type ChartFormatPanelProps = {
  spec: ChartFormatSpec;
  /** The format as edited (useChartFormat's `format`). */
  format: ChartFormat;
  onChange: (format: ChartFormat) => void;
  onReset: () => void;
  /** The chart's own title as plain text; the "Title text" box starts from it. */
  defaultTitle?: string;
  /** What a custom title is bound to (see resolveTitle); default: the default title. Same as the chart's. */
  titleKey?: string;
  /** Charts drawn by the server: show "Apply changes". */
  onApply?: () => void;
  applying?: boolean;
  applyDisabled?: boolean;
  onExport: (format: ChartExportFormat) => void;
  /** The format being saved (its button shows "…"; all are disabled meanwhile). */
  exporting?: ChartExportFormat | null;
  exportDisabled?: boolean;
  exportNote?: ReactNode;
  error?: string | null;
  /** A note about the last save that is not an error (useExportAction's `notice`). */
  notice?: string | null;
};

/**
 * "Title text" box. While it has focus it shows exactly what is typed (it may be emptied to type a new
 * title); an empty or default text removes the custom title.
 */
function TitleTextField({
  id,
  value,
  placeholder,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  onChange: (text: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div>
      <label htmlFor={id} className={fieldLabelClass}>
        Title text
      </label>
      <input
        id={id}
        type="text"
        value={draft ?? value}
        maxLength={MAX_TITLE_LENGTH}
        placeholder={placeholder || 'Chart title'}
        disabled={disabled}
        onFocus={() => setDraft(value)}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(e.target.value);
        }}
        onBlur={() => setDraft(null)}
        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400"
      />
    </div>
  );
}

/**
 * The Appearance panel of a chart (used in the IVCCA format drawer and beside server-drawn charts):
 * text element, font, size and colour; chart colours; title; palette and switches; reset; save.
 * Every change goes through `onChange`.
 */
export function ChartFormatPanel({
  spec,
  format,
  onChange,
  onReset,
  defaultTitle,
  titleKey,
  onApply,
  applying = false,
  applyDisabled = false,
  onExport,
  exporting = null,
  exportDisabled = false,
  exportNote,
  error,
  notice,
}: ChartFormatPanelProps) {
  const reactId = useId();
  const idPrefix = `chart-format-${spec.id.replace(/[^A-Za-z0-9_-]/g, '-')}-${reactId.replace(/[^A-Za-z0-9_-]/g, '')}`;
  const selected = spec.targets.includes(format.selectedTarget)
    ? format.selectedTarget
    : (spec.targets[0] ?? format.selectedTarget);
  const activeStyle = format.text[selected];
  const title = defaultTitle ?? '';
  const [primary, secondary] = spec.colors ?? [];
  const formats = EXPORT_ORDER.filter((f) => (spec.formats ?? DEFAULT_EXPORT_FORMATS).includes(f));
  const exportBusy = exporting !== null;

  const changeStyle = (patch: Partial<TextElementStyle>) => {
    const next: ChartFormat = {
      ...format,
      text: { ...format.text, [selected]: { ...format.text[selected], ...patch } },
    };
    // Setting a tick size by hand ends the automatic size.
    if (patch.fontSize !== undefined && selected === 'ticks' && spec.autoTickSize) next.autoTickSize = false;
    onChange(next);
  };
  const changeColor = (key: string) => (color: string) =>
    onChange({ ...format, colors: { ...format.colors, [key]: color } });

  const extraControls = (
    <>
      {selected === 'title' && spec.title === 'optional' && (
        <label className={checkboxLabelClass}>
          <input
            type="checkbox"
            checked={format.showTitle}
            onChange={(e) => onChange({ ...format, showTitle: e.target.checked })}
            className={checkboxClass}
          />
          Show title in chart
        </label>
      )}
      {selected === 'title' && spec.title !== 'none' && (
        <TitleTextField
          id={`${idPrefix}-title-text`}
          value={resolveTitle(format, title, titleKey)}
          placeholder={title}
          disabled={spec.title === 'optional' && !format.showTitle}
          onChange={(text) => onChange(withTitleOverride(format, text, title, titleKey))}
        />
      )}
      {selected === 'ticks' && spec.autoTickSize && (
        <label className={checkboxLabelClass}>
          <input
            type="checkbox"
            checked={format.autoTickSize}
            onChange={(e) => onChange({ ...format, autoTickSize: e.target.checked })}
            className={checkboxClass}
          />
          Automatic size (fits the cells)
        </label>
      )}
      {spec.palette && (
        <div>
          <label htmlFor={`${idPrefix}-palette`} className={fieldLabelClass}>
            {spec.palette.label}
          </label>
          <select
            id={`${idPrefix}-palette`}
            value={format.palette ?? spec.palette.default}
            onChange={(e) => onChange({ ...format, palette: e.target.value })}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900"
          >
            {spec.palette.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {spec.toggles?.map((role) => (
        <label key={role.key} className={checkboxLabelClass}>
          <input
            type="checkbox"
            checked={format.toggles[role.key] ?? role.default}
            onChange={(e) => onChange({ ...format, toggles: { ...format.toggles, [role.key]: e.target.checked } })}
            className={checkboxClass}
          />
          {role.label}
        </label>
      ))}
    </>
  );

  return (
    <div className="space-y-5">
      <VisualStyleControls
        idPrefix={idPrefix}
        targetLabel="chart"
        targetOptions={targetOptionsFor(spec)}
        selectedTarget={selected}
        onTargetChange={(value) => {
          const target = spec.targets.find((t) => t === value);
          if (target) onChange({ ...format, selectedTarget: target });
        }}
        activeStyle={activeStyle}
        onStyleChange={changeStyle}
        fontFamilyOptions={fontOptionsFor(spec)}
        graphColorLabel={primary?.label}
        graphColor={primary ? (format.colors[primary.key] ?? primary.default) : undefined}
        onGraphColorChange={primary ? changeColor(primary.key) : undefined}
        secondaryGraphColorLabel={secondary?.label}
        secondaryGraphColor={secondary ? (format.colors[secondary.key] ?? secondary.default) : undefined}
        onSecondaryGraphColorChange={secondary ? changeColor(secondary.key) : undefined}
        extraControls={extraControls}
      />

      <button
        type="button"
        onClick={onReset}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-800"
      >
        <RotateCcw className="h-3.5 w-3.5" aria-hidden />
        Reset to defaults
      </button>

      {onApply && (
        <button
          type="button"
          onClick={onApply}
          disabled={applying || applyDisabled}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          <RefreshCw className={cn('h-4 w-4', applying && 'animate-spin')} aria-hidden />
          Apply changes
        </button>
      )}

      {formats.length > 0 && (
        <div className="border-t border-gray-200 pt-4 space-y-3">
          <div className="flex items-center gap-2 text-gray-900 font-semibold text-sm">
            <Download className="h-4 w-4 text-indigo-600" aria-hidden />
            Save chart
          </div>
          <div
            className={cn(
              'grid gap-2',
              formats.length === 1 ? 'grid-cols-1' : formats.length === 2 ? 'grid-cols-2' : 'grid-cols-3',
            )}
          >
            {formats.map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => onExport(f)}
                disabled={exportDisabled || exportBusy}
                aria-busy={exporting === f}
                aria-label={exporting === f ? `Saving ${EXPORT_LABELS[f]}` : `Save as ${EXPORT_LABELS[f]}`}
                className="rounded-lg border border-gray-300 bg-white px-2 py-2 text-xs font-semibold text-gray-800 hover:border-indigo-400 hover:bg-indigo-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {exporting === f ? '…' : EXPORT_LABELS[f]}
              </button>
            ))}
          </div>
        </div>
      )}

      {exportNote && <p className="text-xs text-gray-500">{exportNote}</p>}
      {notice && (
        <p role="status" className="text-xs text-gray-700 break-words">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600 break-words">
          {error}
        </p>
      )}
    </div>
  );
}

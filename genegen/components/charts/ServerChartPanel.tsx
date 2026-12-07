'use client';

import { RefreshCw } from 'lucide-react';
import type { ChartExportFormat } from '@/lib/chart-style';
import { ChartFormatPanel } from './ChartFormatPanel';
import type { ChartFormat, ChartFormatSpec } from './format';

type ServerChartPanelProps = {
  title: string;
  subtitle?: string;
  /** Data URL of the chart the server drew, or null while there is none. */
  chartSrc: string | null;
  /** The chart is being drawn (Apply changes). */
  loading: boolean;
  /** The file being saved, if any. */
  exporting: ChartExportFormat | null;
  spec: ChartFormatSpec;
  /** The format as edited (useChartFormat's `format`). */
  format: ChartFormat;
  onChange: (format: ChartFormat) => void;
  onReset: () => void;
  /** The title the server draws by default (plain text). */
  defaultTitle: string;
  onApply: () => void;
  onExport: (format: ChartExportFormat) => void;
  error?: string | null;
};

/**
 * A chart drawn by the server (matplotlib), as in Thematic GO: the chart on the left, its Appearance panel on
 * the right (below it on small screens). Changes are drawn by "Apply changes"; the server also makes the
 * saved PNG / PDF / SVG files.
 */
export function ServerChartPanel({
  title,
  subtitle,
  chartSrc,
  loading,
  exporting,
  spec,
  format,
  onChange,
  onReset,
  defaultTitle,
  onApply,
  onExport,
  error,
}: ServerChartPanelProps) {
  return (
    <div className="light-surface bg-white rounded-2xl shadow-lg border border-gray-100 p-6 md:p-8">
      <div className="text-center mb-6 md:text-left">
        <h3 className="text-xl md:text-2xl font-bold text-gray-900 mb-1">{title}</h3>
        {subtitle ? <p className="text-gray-600 text-sm md:text-base">{subtitle}</p> : null}
      </div>

      <div className="flex flex-col lg:flex-row gap-6">
        <div className="flex-1 min-w-0">
          <div className="flex justify-center items-center rounded-xl border border-gray-200 bg-gray-50/80 p-4 min-h-[320px]">
            {loading ? (
              <div className="flex flex-col items-center gap-3 text-gray-500">
                <RefreshCw className="h-8 w-8 animate-spin text-indigo-500" />
                <span className="text-sm">Generating chart…</span>
              </div>
            ) : chartSrc ? (
              // eslint-disable-next-line @next/next/no-img-element -- matplotlib image from the server (data URL)
              <img
                src={chartSrc}
                alt={title}
                className="max-w-full h-auto rounded-lg shadow-md"
                style={{ minHeight: '280px', maxHeight: '640px' }}
              />
            ) : (
              <p className="text-sm text-gray-500">No chart available yet.</p>
            )}
          </div>
        </div>

        <aside className="w-full lg:w-72 shrink-0 rounded-xl border border-gray-200 bg-gray-50 p-5">
          <ChartFormatPanel
            spec={spec}
            format={format}
            onChange={onChange}
            onReset={onReset}
            defaultTitle={defaultTitle}
            onApply={onApply}
            applying={loading}
            applyDisabled={!chartSrc || exporting !== null}
            onExport={onExport}
            exporting={exporting}
            exportDisabled={!chartSrc || loading}
            error={error}
          />
        </aside>
      </div>
    </div>
  );
}

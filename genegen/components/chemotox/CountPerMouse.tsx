'use client';

import { useMemo, useState } from 'react';
import { ChartFormatPanel } from '@/components/charts/ChartFormatPanel';
import { ChartFormatButton, ChartFormatDrawer, useChartFormatDrawer } from '@/components/charts/ChartFormatDrawer';
import { useChartFormat, useExportAction } from '@/components/charts/useChartFormat';
import { Chart, ExportMenu, useChartExport } from '@/components/ivcca/Chart';
import { Segmented } from '@/components/ivcca/ui';
import { COUNT_PER_MOUSE_SPEC, countPerMouseDefaultTitle, countPerMouseTitle } from './chartSpecs';

export interface MouseCount {
  group: string; // 'control' (not treated) or '10mg' (oxaliplatin 10 mg/kg)
  mouse: string; // 'm1', 'm2', ...
  count: number;
}

/** The fields of a ChemoTox search row (one organ) that the per-mouse panel uses. */
export interface OrganRow {
  organ: string;
  gene_symbol: string;
  p_value: string;
  fdr_step_up: string;
  fold_change: string;
  // null: no per-mouse table for this organ; []: gene not in it; absent: backend predates per-mouse counts
  mouse_counts?: MouseCount[] | null;
}

// Each group's colour is a colour role of COUNT_PER_MOUSE_SPEC (same key).
const GROUPS = [
  { key: 'control', label: 'Control' },
  { key: '10mg', label: '10 mg/kg' },
];

const mouseNumber = (mouse: string) => Number(mouse.replace(/^m/i, '')) || 0;

const formatCount = (value: number) =>
  value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Statistics as in the GSA table: fixed decimals, scientific notation for very small values. */
function formatStat(value: string, digits = 3) {
  const num = Number(value);
  if (value === '' || !Number.isFinite(num)) return '—';
  return num !== 0 && Math.abs(num) < 0.001 ? num.toExponential(2) : num.toFixed(digits);
}

function rgba(hex: string, alpha: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const hasCounts = (row: OrganRow) => Boolean(row.mouse_counts && row.mouse_counts.length > 0);

/**
 * Count per mouse for one organ at a time, like Partek's dot plot: pick the organ, and Control (left)
 * is compared with 10 mg/kg (right). Each dot is one mouse; the box shows the spread, the dashed line the mean.
 */
export function CountPerMousePanel({ results }: { results: OrganRow[] }) {
  const [chosen, setChosen] = useState('');
  const available = results.filter(hasCounts).map((r) => r.organ);
  // The chosen organ stays selected across searches; a gene without it falls back to the first organ with data
  const organ = available.includes(chosen) ? chosen : (available[0] ?? '');
  const row = results.find((r) => r.organ === organ);
  const gene = row?.gene_symbol ?? results[0]?.gene_symbol ?? '';
  const { onInitialized, exportAs } = useChartExport(`${gene}_${organ}_count_per_mouse`);
  const { format, applied, setFormat, reset } = useChartFormat(COUNT_PER_MOUSE_SPEC);
  const drawer = useChartFormatDrawer(COUNT_PER_MOUSE_SPEC.id);
  const save = useExportAction(exportAs);
  // The colours as strings: a change of fonts or title then keeps the traces (and the zoom).
  const controlColor = applied.colors.control;
  const treatedColor = applied.colors['10mg'];

  const groups = useMemo(() => {
    const colors: Record<string, string> = { control: controlColor, '10mg': treatedColor };
    return GROUPS.map((g) => ({
      ...g,
      color: colors[g.key],
      points: (row?.mouse_counts ?? [])
        .filter((c) => c.group === g.key)
        .sort((a, b) => mouseNumber(a.mouse) - mouseNumber(b.mouse)),
    }));
  }, [row, controlColor, treatedColor]);
  const mice = useMemo(
    () =>
      Array.from(new Set(groups.flatMap((g) => g.points.map((p) => p.mouse)))).sort(
        (a, b) => mouseNumber(a) - mouseNumber(b),
      ),
    [groups],
  );

  const data = useMemo(
    () =>
      groups.map((g) => ({
        type: 'box',
        name: g.label,
        x: g.points.map(() => `${g.label} (n=${g.points.length})`),
        y: g.points.map((p) => p.count),
        text: g.points.map((p) => p.mouse),
        boxpoints: 'all',
        jitter: 0.6,
        pointpos: 0,
        boxmean: true,
        whiskerwidth: 0.5,
        fillcolor: rgba(g.color, 0.12),
        line: { color: g.color, width: 1.5 },
        marker: { color: g.color, size: 10, line: { color: '#ffffff', width: 1 } },
        hoveron: 'points',
        hovertemplate: `<b>%{text}</b> · ${g.label}<br>Count: %{y:,.1f}<extra></extra>`,
      })),
    [groups],
  );

  // Title: gene · organ (or the custom title), then the statistics. Its fonts, and those of the axis title and
  // the group and count labels, come from the chart format.
  const defaultTitle = countPerMouseDefaultTitle(gene, organ);
  const titleText = countPerMouseTitle(
    applied,
    gene,
    organ,
    `Fold change ${formatStat(row?.fold_change ?? '')}` +
      ` · P-value ${formatStat(row?.p_value ?? '')} · FDR ${formatStat(row?.fdr_step_up ?? '')}`,
  );
  const layout = useMemo(
    () => ({
      title: {
        text: titleText,
        x: 0,
        xref: 'paper',
        xanchor: 'left',
        y: 0.97,
        yref: 'container',
        yanchor: 'top',
      },
      showlegend: false,
      margin: { l: 64, r: 16, t: 72, b: 48 },
      xaxis: { type: 'category', showgrid: false },
      yaxis: { title: { text: 'Count' }, rangemode: 'tozero', tickformat: ',' },
    }),
    [titleText],
  );

  if (available.length === 0) return null;
  const unavailable = results.filter((r) => !hasCounts(r)).map((r) => r.organ);

  return (
    <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden mb-8">
      <div className="px-6 py-4 border-b border-gray-200 bg-gray-50 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold text-gray-900">Count per Mouse</h3>
          <p className="text-sm text-gray-600">
            Pick an organ to compare Control (not treated) with 10 mg/kg oxaliplatin. Each dot is one mouse; the box
            shows the spread and the dashed line the mean.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ChartFormatButton open={drawer.open} onClick={drawer.toggle} />
          <ExportMenu onExport={exportAs} />
        </div>
      </div>
      <ChartFormatDrawer open={drawer.open} onClose={() => drawer.setOpen(false)} title={COUNT_PER_MOUSE_SPEC.name}>
        <ChartFormatPanel
          spec={COUNT_PER_MOUSE_SPEC}
          format={format}
          onChange={setFormat}
          onReset={reset}
          defaultTitle={defaultTitle}
          onExport={save.run}
          exporting={save.exporting}
          error={save.error}
        />
      </ChartFormatDrawer>

      <div className="px-6 pt-4">
        <div className="max-w-full overflow-x-auto pb-1">
          <Segmented
            ariaLabel="Organ"
            value={organ}
            onChange={setChosen}
            options={results.map((r) => ({
              value: r.organ,
              label: r.organ,
              disabled: !hasCounts(r),
              title:
                r.mouse_counts == null
                  ? 'No per-mouse data for this organ yet'
                  : r.mouse_counts.length === 0
                    ? 'No per-mouse counts for this gene in this organ'
                    : undefined,
            }))}
          />
        </div>
        {unavailable.length > 0 && (
          <p className="mt-2 text-xs text-gray-500">No per-mouse data: {unavailable.join(', ')}</p>
        )}
      </div>

      <div className="flex flex-col gap-6 px-6 py-5 lg:flex-row lg:items-start">
        <Chart
          data={data}
          layout={layout}
          height={420}
          onInitialized={onInitialized}
          className="w-full lg:max-w-2xl"
          format={{ spec: COUNT_PER_MOUSE_SPEC, value: applied, defaultTitle }}
        />

        <table className="text-sm lg:mt-16">
          <thead>
            <tr className="border-b border-gray-200 text-xs uppercase tracking-wider text-gray-500">
              <th className="py-2 pr-6 text-left font-medium">Mouse</th>
              {groups.map((g) => (
                <th key={g.key} className="whitespace-nowrap py-2 pl-4 text-right font-medium" style={{ color: g.color }}>
                  {g.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 tabular-nums text-gray-900">
            {mice.map((mouse) => (
              <tr key={mouse}>
                <td className="py-1.5 pr-6 text-gray-600">{mouse}</td>
                {groups.map((g) => {
                  const point = g.points.find((p) => p.mouse === mouse);
                  return (
                    <td key={g.key} className="py-1.5 pl-4 text-right">
                      {point ? (
                        formatCount(point.count)
                      ) : (
                        <span className="text-gray-400" title="No data: this mouse's RNA degraded">
                          —
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="border-t border-gray-300 font-medium">
              <td className="py-1.5 pr-6 text-gray-600">Mean</td>
              {groups.map((g) => (
                <td key={g.key} className="py-1.5 pl-4 text-right">
                  {g.points.length
                    ? formatCount(g.points.reduce((sum, p) => sum + p.count, 0) / g.points.length)
                    : '—'}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="px-6 pb-5 text-xs text-gray-500">A dash means no data for that mouse: its RNA degraded.</p>
    </div>
  );
}

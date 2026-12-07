'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { ArrowRight, Copy, Grid3x3, Layers, Play, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ChartFormatButton, ChartFormatDrawer, useChartFormatDrawer } from '@/components/charts/ChartFormatDrawer';
import { ChartFormatPanel } from '@/components/charts/ChartFormatPanel';
import { exportSvgElement } from '@/components/charts/export';
import {
  cssFontFamily,
  resolveTitle,
  titleBandHeight,
  type ChartExportFormat,
  type ChartFormat,
  type ChartFormatSpec,
  type ColorRole,
} from '@/components/charts/format';
import { useChartFormat, useExportAction } from '@/components/charts/useChartFormat';
import { Chart, ExportMenu, useChartExport } from '../Chart';
import { ivccaApi } from '../api';
import type { ComparePathwaysResponse, MultiPathwayResponse, MultiPathwayRow } from '../api';
import {
  blockGrid,
  crossStats,
  histogram,
  matchGenes,
  pathwayRanking,
  withinStats,
} from '../matrix';
import { GeneCombobox, GeneSetPicker, selectedSets } from '../pickers';
import { useIvcca, useToolState } from '../store';
import { INK, PALETTES, SERIES, fmt } from '../theme';
import type { GeneSet, MatrixData } from '../types';
import {
  Badge,
  BusyOverlay,
  Btn,
  Card,
  DataTable,
  EmptyState,
  Field,
  InlineError,
  NumberInput,
  Notice,
  Segmented,
  StatTile,
  Toggle,
  ToolHeader,
  ValueBar,
} from '../ui';
import { RequireRootMatrix } from './common';

const stripExt = (name: string) => name.replace(/\.txt$/i, '');

/* ------------------------------------------------------------------ */
/* Chart formats (see components/charts): one spec per chart          */
/* ------------------------------------------------------------------ */

const HEATMAP_PALETTE: NonNullable<ChartFormatSpec['palette']> = {
  label: 'Colour scale',
  options: (['blue-red', 'purple-green'] as const).map((value) => ({ value, label: PALETTES[value].label })),
  default: 'blue-red',
};

/** The block heatmaps' text: gene labels 10 px and the colour bar at Plotly's 12 px, both in ink. */
const HEATMAP_TEXT: ChartFormatSpec['text'] = {
  ticks: { fontSize: 10, fontColor: INK.primary },
  legend: { fontSize: 12, fontColor: INK.primary },
};

/** Horizontal bar charts: numbers on the x axis, gene labels (11 px, ink) on the y axis. */
const BAR_CHART_TEXT: Pick<ChartFormatSpec, 'targets' | 'targetLabels' | 'text' | 'tickTargets'> = {
  targets: ['title', 'axis', 'ticks', 'labels'],
  targetLabels: { labels: 'Gene labels' },
  text: { labels: { fontSize: 11, fontColor: INK.primary } },
  tickTargets: { yaxis: 'labels' },
};

const SIGNED_COLORS: ColorRole[] = [
  { key: 'positive', label: 'Positive r', default: SERIES[7] },
  { key: 'negative', label: 'Negative r', default: SERIES[0] },
];

/** Single pathway: the pathway matrix (#15). */
export const PATHWAY_HEATMAP_SPEC: ChartFormatSpec = {
  id: 'ivcca.pathway.heatmap',
  name: 'Pathway matrix',
  fonts: 'browser',
  targets: ['title', 'ticks', 'legend'],
  targetLabels: { ticks: 'Gene labels', legend: 'Colour bar' },
  text: HEATMAP_TEXT,
  title: 'optional',
  palette: HEATMAP_PALETTE,
};

/** Pathway ↔ pathway: cross-correlation heatmap, its axes titled with the two set names (#16). */
export const CROSS_HEATMAP_SPEC: ChartFormatSpec = {
  id: 'ivcca.compare.cross-heatmap',
  name: 'Cross-correlation',
  fonts: 'browser',
  targets: ['title', 'axis', 'ticks', 'legend'],
  targetLabels: { ticks: 'Gene labels', legend: 'Colour bar' },
  text: HEATMAP_TEXT,
  title: 'optional',
  palette: HEATMAP_PALETTE,
};

/** Single pathway: genes by connectivity within the pathway (#17). */
export const CONNECTIVITY_SPEC: ChartFormatSpec = {
  id: 'ivcca.pathway.connectivity',
  name: 'Genes by connectivity',
  fonts: 'browser',
  ...BAR_CHART_TEXT,
  title: 'optional',
  colors: [{ key: 'bar', label: 'Bars', default: SERIES[0] }],
};

/** Gene → genes: the strongest partners (#18). */
export const PARTNERS_SPEC: ChartFormatSpec = {
  id: 'ivcca.gene-genes.partners',
  name: 'Strongest partners',
  fonts: 'browser',
  ...BAR_CHART_TEXT,
  title: 'optional',
  colors: SIGNED_COLORS,
};

/** Gene → genes: distribution of r (#19). */
export const R_DISTRIBUTION_SPEC: ChartFormatSpec = {
  id: 'ivcca.gene-genes.histogram',
  name: 'Distribution of r',
  fonts: 'browser',
  targets: ['title', 'axis', 'ticks'],
  title: 'optional',
  colors: SIGNED_COLORS,
};

/** Gene → pathways: coupling to each pathway, pathway names on the y axis (#20). */
export const COUPLING_SPEC: ChartFormatSpec = {
  id: 'ivcca.gene-pathways.coupling',
  name: 'Coupling to pathways',
  fonts: 'browser',
  targets: ['title', 'axis', 'ticks', 'labels', 'legend'],
  targetLabels: { labels: 'Pathway labels' },
  text: { labels: { fontSize: 11, fontColor: INK.primary } },
  tickTargets: { yaxis: 'labels' },
  title: 'optional',
  colors: [
    { key: 'meanAbs', label: 'Mean |r|', default: SERIES[0] },
    { key: 'mean', label: 'Mean r', default: SERIES[1] },
  ],
};

/** Gene → pathways: the gene against each gene of one pathway (#21). */
export const PATHWAY_DETAIL_SPEC: ChartFormatSpec = {
  id: 'ivcca.gene-pathways.detail',
  name: 'Gene vs pathway genes',
  fonts: 'browser',
  ...BAR_CHART_TEXT,
  title: 'optional',
  colors: SIGNED_COLORS,
};

/**
 * Multi-pathway CECI (#22). One element styles the tick labels of both axes; it keeps the colour of the
 * pathway names (ink). The threshold label is the chart's only annotation.
 */
export const CECI_SPEC: ChartFormatSpec = {
  id: 'ivcca.ceci',
  name: 'CECI by pathway',
  fonts: 'browser',
  targets: ['title', 'axis', 'ticks', 'labels'],
  targetLabels: { labels: 'Threshold label' },
  text: { ticks: { fontSize: 11, fontColor: INK.primary }, labels: { fontSize: 11, fontColor: INK.secondary } },
  title: 'optional',
  colors: [
    { key: 'significant', label: 'Significant (z ≥ 1.96)', default: SERIES[0] },
    { key: 'other', label: 'Other pathways', default: '#9ec5f4' },
  ],
};

/** Pathway ↔ pathway: Venn diagram, drawn as SVG (#23). */
export const VENN_SPEC: ChartFormatSpec = {
  id: 'ivcca.compare.venn',
  name: 'Overlap',
  fonts: 'browser',
  targets: ['title', 'labels', 'legend'],
  targetLabels: { labels: 'Counts', legend: 'Set names' },
  text: { labels: { fontSize: 20, fontColor: INK.primary }, legend: { fontSize: 13, fontColor: '#334155' } },
  title: 'optional',
  colors: [
    { key: 'a', label: 'Set A', default: SERIES[0] },
    { key: 'b', label: 'Set B', default: SERIES[1] },
  ],
};

/** Format of one chart: its state, its Format drawer and the drawer's Save buttons. */
function useChartFormatting(spec: ChartFormatSpec, exportAs: (format: ChartExportFormat) => Promise<unknown>) {
  const { format, applied, setFormat, reset } = useChartFormat(spec);
  const drawer = useChartFormatDrawer(spec.id);
  const saving = useExportAction(exportAs);
  return { spec, format, applied, setFormat, reset, drawer, saving };
}

type ChartFormatting = ReturnType<typeof useChartFormatting>;

/** A chart card's Format button and Export menu. */
function ChartActions({ chart, onExport }: { chart: ChartFormatting; onExport: (format: ChartExportFormat) => Promise<unknown> }) {
  return (
    <>
      <ChartFormatButton open={chart.drawer.open} onClick={chart.drawer.toggle} />
      <ExportMenu onExport={onExport} />
    </>
  );
}

/** A chart's Format drawer (portalled to the page, so it may sit anywhere in the card). */
function FormatDrawer({ chart, defaultTitle }: { chart: ChartFormatting; defaultTitle: string }) {
  return (
    <ChartFormatDrawer open={chart.drawer.open} onClose={() => chart.drawer.setOpen(false)} title={chart.spec.name}>
      <ChartFormatPanel
        spec={chart.spec}
        format={chart.format}
        onChange={chart.setFormat}
        onReset={chart.reset}
        defaultTitle={defaultTitle}
        onExport={chart.saving.run}
        exporting={chart.saving.exporting}
        error={chart.saving.error}
      />
    </ChartFormatDrawer>
  );
}

/** Colour key in a card subtitle; it follows the chart's current colours. */
function Swatch({ color }: { color: string }) {
  return <span aria-hidden className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ backgroundColor: color }} />;
}

/**
 * Top margin that holds a one-row legend placed just above the plot (y 1.02, anchored at its bottom), as
 * Plotly would push the margin for it. Plotly does not know that an in-chart title's band is part of the top
 * margin, so without this the legend would sit in the band, over the title. Plotly's legend row is
 * max(1.3 × font size, 16) + 3 px high plus 2 × 5 px padding, and it sits 2 % of the plot height above the plot.
 */
export function topLegendMargin(legendFontSize: number, height: number, bottomMargin: number): number {
  const legend = Math.ceil(Math.max(legendFontSize * 1.3, 16) + 3 + 10);
  return Math.ceil((legend + 0.02 * (height - bottomMargin)) / 1.02);
}

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

/** Inputs on the left, results on the right. */
function ToolLayout({ inputs, children }: { inputs: ReactNode; children: ReactNode }) {
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
      <Card title="Inputs" className="xl:sticky xl:top-[8.5rem]">
        <div className="space-y-5">{inputs}</div>
      </Card>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function FullDatasetNote({ matrix }: { matrix: MatrixData }) {
  return (
    <p className="text-xs leading-relaxed text-slate-500">
      Genes are looked up in the original dataset ({matrix.n.toLocaleString()} genes), case-insensitively.
    </p>
  );
}

/**
 * Turns a gene list into its own pathway matrix (rows/columns cut from the full matrix)
 * and switches the workspace to it, so every analysis tool runs on it.
 */
function useOpenPathwayMatrix() {
  const { createPathwayScope, setActiveTool, busy } = useIvcca();
  const open = async (name: string, genes: string[], sourceSetId?: string) => {
    const scope = await createPathwayScope({ name, genes, sourceSetId });
    if (scope) setActiveTool('heatmap');
    return scope;
  };
  return { open, opening: Boolean(busy.subset) };
}

function OpenMatrixButton({
  name,
  genes,
  found,
  sourceSetId,
  variant = 'primary',
  label,
  className,
}: {
  name: string;
  genes: string[];
  found: number;
  sourceSetId?: string;
  variant?: 'primary' | 'secondary';
  label?: string;
  className?: string;
}) {
  const { open, opening } = useOpenPathwayMatrix();
  return (
    <Btn
      variant={variant}
      className={className}
      icon={<Grid3x3 className="h-4 w-4" />}
      loading={opening}
      disabled={found < 2}
      title={found < 2 ? 'At least two genes must be in the dataset' : undefined}
      onClick={() => void open(name, genes, sourceSetId)}
    >
      {label ?? `Build ${found} × ${found} matrix`}
    </Btn>
  );
}

/** Existing pathway matrices in this session, with open / remove. */
function PathwayMatrices() {
  const { scopes, session, setActiveScope, removeScope, setActiveTool } = useIvcca();
  const pathways = scopes.filter((s) => s.kind === 'pathway');
  if (!pathways.length) return null;
  return (
    <Field label="Pathway matrices in this session">
      <ul className="overflow-hidden rounded-lg border border-slate-200">
        {pathways.map((s) => (
          <li key={s.id} className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 text-sm last:border-0">
            <Layers className={cn('h-3.5 w-3.5 shrink-0', s.id === session?.scope.id ? 'text-violet-600' : 'text-slate-400')} />
            <span className="min-w-0 flex-1 truncate font-medium text-slate-800">{s.label}</span>
            <span className="shrink-0 text-xs tabular-nums text-slate-500">
              {s.nGenes}×{s.nGenes}
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveScope(s.id);
                setActiveTool('heatmap');
              }}
              className="text-xs font-medium text-teal-700 hover:text-teal-900"
            >
              Open
            </button>
            <button
              type="button"
              aria-label={`Remove ${s.label}`}
              onClick={() => window.confirm(`Remove the pathway matrix “${s.label}”?`) && removeScope(s.id)}
              className="text-slate-400 hover:text-red-600"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </Field>
  );
}

function MissingGenes({ missing }: { missing: string[] }) {
  if (!missing.length) return null;
  return (
    <Notice tone="warn">
      {missing.length} gene{missing.length === 1 ? ' is' : 's are'} not in the dataset:{' '}
      <span className="font-mono">{missing.slice(0, 40).join(', ')}{missing.length > 40 ? ` … +${missing.length - 40}` : ''}</span>
    </Notice>
  );
}

/**
 * Horizontal bar chart of signed values (positive / negative colours, keyed in the subtitle), or one hue
 * for magnitudes. Its spec has the colours 'positive' and 'negative', or 'bar' for magnitudes.
 */
function SignedBars({
  spec,
  labels,
  values,
  title,
  chartTitle,
  subtitle,
  xTitle,
  exportName,
  range,
  magnitude,
}: {
  spec: ChartFormatSpec;
  labels: string[];
  values: number[];
  title: string;
  /** Default in-chart title, when it should name more than the card title does (default: the card title). */
  chartTitle?: string;
  subtitle?: string;
  xTitle: string;
  exportName: string;
  range?: [number, number];
  magnitude?: boolean;
}) {
  const { onInitialized, exportAs } = useChartExport(exportName);
  const chart = useChartFormatting(spec, exportAs);
  const { bar, positive, negative } = chart.applied.colors;
  const height = Math.max(240, Math.min(900, labels.length * 22 + 80));
  const data = useMemo(
    () => [
      {
        type: 'bar',
        orientation: 'h',
        y: labels,
        x: values,
        marker: { color: magnitude ? bar : values.map((v) => (v >= 0 ? positive : negative)) },
        width: 0.7,
        hovertemplate: '<b>%{y}</b><br>%{x:.3f}<extra></extra>',
      },
    ],
    [labels, values, magnitude, bar, positive, negative],
  );
  const rangeMin = range?.[0];
  const rangeMax = range?.[1];
  const layout = useMemo(
    () => ({
      margin: { l: 12, r: 24, t: 8, b: 48 },
      xaxis: {
        title: { text: xTitle },
        range: rangeMin === undefined || rangeMax === undefined ? undefined : [rangeMin, rangeMax],
        zeroline: true,
        zerolinecolor: INK.axis,
      },
      yaxis: { type: 'category', autorange: 'reversed', automargin: true, showgrid: false },
      bargap: 0.2,
      showlegend: false,
    }),
    [xTitle, rangeMin, rangeMax],
  );
  const defaultTitle = chartTitle ?? title;
  return (
    <Card
      title={title}
      subtitle={
        magnitude ? (
          subtitle
        ) : (
          <>
            {subtitle ? `${subtitle} · ` : null}
            <Swatch color={positive} />
            {'positive, '}
            <Swatch color={negative} />
            {'negative'}
          </>
        )
      }
      actions={<ChartActions chart={chart} onExport={exportAs} />}
      bodyClassName="p-2"
    >
      <Chart
        onInitialized={onInitialized}
        height={height}
        data={data}
        layout={layout}
        format={{ spec, value: chart.applied, defaultTitle }}
      />
      <FormatDrawer chart={chart} defaultTitle={defaultTitle} />
    </Card>
  );
}

/** Plotly colour scale of a block heatmap: blue – red unless purple – green is chosen. */
function heatmapScale(palette: string | undefined) {
  return PALETTES[palette === 'purple-green' ? 'purple-green' : 'blue-red'].scale;
}

/** Heatmap of a block of the full matrix (a pathway against itself, or one group against another). */
function BlockHeatmap({
  spec,
  matrix,
  rows,
  cols,
  title,
  subtitle,
  exportName,
  lowerTriangle,
  rowTitle,
  colTitle,
}: {
  spec: ChartFormatSpec;
  matrix: MatrixData;
  rows: number[];
  cols: number[];
  title: string;
  subtitle?: string;
  exportName: string;
  lowerTriangle?: boolean;
  rowTitle?: string;
  colTitle?: string;
}) {
  const { onInitialized, exportAs } = useChartExport(exportName);
  const chart = useChartFormatting(spec, exportAs);
  const grid = useMemo(() => blockGrid(matrix, rows, cols, lowerTriangle), [matrix, rows, cols, lowerTriangle]);
  const maxDim = Math.max(rows.length, cols.length);
  const labels = maxDim <= 70;
  const height = Math.min(640, Math.max(300, rows.length * (labels ? 15 : 4) + 130));
  const gap = maxDim <= 40 ? 1 : 0;
  const colorscale = heatmapScale(chart.applied.palette);
  const data = useMemo(
    () => [
      {
        type: 'heatmap',
        z: grid.z,
        x: grid.x,
        y: grid.y,
        zmin: -1,
        zmax: 1,
        zmid: 0,
        colorscale,
        hoverongaps: false,
        xgap: gap,
        ygap: gap,
        hovertemplate: '<b>%{y}</b> × <b>%{x}</b><br>r = %{z:.3f}<extra></extra>',
        colorbar: { thickness: 10, len: 0.7, outlinewidth: 0, title: { text: 'r', side: 'top' } },
      },
    ],
    [grid, gap, colorscale],
  );
  const square = rows.length === cols.length;
  const layout = useMemo(
    () => ({
      margin: { l: 8, r: 8, t: 8, b: 8 },
      xaxis: {
        type: 'category',
        tickangle: -90,
        showgrid: false,
        zeroline: false,
        showticklabels: labels,
        title: { text: colTitle ?? '' },
      },
      yaxis: {
        type: 'category',
        autorange: 'reversed',
        showgrid: false,
        zeroline: false,
        scaleanchor: square ? 'x' : undefined,
        showticklabels: labels,
        title: { text: rowTitle ?? '' },
      },
    }),
    [labels, square, rowTitle, colTitle],
  );
  return (
    <Card title={title} subtitle={subtitle} actions={<ChartActions chart={chart} onExport={exportAs} />} bodyClassName="p-2">
      <Chart
        onInitialized={onInitialized}
        height={height}
        data={data}
        layout={layout}
        format={{ spec, value: chart.applied, defaultTitle: title }}
      />
      <FormatDrawer chart={chart} defaultTitle={title} />
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Single pathway → its own matrix                                     */
/* ------------------------------------------------------------------ */

type SinglePathwayState = { setIds: string[]; order: 'list' | 'ranked' };

function SinglePathway({ matrix }: { matrix: MatrixData }) {
  const { geneSets } = useIvcca();
  const [state, update] = useToolState<SinglePathwayState>('pathway', { setIds: [], order: 'list' });
  const set = selectedSets(geneSets, state.setIds)[0];

  const match = useMemo(() => (set ? matchGenes(matrix, set.genes) : null), [set, matrix]);
  const ranking = useMemo(() => (match ? pathwayRanking(matrix, match.matched) : []), [match, matrix]);
  const stats = useMemo(() => (match ? withinStats(matrix, match.matched) : null), [match, matrix]);
  const order = useMemo(
    () => (state.order === 'ranked' ? ranking.map((r) => r.gene) : match?.matched ?? []),
    [state.order, ranking, match],
  );
  // Memoized, so the charts keep their arrays (and zoom) while the panel re-renders.
  const connectivity = useMemo(() => {
    const top = ranking.slice(0, 40);
    return { labels: top.map((r) => matrix.genes[r.gene]), values: top.map((r) => r.score) };
  }, [ranking, matrix]);
  const found = match?.matched.length ?? 0;

  return (
    <div>
      <ToolHeader
        eyebrow="Gene sets"
        title="Single pathway"
        description="Give a gene list: its genes are found in the original dataset and cut out of the correlation matrix as their own pathway matrix — then run the heatmap, distribution, dendrogram, optimal k, PCA, t-SNE and network on it."
      />
      <ToolLayout
        inputs={
          <>
            <Field label="Pathway gene list">
              <GeneSetPicker mode="single" value={state.setIds} onChange={(setIds) => update({ setIds })} matrix={matrix} minMatched={2} />
            </Field>
            <FullDatasetNote matrix={matrix} />
            {set && match && (
              <OpenMatrixButton className="w-full" name={set.name} genes={set.genes} found={found} sourceSetId={set.id} />
            )}
            <PathwayMatrices />
          </>
        }
      >
        {!set || !match ? (
          <EmptyState
            icon={<Layers className="h-5 w-5" />}
            title="Choose or paste a pathway gene list"
            description="For example 25 genes → a 25 × 25 matrix extracted from the full correlation matrix, ready for every IVCCA tool."
          />
        ) : found < 2 ? (
          <EmptyState title="Too few genes found" description={`Only ${found} of ${set.genes.length} genes are in the dataset — at least 2 are needed.`} />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile label="Pathway matrix" value={`${found} × ${found}`} sub={set.name} />
              <StatTile label="Genes found" value={`${found} / ${set.genes.length}`} sub={`${fmt.pct(found / set.genes.length, 0)} coverage`} />
              <StatTile label="Mean |r| within pathway" value={fmt.num(stats?.meanAbs)} sub={`${stats?.pairs.toLocaleString()} gene pairs`} />
              <StatTile label="Mean r within pathway" value={fmt.r(stats?.mean)} />
            </div>
            <MissingGenes missing={match.missing} />

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-200 bg-violet-50/70 px-4 py-3">
              <p className="min-w-0 text-sm text-violet-950">
                <span className="font-semibold">Analyse this pathway on its own.</span>{' '}
                <span className="text-violet-900/80">
                  The {found} × {found} matrix becomes the active scope; switch back to the full dataset any time from the sidebar.
                </span>
              </p>
              <OpenMatrixButton name={set.name} genes={set.genes} found={found} sourceSetId={set.id} label={`Open ${found} × ${found} matrix in all tools`} />
            </div>

            <div className="grid items-start gap-4 2xl:grid-cols-2">
              <BlockHeatmap
                spec={PATHWAY_HEATMAP_SPEC}
                matrix={matrix}
                rows={order}
                cols={order}
                lowerTriangle
                title={`${set.name} · ${found} × ${found}`}
                subtitle={state.order === 'list' ? 'Genes in list order' : 'Genes ranked by mean |r| within the pathway'}
                exportName={`ivcca_pathway_matrix_${set.name}`}
              />
              <SignedBars
                spec={CONNECTIVITY_SPEC}
                title="Genes by connectivity within the pathway"
                chartTitle={`Genes by connectivity within ${set.name}`}
                subtitle={ranking.length > 40 ? 'Top 40 · mean |r| to the other pathway genes' : 'Mean |r| to the other pathway genes'}
                labels={connectivity.labels}
                values={connectivity.values}
                xTitle="Mean |r| within pathway"
                exportName="ivcca_pathway_ranking"
                range={[0, 1]}
                magnitude
              />
            </div>
            <div className="flex justify-end">
              <Segmented
                size="sm"
                ariaLabel="Matrix order"
                value={state.order}
                onChange={(o) => update({ order: o })}
                options={[
                  { value: 'list', label: 'List order' },
                  { value: 'ranked', label: 'Ranked order' },
                ]}
              />
            </div>
            <Card title="Pathway genes">
              <DataTable
                rows={ranking.map((r, i) => ({ ...r, rank: i + 1, global: matrix.rankOf[r.gene] + 1 }))}
                rowKey={(r) => String(r.gene)}
                exportName={`ivcca_pathway_${stripExt(set.name)}`}
                searchKeys={[(r) => matrix.genes[r.gene]]}
                columns={[
                  { key: 'rank', header: '#', align: 'right', width: '4rem', value: (r) => r.rank },
                  { key: 'g', header: 'Gene', value: (r) => matrix.genes[r.gene], render: (r) => <span className="font-medium text-slate-900">{matrix.genes[r.gene]}</span> },
                  {
                    key: 'score',
                    header: 'Mean |r| in pathway',
                    align: 'right',
                    value: (r) => Number(r.score.toFixed(4)),
                    render: (r) => (
                      <span className="inline-flex items-center gap-2">
                        <ValueBar value={r.score} />
                        <span className="w-12">{fmt.num(r.score)}</span>
                      </span>
                    ),
                  },
                  { key: 'global', header: 'Rank in full dataset', align: 'right', value: (r) => r.global },
                ]}
              />
            </Card>
          </div>
        )}
      </ToolLayout>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Gene → all genes                                                    */
/* ------------------------------------------------------------------ */

type GeneGenesState = { gene: number | null; sign: 'both' | 'positive' | 'negative'; limitIds: string[]; partners: number };

/** Histogram of a gene's r with every other gene, positive and negative bins in their own colours. */
function GeneRDistribution({ geneName, hist, total }: { geneName: string; hist: ReturnType<typeof histogram>; total: number }) {
  const { onInitialized, exportAs } = useChartExport('ivcca_gene_r_distribution');
  const chart = useChartFormatting(R_DISTRIBUTION_SPEC, exportAs);
  const { positive, negative } = chart.applied.colors;
  const title = `Distribution of r with ${geneName}`;
  const data = useMemo(
    () => [
      {
        type: 'bar',
        x: hist.centers,
        y: hist.counts,
        width: hist.width * 0.86,
        marker: { color: hist.centers.map((c) => (c >= 0 ? positive : negative)) },
        hovertemplate: 'r %{x:.2f}<br>%{y} genes<extra></extra>',
      },
    ],
    [hist, positive, negative],
  );
  const layout = useMemo(
    () => ({
      margin: { l: 56, r: 16, t: 12, b: 48 },
      xaxis: { title: { text: `r with ${geneName}` }, range: [-1, 1], showgrid: false, zeroline: false },
      yaxis: { title: { text: 'Genes' }, rangemode: 'tozero' },
      bargap: 0,
    }),
    [geneName],
  );
  return (
    <Card title={title} subtitle={`${total.toLocaleString()} genes`} actions={<ChartActions chart={chart} onExport={exportAs} />} bodyClassName="p-2">
      <Chart
        onInitialized={onInitialized}
        height={320}
        data={data}
        layout={layout}
        format={{ spec: R_DISTRIBUTION_SPEC, value: chart.applied, defaultTitle: title }}
      />
      <FormatDrawer chart={chart} defaultTitle={title} />
    </Card>
  );
}

function GeneToGenes({ matrix }: { matrix: MatrixData }) {
  const { geneSets } = useIvcca();
  const [state, update] = useToolState<GeneGenesState>('gene-genes', { gene: null, sign: 'both', limitIds: [], partners: 25 });
  const limitSet = selectedSets(geneSets, state.limitIds)[0];

  const rows = useMemo(() => {
    if (state.gene === null) return [];
    const g = state.gene;
    const allowed = limitSet ? new Set(matchGenes(matrix, limitSet.genes).matched) : null;
    const out: Array<{ gene: number; r: number }> = [];
    for (let j = 0; j < matrix.n; j += 1) {
      if (j === g || (allowed && !allowed.has(j))) continue;
      out.push({ gene: j, r: matrix.values[g * matrix.n + j] });
    }
    return out.sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
  }, [state.gene, matrix, limitSet]);

  const shown = useMemo(
    () => rows.filter((r) => (state.sign === 'both' ? true : state.sign === 'positive' ? r.r > 0 : r.r < 0)),
    [rows, state.sign],
  );
  // Memoized, so the chart keeps its arrays (and zoom) while the panel re-renders.
  const partnerBars = useMemo(() => {
    const top = shown.slice(0, 30);
    return { labels: top.map((r) => matrix.genes[r.gene]), values: top.map((r) => r.r) };
  }, [shown, matrix]);
  const strong = rows.filter((r) => Math.abs(r.r) >= 0.7);
  const meanAbs = rows.length ? rows.reduce((s, r) => s + Math.abs(r.r), 0) / rows.length : NaN;
  const geneName = state.gene !== null ? matrix.genes[state.gene] : '';
  const hist = useMemo(() => histogram(Float32Array.from(rows.map((r) => r.r)), 40, -1, 1), [rows]);
  const partnerGenes = state.gene !== null ? [geneName, ...rows.slice(0, state.partners).map((r) => matrix.genes[r.gene])] : [];

  return (
    <div>
      <ToolHeader
        eyebrow="Gene sets"
        title="Gene → genes"
        description="Pick one gene and get its correlation with every other gene in the original dataset, ranked by |r|."
      />
      <ToolLayout
        inputs={
          <>
            <Field label="Gene">
              <GeneCombobox matrix={matrix} value={state.gene} onChange={(gene) => update({ gene })} />
            </Field>
            <Field label="Direction">
              <Segmented
                ariaLabel="Direction"
                value={state.sign}
                onChange={(sign) => update({ sign })}
                options={[
                  { value: 'both', label: 'Both' },
                  { value: 'positive', label: 'Positive' },
                  { value: 'negative', label: 'Negative' },
                ]}
              />
            </Field>
            <Field label="Compare against" hint="By default the gene is compared with every gene in the dataset. Pick a set to restrict the comparison.">
              <Segmented
                ariaLabel="Compare against"
                value={state.limitIds.length ? 'set' : 'all'}
                onChange={(v) => update({ limitIds: v === 'all' ? [] : geneSets[0] ? [geneSets[0].id] : [] })}
                options={[
                  { value: 'all', label: `All ${matrix.n.toLocaleString()} genes` },
                  { value: 'set', label: 'A gene set', disabled: geneSets.length === 0 },
                ]}
              />
            </Field>
            {state.limitIds.length > 0 && (
              <GeneSetPicker mode="single" value={state.limitIds} onChange={(limitIds) => update({ limitIds })} matrix={matrix} />
            )}
            <FullDatasetNote matrix={matrix} />
          </>
        }
      >
        {state.gene === null ? (
          <EmptyState title="Pick a gene" description="Its correlation with every other gene in the dataset appears here." />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile label="Gene" value={geneName} sub={`rank #${matrix.rankOf[state.gene] + 1} of ${matrix.n} by mean |r|`} />
              <StatTile label="Compared with" value={rows.length.toLocaleString()} sub={limitSet ? limitSet.name : 'all other genes'} />
              <StatTile label="Mean |r|" value={fmt.num(meanAbs)} />
              <StatTile
                label="|r| ≥ 0.7"
                value={strong.length.toLocaleString()}
                sub={`${strong.filter((r) => r.r > 0).length} positive · ${strong.filter((r) => r.r < 0).length} negative`}
              />
            </div>
            <div className="grid items-start gap-4 2xl:grid-cols-2">
              <SignedBars
                spec={PARTNERS_SPEC}
                title={`Strongest partners of ${geneName}`}
                subtitle={`Top ${Math.min(30, shown.length)} by |r|`}
                labels={partnerBars.labels}
                values={partnerBars.values}
                xTitle={`r with ${geneName}`}
                exportName={`ivcca_${geneName}_partners`}
                range={[-1, 1]}
              />
              <GeneRDistribution geneName={geneName} hist={hist} total={rows.length} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-200 bg-violet-50/70 px-4 py-3">
              <p className="text-sm text-violet-950">
                <span className="font-semibold">Neighbourhood matrix.</span>{' '}
                <span className="text-violet-900/80">
                  {geneName} plus its {state.partners} strongest partners as a {partnerGenes.length} × {partnerGenes.length} matrix for every tool.
                </span>
              </p>
              <div className="flex items-center gap-2">
                <NumberInput value={state.partners} min={2} max={500} onChange={(v) => update({ partners: v ?? 25 })} className="w-20" />
                <OpenMatrixButton name={`${geneName} + ${state.partners} partners`} genes={partnerGenes} found={partnerGenes.length} />
              </div>
            </div>
            <Card title={`${geneName} vs every gene`}>
              <DataTable
                rows={shown.map((r, i) => ({ ...r, rank: i + 1 }))}
                rowKey={(r) => String(r.gene)}
                exportName={`ivcca_${geneName}_gene_to_genes`}
                searchKeys={[(r) => matrix.genes[r.gene]]}
                maxHeight={520}
                columns={[
                  { key: 'rank', header: '#', align: 'right', width: '4rem', value: (r) => r.rank },
                  { key: 'g', header: 'Gene', value: (r) => matrix.genes[r.gene], render: (r) => <span className="font-medium text-slate-900">{matrix.genes[r.gene]}</span> },
                  {
                    key: 'r',
                    header: 'r',
                    align: 'right',
                    value: (r) => Number(r.r.toFixed(4)),
                    render: (r) => (
                      <span className="inline-flex items-center gap-2">
                        <ValueBar value={r.r} signed />
                        <span className="w-14">{fmt.r(r.r)}</span>
                      </span>
                    ),
                  },
                  { key: 'abs', header: '|r|', align: 'right', value: (r) => Number(Math.abs(r.r).toFixed(4)), render: (r) => fmt.num(Math.abs(r.r)) },
                ]}
              />
            </Card>
          </div>
        )}
      </ToolLayout>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Gene → pathways                                                     */
/* ------------------------------------------------------------------ */

type GenePathwaysState = { gene: number | null; setIds: string[]; detail: string | null };

type PathwayCoupling = {
  set: GeneSet;
  idx: number[];
  missing: string[];
  containsGene: boolean;
  values: Array<{ gene: number; r: number }>;
  mean: number;
  meanAbs: number;
  strong: number;
};

/** Bottom margin of the coupling chart (the legend's top margin is computed from the chart's height). */
const COUPLING_MARGIN_BOTTOM = 48;

/** Mean |r| and mean r of one gene with each pathway, the legend above the plot. */
function PathwayCouplingChart({ geneName, couplings }: { geneName: string; couplings: PathwayCoupling[] }) {
  const { onInitialized, exportAs } = useChartExport('ivcca_gene_to_pathways');
  const chart = useChartFormatting(COUPLING_SPEC, exportAs);
  const { applied } = chart;
  const { meanAbs: meanAbsColor, mean: meanColor } = applied.colors;
  const title = `${geneName} · coupling to ${couplings.length} pathways`;
  const height = Math.max(240, Math.min(900, couplings.length * 40 + 110));
  // With an in-chart title the top margin holds the legend, so the title's band goes above the legend.
  const top = applied.showTitle ? topLegendMargin(applied.text.legend.fontSize, height, COUPLING_MARGIN_BOTTOM) : 8;
  const data = useMemo(() => {
    const labels = couplings.map((c) => c.set.name);
    return [
      { type: 'bar', orientation: 'h', name: 'Mean |r|', y: labels, x: couplings.map((c) => c.meanAbs), marker: { color: meanAbsColor }, hovertemplate: '<b>%{y}</b><br>Mean |r| %{x:.3f}<extra></extra>' },
      { type: 'bar', orientation: 'h', name: 'Mean r', y: labels, x: couplings.map((c) => c.mean), marker: { color: meanColor }, hovertemplate: '<b>%{y}</b><br>Mean r %{x:.3f}<extra></extra>' },
    ];
  }, [couplings, meanAbsColor, meanColor]);
  const layout = useMemo(
    () => ({
      barmode: 'group',
      bargap: 0.3,
      bargroupgap: 0.08,
      margin: { l: 12, r: 24, t: top, b: COUPLING_MARGIN_BOTTOM },
      xaxis: { title: { text: `Correlation with ${geneName}` }, range: [-1, 1], zerolinecolor: INK.axis },
      yaxis: { type: 'category', autorange: 'reversed', automargin: true, showgrid: false },
      legend: { orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom' },
    }),
    [geneName, top],
  );
  return (
    <Card
      title={title}
      subtitle="Click a pathway in the table below for gene-level detail"
      actions={<ChartActions chart={chart} onExport={exportAs} />}
      bodyClassName="p-2"
    >
      <Chart
        onInitialized={onInitialized}
        height={height}
        data={data}
        layout={layout}
        format={{ spec: COUPLING_SPEC, value: applied, defaultTitle: title }}
      />
      <FormatDrawer chart={chart} defaultTitle={title} />
    </Card>
  );
}

function GeneToPathways({ matrix }: { matrix: MatrixData }) {
  const { geneSets } = useIvcca();
  const [state, update] = useToolState<GenePathwaysState>('gene-pathways', { gene: null, setIds: [], detail: null });
  // Memoized, so the couplings (and the charts' arrays) stay the same while the panel re-renders.
  const sets = useMemo(() => selectedSets(geneSets, state.setIds), [geneSets, state.setIds]);

  const couplings = useMemo<PathwayCoupling[]>(() => {
    if (state.gene === null) return [];
    const g = state.gene;
    return sets
      .map((set) => {
        const { matched, missing } = matchGenes(matrix, set.genes);
        const idx = matched.filter((j) => j !== g);
        const values = idx.map((j) => ({ gene: j, r: matrix.values[g * matrix.n + j] })).sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
        const mean = values.length ? values.reduce((s, v) => s + v.r, 0) / values.length : NaN;
        const meanAbs = values.length ? values.reduce((s, v) => s + Math.abs(v.r), 0) / values.length : NaN;
        return {
          set,
          idx: matched,
          missing,
          containsGene: matched.includes(g),
          values,
          mean,
          meanAbs,
          strong: values.filter((v) => Math.abs(v.r) >= 0.7).length,
        };
      })
      .sort((a, b) => (b.meanAbs || 0) - (a.meanAbs || 0));
  }, [state.gene, sets, matrix]);

  const geneName = state.gene !== null ? matrix.genes[state.gene] : '';
  const detail = couplings.find((c) => c.set.id === state.detail) ?? couplings[0];
  const detailBars = useMemo(() => {
    const top = detail ? detail.values.slice(0, 60) : [];
    return { labels: top.map((v) => matrix.genes[v.gene]), values: top.map((v) => v.r) };
  }, [detail, matrix]);

  return (
    <div>
      <ToolHeader
        eyebrow="Gene sets"
        title="Gene → pathways"
        description="Each pathway is first found in the original dataset (its own matrix); then the gene's correlation with every gene of that pathway is reported."
      />
      <ToolLayout
        inputs={
          <>
            <Field label="Gene">
              <GeneCombobox matrix={matrix} value={state.gene} onChange={(gene) => update({ gene })} />
            </Field>
            <Field label="Pathways">
              <GeneSetPicker mode="multi" value={state.setIds} onChange={(setIds) => update({ setIds })} matrix={matrix} />
            </Field>
            <FullDatasetNote matrix={matrix} />
          </>
        }
      >
        {state.gene === null || !sets.length ? (
          <EmptyState title="Choose a gene and one or more pathways" description="The gene is correlated with every member of each pathway found in the dataset." />
        ) : (
          <div className="space-y-4">
            {couplings.length > 1 && <PathwayCouplingChart geneName={geneName} couplings={couplings} />}
            <Card title="Pathways">
              <DataTable
                rows={couplings}
                rowKey={(r) => r.set.id}
                exportName={`ivcca_${geneName}_gene_to_pathways`}
                onRowClick={(r) => update({ detail: r.set.id })}
                isRowActive={(r) => r.set.id === detail?.set.id}
                columns={[
                  {
                    key: 'p',
                    header: 'Pathway',
                    value: (r) => r.set.name,
                    render: (r) => (
                      <span className="inline-flex items-center gap-2 font-medium text-slate-900">
                        {r.set.name}
                        {r.containsGene && <Badge tone="teal">contains {geneName}</Badge>}
                      </span>
                    ),
                  },
                  { key: 'listed', header: 'Listed', align: 'right', value: (r) => r.set.genes.length },
                  { key: 'found', header: 'In data', align: 'right', value: (r) => r.idx.length },
                  { key: 'mean', header: 'Mean r', align: 'right', value: (r) => Number((r.mean || 0).toFixed(4)), render: (r) => fmt.r(r.mean) },
                  { key: 'abs', header: 'Mean |r|', align: 'right', value: (r) => Number((r.meanAbs || 0).toFixed(4)), render: (r) => fmt.num(r.meanAbs) },
                  { key: 'strong', header: '|r| ≥ 0.7', align: 'right', value: (r) => r.strong },
                ]}
              />
            </Card>

            {detail && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-200 bg-violet-50/70 px-4 py-3">
                  <p className="min-w-0 text-sm text-violet-950">
                    <span className="font-semibold">{detail.set.name}</span>{' '}
                    <span className="text-violet-900/80">
                      — {detail.idx.length} of {detail.set.genes.length} genes in the dataset
                      {detail.containsGene ? ` (including ${geneName}, excluded from its own average)` : ''}.
                    </span>
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <OpenMatrixButton
                      variant="secondary"
                      name={detail.set.name}
                      genes={detail.set.genes}
                      found={detail.idx.length}
                      sourceSetId={detail.set.id}
                      label={`Pathway matrix (${detail.idx.length}×${detail.idx.length})`}
                    />
                    {!detail.containsGene && (
                      <OpenMatrixButton
                        name={`${detail.set.name} + ${geneName}`}
                        genes={[geneName, ...detail.set.genes]}
                        found={detail.idx.length + 1}
                        label={`With ${geneName} (${detail.idx.length + 1}×${detail.idx.length + 1})`}
                      />
                    )}
                  </div>
                </div>
                <MissingGenes missing={detail.missing} />
                <SignedBars
                  spec={PATHWAY_DETAIL_SPEC}
                  title={`${geneName} vs each gene of ${detail.set.name}`}
                  subtitle={detail.values.length > 60 ? 'Strongest 60 by |r|' : 'Sorted by |r|'}
                  labels={detailBars.labels}
                  values={detailBars.values}
                  xTitle={`r with ${geneName}`}
                  exportName={`ivcca_${geneName}_vs_${detail.set.name}`}
                  range={[-1, 1]}
                />
                <Card title={`${geneName} × ${detail.set.name}`}>
                  <DataTable
                    rows={detail.values.map((v, i) => ({ ...v, rank: i + 1 }))}
                    rowKey={(r) => String(r.gene)}
                    exportName={`ivcca_${geneName}_vs_${stripExt(detail.set.name)}`}
                    searchKeys={[(r) => matrix.genes[r.gene]]}
                    columns={[
                      { key: 'rank', header: '#', align: 'right', width: '4rem', value: (r) => r.rank },
                      { key: 'g', header: 'Pathway gene', value: (r) => matrix.genes[r.gene], render: (r) => <span className="font-medium text-slate-900">{matrix.genes[r.gene]}</span> },
                      {
                        key: 'r',
                        header: 'r',
                        align: 'right',
                        value: (r) => Number(r.r.toFixed(4)),
                        render: (r) => (
                          <span className="inline-flex items-center gap-2">
                            <ValueBar value={r.r} signed />
                            <span className="w-14">{fmt.r(r.r)}</span>
                          </span>
                        ),
                      },
                    ]}
                  />
                </Card>
              </>
            )}
          </div>
        )}
      </ToolLayout>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Multi-pathway CECI                                                  */
/* ------------------------------------------------------------------ */

type CeciState = { setIds: string[]; minGenes: number; useSorted: boolean; result: (MultiPathwayResponse & { requested: string[] }) | null };

/** CECI at z = 1.96 (the dotted line). */
const CECI_Z_LINE = 7.908 + 1.96 * 2.0605;

/** CECI by pathway, the pathways with z ≥ 1.96 in their own colour. */
function CeciChart({ rows }: { rows: MultiPathwayRow[] }) {
  const { onInitialized, exportAs } = useChartExport('ivcca_ceci');
  const chart = useChartFormatting(CECI_SPEC, exportAs);
  const { significant, other } = chart.applied.colors;
  const title = 'CECI by pathway';
  // The threshold label sits in the top margin, which grows with its size (24 px at the default 11 px).
  const top = Math.max(24, Math.round(chart.applied.text.labels.fontSize * 1.3) + 10);
  const data = useMemo(
    () => [
      {
        type: 'bar',
        orientation: 'h',
        y: rows.map((r) => stripExt(r.pathway_file)),
        x: rows.map((r) => r.ceci ?? 0),
        customdata: rows.map((r) => [r.z_score ?? 0, r.pai, r.pci_b ?? r.pci_a]),
        marker: { color: rows.map((r) => ((r.z_score ?? 0) >= 1.96 ? significant : other)) },
        width: 0.65,
        hovertemplate: '<b>%{y}</b><br>CECI %{x:.2f}<br>z = %{customdata[0]:.2f}<br>PAI %{customdata[1]:.3f} · PCI %{customdata[2]:.3f}<extra></extra>',
      },
    ],
    [rows, significant, other],
  );
  const layout = useMemo(
    () => ({
      margin: { l: 12, r: 24, t: top, b: 48 },
      xaxis: { title: { text: 'CECI' }, zeroline: false, rangemode: 'tozero' },
      yaxis: { type: 'category', autorange: 'reversed', automargin: true, showgrid: false },
      shapes: [{ type: 'line', xref: 'x', yref: 'paper', x0: CECI_Z_LINE, x1: CECI_Z_LINE, y0: 0, y1: 1, line: { color: INK.primary, width: 1, dash: 'dot' } }],
      // Styled by the "Threshold label" text element.
      annotations: [{ x: CECI_Z_LINE, y: 1, xref: 'x', yref: 'paper', yanchor: 'bottom', text: 'z = 1.96', showarrow: false }],
      showlegend: false,
    }),
    [top],
  );
  return (
    <Card
      title={title}
      subtitle={
        <>
          <Swatch color={significant} />
          {'z ≥ 1.96 · '}
          <Swatch color={other} />
          {'other pathways · dotted line marks z = 1.96'}
        </>
      }
      actions={<ChartActions chart={chart} onExport={exportAs} />}
      bodyClassName="p-2"
    >
      <Chart
        onInitialized={onInitialized}
        height={Math.max(260, Math.min(900, rows.length * 30 + 100))}
        data={data}
        layout={layout}
        format={{ spec: CECI_SPEC, value: chart.applied, defaultTitle: title }}
      />
      <FormatDrawer chart={chart} defaultTitle={title} />
    </Card>
  );
}

function Ceci({ matrix }: { matrix: MatrixData }) {
  const { geneSets, run, busy, errors, clearError } = useIvcca();
  const [state, update] = useToolState<CeciState>('ceci', { setIds: [], minGenes: 5, useSorted: false, result: null });
  const sets = selectedSets(geneSets, state.setIds);
  const res = state.result;

  const compute = async () => {
    if (!sets.length) return;
    const out = await run({ key: 'ceci', label: `CECI for ${sets.length} pathways` }, (id) =>
      ivccaApi.multiPathway(id, sets, state.minGenes, state.useSorted),
    );
    if (out) update({ result: { ...out, requested: sets.map((s) => s.name) } });
  };

  const rows = res?.pathways ?? [];
  const skipped = res ? res.requested.filter((name) => !rows.some((r) => stripExt(r.pathway_file) === name.replace(/[\\/:*?"<>|]+/g, '_').trim())) : [];
  const significant = rows.filter((r) => (r.z_score ?? 0) >= 1.96).length;

  return (
    <div>
      <ToolHeader
        eyebrow="Gene sets"
        title="Multi-pathway analysis (CECI)"
        description="Correlation–Expression Composite Index per pathway: coverage of the pathway in your data (PAI) × internal correlation (PCI), scaled ×100 and standardised to a z-score."
      />
      <InlineError message={errors.ceci} onDismiss={() => clearError('ceci')} />
      <ToolLayout
        inputs={
          <>
            <Field label="Pathways">
              <GeneSetPicker mode="multi" value={state.setIds} onChange={(setIds) => update({ setIds })} matrix={matrix} />
            </Field>
            <Field label="Minimum genes found" hint="Pathways with fewer genes in the dataset are skipped.">
              <NumberInput value={state.minGenes} min={2} max={100} onChange={(v) => update({ minGenes: v ?? 5 })} />
            </Field>
            <Toggle
              checked={state.useSorted}
              onChange={(useSorted) => update({ useSorted })}
              label={
                <span>
                  Use PCI-B <span className="text-xs text-slate-500">(scores from the sorted matrix)</span>
                </span>
              }
            />
            <Btn variant="primary" className="w-full" icon={<Play className="h-4 w-4" />} loading={Boolean(busy.ceci)} disabled={!sets.length} onClick={() => void compute()}>
              Compute CECI for {sets.length || ''} pathway{sets.length === 1 ? '' : 's'}
            </Btn>
            <FullDatasetNote matrix={matrix} />
          </>
        }
      >
        {!res ? (
          <EmptyState title="Select pathways to score" description="CECI ranks pathways by how completely and how coherently they are represented in your correlation structure." />
        ) : (
          <BusyOverlay busy={Boolean(busy.ceci)}>
            <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatTile label="Pathways scored" value={rows.length} sub={`${res.requested.length} submitted`} />
              <StatTile label="z ≥ 1.96" value={significant} sub="above the reference distribution" />
              <StatTile label="Top pathway" value={<span className="block truncate text-base">{rows[0] ? stripExt(rows[0].pathway_file) : '—'}</span>} />
              <StatTile label="Top CECI" value={fmt.num(rows[0]?.ceci, 2)} />
            </div>
            {skipped.length > 0 && (
              <div className="mb-4">
                <Notice tone="warn">Skipped (fewer than {state.minGenes} genes in the data): {skipped.join(', ')}</Notice>
              </div>
            )}
            {rows.length > 0 && <CeciChart rows={rows} />}
            <Card className="mt-4" title="Pathway scores">
              <DataTable<MultiPathwayRow>
                rows={rows}
                rowKey={(r) => r.pathway_file}
                exportName="ivcca_ceci"
                searchKeys={[(r) => r.pathway_file]}
                initialSort={{ key: 'ceci', dir: 'desc' }}
                columns={[
                  { key: 'p', header: 'Pathway', value: (r) => stripExt(r.pathway_file), render: (r) => <span className="font-medium text-slate-900">{stripExt(r.pathway_file)}</span> },
                  { key: 'total', header: 'Listed', align: 'right', value: (r) => r.total_genes_in_pathway },
                  { key: 'found', header: 'In data', align: 'right', value: (r) => r.genes_found_in_set },
                  { key: 'pai', header: 'PAI', align: 'right', value: (r) => Number(r.pai.toFixed(4)), render: (r) => fmt.num(r.pai) },
                  { key: 'pcia', header: 'PCI-A', align: 'right', value: (r) => Number(r.pci_a.toFixed(4)), render: (r) => fmt.num(r.pci_a) },
                  { key: 'pcib', header: 'PCI-B', align: 'right', value: (r) => (r.pci_b === null ? null : Number(r.pci_b.toFixed(4))), render: (r) => fmt.num(r.pci_b) },
                  { key: 'ceci', header: 'CECI', align: 'right', value: (r) => (r.ceci === null ? null : Number(r.ceci.toFixed(3))), render: (r) => <span className="font-semibold text-slate-900">{fmt.num(r.ceci, 2)}</span> },
                  {
                    key: 'z',
                    header: 'z-score',
                    align: 'right',
                    value: (r) => (r.z_score === null ? null : Number(r.z_score.toFixed(3))),
                    render: (r) => (
                      <span className="inline-flex items-center gap-1.5">
                        {fmt.num(r.z_score, 2)}
                        {(r.z_score ?? 0) >= 1.96 && <Badge tone="teal">z ≥ 1.96</Badge>}
                      </span>
                    ),
                  },
                ]}
              />
            </Card>
          </BusyOverlay>
        )}
      </ToolLayout>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pathway ↔ pathway                                                   */
/* ------------------------------------------------------------------ */

type CompareState = {
  a: string[];
  b: string[];
  basis: 'listed' | 'dataset';
  cosine: (ComparePathwaysResponse & { a: string; b: string; key: string }) | null;
};

type Relationship = 'identical' | 'a-in-b' | 'b-in-a' | 'partial' | 'disjoint';

function relationshipOf(onlyA: number, both: number, onlyB: number): Relationship {
  if (both === 0) return 'disjoint';
  if (onlyA === 0 && onlyB === 0) return 'identical';
  if (onlyA === 0) return 'a-in-b';
  if (onlyB === 0) return 'b-in-a';
  return 'partial';
}

/** Area-proportional two-circle Venn: solve the centre distance for the overlap area by bisection. */
function vennGeometry(sizeA: number, sizeB: number, overlap: number) {
  const rA = Math.sqrt(sizeA / Math.PI);
  const rB = Math.sqrt(sizeB / Math.PI);
  const lens = (d: number) => {
    if (d >= rA + rB) return 0;
    if (d <= Math.abs(rA - rB)) return Math.PI * Math.min(rA, rB) ** 2;
    const a = rA * rA * Math.acos((d * d + rA * rA - rB * rB) / (2 * d * rA));
    const b = rB * rB * Math.acos((d * d + rB * rB - rA * rA) / (2 * d * rB));
    const c = 0.5 * Math.sqrt((-d + rA + rB) * (d + rA - rB) * (d - rA + rB) * (d + rA + rB));
    return a + b - c;
  };
  if (overlap <= 0) return { rA, rB, d: rA + rB + Math.max(rA, rB) * 0.15 };
  let lo = Math.abs(rA - rB);
  let hi = rA + rB;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (lens(mid) > overlap) lo = mid;
    else hi = mid;
  }
  return { rA, rB, d: (lo + hi) / 2 };
}

/** The Venn diagram's drawing area; an in-chart title adds a band above it and the set names one below. */
const VENN_WIDTH = 520;
const VENN_HEIGHT = 260;
/** Room kept free at the sides for the title and the set names. */
const VENN_PAD_X = 20;
/** Set names: gap below the diagram, between two rows, and below the last row. */
const VENN_LEGEND_GAP = 8;
const VENN_LEGEND_ROW_GAP = 4;
const VENN_LEGEND_PAD_BOTTOM = 12;

export type VennSets = { nameA: string; nameB: string; onlyA: number; both: number; onlyB: number };
export type TextFont = { family: string; size: number; weight: number };
/** Width of a text in CSS pixels. */
export type TextMeasure = (text: string, font: TextFont) => number;

type VennCircle = { cx: number; cy: number; r: number };

export type VennLayout = {
  width: number;
  height: number;
  /** The in-chart title (left-aligned, `y` is its baseline), or null when it is hidden. */
  title: { x: number; y: number; text: string } | null;
  circles: { a: VennCircle; b: VennCircle };
  /** One count per region that has genes, centred on `x`, `y` is the baseline. */
  counts: Array<{ key: 'a' | 'both' | 'b'; x: number; y: number; value: number }>;
  /** Set name and size of each set behind a swatch of its colour; `y` is the text baseline. */
  legend: Array<{
    key: 'a' | 'b';
    swatch: VennCircle;
    y: number;
    name: { x: number; text: string };
    size: { x: number; text: string };
  }>;
};

let measureContext: CanvasRenderingContext2D | null | undefined;

/** Text width from the browser's canvas; a rough estimate where there is none (server, tests). */
function measureText(text: string, font: TextFont): number {
  if (measureContext === undefined) {
    try {
      measureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    } catch {
      measureContext = null;
    }
  }
  if (!measureContext) return text.length * font.size * 0.6;
  measureContext.font = `${font.weight} ${font.size}px ${font.family}`;
  return measureContext.measureText(text).width;
}

/** `text`, shortened with "…" when it is wider than `maxWidth`. */
function fitText(text: string, maxWidth: number, width: (text: string) => number): string {
  if (width(text) <= maxWidth) return text;
  const chars = Array.from(text);
  const shortened = (n: number) => `${chars.slice(0, n).join('').trimEnd()}…`;
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (width(shortened(mid)) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return shortened(lo);
}

/**
 * Layout of the Venn diagram SVG: the diagram as before (520 × 260), the optional title above it and the
 * set names with their sizes below it, in one centred row or, when they do not fit, one row each (a name
 * too long for the width is shortened with "…"). Text sizes come from the chart format.
 */
export function vennLayout(sets: VennSets, format: ChartFormat, title: string, measure: TextMeasure = measureText): VennLayout {
  const { nameA, nameB, onlyA, both, onlyB } = sets;
  const W = VENN_WIDTH;
  const H = VENN_HEIGHT;
  const band = titleBandHeight(VENN_SPEC, format);
  const maxTextWidth = W - 2 * VENN_PAD_X;

  const g = vennGeometry(Math.max(1, onlyA + both), Math.max(1, onlyB + both), both);
  // Circle A is centred at 0, circle B at d; fit their combined extent into the canvas.
  const left = Math.min(-g.rA, g.d - g.rB);
  const right = Math.max(g.rA, g.d + g.rB);
  const scale = Math.min((W - 40) / (right - left), (H - 24) / (2 * Math.max(g.rA, g.rB)));
  const cx0 = W / 2 - ((left + right) / 2) * scale;
  const cx1 = cx0 + g.d * scale;
  const cy = band + H / 2;
  const leftA = cx0 - g.rA * scale;
  const rightA = cx0 + g.rA * scale;
  const leftB = cx1 - g.rB * scale;
  const rightB = cx1 + g.rB * scale;
  // Label positions: the exclusive part of each circle and the lens between them.
  const xOnlyA = (leftA + Math.min(leftB, rightA)) / 2;
  const xBoth = (Math.max(leftA, leftB) + Math.min(rightA, rightB)) / 2;
  const xOnlyB = (Math.max(rightA, leftB) + rightB) / 2;
  const nested = onlyA === 0 || onlyB === 0;
  // The baseline sits 0.3 em below the centre (6 px for the default 20 px counts).
  const countY = cy + (format.text.labels.fontSize * 3) / 10;
  const counts: VennLayout['counts'] = [];
  if (onlyA > 0) counts.push({ key: 'a', x: nested && onlyB === 0 ? cx0 - g.rA * scale * 0.55 : xOnlyA, y: countY, value: onlyA });
  if (both > 0) counts.push({ key: 'both', x: xBoth, y: countY, value: both });
  if (onlyB > 0) counts.push({ key: 'b', x: nested && onlyA === 0 ? cx1 + g.rB * scale * 0.55 : xOnlyB, y: countY, value: onlyB });

  // Title: bold and left-aligned, its cap height 8 px below the top, like the Plotly charts' titles.
  const titleStyle = format.text.title;
  const titleFont = { family: cssFontFamily(titleStyle.fontFamily), size: titleStyle.fontSize, weight: 700 };
  const titleLayout =
    band > 0
      ? {
          x: VENN_PAD_X,
          y: 8 + titleStyle.fontSize * 0.7,
          text: fitText(title, maxTextWidth, (text) => measure(text, titleFont)),
        }
      : null;

  // Set names: swatch, name and size; the sizes scale with the font (13 px: 12 px swatch, 8 px gaps).
  const size = format.text.legend.fontSize;
  const family = cssFontFamily(format.text.legend.fontFamily);
  const nameFont = { family, size, weight: 500 };
  const sizeFont = { family, size, weight: 400 };
  const swatchR = Math.round(size * 0.46);
  const gap = Math.round(size * 0.6);
  const entryGap = Math.round(size * 1.85);
  const rowHeight = Math.round(size * 1.6);
  const entries = [
    { key: 'a' as const, name: nameA, total: onlyA + both },
    { key: 'b' as const, name: nameB, total: onlyB + both },
  ].map((entry) => {
    const sizeText = String(entry.total);
    const fixed = 2 * swatchR + 2 * gap + measure(sizeText, sizeFont);
    const name = fitText(entry.name, maxTextWidth - fixed, (text) => measure(text, nameFont));
    const nameWidth = measure(name, nameFont);
    return { ...entry, name, nameWidth, sizeText, width: fixed + nameWidth };
  });
  const oneRow = entries[0].width + entryGap + entries[1].width <= maxTextWidth;
  const legendTop = band + H + VENN_LEGEND_GAP;
  const rowCentre = (row: number) => legendTop + row * (rowHeight + VENN_LEGEND_ROW_GAP) + rowHeight / 2;
  const oneRowStart = (W - (entries[0].width + entryGap + entries[1].width)) / 2;
  const legend = entries.map((entry, i) => {
    const x = oneRow ? (i === 0 ? oneRowStart : oneRowStart + entries[0].width + entryGap) : (W - entry.width) / 2;
    const centre = rowCentre(oneRow ? 0 : i);
    const nameX = x + 2 * swatchR + gap;
    return {
      key: entry.key,
      // The ring's stroke (2 px) is centred on r, so its outer edge is at swatchR.
      swatch: { cx: x + swatchR, cy: centre, r: swatchR - 1 },
      y: centre + size * 0.35,
      name: { x: nameX, text: entry.name },
      size: { x: nameX + entry.nameWidth + gap, text: entry.sizeText },
    };
  });
  const rows = oneRow ? 1 : 2;
  const height = legendTop + rows * rowHeight + (rows - 1) * VENN_LEGEND_ROW_GAP + VENN_LEGEND_PAD_BOTTOM;

  return {
    width: W,
    height,
    title: titleLayout,
    circles: { a: { cx: cx0, cy, r: g.rA * scale }, b: { cx: cx1, cy, r: g.rB * scale } },
    counts,
    legend,
  };
}

/** `hex` (#rrggbb) mixed with white: 0 keeps the colour, 1 is white. */
function mixWithWhite(hex: string, amount: number): string {
  const value = parseInt(hex.slice(1), 16);
  return `#${[16, 8, 0]
    .map((shift) => {
      const channel = (value >> shift) & 255;
      return Math.round(channel + (255 - channel) * amount)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
}

function Venn({
  nameA,
  nameB,
  onlyA,
  both,
  onlyB,
  format,
  title,
  svgRef,
}: VennSets & { format: ChartFormat; title: string; svgRef: RefObject<SVGSVGElement | null> }) {
  const layout = useMemo(
    () => vennLayout({ nameA, nameB, onlyA, both, onlyB }, format, title),
    [nameA, nameB, onlyA, both, onlyB, format, title],
  );
  const { a: colorA, b: colorB } = format.colors;
  const { title: titleStyle, labels: countStyle, legend: nameStyle } = format.text;
  const countFamily = cssFontFamily(countStyle.fontFamily);
  const nameFamily = cssFontFamily(nameStyle.fontFamily);
  // The sizes are a lighter shade of the names' colour (slate-500 next to the default slate-700).
  const sizeColor = mixWithWhite(nameStyle.fontColor, 0.25);
  return (
    <div className="flex w-full flex-col items-center">
      <svg
        ref={svgRef}
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="h-auto w-full max-w-[520px]"
        role="img"
        aria-label={`Venn diagram: ${onlyA} only in ${nameA}, ${both} shared, ${onlyB} only in ${nameB}`}
        fontFamily={countFamily}
      >
        {layout.title && (
          <text
            x={layout.title.x}
            y={layout.title.y}
            fontSize={titleStyle.fontSize}
            fontWeight={700}
            fill={titleStyle.fontColor}
            fontFamily={cssFontFamily(titleStyle.fontFamily)}
          >
            {layout.title.text}
          </text>
        )}
        <circle cx={layout.circles.a.cx} cy={layout.circles.a.cy} r={layout.circles.a.r} fill={colorA} fillOpacity={0.16} stroke={colorA} strokeWidth={2} />
        <circle cx={layout.circles.b.cx} cy={layout.circles.b.cy} r={layout.circles.b.r} fill={colorB} fillOpacity={0.16} stroke={colorB} strokeWidth={2} />
        {layout.counts.map((count) => (
          <text
            key={count.key}
            x={count.x}
            y={count.y}
            textAnchor="middle"
            fontSize={countStyle.fontSize}
            fontWeight={600}
            fill={countStyle.fontColor}
            fontFamily={countFamily}
          >
            {count.value}
          </text>
        ))}
        {layout.legend.map((entry) => {
          const color = entry.key === 'a' ? colorA : colorB;
          return (
            <g key={entry.key}>
              <circle cx={entry.swatch.cx} cy={entry.swatch.cy} r={entry.swatch.r} fill={color} fillOpacity={0.18} stroke={color} strokeWidth={2} />
              <text x={entry.name.x} y={entry.y} fontSize={nameStyle.fontSize} fontWeight={500} fill={nameStyle.fontColor} fontFamily={nameFamily}>
                {entry.name.text}
              </text>
              <text x={entry.size.x} y={entry.y} fontSize={nameStyle.fontSize} fill={sizeColor} fontFamily={nameFamily}>
                {entry.size.text}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** The "Overlap" card: the Venn diagram with its Format drawer and Export menu (PNG, SVG, PDF). */
function VennCard({
  subtitle,
  controls,
  children,
  ...sets
}: VennSets & { subtitle: string; controls: ReactNode; children: ReactNode }) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const exportAs = useCallback(async (format: ChartExportFormat) => {
    if (!svgRef.current) throw new Error('The chart has not finished drawing yet.');
    await exportSvgElement(svgRef.current, format, 'ivcca_pathway_overlap');
  }, []);
  const chart = useChartFormatting(VENN_SPEC, exportAs);
  // Names the pair, so a custom title is dropped when other sets are compared.
  const defaultTitle = `Overlap of ${sets.nameA} and ${sets.nameB}`;
  return (
    <Card
      title="Overlap"
      subtitle={subtitle}
      actions={
        <>
          {controls}
          <ChartActions chart={chart} onExport={exportAs} />
        </>
      }
    >
      {children}
      <Venn {...sets} format={chart.applied} title={resolveTitle(chart.applied, defaultTitle)} svgRef={svgRef} />
      <FormatDrawer chart={chart} defaultTitle={defaultTitle} />
    </Card>
  );
}

function GeneList({ title, genes }: { title: string; genes: string[] }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="truncate text-xs font-semibold text-slate-700" title={title}>
          {title} <span className="font-normal text-slate-400">({genes.length})</span>
        </p>
        <button
          type="button"
          disabled={!genes.length}
          onClick={() => {
            void navigator.clipboard?.writeText(genes.join('\n'));
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
          className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-500 hover:text-slate-900 disabled:opacity-40"
        >
          <Copy className="h-3 w-3" />
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <div className="flex max-h-40 flex-wrap gap-1 overflow-auto">
        {genes.length === 0 ? (
          <span className="text-xs text-slate-400">None</span>
        ) : (
          genes.map((g) => (
            <span key={g} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
              {g}
            </span>
          ))
        )}
      </div>
    </div>
  );
}

const RELATIONSHIP_TEXT: Record<Relationship, (a: string, b: string) => { title: string; detail: string }> = {
  identical: (a, b) => ({ title: 'Identical sets', detail: `${a} and ${b} contain exactly the same genes.` }),
  'a-in-b': (a, b) => ({ title: `${a} is inside ${b}`, detail: `Every gene of ${a} is also in ${b}.` }),
  'b-in-a': (a, b) => ({ title: `${b} is inside ${a}`, detail: `Every gene of ${b} is also in ${a}.` }),
  partial: (a, b) => ({ title: 'Partial overlap', detail: `${a} and ${b} share some genes; each also has genes of its own.` }),
  disjoint: (a, b) => ({ title: 'No overlap', detail: `${a} and ${b} share no genes.` }),
};

function CompareSets({ matrix }: { matrix: MatrixData }) {
  const { geneSets, run, busy, errors, clearError } = useIvcca();
  const [state, update] = useToolState<CompareState>('compare', { a: [], b: [], basis: 'listed', cosine: null });
  const setA = selectedSets(geneSets, state.a)[0];
  const setB = selectedSets(geneSets, state.b)[0];
  const ready = Boolean(setA && setB && setA.id !== setB.id);
  const pairKey = ready ? `${setA!.id}|${setB!.id}` : '';
  const cosine = state.cosine?.key === pairKey ? state.cosine : null;

  const computeCosine = async () => {
    if (!setA || !setB) return;
    const out = await run({ key: 'compare', label: `Cosine similarity ${setA.name} vs ${setB.name}` }, (id) => ivccaApi.comparePathways(id, setA, setB));
    if (out) update({ cosine: { ...out, a: setA.name, b: setB.name, key: `${setA.id}|${setB.id}` } });
  };

  // The IVCCA cosine similarity comes from the backend; fetch it as soon as a new pair is chosen.
  useEffect(() => {
    if (ready && state.cosine?.key !== pairKey && !busy.compare && !errors.compare) void computeCosine();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pairKey]);

  const analysis = useMemo(() => {
    if (!setA || !setB || setA.id === setB.id) return null;
    const mA = matchGenes(matrix, setA.genes);
    const mB = matchGenes(matrix, setB.genes);

    // Membership — by listed symbol (case-insensitive) or by dataset gene
    let onlyA: string[];
    let both: string[];
    let onlyB: string[];
    if (state.basis === 'listed') {
      const lowerB = new Set(setB.genes.map((g) => g.toLowerCase()));
      const lowerA = new Set(setA.genes.map((g) => g.toLowerCase()));
      both = setA.genes.filter((g) => lowerB.has(g.toLowerCase()));
      onlyA = setA.genes.filter((g) => !lowerB.has(g.toLowerCase()));
      onlyB = setB.genes.filter((g) => !lowerA.has(g.toLowerCase()));
    } else {
      const inB = new Set(mB.matched);
      const inA = new Set(mA.matched);
      both = mA.matched.filter((i) => inB.has(i)).map((i) => matrix.genes[i]);
      onlyA = mA.matched.filter((i) => !inB.has(i)).map((i) => matrix.genes[i]);
      onlyB = mB.matched.filter((i) => !inA.has(i)).map((i) => matrix.genes[i]);
    }

    const cross = crossStats(matrix, mA.matched, mB.matched);
    const within = { a: withinStats(matrix, mA.matched), b: withinStats(matrix, mB.matched) };
    const union = [...mA.matched, ...mB.matched.filter((i) => !mA.matched.includes(i))];
    const shared = mA.matched.filter((i) => mB.matched.includes(i));
    // Order heatmap rows/columns by similarity to the other group
    const rows = cross.aToB.map((x) => x.gene);
    const cols = cross.bToA.map((x) => x.gene);
    return { mA, mB, onlyA, both, onlyB, cross, within, union, shared, rows, cols, relationship: relationshipOf(onlyA.length, both.length, onlyB.length) };
  }, [setA, setB, matrix, state.basis]);

  const jaccard = analysis ? analysis.both.length / Math.max(1, analysis.both.length + analysis.onlyA.length + analysis.onlyB.length) : 0;
  const rel = analysis && setA && setB ? RELATIONSHIP_TEXT[analysis.relationship](setA.name, setB.name) : null;

  return (
    <div>
      <ToolHeader
        eyebrow="Gene sets"
        title="Pathway ↔ pathway"
        description="Compare two gene groups: do they overlap (Venn), how similar are their correlation profiles, which genes tie them together — and open either group, their union or their overlap as a matrix for every tool."
      />
      <InlineError message={errors.compare} onDismiss={() => clearError('compare')} />
      <ToolLayout
        inputs={
          <>
            <Field label="Pathway A">
              <GeneSetPicker mode="single" value={state.a} onChange={(a) => update({ a })} matrix={matrix} />
            </Field>
            <Field label="Pathway B">
              <GeneSetPicker mode="single" value={state.b} onChange={(b) => update({ b })} matrix={matrix} />
            </Field>
            {setA && setB && setA.id === setB.id && <Notice tone="warn">Pick two different gene sets.</Notice>}
            <FullDatasetNote matrix={matrix} />
          </>
        }
      >
        {!analysis || !setA || !setB || !rel ? (
          <EmptyState title="Pick two gene sets" description="Results appear as soon as both pathways are selected." />
        ) : (
          <div className="space-y-4">
            <div className="grid items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <VennCard
                subtitle={state.basis === 'listed' ? 'Gene symbols as listed' : 'Only genes found in the dataset'}
                controls={
                  <Segmented
                    size="sm"
                    ariaLabel="Venn basis"
                    value={state.basis}
                    onChange={(basis) => update({ basis })}
                    options={[
                      { value: 'listed', label: 'Listed genes' },
                      { value: 'dataset', label: 'In dataset' },
                    ]}
                  />
                }
                nameA={setA.name}
                nameB={setB.name}
                onlyA={analysis.onlyA.length}
                both={analysis.both.length}
                onlyB={analysis.onlyB.length}
              >
                <div className="mb-3 rounded-lg bg-slate-50 px-3 py-2">
                  <p className="text-base font-semibold text-slate-900">{rel.title}</p>
                  <p className="text-xs text-slate-600">{rel.detail}</p>
                </div>
              </VennCard>

              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <StatTile label="Mean |r| between A and B" value={fmt.num(analysis.cross.meanAbs)} sub={`${analysis.cross.pairs.toLocaleString()} cross pairs · mean r ${fmt.r(analysis.cross.mean)}`} />
                  <StatTile
                    label="Cosine similarity"
                    value={cosine ? fmt.num(cosine.cosine_similarity) : '—'}
                    sub={
                      cosine ? (
                        'of mean-|r| profiles (IVCCA)'
                      ) : (
                        <button type="button" onClick={() => void computeCosine()} className="font-medium text-teal-700 hover:text-teal-900" disabled={busy.compare}>
                          {busy.compare ? 'Computing…' : 'Compute'}
                        </button>
                      )
                    }
                  />
                  <StatTile label={`Mean |r| within A`} value={fmt.num(analysis.within.a.meanAbs)} sub={`${analysis.mA.matched.length} of ${setA.genes.length} genes in data`} />
                  <StatTile label={`Mean |r| within B`} value={fmt.num(analysis.within.b.meanAbs)} sub={`${analysis.mB.matched.length} of ${setB.genes.length} genes in data`} />
                  <StatTile label="Shared genes" value={analysis.both.length} sub={`Jaccard ${fmt.num(jaccard, 2)}`} />
                  <StatTile
                    label="Between vs within"
                    value={fmt.num(analysis.cross.meanAbs / Math.max(1e-9, (analysis.within.a.meanAbs + analysis.within.b.meanAbs) / 2), 2)}
                    sub="≈ 1: the groups co-vary as one"
                  />
                </div>
                <Card title="Open as a matrix" subtitle="Genes from the original dataset — every tool then runs on the chosen matrix">
                  <div className="flex flex-wrap gap-2">
                    <OpenMatrixButton name={`${setA.name} ∪ ${setB.name}`} genes={analysis.union.map((i) => matrix.genes[i])} found={analysis.union.length} label={`A ∪ B (${analysis.union.length})`} />
                    <OpenMatrixButton
                      variant="secondary"
                      name={`${setA.name} ∩ ${setB.name}`}
                      genes={analysis.shared.map((i) => matrix.genes[i])}
                      found={analysis.shared.length}
                      label={`A ∩ B (${analysis.shared.length})`}
                    />
                    <OpenMatrixButton variant="secondary" name={setA.name} genes={setA.genes} found={analysis.mA.matched.length} sourceSetId={setA.id} label={`A (${analysis.mA.matched.length})`} />
                    <OpenMatrixButton variant="secondary" name={setB.name} genes={setB.genes} found={analysis.mB.matched.length} sourceSetId={setB.id} label={`B (${analysis.mB.matched.length})`} />
                  </div>
                </Card>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <GeneList title={`Only in ${setA.name}`} genes={analysis.onlyA} />
              <GeneList title="In both" genes={analysis.both} />
              <GeneList title={`Only in ${setB.name}`} genes={analysis.onlyB} />
            </div>

            {analysis.rows.length > 0 && analysis.cols.length > 0 && (
              <BlockHeatmap
                spec={CROSS_HEATMAP_SPEC}
                matrix={matrix}
                rows={analysis.rows}
                cols={analysis.cols}
                title={`Cross-correlation · ${setA.name} (rows) × ${setB.name} (columns)`}
                subtitle="Genes ordered by mean |r| to the other pathway — the top-left corner holds the genes linking the two groups"
                exportName="ivcca_pathway_cross_correlation"
                rowTitle={setA.name}
                colTitle={setB.name}
              />
            )}

            <div className="grid items-start gap-4 xl:grid-cols-2">
              {[
                { title: `${setA.name} genes most similar to ${setB.name}`, list: analysis.cross.aToB },
                { title: `${setB.name} genes most similar to ${setA.name}`, list: analysis.cross.bToA },
              ].map((block) => (
                <Card key={block.title} title={block.title} subtitle="Mean |r| to the genes of the other pathway">
                  <DataTable
                    rows={block.list.map((x, i) => ({ ...x, rank: i + 1, shared: analysis.shared.includes(x.gene) }))}
                    rowKey={(r) => String(r.gene)}
                    exportName="ivcca_pathway_similar_genes"
                    searchKeys={[(r) => matrix.genes[r.gene]]}
                    maxHeight={360}
                    columns={[
                      { key: 'rank', header: '#', align: 'right', width: '3.5rem', value: (r) => r.rank },
                      {
                        key: 'g',
                        header: 'Gene',
                        value: (r) => matrix.genes[r.gene],
                        render: (r) => (
                          <span className="inline-flex items-center gap-2 font-medium text-slate-900">
                            {matrix.genes[r.gene]}
                            {r.shared && <Badge tone="teal">in both</Badge>}
                          </span>
                        ),
                      },
                      {
                        key: 's',
                        header: 'Mean |r|',
                        align: 'right',
                        value: (r) => Number(r.score.toFixed(4)),
                        render: (r) => (
                          <span className="inline-flex items-center gap-2">
                            <ValueBar value={r.score} />
                            <span className="w-12">{fmt.num(r.score)}</span>
                          </span>
                        ),
                      },
                    ]}
                  />
                </Card>
              ))}
            </div>
            <p className="flex items-center gap-1.5 text-xs text-slate-500">
              <ArrowRight className="h-3.5 w-3.5" />
              Open any of the matrices above to run the heatmap, PCA, t-SNE, dendrogram or network on it.
            </p>
          </div>
        )}
      </ToolLayout>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function SinglePathwayPanel() {
  return <RequireRootMatrix>{(m) => <SinglePathway matrix={m} />}</RequireRootMatrix>;
}
export function GeneToGenesPanel() {
  return <RequireRootMatrix>{(m) => <GeneToGenes matrix={m} />}</RequireRootMatrix>;
}
export function GeneToPathwaysPanel() {
  return <RequireRootMatrix>{(m) => <GeneToPathways matrix={m} />}</RequireRootMatrix>;
}
export function CeciPanel() {
  return <RequireRootMatrix>{(m) => <Ceci matrix={m} />}</RequireRootMatrix>;
}
export function CompareSetsPanel() {
  return <RequireRootMatrix>{(m) => <CompareSets matrix={m} />}</RequireRootMatrix>;
}

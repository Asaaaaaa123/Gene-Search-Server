'use client';

import { memo, useMemo, useRef, useState } from 'react';
import { FolderPlus, Play } from 'lucide-react';
import { ChartFormatPanel } from '@/components/charts/ChartFormatPanel';
import { ChartFormatButton, ChartFormatDrawer, useChartFormatDrawer } from '@/components/charts/ChartFormatDrawer';
import { exportSvgElement } from '@/components/charts/export';
import {
  TITLE_PADDING_TOP,
  TITLE_PADDING_X,
  cssFontFamily,
  measureTextWidth,
  resolveTitle,
  titleBandHeight,
  titleFont,
  titleMaxWidth,
  wrapTitleLines,
} from '@/components/charts/format';
import type { ChartFormat, ChartFormatSpec } from '@/components/charts/format';
import { useChartFormat, useExportAction } from '@/components/charts/useChartFormat';
import type { ChartExportFormat, TextElementStyle } from '@/lib/chart-style';
import { cn } from '@/lib/utils';
import { ExportMenu } from '../Chart';
import { ivccaTitleKey, useIvccaTitleScope } from '../chartTitleScope';
import { ivccaApi } from '../api';
import type { LinkageResponse } from '../api';
import { useElementWidth } from '../hooks';
import { downloadText, toCsv } from '../matrix';
import { useIvcca, useToolState } from '../store';
import { INK, SERIES, fmt } from '../theme';
import {
  BusyOverlay,
  Btn,
  Card,
  ControlBar,
  EmptyState,
  Field,
  InlineError,
  Segmented,
  Slider,
  ToolHeader,
} from '../ui';
import { RequireCorrelation } from './common';

type Method = 'ward' | 'complete' | 'average' | 'single';

type DendroState = {
  method: Method;
  k: number;
  labels: 'fit' | 'all';
  result: LinkageResponse | null;
};

const INITIAL: DendroState = { method: 'ward', k: 4, labels: 'fit', result: null };

const METHODS: Array<{ value: Method; label: string; title: string }> = [
  { value: 'ward', label: 'Ward', title: 'Minimises within-cluster variance — compact, similar-sized modules' },
  { value: 'average', label: 'Average', title: 'UPGMA — mean distance between members' },
  { value: 'complete', label: 'Complete', title: 'Maximum distance — tight, spherical clusters' },
  { value: 'single', label: 'Single', title: 'Minimum distance — tends to chain' },
];

/** The dendrogram is a hand-drawn SVG: its format is applied by DendrogramSvg itself. */
export const DENDROGRAM_SPEC: ChartFormatSpec = {
  id: 'ivcca.dendrogram',
  name: 'Dendrogram',
  fonts: 'browser',
  targets: ['title', 'axis', 'ticks', 'labels', 'legend'],
  targetLabels: { labels: 'Gene labels', legend: 'Cut-line label' },
  text: {
    axis: { fontSize: 11, fontColor: INK.secondary },
    ticks: { fontSize: 10, fontColor: INK.muted },
    labels: { fontSize: 11, fontColor: INK.primary },
    legend: { fontSize: 11, fontColor: INK.secondary },
  },
  title: 'optional',
  colors: [{ key: 'branch', label: 'Branch colour', default: INK.secondary }],
  toggles: [{ key: 'clusters', label: 'Colour branches by cluster', default: true }],
};

/**
 * Geometry of the dendrogram SVG that depends on its text: with the default text sizes and no title it is
 * the layout the chart always had (14 px gene rows, 28 px above the tree, 52 px below it).
 * - `rowH`: leaf row height, at least the gene label size + 3 while gene names are shown;
 * - `labelW`: width of the gene label column (wider for labels above 11 px);
 * - `padTop`: the in-chart title band (0 when the title is hidden), then room for the cut-line label;
 * - `tickY`: baseline of the tick labels below the tree's bottom edge; `padBottom`: room below the tree
 *   (the axis title's baseline is 6 px above the bottom of the chart).
 */
export function dendrogramLayout({
  n,
  showLabels,
  longestGene,
  sizes,
  titleBand,
}: {
  n: number;
  showLabels: boolean;
  /** Characters in the longest gene name (only needed while gene names are shown). */
  longestGene: number;
  sizes: { axis: number; ticks: number; labels: number; legend: number };
  titleBand: number;
}): { rowH: number; labelW: number; padTop: number; tickY: number; padBottom: number } {
  const rowH = showLabels ? Math.max(14, sizes.labels + 3) : Math.max(1.2, 640 / n);
  const labelScale = Math.max(1, sizes.labels / 11);
  const labelW = showLabels ? Math.min(180 * labelScale, Math.max(70, longestGene * 6.6 * labelScale + 12)) : 0;
  const padTop = titleBand + 16 + Math.max(12, sizes.legend + 1);
  const tickY = 14 + sizes.ticks;
  const padBottom = tickY + Math.round(sizes.ticks * 0.3) + sizes.axis + 14;
  return { rowH, labelW, padTop, tickY, padBottom };
}

/** SVG text attributes for a text element of the chart format. */
function svgFont(style: TextElementStyle) {
  return { fontFamily: cssFontFamily(style.fontFamily), fontSize: style.fontSize, fill: style.fontColor };
}

/** Font of a text element, for measuring its text. */
function measureFont(style: TextElementStyle) {
  return { family: cssFontFamily(style.fontFamily), size: style.fontSize };
}

/**
 * The in-chart title's lines sit where the Plotly charts put theirs: the first baseline 0.7 em below the top
 * padding, the next ones 1.3 em apart (the band of titleBandHeight holds them).
 */
const TITLE_CAP_SHIFT = 0.7;
const TITLE_LINE_SPACING = 1.3;

/** Space (px) between the cut-line label and the cut line, and between the label and the chart's edges. */
const CUT_LABEL_GAP = 4;

/**
 * Where the cut-line label goes (x and text-anchor) for a cut line at `cutX` in a chart `chartWidth` px wide:
 * right of the line while it fits, else left of it; if it fits on neither side, as far right as keeps it
 * inside the chart (across the line).
 */
export function cutLabelPlacement(
  cutX: number,
  labelWidth: number,
  chartWidth: number,
): { x: number; anchor: 'start' | 'end' } {
  const right = cutX + CUT_LABEL_GAP;
  if (right + labelWidth <= chartWidth - CUT_LABEL_GAP) return { x: right, anchor: 'start' };
  const left = cutX - CUT_LABEL_GAP;
  if (left - labelWidth >= CUT_LABEL_GAP) return { x: left, anchor: 'end' };
  return { x: Math.max(CUT_LABEL_GAP, chartWidth - CUT_LABEL_GAP - labelWidth), anchor: 'start' };
}

type Cut = {
  /** leaf gene index → cluster number (1-based, in leaf order) */
  clusterOf: Int32Array;
  clusters: Array<{ id: number; genes: number[]; color: string }>;
  cutHeight: number;
  /** merge index → colour of the link */
  linkColor: string[];
  /** merges below the cut (the links coloured by cluster) */
  merges: number;
};

function cutTree(result: LinkageResponse, k: number): Cut {
  const n = result.genes.length;
  const Z = result.linkage;
  const merges = Math.max(0, n - k);
  const parent = Array.from({ length: 2 * n - 1 }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  for (let i = 0; i < merges; i += 1) {
    const node = n + i;
    parent[find(Z[i][0])] = node;
    parent[find(Z[i][1])] = node;
  }

  // Number clusters top-to-bottom in leaf order.
  const rootToCluster = new Map<number, number>();
  const clusterOf = new Int32Array(n);
  const members: number[][] = [];
  for (const leaf of result.leaves) {
    const root = find(leaf);
    let id = rootToCluster.get(root);
    if (id === undefined) {
      id = rootToCluster.size + 1;
      rootToCluster.set(root, id);
      members.push([]);
    }
    clusterOf[leaf] = id;
    members[id - 1].push(leaf);
  }

  // The eight largest clusters get categorical slots (assigned in leaf order); the rest fold to neutral.
  const bySize = members.map((m, i) => ({ id: i + 1, size: m.length })).sort((a, b) => b.size - a.size);
  const colored = new Set(bySize.slice(0, SERIES.length).map((c) => c.id));
  let slot = 0;
  const colorOf = new Map<number, string>();
  for (let id = 1; id <= members.length; id += 1) {
    colorOf.set(id, colored.has(id) ? SERIES[slot++] : INK.other);
  }

  const linkColor = Z.map((row, i) => (i < merges ? colorOf.get(clusterOf[firstLeaf(Z, n, n + i)])! : INK.secondary));
  const lo = merges > 0 ? Z[merges - 1][2] : 0;
  const hi = merges < Z.length ? Z[merges][2] : lo;
  return {
    clusterOf,
    clusters: members.map((genes, i) => ({ id: i + 1, genes, color: colorOf.get(i + 1)! })),
    cutHeight: (lo + hi) / 2,
    linkColor,
    merges,
  };
}

function firstLeaf(Z: number[][], n: number, node: number): number {
  let cur = node;
  while (cur >= n) cur = Z[cur - n][0];
  return cur;
}

function DendrogramSvg({
  result,
  cut,
  width,
  labels,
  svgRef,
  format,
  title,
}: {
  result: LinkageResponse;
  cut: Cut;
  width: number;
  labels: 'fit' | 'all';
  svgRef: React.RefObject<SVGSVGElement | null>;
  /** The applied chart format (useChartFormat's `applied`). */
  format: ChartFormat;
  /** The default title (the card title), drawn in the chart when the format shows a title. */
  title: string;
}) {
  const n = result.genes.length;
  const Z = result.linkage;
  const text = format.text;
  const showLabels = labels === 'all' || n <= 60;
  const titleBand = titleBandHeight(DENDROGRAM_SPEC, format);
  const { rowH, labelW, padTop, tickY, padBottom } = dendrogramLayout({
    n,
    showLabels,
    longestGene: showLabels ? Math.max(...result.genes.map((g) => g.length)) : 0,
    sizes: {
      axis: text.axis.fontSize,
      ticks: text.ticks.fontSize,
      labels: text.labels.fontSize,
      legend: text.legend.fontSize,
    },
    titleBand,
  });
  const strip = 10;
  const treeW = Math.max(200, width - labelW - strip - 24);
  const height = padTop + n * rowH + padBottom;
  const maxH = Z.length ? Z[Z.length - 1][2] : 1;
  const xOf = (h: number) => 8 + treeW * (1 - h / (maxH * 1.02));
  const branchColor = format.colors.branch;
  const colourByCluster = format.toggles.clusters;

  const geometry = useMemo(() => {
    const leafPos = new Float64Array(n);
    result.leaves.forEach((leaf, i) => {
      leafPos[leaf] = i;
    });
    const pos = new Float64Array(2 * n - 1);
    const hgt = new Float64Array(2 * n - 1);
    for (let i = 0; i < n; i += 1) pos[i] = leafPos[i];
    // Links below the cut take their cluster's colour (unless switched off); the others the branch colour.
    const groups = new Map<string, { color: string; width: number; paths: string[] }>();
    Z.forEach((row, i) => {
      const [a, b, d] = row;
      const node = n + i;
      pos[node] = (pos[a] + pos[b]) / 2;
      hgt[node] = d;
      const ya = padTop + (pos[a] + 0.5) * rowH;
      const yb = padTop + (pos[b] + 0.5) * rowH;
      const xa = xOf(hgt[a]);
      const xb = xOf(hgt[b]);
      const xm = xOf(d);
      const path = `M${xa.toFixed(1)},${ya.toFixed(1)}H${xm.toFixed(1)}V${yb.toFixed(1)}H${xb.toFixed(1)}`;
      const byCluster = colourByCluster && i < cut.merges;
      const color = byCluster ? cut.linkColor[i] : branchColor;
      const strokeWidth = byCluster ? 1.5 : 1.25;
      const key = `${strokeWidth} ${color}`;
      if (!groups.has(key)) groups.set(key, { color, width: strokeWidth, paths: [] });
      groups.get(key)!.paths.push(path);
    });
    return groups;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, cut, rowH, treeW, maxH, padTop, branchColor, colourByCluster]);

  const cutX = xOf(cut.cutHeight);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * maxH);

  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ fontFamily: cssFontFamily(text.ticks.fontFamily), display: 'block' }}
      role="img"
      aria-label={`Dendrogram of ${n} genes cut into ${cut.clusters.length} clusters`}
    >
      <rect width={width} height={height} fill="#ffffff" />
      {titleBand > 0 && (
        <text x={8} y={8 + text.title.fontSize} fontWeight="bold" {...svgFont(text.title)}>
          {resolveTitle(format, title)}
        </text>
      )}
      {/* distance axis */}
      <g>
        <line x1={xOf(maxH * 1.02)} x2={xOf(0)} y1={height - padBottom + 8} y2={height - padBottom + 8} stroke={INK.axis} />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={xOf(t)} x2={xOf(t)} y1={height - padBottom + 8} y2={height - padBottom + 12} stroke={INK.axis} />
            <text x={xOf(t)} y={height - padBottom + tickY} textAnchor="middle" {...svgFont(text.ticks)}>
              {t.toFixed(2)}
            </text>
          </g>
        ))}
        <text x={(xOf(maxH) + xOf(0)) / 2} y={height - 6} textAnchor="middle" {...svgFont(text.axis)}>
          Linkage distance
        </text>
      </g>
      {[...geometry.entries()].map(([key, group]) => (
        <path key={key} d={group.paths.join('')} fill="none" stroke={group.color} strokeWidth={group.width} strokeLinejoin="round" />
      ))}
      {/* cut line */}
      <line x1={cutX} x2={cutX} y1={padTop - 14} y2={height - padBottom + 4} stroke={INK.primary} strokeWidth={1} strokeDasharray="4 3" />
      <text x={cutX + 4} y={padTop - 16} {...svgFont(text.legend)}>
        cut at {cut.cutHeight.toFixed(3)} → {cut.clusters.length} clusters
      </text>
      {/* cluster strip + labels */}
      {result.leaves.map((leaf, i) => {
        const y = padTop + i * rowH;
        const cluster = cut.clusters[cut.clusterOf[leaf] - 1];
        return (
          <g key={leaf}>
            <rect x={8 + treeW + 6} y={y} width={strip} height={Math.max(rowH, 1)} fill={cluster.color} />
            {showLabels && (
              <text x={8 + treeW + strip + 12} y={y + rowH / 2 + text.labels.fontSize * 0.32} {...svgFont(text.labels)}>
                {result.genes[leaf]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function Dendrogram() {
  const { session, run, busy, errors, clearError, addGeneSets } = useIvcca();
  const [state, update] = useToolState<DendroState>('dendrogram', INITIAL);
  const [areaRef, width] = useElementWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const { format, applied, setFormat, reset } = useChartFormat(DENDROGRAM_SPEC);
  const drawer = useChartFormatDrawer(DENDROGRAM_SPEC.id);
  const n = session?.nGenes ?? 0;
  const result = state.result;
  const k = Math.min(Math.max(2, state.k), Math.max(2, (result?.genes.length ?? n) - 1));
  const cut = useMemo(() => (result ? cutTree(result, k) : null), [result, k]);
  const chartTitle = result
    ? `${METHODS.find((m) => m.value === state.method)?.label} linkage · ${result.genes.length.toLocaleString()} genes`
    : '';

  /** PNG (3×), SVG or vector PDF of the tree, as on screen; rejects when it fails. */
  const exportTree = async (fileType: ChartExportFormat) => {
    if (!svgRef.current) throw new Error('There is no dendrogram to save yet.');
    await exportSvgElement(svgRef.current, fileType, `ivcca_dendrogram_${state.method}`);
  };
  const saving = useExportAction(exportTree);

  const compute = async (method: Method) => {
    const res = await run({ key: 'dendrogram', label: `Hierarchical clustering (${method})` }, (id) => ivccaApi.linkage(id, method));
    if (res) update({ result: res, method });
  };

  const saveClusters = (ids: number[]) => {
    if (!result || !cut) return;
    const created = addGeneSets(
      ids.map((id) => ({
        name: `Dendrogram ${state.method} k=${cut.clusters.length} · cluster ${id}`,
        genes: cut.clusters[id - 1].genes.map((g) => result.genes[g]),
        source: 'cluster' as const,
      })),
    );
    setSavedMsg(`${created.length} gene set${created.length === 1 ? '' : 's'} added to the library`);
    setTimeout(() => setSavedMsg(null), 3000);
  };

  const exportCsv = () => {
    if (!result || !cut) return;
    downloadText(
      toCsv([
        ['leaf_order', 'gene', 'cluster'],
        ...result.leaves.map((leaf, i) => [i + 1, result.genes[leaf], cut.clusterOf[leaf]]),
      ]),
      `ivcca_dendrogram_${state.method}_k${cut.clusters.length}.csv`,
    );
  };

  return (
    <div>
      <ToolHeader
        eyebrow="Explore"
        title="Hierarchical clustering dendrogram"
        description="Genes clustered on rows of the 1 − |r| distance matrix. Cut the tree into k clusters to define co-expression modules."
        actions={
          result && (
            <>
              <ChartFormatButton open={drawer.open} onClick={drawer.toggle} />
              <ExportMenu
                onExport={exportTree}
                extra={[{ label: 'Cluster membership', hint: 'CSV', onSelect: exportCsv }]}
              />
            </>
          )
        }
      />
      <ChartFormatDrawer open={drawer.open} onClose={() => drawer.setOpen(false)} title={DENDROGRAM_SPEC.name}>
        <ChartFormatPanel
          spec={DENDROGRAM_SPEC}
          format={format}
          onChange={setFormat}
          onReset={reset}
          defaultTitle={chartTitle}
          onExport={saving.run}
          exporting={saving.exporting}
          error={saving.error}
        />
      </ChartFormatDrawer>
      <InlineError message={errors.dendrogram} onDismiss={() => clearError('dendrogram')} />

      <ControlBar>
        <Field label="Linkage" hint="Changing the linkage method recomputes the tree on the server.">
          <Segmented
            ariaLabel="Linkage method"
            value={state.method}
            onChange={(method) => (result ? void compute(method) : update({ method }))}
            disabled={busy.dendrogram}
            options={METHODS}
          />
        </Field>
        <Field label={`Clusters (k = ${k})`} className="w-60">
          <Slider ariaLabel="Number of clusters" min={2} max={Math.max(3, Math.min(30, n - 1))} value={k} onChange={(v) => update({ k: v })} />
        </Field>
        <Field label="Leaves">
          <Segmented
            ariaLabel="Leaf labels"
            value={state.labels}
            onChange={(labels) => update({ labels })}
            options={[
              { value: 'fit', label: 'Fit to view' },
              { value: 'all', label: 'All labels' },
            ]}
          />
        </Field>
        {!result && (
          <Btn variant="primary" icon={<Play className="h-4 w-4" />} loading={busy.dendrogram} onClick={() => void compute(state.method)}>
            Build dendrogram
          </Btn>
        )}
      </ControlBar>

      {!result ? (
        <EmptyState
          title="No dendrogram yet"
          description={`Cluster all ${n.toLocaleString()} genes with ${state.method} linkage. Takes a second for a few hundred genes.`}
          action={
            <Btn variant="primary" icon={<Play className="h-4 w-4" />} loading={busy.dendrogram} onClick={() => void compute(state.method)}>
              Build dendrogram
            </Btn>
          }
        />
      ) : (
        <BusyOverlay busy={Boolean(busy.dendrogram)} label="Re-clustering…">
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
            <Card
              title={chartTitle}
              subtitle={state.labels === 'fit' && result.genes.length > 60 ? 'Leaf labels hidden to fit — switch to “All labels” to read gene names' : 'Scroll to see all leaves'}
              bodyClassName="p-2"
            >
              <div ref={areaRef} className={cn('overflow-auto', state.labels === 'all' && 'max-h-[760px]')}>
                {cut && width > 0 && (
                  <DendrogramSvg
                    result={result}
                    cut={cut}
                    width={width}
                    labels={state.labels}
                    svgRef={svgRef}
                    format={applied}
                    title={chartTitle}
                  />
                )}
              </div>
            </Card>

            <Card
              title={`${cut?.clusters.length ?? 0} clusters`}
              subtitle={savedMsg ?? 'Colours match the tree; the eight largest clusters are coloured'}
              actions={
                <Btn size="sm" icon={<FolderPlus className="h-3.5 w-3.5" />} onClick={() => cut && saveClusters(cut.clusters.map((c) => c.id))}>
                  Save all
                </Btn>
              }
              bodyClassName="p-0"
            >
              <ul className="max-h-[700px] overflow-auto">
                {cut?.clusters.map((c) => (
                  <li key={c.id} className="border-b border-slate-100 px-4 py-3 last:border-0">
                    <div className="flex items-center gap-2">
                      <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: c.color }} />
                      <span className="text-sm font-semibold text-slate-900">Cluster {c.id}</span>
                      <span className="text-xs tabular-nums text-slate-500">{c.genes.length} genes · {fmt.pct(c.genes.length / result.genes.length, 0)}</span>
                      <button
                        type="button"
                        onClick={() => saveClusters([c.id])}
                        className="ml-auto text-xs font-medium text-teal-700 hover:text-teal-900"
                      >
                        Save as set
                      </button>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                      {c.genes.slice(0, 40).map((g) => result.genes[g]).join(', ')}
                      {c.genes.length > 40 ? ` … +${c.genes.length - 40}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </BusyOverlay>
      )}
    </div>
  );
}

export function DendrogramPanel() {
  return (
    <RequireCorrelation>
      <Dendrogram />
    </RequireCorrelation>
  );
}

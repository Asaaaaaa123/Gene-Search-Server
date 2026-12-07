/**
 * Chart formats of ChemoTox Explore: the specs of its four charts, and the helpers that turn a chart's format
 * into a server request (the three bar charts matplotlib draws) or a Plotly title (Count per Mouse).
 */
import { textStylesForApi, type ChartExportFormat, type TextElementStyle } from '@/lib/chart-style';
import { escapeHtml, resolveTitle, type ChartFormat, type ChartFormatSpec } from '@/components/charts/format';
import { INK, SERIES } from '@/components/ivcca/theme';

/** The server's bar charts as matplotlib draws them by default (backend/server.py, CHEMOTOX_TEXT_SIZES). */
const SERVER_CHART_TEXT: ChartFormatSpec['text'] = {
  title: { fontFamily: 'DejaVu Sans', fontSize: 12, fontColor: '#000000' },
  axis: { fontFamily: 'DejaVu Sans', fontSize: 10, fontColor: '#000000' },
  ticks: { fontFamily: 'DejaVu Sans', fontSize: 10, fontColor: '#000000' },
};

export const FOLD_CHANGE_SPEC: ChartFormatSpec = {
  id: 'chemotox.fold-change',
  name: 'Fold change',
  fonts: 'server',
  targets: ['title', 'axis', 'ticks'],
  text: SERVER_CHART_TEXT,
  title: 'always',
  colors: [
    { key: 'up', label: 'Up-regulated bars', default: '#0000ff' },
    { key: 'down', label: 'Down-regulated bars', default: '#ff0000' },
  ],
};

export const LSMEAN_CONTROL_SPEC: ChartFormatSpec = {
  id: 'chemotox.lsmean-control',
  name: 'LSmean (Control)',
  fonts: 'server',
  targets: ['title', 'axis', 'ticks'],
  text: SERVER_CHART_TEXT,
  title: 'always',
  colors: [{ key: 'bar', label: 'Bar colour', default: '#0000ff' }],
};

export const LSMEAN_10MGKG_SPEC: ChartFormatSpec = {
  id: 'chemotox.lsmean-10mgkg',
  name: 'LSmean (10 mg/kg)',
  fonts: 'server',
  targets: ['title', 'axis', 'ticks'],
  text: SERVER_CHART_TEXT,
  title: 'always',
  colors: [{ key: 'bar', label: 'Bar colour', default: '#008000' }],
};

/** Count per Mouse (Plotly, in the browser). Its title has a second line of statistics, drawn by the panel. */
export const COUNT_PER_MOUSE_SPEC: ChartFormatSpec = {
  id: 'chemotox.count-per-mouse',
  name: 'Count per mouse',
  fonts: 'browser',
  targets: ['title', 'axis', 'ticks', 'labels'],
  targetLabels: { labels: 'Group labels' },
  text: {
    title: { fontSize: 15, fontColor: INK.primary },
    axis: { fontSize: 12 },
    ticks: { fontSize: 11 },
    labels: { fontSize: 13, fontColor: INK.primary },
  },
  title: 'always',
  // The group names under the boxes are the x-axis tick labels; the ticks element styles the y-axis numbers.
  tickTargets: { xaxis: 'labels' },
  colors: [
    { key: 'control', label: 'Control', default: SERIES[0] },
    { key: '10mg', label: '10 mg/kg', default: SERIES[1] },
  ],
};

export type ChemoToxChartKind = 'fold-change' | 'lsmean-control' | 'lsmean-10mgkg';

type ServerChart = {
  spec: ChartFormatSpec;
  /** Route that draws the chart. */
  path: string;
  /** The title the server draws (keep in step with backend/server.py). */
  defaultTitle: (gene: string) => string;
  /** One line under the panel heading. */
  description: string;
  /** Saved file name, without extension. */
  filename: (gene: string) => string;
  /** Query parameter of each colour role. */
  colorParams: Record<string, string>;
  /** The chart's name in "Failed to generate … plot". */
  errorName: string;
};

export const CHEMOTOX_CHARTS: Record<ChemoToxChartKind, ServerChart> = {
  'fold-change': {
    spec: FOLD_CHANGE_SPEC,
    path: '/api/gene/symbol/showFoldChange',
    defaultTitle: (gene) => `Fold Change for ${gene}`,
    description: 'Fold change (10 mg/kg vs control) in each organ',
    filename: (gene) => `${gene}_fold_change`,
    colorParams: { up: 'bar_color', down: 'bar_color_negative' },
    errorName: 'fold change',
  },
  'lsmean-control': {
    spec: LSMEAN_CONTROL_SPEC,
    path: '/api/gene/symbol/showLSMeanControl',
    defaultTitle: (gene) => `LSmean(Control) for ${gene}`,
    description: 'Least-squares mean of the control group in each organ',
    filename: (gene) => `${gene}_lsmean_control`,
    colorParams: { bar: 'bar_color' },
    errorName: 'LSmean(Control)',
  },
  'lsmean-10mgkg': {
    spec: LSMEAN_10MGKG_SPEC,
    path: '/api/gene/symbol/showLSMeanTenMgKg',
    defaultTitle: (gene) => `LSmean(10mg/kg) for ${gene}`,
    description: 'Least-squares mean of the 10 mg/kg group in each organ',
    filename: (gene) => `${gene}_lsmean_10mgkg`,
    colorParams: { bar: 'bar_color' },
    errorName: 'LSmean(10mg/kg)',
  },
};

/**
 * Query of a server chart request: the gene, the chart's text styles and colours, its custom title (only
 * while it applies to this gene's chart) and the file format to draw. `format` should be sanitized.
 */
export function chemoToxChartQuery(
  kind: ChemoToxChartKind,
  gene: string,
  format: ChartFormat,
  fileFormat: ChartExportFormat,
): URLSearchParams {
  const chart = CHEMOTOX_CHARTS[kind];
  const params = new URLSearchParams({ gene_symbol: gene });
  const text: Record<string, TextElementStyle> = {};
  for (const target of chart.spec.targets) text[target] = format.text[target];
  params.set('text_styles', JSON.stringify(textStylesForApi(text)));
  for (const role of chart.spec.colors ?? []) {
    const param = chart.colorParams[role.key];
    if (param) params.set(param, format.colors[role.key] ?? role.default);
  }
  const defaultTitle = chart.defaultTitle(gene);
  const title = resolveTitle(format, defaultTitle);
  if (title !== defaultTitle) params.set('chart_title_override', title);
  params.set('chart_format', fileFormat);
  return params;
}

/** The first title line of Count per Mouse, as plain text (what "Title text" starts from). */
export function countPerMouseDefaultTitle(gene: string, organ: string): string {
  return `${gene} · ${organ}`;
}

/**
 * Plotly title of Count per Mouse: the gene (bold) and organ, or the custom title (bold); then the statistics
 * in smaller grey text, sized from the title (11 px for the default 15).
 */
export function countPerMouseTitle(
  format: Pick<ChartFormat, 'titles' | 'text'>,
  gene: string,
  organ: string,
  stats: string,
): string {
  const defaultTitle = countPerMouseDefaultTitle(gene, organ);
  const title = resolveTitle(format, defaultTitle);
  const first =
    title === defaultTitle ? `<b>${escapeHtml(gene)}</b> · ${escapeHtml(organ)}` : `<b>${escapeHtml(title)}</b>`;
  const statsSize = Math.round(format.text.title.fontSize * 0.73);
  return `${first}<br><span style="font-size:${statsSize}px;color:${INK.secondary}">${escapeHtml(stats)}</span>`;
}

/**
 * Chart format model shared by ChemoTox Explore and IVCCA (pure functions, no React).
 *
 * Each chart declares a module-level ChartFormatSpec listing only the text elements, colour roles,
 * palette and toggles it really has. The user's choices live in a ChartFormat, which is stored in
 * localStorage, so anything read back goes through sanitizeChartFormat first.
 */
import {
  CHART_FONT_FAMILY_OPTIONS,
  NETWORK_FONT_FAMILY_OPTIONS,
  normalizeHexColor,
  type ChartExportFormat,
  type TextElementStyle,
} from '@/lib/chart-style';

export type { ChartExportFormat, TextElementStyle };

export type FormatTarget = 'title' | 'axis' | 'ticks' | 'legend' | 'labels';

/** Every text element, in a fixed order (a ChartFormat always holds a style for each of them). */
export const FORMAT_TARGETS: readonly FormatTarget[] = ['title', 'axis', 'ticks', 'legend', 'labels'];

export const FORMAT_TARGET_LABELS: Record<FormatTarget, string> = {
  title: 'Chart title',
  axis: 'Axis titles',
  ticks: 'Tick labels',
  legend: 'Legend',
  labels: 'Value labels',
};

export type ColorRole = { key: string; label: string; default: string }; // default: '#rrggbb'
export type ToggleRole = { key: string; label: string; default: boolean };

export type ChartFormatSpec = {
  /** Stable id, e.g. 'ivcca.distribution' (also the localStorage key). */
  id: string;
  /** Drawer title, e.g. 'Correlation distribution'. */
  name: string;
  /** 'browser': fonts the browser draws (Arial …); 'server': fonts matplotlib draws (DejaVu …). */
  fonts: 'browser' | 'server';
  /** Only the text elements the chart really has; the order is the dropdown order. Must not be empty. */
  targets: FormatTarget[];
  targetLabels?: Partial<Record<FormatTarget, string>>;
  /** Per-element defaults (size / colour / font) layered over the built-in defaults. */
  text?: Partial<Record<FormatTarget, Partial<TextElementStyle>>>;
  /** 'optional': the user may draw a title into the chart; 'always': the chart has its own title; 'none': no title. */
  title: 'optional' | 'always' | 'none';
  /** 0–2 colour roles. */
  colors?: ColorRole[];
  palette?: { label: string; options: Array<{ value: string; label: string }>; default: string };
  toggles?: ToggleRole[];
  /** Heatmaps: the tick-label size follows the chart (automatic) until the user sets one. */
  autoTickSize?: boolean;
  /** Which element styles an axis's tick labels (default 'ticks'). Only `xaxis` / `yaxis` are affected. */
  tickTargets?: Partial<Record<'xaxis' | 'yaxis', FormatTarget>>;
  /** Default ['png', 'pdf', 'svg']. */
  formats?: ChartExportFormat[];
};

export type ChartFormat = {
  v: 1;
  selectedTarget: FormatTarget;
  /** All five elements are always present. */
  text: Record<FormatTarget, TextElementStyle>;
  colors: Record<string, string>;
  palette?: string;
  toggles: Record<string, boolean>;
  showTitle: boolean;
  /**
   * Custom titles by binding key (see resolveTitle): a title applies only to the data it was written for,
   * so charts that share a format (and one chart over time) can each keep their own. Oldest first.
   */
  titles?: Record<string, string>;
  autoTickSize: boolean;
};

export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 24;
export const MAX_TITLE_LENGTH = 200;
/** Custom titles kept per chart format; the oldest is dropped beyond this. */
export const MAX_CUSTOM_TITLES = 50;
export const DEFAULT_EXPORT_FORMATS: readonly ChartExportFormat[] = ['png', 'pdf', 'svg'];

const CHART_FORMAT_STORAGE_PREFIX = 'genegen.chartFormat.v1:';

/** localStorage key of a chart's saved format. */
export function chartFormatStorageKey(id: string): string {
  return `${CHART_FORMAT_STORAGE_PREFIX}${id}`;
}

type FontOption = { value: string; label: string };
type TextDefaults = Record<FormatTarget, { fontSize: number; fontColor: string }>;

const BROWSER_DEFAULT_FONT = 'Arial';
const SERVER_DEFAULT_FONT = 'DejaVu Sans';

const BROWSER_TEXT_DEFAULTS: TextDefaults = {
  title: { fontSize: 14, fontColor: '#0b0b0b' },
  axis: { fontSize: 12, fontColor: '#52514e' },
  ticks: { fontSize: 11, fontColor: '#52514e' },
  legend: { fontSize: 12, fontColor: '#52514e' },
  labels: { fontSize: 11, fontColor: '#52514e' },
};

const SERVER_TEXT_DEFAULTS: TextDefaults = {
  title: { fontSize: 12, fontColor: '#000000' },
  axis: { fontSize: 10, fontColor: '#000000' },
  ticks: { fontSize: 10, fontColor: '#000000' },
  legend: { fontSize: 10, fontColor: '#000000' },
  labels: { fontSize: 10, fontColor: '#000000' },
};

/** Plotly's default top margin, used when a layout does not set one. */
const PLOTLY_DEFAULT_MARGIN_TOP = 100;

type PlainObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asObject(value: unknown): PlainObject {
  return isPlainObject(value) ? value : {};
}

/** The font table a chart offers: browser fonts or matplotlib fonts. */
export function fontOptionsFor(spec: Pick<ChartFormatSpec, 'fonts'>): readonly FontOption[] {
  return spec.fonts === 'server' ? CHART_FONT_FAMILY_OPTIONS : NETWORK_FONT_FAMILY_OPTIONS;
}

/** Dropdown options for the chart's text elements (spec order, spec labels). */
export function targetOptionsFor(spec: Pick<ChartFormatSpec, 'targets' | 'targetLabels'>): FontOption[] {
  return spec.targets.map((target) => ({
    value: target,
    label: spec.targetLabels?.[target] ?? FORMAT_TARGET_LABELS[target],
  }));
}

export function clampFontSize(size: number): number {
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(size)));
}

function cleanTextStyle(raw: unknown, fallback: TextElementStyle, fonts: ReadonlySet<string>): TextElementStyle {
  if (!isPlainObject(raw)) return { ...fallback };
  const { fontFamily, fontSize, fontColor } = raw;
  return {
    fontFamily: typeof fontFamily === 'string' && fonts.has(fontFamily) ? fontFamily : fallback.fontFamily,
    fontSize:
      typeof fontSize === 'number' && Number.isFinite(fontSize) ? clampFontSize(fontSize) : fallback.fontSize,
    fontColor: typeof fontColor === 'string' ? normalizeHexColor(fontColor, fallback.fontColor) : fallback.fontColor,
  };
}

export function defaultChartFormat(spec: ChartFormatSpec): ChartFormat {
  const server = spec.fonts === 'server';
  const family = server ? SERVER_DEFAULT_FONT : BROWSER_DEFAULT_FONT;
  const builtIn = server ? SERVER_TEXT_DEFAULTS : BROWSER_TEXT_DEFAULTS;
  const fonts = new Set(fontOptionsFor(spec).map((option) => option.value));

  const text = {} as Record<FormatTarget, TextElementStyle>;
  for (const target of FORMAT_TARGETS) {
    text[target] = cleanTextStyle(spec.text?.[target], { fontFamily: family, ...builtIn[target] }, fonts);
  }
  const colors: Record<string, string> = {};
  for (const role of spec.colors ?? []) colors[role.key] = normalizeHexColor(role.default, '#000000');
  const toggles: Record<string, boolean> = {};
  for (const role of spec.toggles ?? []) toggles[role.key] = role.default;

  const format: ChartFormat = {
    v: 1,
    selectedTarget: spec.targets[0] ?? 'title',
    text,
    colors,
    toggles,
    showTitle: spec.title === 'always',
    autoTickSize: Boolean(spec.autoTickSize),
  };
  if (spec.palette) format.palette = spec.palette.default;
  return format;
}

/** A usable custom title: a string with some text, cut to MAX_TITLE_LENGTH; null otherwise. */
function cleanTitleText(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const clipped = text.slice(0, MAX_TITLE_LENGTH);
  return clipped.trim() === '' ? null : clipped;
}

/** Valid binding keys (a key such as `__proto__` cannot be stored in a plain object). */
function isTitleKey(key: string): boolean {
  return key !== '__proto__';
}

function hasTitle(titles: Record<string, string> | undefined, key: string): titles is Record<string, string> {
  return titles !== undefined && Object.prototype.hasOwnProperty.call(titles, key);
}

/**
 * The custom titles of a stored format: string values with text, at most MAX_CUSTOM_TITLES (the newest).
 * A format saved before titles were keyed (`title: { text, base }`) keeps its title under `base`.
 */
function cleanTitles(raw: PlainObject): Record<string, string> | undefined {
  const entries: Array<[string, string]> = [];
  if (isPlainObject(raw.titles)) {
    for (const [key, value] of Object.entries(raw.titles)) {
      const text = cleanTitleText(value);
      if (text !== null && isTitleKey(key)) entries.push([key, text]);
    }
  } else if (isPlainObject(raw.title) && typeof raw.title.base === 'string' && isTitleKey(raw.title.base)) {
    const text = cleanTitleText(raw.title.text);
    if (text !== null && text !== raw.title.base) entries.push([raw.title.base, text]);
  }
  if (entries.length === 0) return undefined;
  const titles: Record<string, string> = {};
  for (const [key, text] of entries.slice(-MAX_CUSTOM_TITLES)) titles[key] = text;
  return titles;
}

/**
 * Turns anything (typically JSON from localStorage, or a format being edited) into a valid ChartFormat.
 * Never throws. Missing or invalid values come from `fallback` (default: the spec's defaults); custom
 * titles are never taken from the fallback, so a `raw` without any (or one that is not an object) has none.
 */
export function sanitizeChartFormat(spec: ChartFormatSpec, raw: unknown, fallback?: ChartFormat): ChartFormat {
  const base = fallback ? sanitizeChartFormat(spec, fallback) : defaultChartFormat(spec);
  delete base.titles; // `base` is a new object, so this changes nothing the caller holds
  if (!isPlainObject(raw)) return base;

  const fonts = new Set(fontOptionsFor(spec).map((option) => option.value));
  const rawText = asObject(raw.text);
  const text = {} as Record<FormatTarget, TextElementStyle>;
  for (const target of FORMAT_TARGETS) text[target] = cleanTextStyle(rawText[target], base.text[target], fonts);

  const rawColors = asObject(raw.colors);
  const colors: Record<string, string> = {};
  for (const role of spec.colors ?? []) {
    const value = rawColors[role.key];
    const previous = base.colors[role.key];
    colors[role.key] = typeof value === 'string' ? normalizeHexColor(value, previous) : previous;
  }

  const rawToggles = asObject(raw.toggles);
  const toggles: Record<string, boolean> = {};
  for (const role of spec.toggles ?? []) {
    const value = rawToggles[role.key];
    toggles[role.key] = typeof value === 'boolean' ? value : base.toggles[role.key];
  }

  const selected = raw.selectedTarget;
  const selectedTarget = spec.targets.find((target) => target === selected) ?? base.selectedTarget;
  const showTitle =
    spec.title === 'optional' ? (typeof raw.showTitle === 'boolean' ? raw.showTitle : base.showTitle) : spec.title === 'always';
  const autoTickSize = spec.autoTickSize
    ? typeof raw.autoTickSize === 'boolean'
      ? raw.autoTickSize
      : base.autoTickSize
    : false;

  const format: ChartFormat = { v: 1, selectedTarget, text, colors, toggles, showTitle, autoTickSize };

  if (spec.palette) {
    const palette = raw.palette;
    format.palette =
      typeof palette === 'string' && spec.palette.options.some((option) => option.value === palette)
        ? palette
        : base.palette;
  }

  if (spec.title !== 'none') {
    const titles = cleanTitles(raw);
    if (titles) format.titles = titles;
  }
  return format;
}

/**
 * The title to show: the custom title stored under `key`, else `defaultTitle`.
 *
 * `key` binds a custom title to what the chart shows. It defaults to the default title, so a title written
 * for one gene or view does not appear on another; charts whose default title does not name everything
 * they show (the dataset, the analysis scope, the compared sets …) pass a key that does.
 */
export function resolveTitle(
  format: Pick<ChartFormat, 'titles'>,
  defaultTitle: string,
  key: string = defaultTitle,
): string {
  const titles = format.titles;
  const text = hasTitle(titles, key) ? titles[key] : undefined;
  return typeof text === 'string' && text.trim() !== '' ? text : defaultTitle;
}

/**
 * Sets the custom title under `key` (default: the default title). Empty text, or text equal to the default
 * title, removes it. The newest title is kept last; beyond MAX_CUSTOM_TITLES the oldest are dropped.
 */
export function withTitleOverride(
  format: ChartFormat,
  text: string,
  defaultTitle: string,
  key: string = defaultTitle,
): ChartFormat {
  const clipped = text.slice(0, MAX_TITLE_LENGTH);
  const current = format.titles;
  if (clipped.trim() === '' || clipped === defaultTitle) {
    if (!hasTitle(current, key)) return format;
    const titles = { ...current };
    delete titles[key];
    const next: ChartFormat = { ...format, titles };
    if (Object.keys(titles).length === 0) delete next.titles;
    return next;
  }
  if (!isTitleKey(key)) return format;
  if (hasTitle(current, key) && current[key] === clipped) return format;
  const titles: Record<string, string> = {};
  for (const [k, v] of Object.entries(current ?? {})) if (k !== key) titles[k] = v;
  titles[key] = clipped;
  const keys = Object.keys(titles);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_CUSTOM_TITLES))) delete titles[old];
  return { ...format, titles };
}

const CSS_FONT_STACKS: Record<string, string> = {
  Arial: 'Arial, Helvetica, sans-serif',
  Helvetica: 'Helvetica, Arial, sans-serif',
  'Times New Roman': '"Times New Roman", Times, serif',
  Georgia: 'Georgia, "Times New Roman", serif',
  'Courier New': '"Courier New", Courier, monospace',
  Verdana: 'Verdana, Geneva, sans-serif',
  'DejaVu Sans': '"DejaVu Sans", Arial, sans-serif',
  'DejaVu Serif': '"DejaVu Serif", "Times New Roman", serif',
  'DejaVu Sans Mono': '"DejaVu Sans Mono", "Courier New", monospace',
  STIXGeneral: 'STIXGeneral, "Times New Roman", serif',
};

/** CSS font stack with fallbacks, so a chart looks the same on screen and in exported files. */
export function cssFontFamily(family: string): string {
  return Object.prototype.hasOwnProperty.call(CSS_FONT_STACKS, family)
    ? CSS_FONT_STACKS[family]
    : CSS_FONT_STACKS.Arial;
}

/** Line height of in-chart titles, in em (as Plotly sets lines). */
const TITLE_LINE_SPACING = 1.3;
/** Plotly lowers a single-line title by this much (em) so its capitals start at the top padding. */
const TITLE_CAP_SHIFT = 0.7;
/** Space (px) between an in-chart title and the chart's left / right edge, and above the title. */
export const TITLE_PADDING_X = 12;
export const TITLE_PADDING_TOP = 8;
/** In-chart titles wrap onto at most this many lines; the last one ends with "…" if the text goes on. */
export const MAX_TITLE_LINES = 3;

/**
 * Extra chart height taken by an in-chart title of `lines` lines (the plot area keeps its size):
 * round(size × 1.3 × lines) + 16.
 */
export function titleBandHeight(
  spec: Pick<ChartFormatSpec, 'title'>,
  format: Pick<ChartFormat, 'showTitle' | 'text'>,
  lines = 1,
): number {
  if (spec.title !== 'optional' || !format.showTitle) return 0;
  const count = Number.isFinite(lines) ? Math.max(1, Math.floor(lines)) : 1;
  return Math.round(format.text.title.fontSize * TITLE_LINE_SPACING * count) + 16;
}

/** A font for measuring text: a CSS family (stack), a size in px and an optional weight. */
export type TextFont = { family: string; size: number; weight?: number | string };
/** Width of a text in CSS pixels. */
export type TextMeasure = (text: string, font: TextFont) => number;

/** The font in-chart titles are drawn in (bold), for measuring them. */
export function titleFont(format: Pick<ChartFormat, 'text'>): TextFont {
  const style = format.text.title;
  return { family: cssFontFamily(style.fontFamily), size: style.fontSize, weight: 700 };
}

/** Width available to an in-chart title on a chart `chartWidth` px wide (minus room kept at the right). */
export function titleMaxWidth(chartWidth: number, reserveRight = 0): number {
  return chartWidth - 2 * TITLE_PADDING_X - Math.max(0, reserveRight);
}

let measureContext: CanvasRenderingContext2D | null | undefined;

function canvasContext(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null; // server render: estimate
  if (measureContext !== undefined) return measureContext;
  measureContext = null;
  // jsdom (tests) has no canvas: its getContext only reports "not implemented".
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return null;
  try {
    measureContext = document.createElement('canvas').getContext('2d');
  } catch {
    measureContext = null;
  }
  return measureContext;
}

/** Text width in CSS pixels, measured with the browser's canvas; a rough estimate without one (server, tests). */
export function measureTextWidth(text: string, font: TextFont): number {
  const context = canvasContext();
  if (!context) return Array.from(text).length * font.size * 0.6;
  context.font = `${font.weight ?? 400} ${font.size}px ${font.family}`;
  return context.measureText(text).width;
}

/** Characters after which a word too long for a line may be broken. */
const SOFT_BREAK_AFTER = new Set(['-', '_', '/', '.', ',', ';', ':', ')', '|', '·']);

/** How many characters of `chars` fit in `maxWidth` (at least 1), preferring to end after a soft break. */
function breakPoint(chars: string[], maxWidth: number, width: (text: string) => number): number {
  let lo = 1;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (width(chars.slice(0, mid).join('')) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  // A soft break is used only if the line keeps at least half of what would fit.
  for (let i = lo; i > 1 && i * 2 > lo; i -= 1) if (SOFT_BREAK_AFTER.has(chars[i - 1])) return i;
  return lo;
}

/** `text` with as many characters as fit in `maxWidth` together with a closing "…". */
function withEllipsis(text: string, maxWidth: number, width: (text: string) => number): string {
  const chars = Array.from(text);
  const shortened = (n: number) => `${chars.slice(0, n).join('').trimEnd()}…`;
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (width(shortened(mid)) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return shortened(lo);
}

/**
 * Splits a title into lines no wider than `maxWidth` (CSS px): at spaces, and inside a word that alone is
 * too wide (after "-", "_", "/" … where possible). At most `maxLines` lines; when the text goes on, the
 * last line ends with "…". A title that fits, or an unknown width (`maxWidth` ≤ 0), is one line as it is.
 */
export function wrapTitleLines(
  text: string,
  font: TextFont,
  maxWidth: number,
  maxLines = MAX_TITLE_LINES,
  measure: TextMeasure = measureTextWidth,
): string[] {
  const width = (value: string) => measure(value, font);
  if (!(maxWidth > 0) || text.trim() === '' || width(text) <= maxWidth) return [text];
  const limit = Math.max(1, Math.floor(maxLines));
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  /** Whether the last line ends inside a word (its rest goes on without a space). */
  let midWord = false;
  let line = '';
  let index = 0;
  while (index < words.length && lines.length < limit) {
    if (words[index] === '') {
      index += 1; // the rest of a broken word was empty
      continue;
    }
    const candidate = line ? `${line} ${words[index]}` : words[index];
    if (width(candidate) <= maxWidth) {
      line = candidate;
      index += 1;
    } else if (line) {
      lines.push(line);
      line = '';
      midWord = false;
    } else {
      const chars = Array.from(words[index]);
      const cut = breakPoint(chars, maxWidth, width);
      lines.push(chars.slice(0, cut).join(''));
      words[index] = chars.slice(cut).join('');
      midWord = true;
    }
  }
  if (line) {
    lines.push(line);
    midWord = false;
  }
  if (index < words.length) {
    const rest = words.slice(index).join(' ');
    const last = lines.length - 1;
    lines[last] = withEllipsis(`${lines[last]}${midWord ? '' : ' '}${rest}`, maxWidth, width);
  }
  return lines;
}

/**
 * Escapes text for Plotly's HTML-like labels (and HTML). Quotes use numeric entities because Plotly
 * decodes those but not `&quot;`.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&#34;')
    .replace(/'/g, '&#39;');
}

export type PlotlyFont = { family: string; size: number; color: string };

export function plotlyFont(style: TextElementStyle): PlotlyFont {
  return { family: cssFontFamily(style.fontFamily), size: style.fontSize, color: style.fontColor };
}

function withFont(owner: unknown, key: string, font: Partial<PlotlyFont>): PlainObject {
  const object = asObject(owner);
  return { ...object, [key]: { ...asObject(object[key]), ...font } };
}

/** `title` may be a plain string (older Plotly syntax) or an object. */
function titleObject(title: unknown): PlainObject {
  return typeof title === 'string' ? { text: title } : asObject(title);
}

const CARTESIAN_AXIS = /^[xy]axis\d*$/;
const SCENE = /^scene\d*$/;
const SCENE_AXES = ['xaxis', 'yaxis', 'zaxis'] as const;

export type PlotlyFigure = { data: unknown[]; layout: Record<string, unknown> };

/** Plotly's default font size, used when a layout sets none. */
const PLOTLY_DEFAULT_FONT_SIZE = 12;

function fontSizeOf(font: unknown): number | undefined {
  const size = asObject(font).size;
  return typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : undefined;
}

/**
 * Applies a chart format to a Plotly figure. Returns new objects; the inputs are not modified.
 * Colours are not handled here: panels read `format.colors` when they build their traces.
 *
 * An optional in-chart title is bound to `titleKey` (see resolveTitle) and drawn as `titleLines` when the
 * caller has wrapped it to the chart's width (see wrapTitleLines); its band is then that many lines high.
 */
export function applyPlotlyFormat({
  data,
  layout,
  spec,
  format,
  defaultTitle = '',
  titleKey,
  titleLines,
}: {
  data: readonly unknown[];
  layout: Record<string, unknown>;
  spec: ChartFormatSpec;
  format: ChartFormat;
  defaultTitle?: string;
  titleKey?: string;
  titleLines?: readonly string[];
}): PlotlyFigure {
  const has = (target: FormatTarget) => spec.targets.includes(target);
  const fontOf = (target: FormatTarget) => plotlyFont(format.text[target]);
  const out: Record<string, unknown> = { ...layout };

  const family = cssFontFamily(format.text.ticks.fontFamily);
  out.font = { ...asObject(layout.font), family };
  out.hoverlabel = withFont(layout.hoverlabel, 'font', { family });

  const formatAxis = (axis: unknown, tickTarget: FormatTarget): PlainObject => {
    let next = asObject(axis);
    if (has('axis')) next = { ...next, title: withFont(titleObject(next.title), 'font', fontOf('axis')) };
    if (has(tickTarget)) {
      const style = fontOf(tickTarget);
      const keepSize = tickTarget === 'ticks' && Boolean(spec.autoTickSize) && format.autoTickSize;
      next = withFont(next, 'tickfont', keepSize ? { family: style.family, color: style.color } : style);
    }
    return next;
  };

  for (const key of Object.keys(layout)) {
    const value = layout[key];
    if (!isPlainObject(value)) continue;
    if (CARTESIAN_AXIS.test(key)) {
      const tickTarget = key === 'xaxis' || key === 'yaxis' ? (spec.tickTargets?.[key] ?? 'ticks') : 'ticks';
      out[key] = formatAxis(value, tickTarget);
    } else if (SCENE.test(key)) {
      const scene: PlainObject = { ...value };
      for (const axisKey of SCENE_AXES) scene[axisKey] = formatAxis(value[axisKey], 'ticks');
      out[key] = scene;
    }
  }

  if (has('legend')) out.legend = withFont(layout.legend, 'font', fontOf('legend'));

  if (has('labels') && Array.isArray(layout.annotations)) {
    const labels = fontOf('labels');
    out.annotations = layout.annotations.map((annotation) =>
      isPlainObject(annotation) ? withFont(annotation, 'font', labels) : annotation,
    );
  }

  const legendFont = has('legend') ? fontOf('legend') : null;
  const labelFont = has('labels') ? fontOf('labels') : null;
  // Colour bars: the tick labels take the legend style; the title takes its font and colour, and keeps its
  // size in proportion to the tick labels (a chart's own sizes, else Plotly's defaults: the layout font size
  // for ticks, 1.2 × it for the title), so the default look stays as the chart drew it.
  const baseFontSize = fontSizeOf(layout.font) ?? PLOTLY_DEFAULT_FONT_SIZE;
  const formatColorbar = (colorbar: PlainObject, font: PlotlyFont): PlainObject => {
    const title = titleObject(colorbar.title);
    const tickSize = fontSizeOf(colorbar.tickfont) ?? baseFontSize;
    const titleSize = fontSizeOf(title.font) ?? Math.round(baseFontSize * 1.2);
    const titleFontStyle = { ...font, size: Math.round((font.size * titleSize) / tickSize) };
    return withFont({ ...colorbar, title: withFont(title, 'font', titleFontStyle) }, 'tickfont', font);
  };
  const nextData = data.map((trace) => {
    if (!isPlainObject(trace)) return trace;
    let next = trace;
    if (legendFont && isPlainObject(trace.colorbar)) {
      next = { ...next, colorbar: formatColorbar(trace.colorbar, legendFont) };
    }
    if (legendFont && isPlainObject(trace.marker) && isPlainObject(trace.marker.colorbar)) {
      next = { ...next, marker: { ...trace.marker, colorbar: formatColorbar(trace.marker.colorbar, legendFont) } };
    }
    if (labelFont && trace.textfont !== undefined && trace.textfont !== null) {
      const textfont = asObject(trace.textfont);
      // Per-point arrays are left alone, so a chart can still size or colour single labels itself.
      next = {
        ...next,
        textfont: {
          ...textfont,
          family: labelFont.family,
          size: Array.isArray(textfont.size) ? textfont.size : labelFont.size,
          color: Array.isArray(textfont.color) ? textfont.color : labelFont.color,
        },
      };
    }
    return next;
  });

  if (spec.title === 'optional') {
    if (format.showTitle) {
      const lines = titleLines && titleLines.length > 0 ? titleLines : [resolveTitle(format, defaultTitle, titleKey)];
      const font = fontOf('title');
      out.title = {
        text: lines.map((line) => `<b>${escapeHtml(line)}</b>`).join('<br>'),
        font,
        // Placed on the whole chart (not the plot area), so it can use the chart's full width.
        x: 0,
        xref: 'container',
        xanchor: 'left',
        y: 1,
        yref: 'container',
        yanchor: 'top',
        // Plotly lowers only a single-line title by its cap height; the first of several lines would sit
        // on the padding instead, so the padding takes that shift (the first line lands at the same place).
        pad: {
          l: TITLE_PADDING_X,
          r: TITLE_PADDING_X,
          t: lines.length > 1 ? TITLE_PADDING_TOP + Math.round(TITLE_CAP_SHIFT * font.size * 100) / 100 : TITLE_PADDING_TOP,
        },
      };
      const margin = asObject(layout.margin);
      const top = typeof margin.t === 'number' && Number.isFinite(margin.t) ? margin.t : PLOTLY_DEFAULT_MARGIN_TOP;
      out.margin = { ...margin, t: top + titleBandHeight(spec, format, lines.length) };
    } else {
      delete out.title;
    }
  } else if (spec.title === 'always' && has('title') && layout.title !== undefined && layout.title !== null) {
    out.title = withFont(titleObject(layout.title), 'font', fontOf('title'));
  }

  return { data: nextData, layout: out };
}

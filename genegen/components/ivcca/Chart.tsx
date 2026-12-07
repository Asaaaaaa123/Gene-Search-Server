'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { ImageDown, LoaderCircle, X } from 'lucide-react';
import type { ChartExportFormat } from '@/lib/chart-style';
import { exportPlotlyFigure, type ExportResult } from '@/components/charts/export';
import {
  applyPlotlyFormat,
  resolveTitle,
  titleBandHeight,
  titleFont,
  titleMaxWidth,
  wrapTitleLines,
  type ChartFormat,
  type ChartFormatSpec,
} from '@/components/charts/format';
import { useElementWidth } from '@/components/charts/useElementWidth';
import { useExportAction } from '@/components/charts/useChartFormat';
import { baseLayout } from './theme';
import { Menu } from './ui';

const Plot = dynamic(() => import('react-plotly.js'), {
  ssr: false,
  loading: () => <ChartSkeleton />,
}) as unknown as React.ComponentType<Record<string, unknown>>;

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function ChartSkeleton({ height = 360 }: { height?: number }) {
  return (
    <div className="flex items-center justify-center rounded-lg bg-slate-50" style={{ height }}>
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-slate-300 border-t-teal-600" />
    </div>
  );
}

export type PlotlyLike = {
  downloadImage: (gd: HTMLElement, opts: Record<string, unknown>) => Promise<unknown>;
  /** Resolves to a data URL, or to the raw SVG markup / base64 data with `imageDataOnly: true`. */
  toImage: (gd: HTMLElement, opts: Record<string, unknown>) => Promise<string>;
  relayout: (gd: HTMLElement, update: Record<string, unknown>) => Promise<unknown>;
  update: (
    gd: HTMLElement,
    traceUpdate: Record<string, unknown>,
    layoutUpdate: Record<string, unknown>,
    traces?: number[],
  ) => Promise<unknown>;
};

/** The same Plotly instance react-plotly renders with (for imperative updates such as camera animation). */
export async function loadPlotly(): Promise<PlotlyLike> {
  const mod = (await import('plotly.js/dist/plotly')) as unknown as { default?: PlotlyLike } & PlotlyLike;
  return mod.default ?? mod;
}

export type ChartEvent = { points?: Array<Record<string, unknown>> };

/** Format of a chart (see components/charts): its spec, the applied format and its default title. */
export type ChartFormatProp = {
  spec: ChartFormatSpec;
  value: ChartFormat;
  defaultTitle?: string;
  /** What a custom title is bound to (see resolveTitle); default: the default title. */
  titleKey?: string;
  /** Room (px) an in-chart title leaves free at the chart's right edge, e.g. for buttons drawn over it. */
  titleReserveRight?: number;
};

export function useChartExport(filename: string) {
  const graph = useRef<HTMLElement | null>(null);
  const onInitialized = useCallback((_: unknown, gd: HTMLElement) => {
    graph.current = gd;
  }, []);
  /** Saves the chart as PNG (3×), SVG or PDF; rejects when it fails, resolves to the export's result. */
  const exportAs = useCallback(
    async (format: ChartExportFormat): Promise<ExportResult> => {
      if (!graph.current) throw new Error('The chart has not finished drawing yet.');
      return exportPlotlyFigure(graph.current, format, filename);
    },
    [filename],
  );
  return { onInitialized, exportAs };
}

/**
 * Export menu for a chart card. A failed export is shown as a short message below the menu (as is a notice
 * an export reports, e.g. that a PDF holds an image), until it is dismissed or the menu is used again.
 */
export function ExportMenu({ onExport, extra }: {
  onExport: (format: ChartExportFormat) => unknown;
  extra?: Array<{ label: string; onSelect: () => void; hint?: string }>;
}) {
  const { exporting, error, notice, run, clearError, clearNotice } = useExportAction(onExport);
  const messageRef = useRef<HTMLDivElement>(null);
  const dismiss = () => {
    clearError();
    clearNotice();
  };
  return (
    <div
      className="relative"
      onClickCapture={(e) => {
        // Opening the menu again dismisses the last message, so it never covers the menu's items.
        if ((error || notice) && !messageRef.current?.contains(e.target as Node)) dismiss();
      }}
    >
      <Menu
        label="Export"
        icon={
          exporting ? (
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-label="Saving" />
          ) : (
            <ImageDown className="h-3.5 w-3.5" />
          )
        }
        items={[
          { label: 'PNG image', hint: '3× resolution', onSelect: () => void run('png') },
          { label: 'SVG vector', hint: 'for papers', onSelect: () => void run('svg') },
          { label: 'PDF document', hint: 'vector', onSelect: () => void run('pdf') },
          ...(extra ?? []),
        ]}
      />
      {(error || notice) && (
        // One level below the menu's list (z-40), which stays on top if a message arrives while it is open.
        <div
          ref={messageRef}
          role={error ? 'alert' : 'status'}
          className={
            error
              ? 'absolute right-0 top-full z-30 mt-1 flex w-64 items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 shadow-sm'
              : 'absolute right-0 top-full z-30 mt-1 flex w-64 items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 shadow-sm'
          }
        >
          <span className="min-w-0 flex-1 break-words">{error ?? notice}</span>
          <button
            type="button"
            onClick={dismiss}
            aria-label={error ? 'Dismiss export error' : 'Dismiss export notice'}
            className={error ? 'shrink-0 text-red-500 hover:text-red-700' : 'shrink-0 text-slate-400 hover:text-slate-700'}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Keeping the user's view                                             */
/* ------------------------------------------------------------------ */

const revisions = new WeakMap<object, number>();
let lastRevision = 0;

/**
 * A number for an object: the same for as long as the object lives, new for every new object. As a layout's
 * `uirevision` it keeps the user's zoom, 3D camera and legend toggles while it stays the same (see Chart);
 * key it on what the chart shows, not on its colours, e.g. `uirevision: revisionKey(grid)`.
 */
export function revisionKey(obj: object): number {
  let revision = revisions.get(obj);
  if (revision === undefined) {
    lastRevision += 1;
    revision = lastRevision;
    revisions.set(obj, revision);
  }
  return revision;
}

type PlainObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is PlainObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function asObject(value: unknown): PlainObject {
  return isPlainObject(value) ? value : {};
}

/** A copy of plain objects and arrays (other values are shared), so Plotly's edits stay in the copy. */
function clonePlain<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => clonePlain(item)) as T;
  if (isPlainObject(value)) {
    const out: PlainObject = {};
    for (const key of Object.keys(value)) out[key] = clonePlain(value[key]);
    return out as T;
  }
  return value;
}

/** Equal content: plain objects and arrays compared by value, anything else by identity. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && sameValue(a[key], b[key]))
  );
}

/** The previous render's value while the new one has the same content (e.g. an inline config object). */
function useStableValue<T>(value: T): T {
  const stable = useRef(value);
  if (!sameValue(stable.current, value)) stable.current = value;
  return stable.current;
}

/**
 * A view the user set (zoom or pan of an axis, rotation of a 3D scene), with what it is valid for: the
 * figure's `uirevision` and the chart's own setting for the same thing (`base`) when it was set.
 */
type ViewEntry = { value: unknown; base: string; revision: unknown };
type AxisView = { range: [unknown, unknown] | null; autorange: unknown };
/** The event methods Plotly puts on a graph div. */
type PlotlyEmitter = {
  on?: (event: string, listener: (data: unknown) => void) => void;
  removeListener?: (event: string, listener: (data: unknown) => void) => void;
};

const AXIS_EVENT = /^([xy]axis\d*)\.(?:range(?:\[[01]\])?|autorange)$/;
const CAMERA_EVENT = /^(scene\d*)\.camera(?:\.(eye|center|up|projection))?$/;
const SCENE_NAME = /^scene\d*$/;

/** The chart's own setting behind an axis view (a user's zoom on a new axis type or range is not kept). */
function axisBase(layout: PlainObject, name: string): string {
  const axis = asObject(layout[name]);
  return JSON.stringify([axis.range ?? null, axis.autorange ?? null, axis.type ?? null]);
}

function cameraBase(layout: PlainObject, name: string): string {
  return JSON.stringify(asObject(layout[name]).camera ?? null);
}

function viewBase(layout: PlainObject, name: string): string {
  return SCENE_NAME.test(name) ? cameraBase(layout, name) : axisBase(layout, name);
}

/**
 * Records the views a `plotly_relayout` event reports. Axis views are read from the graph's own layout,
 * which Plotly has just updated (it holds both range ends and whether the axis autoranges); 3D cameras come
 * from the event, because a 3D scene keeps writing its camera into the layout it started with.
 */
function recordView(
  memory: Map<string, ViewEntry>,
  event: PlainObject,
  shown: { layout: PlainObject; revision: unknown },
  graphLayout: PlainObject,
): void {
  for (const key of Object.keys(event)) {
    const axis = AXIS_EVENT.exec(key);
    if (axis) {
      const name = axis[1];
      const live = asObject(graphLayout[name]);
      const range = Array.isArray(live.range) && live.range.length === 2 ? live.range : null;
      const value: AxisView = { range: range ? [range[0], range[1]] : null, autorange: live.autorange };
      memory.set(name, { value, base: axisBase(shown.layout, name), revision: shown.revision });
      continue;
    }
    const camera = CAMERA_EVENT.exec(key);
    if (!camera) continue;
    const [, name, part] = camera;
    const update = event[key];
    const base = cameraBase(shown.layout, name);
    let value: unknown;
    if (!part) {
      if (!isPlainObject(update)) continue;
      value = clonePlain(update);
    } else {
      const previous = memory.get(name);
      const current =
        previous && previous.base === base && Object.is(previous.revision, shown.revision)
          ? asObject(previous.value)
          : asObject(asObject(shown.layout[name]).camera);
      value = { ...clonePlain(current), [part]: clonePlain(update) };
    }
    memory.set(name, { value, base, revision: shown.revision });
    // The scene saves a rotation into the layout it was created with, not into the one Plotly now holds,
    // and the next relayout (e.g. after a resize) would bring the older camera back from that one.
    const scene = graphLayout[name];
    if (isPlainObject(scene)) scene.camera = clonePlain(value);
  }
}

/**
 * The camera a 3D scene shows now. A rotation goes on settling for a moment after the mouse is released,
 * when `plotly_relayout` reports it, so the scene itself is asked (null when it cannot say).
 */
function liveCamera(graph: HTMLElement | null, name: string): PlainObject | null {
  const scene = asObject(asObject((graph as { _fullLayout?: unknown } | null)?._fullLayout)[name])._scene as
    | { getCamera?: () => unknown }
    | undefined;
  try {
    const camera = scene?.getCamera?.();
    return isPlainObject(camera) ? camera : null;
  } catch {
    return null;
  }
}

/**
 * Puts the recorded views into a new formatted layout (a fresh copy, changed in place). A view is dropped
 * once the figure's `uirevision` changes or the chart changes its own setting for the same thing (e.g. a
 * new axis range, or a camera the chart flies to): the chart's new figure wins, as Plotly's uirevision does.
 */
function applyViews(
  memory: Map<string, ViewEntry>,
  layout: PlainObject,
  panelLayout: PlainObject,
  revision: unknown,
  graph: HTMLElement | null,
): void {
  for (const [name, entry] of Array.from(memory)) {
    if (!Object.is(entry.revision, revision) || entry.base !== viewBase(panelLayout, name)) {
      memory.delete(name);
      continue;
    }
    if (SCENE_NAME.test(name)) {
      const camera = clonePlain(liveCamera(graph, name) ?? entry.value);
      layout[name] = { ...asObject(layout[name]), camera };
      continue;
    }
    const { range, autorange } = entry.value as AxisView;
    const axis = { ...asObject(layout[name]) };
    if (autorange) {
      // Back on the automatic range: only an axis with a range of its own has to be told.
      const own = asObject(panelLayout[name]);
      if (!Array.isArray(own.range) || own.autorange) continue;
      axis.autorange = true;
      delete axis.range;
    } else if (range) {
      axis.range = [range[0], range[1]];
      axis.autorange = false;
    } else {
      continue;
    }
    layout[name] = axis;
  }
}

/* ------------------------------------------------------------------ */
/* Chart                                                               */
/* ------------------------------------------------------------------ */

/**
 * Responsive Plotly chart on the workspace theme. The container owns the size:
 * width follows the card, height is explicit, so axis bands are never clipped.
 *
 * With `format`, the chart format is applied on top of the theme, and an in-chart title (wrapped to the
 * chart's width) adds its own band to the height so the plot area keeps its size. The user's view (zoom,
 * pan, 3D rotation) is then kept across format changes and new figures for as long as the layout's
 * `uirevision` stays the same (default: one per `data` array, see revisionKey) and the chart does not change
 * the same setting itself.
 */
export function Chart({
  data,
  layout,
  height,
  width,
  config,
  onClick,
  onInitialized,
  className,
  format,
}: {
  data: unknown[];
  layout?: Record<string, unknown>;
  height: number;
  /** Fixed pixel width; omit to fill the container. */
  width?: number;
  /** Compared by content, so an inline object does not redraw the chart on every render. */
  config?: Record<string, unknown>;
  onClick?: (e: ChartEvent) => void;
  onInitialized?: (figure: unknown, gd: HTMLElement) => void;
  className?: string;
  /** Pass a memoized `value` (useChartFormat's `applied`); spec and value are compared by reference. */
  format?: ChartFormatProp;
}) {
  const fullLayout = useMemo(() => baseLayout(layout), [layout]);
  const formatSpec = format?.spec;
  const formatValue = format?.value;
  const defaultTitle = format?.defaultTitle ?? '';
  const titleKey = format?.titleKey;
  const reserveRight = format?.titleReserveRight ?? 0;

  // An in-chart title wraps to the chart's width.
  const boxRef = useRef<HTMLDivElement>(null);
  const showsTitle = Boolean(formatSpec && formatValue && formatSpec.title === 'optional' && formatValue.showTitle);
  const measuredWidth = useElementWidth(showsTitle ? boxRef : null);
  const chartWidth = measuredWidth > 0 ? measuredWidth : (width ?? 0);
  // Kept by content, so a width change that wraps the title the same way does not redraw the chart.
  const titleLines = useStableValue(
    useMemo(() => {
      if (!showsTitle || !formatValue) return undefined;
      const text = resolveTitle(formatValue, defaultTitle, titleKey);
      return wrapTitleLines(text, titleFont(formatValue), titleMaxWidth(chartWidth, reserveRight));
    }, [showsTitle, formatValue, defaultTitle, titleKey, chartWidth, reserveRight]),
  );
  const band = formatSpec && formatValue ? titleBandHeight(formatSpec, formatValue, titleLines?.length ?? 1) : 0;

  /** Views the user set (see recordView), and what the figure on screen was made from. */
  const views = useRef(new Map<string, ViewEntry>());
  const shown = useRef<{ layout: PlainObject; revision: unknown } | null>(null);
  const graph = useRef<HTMLElement | null>(null);

  const formatted = useMemo(() => {
    if (!formatSpec || !formatValue) return null;
    const figure = applyPlotlyFormat({
      data,
      layout: fullLayout,
      spec: formatSpec,
      format: formatValue,
      defaultTitle,
      titleKey,
      titleLines,
    });
    // Plotly writes the user's zoom and legend toggles into the layout and traces it is given; copies keep
    // those edits away from the panel's own (memoized) objects, which would otherwise carry them as new input.
    const nextLayout: PlainObject = clonePlain(figure.layout);
    // Plotly keeps its first measured height when re-rendered, so the height (with the title band) is explicit.
    nextLayout.height = height + band;
    const revision = figure.layout.uirevision ?? revisionKey(data);
    nextLayout.uirevision = revision;
    applyViews(views.current, nextLayout, fullLayout, revision, graph.current);
    return {
      data: figure.data.map((trace) => (isPlainObject(trace) ? { ...trace } : trace)),
      layout: nextLayout,
      source: fullLayout,
    };
  }, [data, fullLayout, formatSpec, formatValue, defaultTitle, titleKey, titleLines, height, band]);

  useIsomorphicLayoutEffect(() => {
    shown.current = formatted ? { layout: formatted.source, revision: formatted.layout.uirevision } : null;
  }, [formatted]);

  const latestOnInitialized = useRef(onInitialized);
  useIsomorphicLayoutEffect(() => {
    latestOnInitialized.current = onInitialized;
  });
  const onRelayout = useCallback((event: unknown) => {
    const current = shown.current;
    if (!current || !isPlainObject(event)) return;
    recordView(views.current, event, current, asObject((graph.current as { layout?: unknown } | null)?.layout));
  }, []);
  const onFigure = useCallback(
    (figure: unknown, gd: HTMLElement) => {
      graph.current = gd;
      // Listens to the user's view changes. Not as react-plotly's `onRelayout` prop: react-plotly attaches a
      // prop's handler once, and Plotly drops every listener when it draws a graph afresh (e.g. after React's
      // development-mode remount), so the listener is attached again (once) after every draw.
      const emitter = gd as HTMLElement & PlotlyEmitter;
      emitter.removeListener?.('plotly_relayout', onRelayout);
      emitter.on?.('plotly_relayout', onRelayout);
      latestOnInitialized.current?.(figure, gd);
    },
    [onRelayout],
  );

  const stableConfig = useStableValue(config);
  const fullConfig = useMemo(
    () => ({
      responsive: true,
      displaylogo: false,
      displayModeBar: 'hover',
      modeBarButtonsToRemove: ['lasso2d', 'select2d', 'autoScale2d', 'toggleSpikelines', 'toImage'],
      ...stableConfig,
    }),
    [stableConfig],
  );
  return (
    <div ref={boxRef} className={className} style={{ height: height + band, width: width ?? '100%', maxWidth: '100%' }}>
      <Plot
        data={formatted ? formatted.data : data}
        layout={formatted ? formatted.layout : fullLayout}
        config={fullConfig}
        useResizeHandler
        style={{ width: '100%', height: '100%' }}
        onClick={onClick}
        onInitialized={formatted ? onFigure : onInitialized}
        onUpdate={formatted ? onFigure : onInitialized}
      />
    </div>
  );
}

'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ChartExportFormat } from '@/lib/chart-style';
import { exportErrorReason } from './export';
import {
  chartFormatStorageKey,
  defaultChartFormat,
  sanitizeChartFormat,
  type ChartFormat,
  type ChartFormatSpec,
} from './format';

/** Delay before an edit reaches the chart. */
const APPLY_DELAY_MS = 150;
/** Delay before an edit is written to localStorage. */
const SAVE_DELAY_MS = 300;

/**
 * `settled` marks a format that came from the defaults, from storage or from Reset: it reaches the
 * chart at once. Edits (`settled: false`) reach it after APPLY_DELAY_MS.
 */
type Snapshot = { format: ChartFormat; settled: boolean };

type Store = {
  /** The spec in use; a copy with the same content does not replace it (see storeFor). */
  spec: ChartFormatSpec;
  /** `spec` as JSON, to tell a changed spec from a copy of the same one. */
  specJson: string;
  serverSnapshot: Snapshot;
  snapshot: Snapshot | null;
  lastSaved: ChartFormat | null;
  saveTimer: ReturnType<typeof setTimeout> | null;
  listeners: Set<() => void>;
  subscribe: (listener: () => void) => () => void;
  getSnapshot: () => Snapshot;
  getServerSnapshot: () => Snapshot;
  update: (next: ChartFormat | ((prev: ChartFormat) => ChartFormat)) => void;
  reset: () => void;
  flush: () => void;
};

function readStorage(key: string): unknown {
  try {
    const text = window.localStorage.getItem(key);
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined; // storage blocked or the saved value is not JSON
  }
}

function writeStorage(key: string, value: ChartFormat): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage blocked or full: the format simply is not remembered
  }
}

function removeStorage(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // storage blocked
  }
}

/** One store per chart id, shared by every chart that uses the same spec (their settings stay in step). */
const stores = new Map<string, Store>();
let flushOnHideRegistered = false;

function createStore(spec: ChartFormatSpec, specJson: string): Store {
  const key = chartFormatStorageKey(spec.id);
  const store: Store = {
    spec,
    specJson,
    serverSnapshot: { format: defaultChartFormat(spec), settled: true },
    snapshot: null,
    lastSaved: null,
    saveTimer: null,
    listeners: new Set(),
    subscribe(listener) {
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    // The server and the hydrating client render the defaults; the saved format is read on the client.
    getServerSnapshot: () => store.serverSnapshot,
    getSnapshot() {
      if (!store.snapshot) {
        const saved = typeof window === 'undefined' ? undefined : readStorage(key);
        store.snapshot =
          saved === undefined ? store.serverSnapshot : { format: sanitizeChartFormat(store.spec, saved), settled: true };
        store.lastSaved = store.snapshot.format;
      }
      return store.snapshot;
    },
    update(next) {
      const previous = store.getSnapshot().format;
      const format = typeof next === 'function' ? next(previous) : next;
      if (format === previous) return;
      store.snapshot = { format, settled: false };
      if (store.saveTimer !== null) clearTimeout(store.saveTimer);
      store.saveTimer = setTimeout(store.flush, SAVE_DELAY_MS);
      store.listeners.forEach((listener) => listener());
    },
    reset() {
      if (store.saveTimer !== null) clearTimeout(store.saveTimer);
      store.saveTimer = null;
      const format = defaultChartFormat(store.spec);
      store.snapshot = { format, settled: true };
      store.lastSaved = format;
      removeStorage(key);
      store.listeners.forEach((listener) => listener());
    },
    flush() {
      if (store.saveTimer === null) return;
      clearTimeout(store.saveTimer);
      store.saveTimer = null;
      // A colour still being typed keeps the last saved value.
      const clean = sanitizeChartFormat(store.spec, store.getSnapshot().format, store.lastSaved ?? undefined);
      store.lastSaved = clean;
      writeStorage(key, clean);
    },
  };
  return store;
}

/**
 * The store of a chart id. A spec object with new content under the same id (hot reload, or a chart that
 * switches between specs) replaces the store's spec: new defaults, the user's format is kept. A copy with
 * the same content (e.g. a spec built during render) keeps the current spec object, so everything derived
 * from it stays the same and the chart is not redrawn on every render.
 */
function storeFor(spec: ChartFormatSpec): Store {
  let store = stores.get(spec.id);
  if (!store) {
    store = createStore(spec, JSON.stringify(spec));
    stores.set(spec.id, store);
  } else if (store.spec !== spec) {
    const specJson = JSON.stringify(spec);
    if (specJson !== store.specJson) {
      store.spec = spec;
      store.specJson = specJson;
      store.serverSnapshot = { format: defaultChartFormat(spec), settled: true };
    }
  }
  return store;
}

/** An edit made just before the page closes is still saved. */
function flushOnPageHide(): void {
  if (flushOnHideRegistered) return;
  flushOnHideRegistered = true;
  window.addEventListener('pagehide', () => stores.forEach((store) => store.flush()));
}

/**
 * Format state of one chart. `spec` should be a module-level constant; a copy with the same content (e.g.
 * one built during render) is treated as the same spec, and a spec with new content applies at once.
 *
 * - `format`: what the controls show (as typed, e.g. a half-entered colour).
 * - `applied`: what the chart draws: sanitized, and edits arrive after 150 ms.
 * - `setFormat`: change the format (value or updater); it is saved to localStorage after 300 ms.
 * - `reset`: back to the defaults, and the saved format is deleted.
 *
 * Charts using the same spec share one format. The first (server / hydration) render uses the defaults.
 */
export function useChartFormat(spec: ChartFormatSpec): {
  format: ChartFormat;
  applied: ChartFormat;
  setFormat: (next: ChartFormat | ((prev: ChartFormat) => ChartFormat)) => void;
  reset: () => void;
} {
  const store = storeFor(spec);
  // The store's spec object changes only with the spec's content, so what is derived from it stays stable.
  const activeSpec = store.spec;
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const current = useMemo(() => sanitizeChartFormat(activeSpec, snapshot.format), [activeSpec, snapshot]);
  // The debounced format remembers its spec, so it is never used for another chart.
  const [debounced, setDebounced] = useState(() => ({ spec: activeSpec, value: current }));

  useEffect(flushOnPageHide, []);

  useEffect(() => {
    if (snapshot.settled) {
      setDebounced((previous) =>
        previous.spec === activeSpec && previous.value === current ? previous : { spec: activeSpec, value: current },
      );
      return undefined;
    }
    // While a value is invalid (a colour being typed), the chart keeps the last good one.
    const timer = setTimeout(
      () =>
        setDebounced((previous) => ({
          spec: activeSpec,
          value: sanitizeChartFormat(
            activeSpec,
            snapshot.format,
            previous.spec === activeSpec ? previous.value : undefined,
          ),
        })),
      APPLY_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [activeSpec, snapshot, current]);

  const applied = snapshot.settled || debounced.spec !== activeSpec ? current : debounced.value;

  const setFormat = useCallback(
    (next: ChartFormat | ((prev: ChartFormat) => ChartFormat)) => store.update(next),
    [store],
  );
  const reset = useCallback(() => store.reset(), [store]);

  return { format: snapshot.format, applied, setFormat, reset };
}

/** The notice an export reported (an ExportResult's `notice`), if any. */
function noticeOf(result: unknown): string | null {
  if (typeof result !== 'object' || result === null) return null;
  const notice = (result as { notice?: unknown }).notice;
  return typeof notice === 'string' && notice.trim() !== '' ? notice : null;
}

/**
 * Runs chart exports one at a time and keeps the state a panel or menu shows: which format is being
 * saved, the last error message, and the last notice (an export may resolve to `{ notice }`, e.g. a PDF
 * that holds an image of the chart). `run` never rejects.
 */
export function useExportAction(exporter: (format: ChartExportFormat) => unknown): {
  exporting: ChartExportFormat | null;
  error: string | null;
  notice: string | null;
  run: (format: ChartExportFormat) => Promise<void>;
  clearError: () => void;
  clearNotice: () => void;
} {
  const [exporting, setExporting] = useState<ChartExportFormat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const latest = useRef(exporter);
  const busy = useRef(false);

  useEffect(() => {
    latest.current = exporter;
  });

  const run = useCallback(async (format: ChartExportFormat) => {
    if (busy.current) return;
    busy.current = true;
    setExporting(format);
    setError(null);
    setNotice(null);
    try {
      setNotice(noticeOf(await latest.current(format)));
    } catch (err) {
      setError(`Could not save the ${format.toUpperCase()}: ${exportErrorReason(err)}`);
    } finally {
      busy.current = false;
      setExporting(null);
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);
  const clearNotice = useCallback(() => setNotice(null), []);

  return { exporting, error, notice, run, clearError, clearNotice };
}

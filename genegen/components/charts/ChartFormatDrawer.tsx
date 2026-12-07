'use client';

import { useCallback, useEffect, useId, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SlidersHorizontal, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Btn } from '@/components/ivcca/ui';

/** DOM id of the open format drawer (at most one is open), for the Format buttons' aria-controls. */
export const CHART_FORMAT_DRAWER_ID = 'chart-format-drawer';

/** From this width up (Tailwind's `xl`, 1280 px) the page makes room for the drawer instead of lying under it. */
const PUSH_PAGE_QUERY = '(min-width: 80rem)';
/** The drawer's width from `sm` up; the page's right padding while it is pushed. */
const DRAWER_WIDTH = '22rem';

/* At most one format drawer is open on the page. */
let openKey: string | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getOpenKey = () => openKey;
const getServerOpenKey = (): string | null => null;

/** The body's own inline padding-right while the page is pushed (null: not pushed). */
let pushedFrom: string | null = null;
let pushQuery: MediaQueryList | null = null;

/**
 * While a drawer is open on a wide screen, the page gets a right padding as wide as the drawer, so the drawer
 * covers nothing. After the page width changes, one window `resize` lets charts that follow the window
 * (Plotly, Cytoscape) measure themselves again.
 */
function syncPagePush(): void {
  if (typeof document === 'undefined') return;
  const push = openKey !== null && Boolean(pushQuery?.matches);
  if (push === (pushedFrom !== null)) return;
  const { style } = document.body;
  if (push) {
    pushedFrom = style.paddingRight;
    style.paddingRight = DRAWER_WIDTH;
  } else {
    style.paddingRight = pushedFrom ?? '';
    pushedFrom = null;
  }
  window.dispatchEvent(new Event('resize'));
}

function setOpenKey(next: string | null) {
  if (openKey === next) return;
  const opening = openKey === null;
  openKey = next;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    if (opening) {
      pushQuery ??= window.matchMedia(PUSH_PAGE_QUERY);
      pushQuery.addEventListener?.('change', syncPagePush);
    } else if (next === null) {
      pushQuery?.removeEventListener?.('change', syncPagePush);
    }
  }
  syncPagePush();
  listeners.forEach((listener) => listener());
}

/**
 * Open state of a chart's format drawer. Opening one drawer closes any other; a drawer that is open when
 * its component unmounts is closed. Each component instance has its own drawer, even with the same id.
 */
export function useChartFormatDrawer(id: string): {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
} {
  const instance = useId();
  const key = `${id}#${instance}`;
  const current = useSyncExternalStore(subscribe, getOpenKey, getServerOpenKey);

  const setOpen = useCallback(
    (next: boolean) => {
      if (next) setOpenKey(key);
      else if (openKey === key) setOpenKey(null);
    },
    [key],
  );
  const toggle = useCallback(() => setOpenKey(openKey === key ? null : key), [key]);

  useEffect(
    () => () => {
      if (openKey === key) setOpenKey(null);
    },
    [key],
  );

  return { open: current === key, setOpen, toggle };
}

/**
 * The "Format" button of a chart card (beside its Export menu). With `chartName` it is announced as
 * "Format <chartName>", so cards with two charts have buttons that can be told apart.
 */
export function ChartFormatButton({
  open,
  onClick,
  disabled,
  className,
  chartName,
}: {
  open: boolean;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  chartName?: string;
}) {
  return (
    <Btn
      size="sm"
      icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
      onClick={onClick}
      disabled={disabled}
      aria-label={chartName ? `Format ${chartName}` : undefined}
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-controls={open ? CHART_FORMAT_DRAWER_ID : undefined}
      className={cn(open && 'border-teal-300 bg-teal-50 text-teal-800 hover:border-teal-300 hover:bg-teal-50', className)}
    >
      Format
    </Btn>
  );
}

/** Open layers that close on Esc themselves (menus, pickers' option lists, other dialogs). */
const ESCAPE_LAYERS = '[role="menu"], [role="listbox"], [role="dialog"], [aria-modal="true"]';

/**
 * Right-hand side panel for a chart's format. No backdrop: the chart stays visible and usable while the
 * format changes. Esc or the close button closes it.
 *
 * It sits above the site navbar (z-50) but below the workspace's modal drawers (help, activity: z-[70]),
 * so a modal opened while it is open covers it, as a modal should. From 1280 px up it starts below the
 * navbar and the page moves aside for it (see syncPagePush); on smaller screens it lies over the page.
 */
export function ChartFormatDrawer({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLElement>(null);
  const headingId = useId();
  const closeRef = useRef(onClose);

  useEffect(() => {
    closeRef.current = onClose;
  });

  // Esc closes only the topmost layer: while a menu, an option list or another dialog is open (e.g. the
  // card's Export menu), that layer takes the Esc and the panel stays. The listener runs first (capture
  // phase on window), so it sees those layers before any of them closes.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      const panel = panelRef.current;
      if (Array.from(document.querySelectorAll(ESCAPE_LAYERS)).some((layer) => layer !== panel)) return;
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  // Focus moves into the panel when it opens. When it closes, focus goes back to where it was only if it
  // was lost with the panel and no other format drawer took over: after switching to another chart's
  // drawer, or after the user moved on to something else, it stays where it is.
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      const lost = !active || active === document.body;
      if (lost && openKey === null && previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <aside
      ref={panelRef}
      id={CHART_FORMAT_DRAWER_ID}
      role="dialog"
      aria-modal="false"
      aria-labelledby={headingId}
      tabIndex={-1}
      className="fixed right-0 top-0 z-[60] flex h-full w-full flex-col border-l border-slate-200 bg-white shadow-2xl outline-none sm:w-[22rem] xl:top-16 xl:h-[calc(100%-4rem)]"
    >
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <h2 id={headingId} className="min-w-0 truncate text-sm font-semibold text-slate-900">
          Format · {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close format panel"
          className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-5 w-5" />
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">{children}</div>
    </aside>,
    document.body,
  );
}

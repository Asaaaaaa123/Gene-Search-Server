'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Content-box width of an element (its box minus padding and borders), in CSS px. */
function contentWidth(el: Element): number {
  const box = el.getBoundingClientRect().width;
  const view = el.ownerDocument.defaultView;
  if (!view) return box;
  const style = view.getComputedStyle(el);
  const px = (value: string) => parseFloat(value) || 0;
  const inset =
    px(style.paddingLeft) + px(style.paddingRight) + px(style.borderLeftWidth) + px(style.borderRightWidth);
  return Math.max(0, box - inset);
}

/**
 * The content-box width (CSS px) of the element in `ref`, kept up to date while it resizes. It is 0 until the
 * element is measured, and while `ref` is null or holds no element (pass null to switch measuring off).
 * It is measured before the browser paints, so a layout that depends on it does not flash.
 */
export function useElementWidth(ref: RefObject<Element | null> | null | undefined): number {
  const [width, setWidth] = useState(0);
  const observed = useRef<{ el: Element | null; observer: ResizeObserver | null }>({ el: null, observer: null });

  // Runs after every render, so it also follows a ref that is pointed at another element.
  useIsomorphicLayoutEffect(() => {
    const el = ref?.current ?? null;
    if (observed.current.el === el) return;
    observed.current.observer?.disconnect();
    observed.current = { el, observer: null };
    if (!el) {
      setWidth(0);
      return;
    }
    const update = (next: number) => setWidth((prev) => (Math.abs(prev - next) >= 0.5 ? next : prev));
    update(contentWidth(el));
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(el);
    observed.current.observer = observer;
  });

  useEffect(
    () => () => {
      observed.current.observer?.disconnect();
      observed.current = { el: null, observer: null };
    },
    [],
  );

  return width;
}

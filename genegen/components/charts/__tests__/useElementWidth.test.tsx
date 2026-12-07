import { act, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { useElementWidth } from '../useElementWidth';

type Callback = (entries: Array<{ contentRect: { width: number } }>) => void;

/** ResizeObserver stand-in (jsdom has none): the test reports sizes itself. */
class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(readonly callback: Callback) {
    FakeResizeObserver.instances.push(this);
  }
  observe(el: Element) {
    this.observed.push(el);
  }
  disconnect() {
    this.disconnected = true;
  }
  report(width: number) {
    act(() => this.callback([{ contentRect: { width } }]));
  }
}

function Probe({ measure = true, padding = 0 }: { measure?: boolean; padding?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const width = useElementWidth(measure ? ref : null);
  return (
    <div ref={ref} style={{ paddingLeft: padding, paddingRight: padding }}>
      <span data-testid="width">{width}</span>
    </div>
  );
}

const shown = () => Number(screen.getByTestId('width').textContent);

describe('useElementWidth', () => {
  const scope = globalThis as { ResizeObserver?: unknown };
  const original = scope.ResizeObserver;

  beforeEach(() => {
    FakeResizeObserver.instances = [];
    scope.ResizeObserver = FakeResizeObserver;
    jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 640 } as DOMRect);
  });

  afterEach(() => {
    scope.ResizeObserver = original;
    jest.restoreAllMocks();
  });

  it('measures the element before paint and follows its resizes', () => {
    render(<Probe />);
    expect(shown()).toBe(640);
    const [observer] = FakeResizeObserver.instances;
    expect(observer.observed).toHaveLength(1);
    observer.report(480.25);
    expect(shown()).toBe(480.25);
    observer.report(480.5); // less than half a pixel: no new render
    expect(shown()).toBe(480.25);
  });

  it('measures the content box (without padding)', () => {
    render(<Probe padding={20} />);
    expect(shown()).toBe(600);
  });

  it('is 0 while switched off, and measures once switched on', () => {
    function Toggle() {
      const [on, setOn] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOn(true)}>
            on
          </button>
          <Probe measure={on} />
        </>
      );
    }
    render(<Toggle />);
    expect(shown()).toBe(0);
    expect(FakeResizeObserver.instances).toHaveLength(0);
    act(() => screen.getByRole('button').click());
    expect(shown()).toBe(640);
  });

  it('stops observing when unmounted', () => {
    const { unmount } = render(<Probe />);
    const [observer] = FakeResizeObserver.instances;
    unmount();
    expect(observer.disconnected).toBe(true);
  });

  it('still measures once where there is no ResizeObserver', () => {
    scope.ResizeObserver = undefined;
    render(<Probe />);
    expect(shown()).toBe(640);
  });
});

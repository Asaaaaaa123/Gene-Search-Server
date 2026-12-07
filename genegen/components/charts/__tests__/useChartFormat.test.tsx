import { act, renderHook } from '@testing-library/react';
import { chartFormatStorageKey, defaultChartFormat, type ChartFormatSpec } from '../format';
import { useChartFormat, useExportAction } from '../useChartFormat';

let nextId = 0;
/** Every test gets its own chart id: formats are shared per id for the whole page. */
function makeSpec(): ChartFormatSpec {
  nextId += 1;
  return {
    id: `test.hook.${nextId}`,
    name: 'Test chart',
    fonts: 'browser',
    targets: ['title', 'axis', 'ticks'],
    title: 'optional',
    colors: [{ key: 'bar', label: 'Bar colour', default: '#2a78d6' }],
  };
}

function saved(spec: ChartFormatSpec): unknown {
  const text = window.localStorage.getItem(chartFormatStorageKey(spec.id));
  return text === null ? null : JSON.parse(text);
}

beforeEach(() => {
  jest.useFakeTimers();
  window.localStorage.clear();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('useChartFormat', () => {
  it('starts with the defaults when nothing is saved', () => {
    const spec = makeSpec();
    const { result } = renderHook(() => useChartFormat(spec));
    expect(result.current.format).toEqual(defaultChartFormat(spec));
    expect(result.current.applied).toEqual(defaultChartFormat(spec));
  });

  it('reads the saved format and sanitizes it', () => {
    const spec = makeSpec();
    window.localStorage.setItem(
      chartFormatStorageKey(spec.id),
      JSON.stringify({ colors: { bar: '#ABC' }, text: { title: { fontSize: 99 } }, showTitle: true }),
    );
    const { result } = renderHook(() => useChartFormat(spec));
    expect(result.current.applied.colors.bar).toBe('#AABBCC');
    expect(result.current.applied.text.title.fontSize).toBe(24);
    expect(result.current.applied.showTitle).toBe(true);
  });

  it('ignores a saved value that is not JSON', () => {
    const spec = makeSpec();
    window.localStorage.setItem(chartFormatStorageKey(spec.id), '{not json');
    const { result } = renderHook(() => useChartFormat(spec));
    expect(result.current.applied).toEqual(defaultChartFormat(spec));
  });

  it('shows an edit in `format` at once, in `applied` after 150 ms and saves it after 300 ms', () => {
    const spec = makeSpec();
    const { result } = renderHook(() => useChartFormat(spec));
    act(() => result.current.setFormat((prev) => ({ ...prev, colors: { bar: '#123456' } })));
    expect(result.current.format.colors.bar).toBe('#123456');
    expect(result.current.applied.colors.bar).toBe('#2a78d6');

    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(result.current.applied.colors.bar).toBe('#123456');
    expect(saved(spec)).toBeNull();

    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(saved(spec)).toMatchObject({ v: 1, colors: { bar: '#123456' } });
  });

  it('keeps drawing the last good colour while a colour is being typed', () => {
    const spec = makeSpec();
    const { result } = renderHook(() => useChartFormat(spec));
    act(() => result.current.setFormat((prev) => ({ ...prev, colors: { bar: '#00ff00' } })));
    act(() => {
      jest.advanceTimersByTime(400);
    });
    act(() => result.current.setFormat((prev) => ({ ...prev, colors: { bar: '#12' } })));
    act(() => {
      jest.advanceTimersByTime(400);
    });
    expect(result.current.format.colors.bar).toBe('#12');
    expect(result.current.applied.colors.bar).toBe('#00ff00');
    expect(saved(spec)).toMatchObject({ colors: { bar: '#00ff00' } });
  });

  it('resets to the defaults and deletes the saved format', () => {
    const spec = makeSpec();
    const { result } = renderHook(() => useChartFormat(spec));
    act(() => result.current.setFormat((prev) => ({ ...prev, showTitle: true })));
    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(saved(spec)).toMatchObject({ showTitle: true });

    act(() => result.current.reset());
    expect(result.current.format).toEqual(defaultChartFormat(spec));
    expect(result.current.applied).toEqual(defaultChartFormat(spec)); // at once, no delay
    expect(saved(spec)).toBeNull();
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(saved(spec)).toBeNull();
  });

  it('cancels a pending save when reset', () => {
    const spec = makeSpec();
    const { result } = renderHook(() => useChartFormat(spec));
    act(() => result.current.setFormat((prev) => ({ ...prev, showTitle: true })));
    act(() => result.current.reset());
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(saved(spec)).toBeNull();
  });

  it('shares one format between charts with the same spec', () => {
    const spec = makeSpec();
    const first = renderHook(() => useChartFormat(spec));
    const second = renderHook(() => useChartFormat(spec));
    act(() => first.result.current.setFormat((prev) => ({ ...prev, showTitle: true })));
    expect(second.result.current.format.showTitle).toBe(true);
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(second.result.current.applied.showTitle).toBe(true);
  });

  it('never hands one chart’s format to another when the spec changes', () => {
    const first = makeSpec();
    const second = { ...makeSpec(), colors: [{ key: 'line', label: 'Line', default: '#eb6834' }] };
    const { result, rerender } = renderHook(({ spec }) => useChartFormat(spec), { initialProps: { spec: first } });
    act(() => result.current.setFormat((prev) => ({ ...prev, colors: { bar: '#123456' } })));
    rerender({ spec: second });
    expect(result.current.applied.colors).toEqual({ line: '#eb6834' });
    rerender({ spec: first });
    expect(result.current.applied.colors).toEqual({ bar: '#123456' });
  });

  it('treats a copy of the spec built during render as the same spec (no render loop)', () => {
    const spec = makeSpec();
    let renders = 0;
    const { result, rerender } = renderHook(() => {
      renders += 1;
      return useChartFormat({ ...spec, colors: spec.colors?.map((role) => ({ ...role })) }); // new every render
    });
    const applied = result.current.applied;
    const mounted = renders;
    rerender(); // e.g. some other state of the chart's component changed
    expect(renders - mounted).toBe(1);
    expect(result.current.applied).toBe(applied); // same object: the chart is not redrawn

    act(() => result.current.setFormat((prev) => ({ ...prev, showTitle: true })));
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(result.current.applied.showTitle).toBe(true);
    expect(renders - mounted).toBeLessThan(6);
  });

  it('applies a spec with new content under the same id at once', () => {
    const palette = (values: string[]) => ({
      label: 'Colour scale',
      options: values.map((value) => ({ value, label: value })),
      default: values[0],
    });
    const signed = { ...makeSpec(), palette: palette(['blue-red', 'purple-green']) };
    const absolute = { ...signed, palette: palette(['blues', 'reds']) }; // same id, other options
    const { result, rerender } = renderHook(({ spec }) => useChartFormat(spec), { initialProps: { spec: signed } });
    act(() => result.current.setFormat((prev) => ({ ...prev, palette: 'purple-green' })));
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(result.current.applied.palette).toBe('purple-green');

    rerender({ spec: absolute });
    expect(result.current.applied.palette).toBe('blues'); // not an option any more: the new default
    rerender({ spec: { ...absolute } }); // a copy changes nothing
    expect(result.current.applied.palette).toBe('blues');
    rerender({ spec: signed });
    expect(result.current.applied.palette).toBe('purple-green'); // the user's choice was kept
  });

  it('keeps working when storage is unavailable or full', () => {
    const spec = makeSpec();
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const { result } = renderHook(() => useChartFormat(spec));
    expect(result.current.applied).toEqual(defaultChartFormat(spec));
    act(() => result.current.setFormat((prev) => ({ ...prev, showTitle: true })));
    expect(() =>
      act(() => {
        jest.advanceTimersByTime(300);
      }),
    ).not.toThrow();
    expect(result.current.applied.showTitle).toBe(true);
  });
});

describe('useExportAction', () => {
  it('reports which format is being saved and the error of a failed export', async () => {
    let finish: (() => void) | undefined;
    const exporter = jest.fn(
      (format: string) =>
        new Promise<void>((resolve, reject) => {
          finish = format === 'pdf' ? () => reject(new Error('svg2pdf failed')) : resolve;
        }),
    );
    const { result } = renderHook(() => useExportAction(exporter));

    let running: Promise<void> | undefined;
    act(() => {
      running = result.current.run('pdf');
    });
    expect(result.current.exporting).toBe('pdf');
    // A second request while one runs is ignored.
    await act(async () => {
      await result.current.run('png');
    });
    expect(exporter).toHaveBeenCalledTimes(1);

    await act(async () => {
      finish?.();
      await running;
    });
    expect(result.current.exporting).toBeNull();
    expect(result.current.error).toBe('Could not save the PDF: svg2pdf failed');

    act(() => result.current.clearError());
    expect(result.current.error).toBeNull();
  });

  it('keeps the notice an export reports, until the next export', async () => {
    const exporter = jest
      .fn<Promise<unknown>, [string]>()
      .mockResolvedValueOnce({ notice: 'This PDF holds an image of the chart.' })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ notice: 'Again' });
    const { result } = renderHook(() => useExportAction(exporter));
    await act(async () => {
      await result.current.run('pdf');
    });
    expect(result.current.notice).toBe('This PDF holds an image of the chart.');
    expect(result.current.error).toBeNull();
    await act(async () => {
      await result.current.run('png');
    });
    expect(result.current.notice).toBeNull();
    await act(async () => {
      await result.current.run('pdf');
    });
    act(() => result.current.clearNotice());
    expect(result.current.notice).toBeNull();
  });

  it('explains a code chunk that could not be loaded (after a redeploy)', async () => {
    const error = new Error('Loading chunk 6210 failed.\n(error: https://example.org/_next/static/chunks/6210.js)');
    error.name = 'ChunkLoadError';
    const { result } = renderHook(() => useExportAction(() => Promise.reject(error)));
    await act(async () => {
      await result.current.run('svg');
    });
    expect(result.current.error).toBe(
      'Could not save the SVG: Part of the page could not be loaded; the site may have been updated. Reload the page and try again.',
    );
  });
});

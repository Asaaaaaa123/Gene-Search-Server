import { act, render } from '@testing-library/react';
import { Chart, revisionKey, type ChartFormatProp } from '@/components/ivcca/Chart';
import { defaultChartFormat, withTitleOverride, type ChartFormat, type ChartFormatSpec } from '../format';

type Listener = (data: unknown) => void;
type Figure = {
  data: Array<Record<string, any>>;
  layout: Record<string, any>;
  config: Record<string, unknown>;
  onInitialized?: (figure: unknown, gd: unknown) => void;
  onUpdate?: (figure: unknown, gd: unknown) => void;
};

/** A stand-in for Plotly's graph div: its layout, its event methods and (for 3D) the scene's camera. */
function makeGraph() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    layout: undefined as Record<string, any> | undefined,
    data: undefined as unknown[] | undefined,
    _fullLayout: {} as Record<string, any>,
    on(event: string, listener: Listener) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)?.add(listener);
    },
    removeListener(event: string, listener: Listener) {
      listeners.get(event)?.delete(listener);
    },
    /** What Plotly does when it draws a graph afresh. */
    removeAllListeners() {
      listeners.clear();
    },
    emit(event: string, data: unknown) {
      listeners.get(event)?.forEach((listener) => listener(data));
    },
    count: (event: string) => listeners.get(event)?.size ?? 0,
  };
}

let mockGraph = makeGraph();
const mockFigures: Figure[] = [];

// react-plotly as the Chart sees it: every figure it is given, then the draw callbacks with the graph div.
jest.mock('next/dynamic', () => () =>
  function MockPlot(props: Figure) {
    const { createElement, useEffect, useRef } = jest.requireActual<typeof import('react')>('react');
    const drawn = useRef(false);
    mockFigures.push(props);
    useEffect(() => {
      mockGraph.layout = props.layout;
      mockGraph.data = props.data;
      const callback = drawn.current ? props.onUpdate : props.onInitialized;
      drawn.current = true;
      callback?.({ data: props.data, layout: props.layout }, mockGraph);
    });
    return createElement('div', { 'data-testid': 'plot' });
  },
);

const last = () => mockFigures[mockFigures.length - 1];

const SPEC: ChartFormatSpec = {
  id: 'test.chart',
  name: 'Test chart',
  fonts: 'browser',
  targets: ['title', 'axis', 'ticks'],
  title: 'optional',
};

const format = (patch: Partial<ChartFormat> = {}): ChartFormat => ({ ...defaultChartFormat(SPEC), ...patch });
const withSize = (value: ChartFormat, size: number): ChartFormat => ({
  ...value,
  text: { ...value.text, ticks: { ...value.text.ticks, fontSize: size } },
});

beforeEach(() => {
  mockGraph = makeGraph();
  mockFigures.length = 0;
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('revisionKey', () => {
  it('is the same for one object and new for another', () => {
    const a = {};
    const b = {};
    expect(revisionKey(a)).toBe(revisionKey(a));
    expect(revisionKey(b)).not.toBe(revisionKey(a));
    expect(typeof revisionKey([])).toBe('number');
  });
});

describe('Chart without a format', () => {
  it('hands Plotly the themed layout, the data and the callbacks as before', () => {
    const data = [{ type: 'bar', x: [1], y: [2] }];
    const layout = { xaxis: { range: [-1, 1] } };
    const onInitialized = jest.fn();
    render(<Chart data={data} layout={layout} height={300} onInitialized={onInitialized} />);
    expect(last().data).toBe(data);
    expect(last().layout.xaxis.range).toBe(layout.xaxis.range); // not copied
    expect(last().layout.xaxis.gridcolor).toBeDefined(); // the theme
    expect(last().layout.uirevision).toBeUndefined();
    expect(last().onInitialized).toBe(onInitialized);
    expect(last().onUpdate).toBe(onInitialized);
    expect(mockGraph.count('plotly_relayout')).toBe(0);
    expect(onInitialized).toHaveBeenCalledWith(expect.anything(), mockGraph);
  });

  it('keeps an inline config object from redrawing the chart', () => {
    const data = [{ type: 'bar' }];
    const { rerender } = render(<Chart data={data} height={300} config={{ scrollZoom: false, doubleClick: 'reset' }} />);
    const first = last().config;
    expect(first).toMatchObject({ responsive: true, scrollZoom: false, doubleClick: 'reset' });
    rerender(<Chart data={data} height={300} config={{ scrollZoom: false, doubleClick: 'reset' }} />);
    expect(last().config).toBe(first);
    rerender(<Chart data={data} height={300} config={{ scrollZoom: true, doubleClick: 'reset' }} />);
    expect(last().config).not.toBe(first);
    expect(last().config.scrollZoom).toBe(true);
  });
});

describe('Chart with a format', () => {
  const draw = (props: { data: unknown[]; layout?: Record<string, unknown>; value: ChartFormat } & Partial<ChartFormatProp>) => {
    const { data, layout, value, ...rest } = props;
    return <Chart data={data} layout={layout} height={300} format={{ spec: SPEC, value, ...rest }} />;
  };

  it('gives Plotly its own copies of the layout and the traces', () => {
    const data = [{ type: 'bar', x: [1], y: [2] }];
    const layout = { xaxis: { range: [-1, 1] }, annotations: [{ text: 'Mean', x: 0 }] };
    render(draw({ data, layout, value: format() }));
    const shown = last();
    expect(shown.layout.xaxis.range).toEqual([-1, 1]);
    expect(shown.layout.xaxis.range).not.toBe(layout.xaxis.range);
    expect(shown.data[0]).not.toBe(data[0]);
    expect(shown.data[0].x).toBe(data[0].x); // the arrays are shared, not copied
    // Plotly writes the user's zoom and legend toggles into what it was given: the panel's objects stay as they were.
    shown.layout.xaxis.range[0] = 0.25;
    shown.layout.annotations[0].x = 5;
    shown.data[0].visible = 'legendonly';
    expect(layout.xaxis.range).toEqual([-1, 1]);
    expect(layout.annotations[0].x).toBe(0);
    expect('visible' in data[0]).toBe(false);
  });

  it('keeps the user’s zoom across format changes and new data while the uirevision stays', () => {
    const layout = { xaxis: { range: [-1, 1] }, uirevision: 'u1' };
    const { rerender } = render(draw({ data: [{ type: 'bar' }], layout, value: format() }));
    expect(last().layout.uirevision).toBe('u1');
    // A drag-zoom: Plotly updates its layout, then reports the change.
    act(() => {
      Object.assign(mockGraph.layout!.xaxis, { range: [0.2, 0.4], autorange: false });
      mockGraph.emit('plotly_relayout', { 'xaxis.range[0]': 0.2, 'xaxis.range[1]': 0.4 });
    });
    rerender(draw({ data: [{ type: 'bar' }], layout: { ...layout }, value: withSize(format(), 15) }));
    expect(last().layout.xaxis).toMatchObject({ range: [0.2, 0.4], autorange: false });
    expect(last().layout.xaxis.tickfont.size).toBe(15);
    // A chart that rebuilds its layout with the same range keeps the zoom too.
    rerender(draw({ data: [{ type: 'bar' }], layout: { xaxis: { range: [-1, 1] }, uirevision: 'u1' }, value: format() }));
    expect(last().layout.xaxis.range).toEqual([0.2, 0.4]);
    // A new uirevision: the chart's own view again.
    rerender(draw({ data: [{ type: 'bar' }], layout: { xaxis: { range: [-1, 1] }, uirevision: 'u2' }, value: format() }));
    expect(last().layout.xaxis.range).toEqual([-1, 1]);
    rerender(draw({ data: [{ type: 'bar' }], layout: { xaxis: { range: [-1, 1] }, uirevision: 'u1' }, value: withSize(format(), 9) }));
    expect(last().layout.xaxis.range).toEqual([-1, 1]); // the old zoom does not come back
  });

  it('keeps the zoom by data array when the layout sets no uirevision', () => {
    const data = [{ type: 'heatmap' }];
    const { rerender } = render(draw({ data, layout: {}, value: format() }));
    expect(last().layout.uirevision).toBe(revisionKey(data));
    act(() => {
      mockGraph.layout!.xaxis = { range: [3, 9], autorange: false };
      mockGraph.layout!.yaxis = { range: [9, 3], autorange: false }; // a reversed axis
      mockGraph.emit('plotly_relayout', { 'xaxis.range[0]': 3, 'xaxis.range[1]': 9, 'yaxis.range[0]': 9, 'yaxis.range[1]': 3 });
    });
    rerender(draw({ data, layout: {}, value: withSize(format(), 13) }));
    expect(last().layout.xaxis).toMatchObject({ range: [3, 9], autorange: false });
    expect(last().layout.yaxis).toMatchObject({ range: [9, 3], autorange: false });
    rerender(draw({ data: [{ type: 'heatmap' }], layout: {}, value: withSize(format(), 13) }));
    expect(last().layout.xaxis.range).toBeUndefined(); // new data
  });

  it('drops a zoom when the chart sets that axis itself', () => {
    const { rerender } = render(draw({ data: [], layout: { xaxis: { range: [-1, 1] }, yaxis: {}, uirevision: 1 }, value: format() }));
    act(() => {
      Object.assign(mockGraph.layout!.xaxis, { range: [0, 0.5], autorange: false });
      Object.assign(mockGraph.layout!.yaxis, { range: [10, 20], autorange: false });
      mockGraph.emit('plotly_relayout', { 'xaxis.range[0]': 0, 'xaxis.range[1]': 0.5, 'yaxis.range[0]': 10, 'yaxis.range[1]': 20 });
    });
    // |r| instead of r: a new x range of the chart's own, and a log y axis.
    rerender(draw({ data: [], layout: { xaxis: { range: [0, 1] }, yaxis: { type: 'log' }, uirevision: 1 }, value: format() }));
    expect(last().layout.xaxis.range).toEqual([0, 1]);
    expect(last().layout.yaxis.range).toBeUndefined();
  });

  it('keeps a return to the automatic range on an axis that has a range of its own', () => {
    const layout = { xaxis: { range: [-1, 1] }, yaxis: { autorange: 'reversed' }, uirevision: 1 };
    const { rerender } = render(draw({ data: [], layout, value: format() }));
    act(() => {
      Object.assign(mockGraph.layout!.xaxis, { range: [-0.4, 0.9], autorange: true });
      Object.assign(mockGraph.layout!.yaxis, { range: [5, 0], autorange: true });
      mockGraph.emit('plotly_relayout', { 'xaxis.autorange': true, 'yaxis.autorange': true });
    });
    rerender(draw({ data: [], layout: { ...layout }, value: withSize(format(), 15) }));
    expect(last().layout.xaxis.autorange).toBe(true);
    expect('range' in last().layout.xaxis).toBe(false);
    expect(last().layout.yaxis.autorange).toBe('reversed'); // the chart's own automatic range stays
  });

  it('keeps a 3D rotation, and lets the chart move the camera itself', () => {
    const camera = { eye: { x: 1.25, y: 1.25, z: 1.25 } };
    const layout = { scene: { camera }, uirevision: 'network-3d' };
    const { rerender } = render(draw({ data: [], layout, value: format() }));
    const rotated = { eye: { x: 0.1, y: -0.4, z: 0.2 }, center: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 } };
    act(() => mockGraph.emit('plotly_relayout', { 'scene.camera': rotated, 'scene.aspectmode': 'manual' }));
    // The layout Plotly holds gets the camera too (the scene saves it into the layout it started with).
    expect(mockGraph.layout!.scene.camera).toEqual(rotated);
    rerender(draw({ data: [], layout: { ...layout }, value: withSize(format(), 14) }));
    expect(last().layout.scene.camera).toEqual(rotated);
    expect(last().layout.scene.camera).not.toBe(rotated);
    // The scene's own, settled camera wins over the one reported at mouse-up.
    const settled = { ...rotated, eye: { x: 0.12, y: -0.42, z: 0.21 } };
    mockGraph._fullLayout = { scene: { _scene: { getCamera: () => settled } } };
    rerender(draw({ data: [], layout: { ...layout }, value: withSize(format(), 15) }));
    expect(last().layout.scene.camera).toEqual(settled);
    // The chart flies to a new camera: its camera wins, and the rotation is not brought back.
    mockGraph._fullLayout = {};
    const focus = { eye: { x: 0.5, y: 0.5, z: 0.5 } };
    rerender(draw({ data: [], layout: { scene: { camera: focus }, uirevision: 'network-3d' }, value: withSize(format(), 16) }));
    expect(last().layout.scene.camera).toEqual(focus);
    rerender(draw({ data: [], layout: { scene: { camera }, uirevision: 'network-3d' }, value: withSize(format(), 17) }));
    expect(last().layout.scene.camera).toEqual(camera);
  });

  it('merges a camera part into the camera it changes', () => {
    const layout = { scene: { camera: { eye: { x: 1, y: 1, z: 1 }, up: { x: 0, y: 0, z: 1 } } }, uirevision: 'r' };
    const { rerender } = render(draw({ data: [], layout, value: format() }));
    act(() => mockGraph.emit('plotly_relayout', { 'scene.camera.eye': { x: 2, y: 0, z: 0 } }));
    rerender(draw({ data: [], layout: { ...layout }, value: withSize(format(), 14) }));
    expect(last().layout.scene.camera).toEqual({ eye: { x: 2, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 } });
  });

  it('listens to view changes once, and again after Plotly drops its listeners', () => {
    const { rerender } = render(draw({ data: [], layout: {}, value: format() }));
    rerender(draw({ data: [], layout: {}, value: withSize(format(), 12) }));
    rerender(draw({ data: [], layout: {}, value: withSize(format(), 13) }));
    expect(mockGraph.count('plotly_relayout')).toBe(1);
    mockGraph.removeAllListeners(); // e.g. React's development-mode remount: Plotly draws the graph afresh
    rerender(draw({ data: [], layout: {}, value: withSize(format(), 14) }));
    expect(mockGraph.count('plotly_relayout')).toBe(1);
    // Other events and odd payloads are ignored.
    act(() => mockGraph.emit('plotly_relayout', { autosize: true }));
    act(() => mockGraph.emit('plotly_relayout', null));
    rerender(draw({ data: [], layout: {}, value: withSize(format(), 15) }));
    expect(last().layout.xaxis.range).toBeUndefined();
  });

  it('still calls the chart’s own onInitialized with the graph', () => {
    const onInitialized = jest.fn();
    render(<Chart data={[]} height={200} onInitialized={onInitialized} format={{ spec: SPEC, value: format() }} />);
    expect(onInitialized).toHaveBeenCalledWith(expect.anything(), mockGraph);
  });
});

describe('Chart in-chart title', () => {
  const LONG = 'Cross-correlation of HALLMARK_EPITHELIAL_MESENCHYMAL_TRANSITION with HALLMARK_INFLAMMATORY_RESPONSE';
  const shown = format({ showTitle: true });

  function measureBoxes(width: number) {
    jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, top: 0, left: 0, right: width, bottom: 300, width, height: 300, toJSON: () => ({}),
    } as DOMRect);
  }

  it('wraps a long title to the chart’s width and grows the band with it', () => {
    measureBoxes(300); // jsdom has no canvas: about 0.6 em per character, so 14 px bold ≈ 8.4 px each
    render(<Chart data={[]} height={300} format={{ spec: SPEC, value: shown, defaultTitle: LONG }} />);
    const title = last().layout.title;
    const lines = title.text.split('<br>');
    expect(lines.length).toBe(3);
    lines.forEach((line: string) => expect(line).toMatch(/^<b>.*<\/b>$/));
    expect(lines[2]).toMatch(/…<\/b>$/);
    expect(title).toMatchObject({ xref: 'container', x: 0, xanchor: 'left', pad: { l: 12, r: 12, t: 8 + 9.8 } });
    expect(last().layout.height).toBe(300 + 71); // round(14 × 1.3 × 3) + 16
    expect(last().layout.margin.t).toBe(16 + 71);
  });

  it('keeps room free at the right for buttons drawn over the chart', () => {
    measureBoxes(900);
    const { rerender } = render(<Chart data={[]} height={300} format={{ spec: SPEC, value: shown, defaultTitle: LONG }} />);
    expect(last().layout.title.text.split('<br>')).toHaveLength(1);
    rerender(<Chart data={[]} height={300} format={{ spec: SPEC, value: shown, defaultTitle: LONG, titleReserveRight: 300 }} />);
    expect(last().layout.title.text.split('<br>')).toHaveLength(2);
    expect(last().layout.height).toBe(300 + 52);
  });

  it('keeps one line while the chart has no width yet', () => {
    render(<Chart data={[]} height={300} format={{ spec: SPEC, value: shown, defaultTitle: LONG }} />);
    expect(last().layout.title.text).toBe(`<b>${LONG}</b>`);
    expect(last().layout.height).toBe(334);
  });

  it('draws the custom title stored under the chart’s title key', () => {
    const custom = withTitleOverride(shown, 'Left heatmap', 'Original order · r', 'dataset A|Original order · r');
    const { rerender } = render(
      <Chart data={[]} height={300} format={{ spec: SPEC, value: custom, defaultTitle: 'Original order · r', titleKey: 'dataset A|Original order · r' }} />,
    );
    expect(last().layout.title.text).toBe('<b>Left heatmap</b>');
    rerender(<Chart data={[]} height={300} format={{ spec: SPEC, value: custom, defaultTitle: 'Original order · r', titleKey: 'dataset B|Original order · r' }} />);
    expect(last().layout.title.text).toBe('<b>Original order · r</b>');
  });
});

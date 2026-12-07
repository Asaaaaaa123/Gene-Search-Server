import '@testing-library/jest-dom'; // matcher types (jest.setup.js loads the matchers)
import { useEffect, type ComponentProps } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import cytoscape from 'cytoscape';
import { withTitleOverride, type ChartFormat, type ChartFormatSpec } from '@/components/charts/format';
import { useChartFormat } from '@/components/charts/useChartFormat';
import { buildGraph, labelSizeStep, networkEncoding, networkStylesheet } from '../network';
import { NETWORK_2D_SPEC, NETWORK_3D_SPEC, Network2D, Network3D } from '../panels/NetworkPanel';
import type { MatrixData } from '../types';

type Figure = { data: Array<Record<string, any>>; layout: Record<string, any> };

/** Every figure Chart hands to Plotly (react-plotly is replaced by a recorder). */
const mockFigures: Figure[] = [];
jest.mock('next/dynamic', () => () =>
  function MockPlot(props: Figure) {
    mockFigures.push(props);
    return null;
  },
);
// the 3D camera flight loads Plotly itself
jest.mock('plotly.js/dist/plotly', () => ({ relayout: jest.fn(), update: jest.fn() }));

/** A stand-in Cytoscape instance that records what the 2D view asks of it. */
function mockCore() {
  const update = jest.fn();
  const fromJson = jest.fn(() => ({ update }));
  return {
    update,
    fromJson,
    destroy: jest.fn(),
    png: jest.fn(),
    fit: jest.fn(),
    resize: jest.fn(),
    style: jest.fn(() => ({ fromJson })),
    $id: jest.fn(() => ({ length: 0 })),
    elements: jest.fn(() => ({ removeClass: jest.fn(), addClass: jest.fn() })),
    on: jest.fn(),
    animate: jest.fn(),
  };
}
let mockCy = mockCore();
jest.mock('cytoscape', () => ({ __esModule: true, default: jest.fn(() => mockCy) }));
const cytoscapeMock = cytoscape as unknown as jest.Mock;

const ARIAL = 'Arial, Helvetica, sans-serif';

/** Five genes: Ptgs2 is correlated with all others (two of them negatively), Il6 also with Tnf. */
const GENES = ['Ptgs2', 'Il6', 'Tnf', 'Cxcl1', 'Ccl2'];
const MATRIX = (() => {
  const n = GENES.length;
  const values = new Float32Array(n * n);
  const set = (a: number, b: number, r: number) => {
    values[a * n + b] = r;
    values[b * n + a] = r;
  };
  for (let i = 0; i < n; i += 1) values[i * n + i] = 1;
  set(0, 1, 0.9);
  set(0, 2, 0.8);
  set(0, 3, -0.85);
  set(0, 4, -0.7);
  set(1, 2, 0.75);
  return { genes: GENES, n, values } as unknown as MatrixData;
})();
const GRAPH = buildGraph(MATRIX, [0, 1, 2, 3, 4], 0.6, 'both', false, 100);

type Props2D = ComponentProps<typeof Network2D>;
const STATE: Props2D['state'] = {
  scope: 'all',
  setIds: [],
  threshold: 0.6,
  sign: 'both',
  view: '2d',
  colorBy: 'component',
  keepIsolates: false,
  selected: null,
};

/** Changes a chart's format the way the drawer does (formats are shared per chart id). */
const handles: Record<string, (next: (prev: ChartFormat) => ChartFormat) => void> = {};
function FormatHandle({ spec }: { spec: ChartFormatSpec }) {
  const { setFormat, reset } = useChartFormat(spec);
  handles[spec.id] = setFormat;
  useEffect(() => reset(), [reset]); // every test starts from the defaults
  return null;
}

function edit(spec: ChartFormatSpec, next: (prev: ChartFormat) => ChartFormat) {
  act(() => handles[spec.id](next));
  act(() => {
    jest.advanceTimersByTime(200); // edits reach the chart after 150 ms
  });
}

const withLabels = (size: number) => (f: ChartFormat) => ({
  ...f,
  text: { ...f.text, labels: { ...f.text.labels, fontSize: size } },
});

beforeEach(() => {
  jest.useFakeTimers();
  window.localStorage.clear();
  mockFigures.length = 0;
  mockCy = mockCore();
  cytoscapeMock.mockClear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('2D network format (#13, Cytoscape)', () => {
  async function render2D(title = 'Force-directed layout · |r| ≥ 0.60') {
    const cyRef: Props2D['cyRef'] = { current: null };
    const titleRef: Props2D['titleRef'] = { current: null };
    const view = (t: string) => (
      <>
        <FormatHandle spec={NETWORK_2D_SPEC} />
        <Network2D
          matrix={MATRIX}
          graph={GRAPH}
          state={STATE}
          height={480}
          onSelect={jest.fn()}
          cyRef={cyRef}
          title={t}
          titleRef={titleRef}
        />
      </>
    );
    const utils = render(view(title));
    await act(async () => {}); // Cytoscape is imported on demand
    return { ...utils, cyRef, titleRef, rerenderTitle: (t: string) => utils.rerender(view(t)) };
  }

  it('builds the network with today’s look: 9–14 px near-black labels in Arial, red / blue edges', async () => {
    await render2D();
    expect(cytoscapeMock).toHaveBeenCalledTimes(1);
    const options = cytoscapeMock.mock.calls[0][0];
    expect(options.style).toEqual(
      networkStylesheet({ labelFont: ARIAL, labelSize: 9, labelColor: '#0b0b0b', positiveEdge: '#e34948', negativeEdge: '#2a78d6' }),
    );
    const enc = networkEncoding(GRAPH);
    const nodes = options.elements.filter((el: { data: { source?: string } }) => !el.data.source);
    for (const node of nodes) {
      expect(node.data.labelStep).toBe(labelSizeStep(enc.sizeT(GRAPH.degree.get(node.data.gene) ?? 0)));
    }
    expect(screen.queryByText('Force-directed layout · |r| ≥ 0.60')).toBeNull(); // no in-chart title by default
  });

  it('restyles the network in place when the format changes, never building it again', async () => {
    await render2D();
    edit(NETWORK_2D_SPEC, (f) => ({ ...withLabels(12)(f), colors: { positive: '#00aa00', negative: '#aa00aa' } }));
    expect(mockCy.fromJson).toHaveBeenLastCalledWith(
      networkStylesheet({ labelFont: ARIAL, labelSize: 12, labelColor: '#0b0b0b', positiveEdge: '#00aa00', negativeEdge: '#aa00aa' }),
    );
    expect(mockCy.update).toHaveBeenCalled();
    expect(cytoscapeMock).toHaveBeenCalledTimes(1); // a new instance would run the random layout again
    expect(mockCy.destroy).not.toHaveBeenCalled();
  });

  it('shows the title above the canvas, hands it to exports and re-measures the canvas', async () => {
    const { titleRef, rerenderTitle } = await render2D();
    mockCy.resize.mockClear();
    edit(NETWORK_2D_SPEC, (f) => ({ ...f, showTitle: true }));

    const heading = screen.getByText('Force-directed layout · |r| ≥ 0.60');
    expect(heading).toHaveClass('font-bold', 'truncate');
    expect(heading).toHaveStyle({ fontFamily: ARIAL, fontSize: '14px', height: '34px', color: '#0b0b0b' });
    expect(mockCy.resize).toHaveBeenCalled(); // the canvas moved down by the title band
    expect(titleRef.current).toEqual({ text: 'Force-directed layout · |r| ≥ 0.60', font: ARIAL, size: 14, color: '#0b0b0b', band: 34 });

    // a custom title belongs to the title it replaced: a new threshold brings the default back
    edit(NETWORK_2D_SPEC, (f) => withTitleOverride(f, 'Inflammation network', 'Force-directed layout · |r| ≥ 0.60'));
    expect(screen.getByText('Inflammation network')).toBeInTheDocument();
    expect(titleRef.current?.text).toBe('Inflammation network');
    rerenderTitle('Force-directed layout · |r| ≥ 0.70');
    expect(screen.getByText('Force-directed layout · |r| ≥ 0.70')).toBeInTheDocument();
    expect(titleRef.current?.text).toBe('Force-directed layout · |r| ≥ 0.70');

    edit(NETWORK_2D_SPEC, (f) => ({ ...f, showTitle: false }));
    expect(screen.queryByText('Force-directed layout · |r| ≥ 0.70')).toBeNull();
    expect(titleRef.current).toBeNull();
    expect(cytoscapeMock).toHaveBeenCalledTimes(1);
  });
});

describe('3D network format (#14, Plotly)', () => {
  type Props3D = ComponentProps<typeof Network3D>;
  const view = (selected: number | null, title = '3D force layout · |r| ≥ 0.60') => (
    <>
      <FormatHandle spec={NETWORK_3D_SPEC} />
      <Network3D
        matrix={MATRIX}
        graph={GRAPH}
        state={{ ...STATE, view: '3d', selected } as Props3D['state']}
        height={480}
        onSelect={jest.fn()}
        title={title}
      />
    </>
  );
  const summary = (figure: Figure) => figure.data.map((trace) => `${trace.name}|${trace.mode}|${trace.legendgroup ?? ''}`);
  const edgeColors = (figure: Figure, name: string) =>
    figure.data.filter((trace) => trace.name === name).map((trace) => trace.line.color);

  it('recolours edges without adding, removing or reordering traces, and keeps its camera revision', () => {
    render(view(null));
    const first = mockFigures[mockFigures.length - 1];
    expect(first.layout.uirevision).toBe('network-3d');
    expect(new Set(edgeColors(first, 'Positive r'))).toEqual(new Set(['#e34948']));
    expect(new Set(edgeColors(first, 'Negative r'))).toEqual(new Set(['#2a78d6']));
    expect(first.layout.legend.font).toEqual({ family: ARIAL, size: 12, color: '#52514e' });

    edit(NETWORK_3D_SPEC, (f) => ({ ...f, colors: { positive: '#00aa00', negative: '#aa00aa' } }));
    const second = mockFigures[mockFigures.length - 1];
    expect(summary(second)).toEqual(summary(first));
    expect(new Set(edgeColors(second, 'Positive r'))).toEqual(new Set(['#00aa00']));
    expect(new Set(edgeColors(second, 'Negative r'))).toEqual(new Set(['#aa00aa']));
    expect(second.layout.uirevision).toBe('network-3d');
    expect(second.layout.scene.camera).toEqual(first.layout.scene.camera);
  });

  it('labels partners at 11 px and the focused gene 3 px larger and bold', () => {
    render(view(0)); // Ptgs2 is the focus
    const first = mockFigures[mockFigures.length - 1];
    const partners = first.data.find((trace) => trace.name === 'Correlated genes')!;
    const focus = first.data[first.data.length - 1];
    expect(partners.textfont).toEqual({ family: ARIAL, size: 11, color: '#0b0b0b' });
    expect(focus.text).toEqual(['<b>Ptgs2</b>']);
    expect(focus.textfont).toEqual({ family: ARIAL, size: [14], color: '#0b0b0b' });

    edit(NETWORK_3D_SPEC, (f) => ({ ...f, text: { ...f.text, labels: { fontFamily: 'Georgia', fontSize: 15, fontColor: '#333333' } } }));
    const second = mockFigures[mockFigures.length - 1];
    expect(summary(second)).toEqual(summary(first)); // the flight fades traces by index
    const georgia = 'Georgia, "Times New Roman", serif';
    expect(second.data.find((trace) => trace.name === 'Correlated genes')!.textfont).toEqual({ family: georgia, size: 15, color: '#333333' });
    expect(second.data[second.data.length - 1].textfont).toEqual({ family: georgia, size: [18], color: '#333333' });
  });

  it('draws an in-chart title above the scene, starting where the card title does', () => {
    render(view(null));
    edit(NETWORK_3D_SPEC, (f) => ({ ...f, showTitle: true }));
    const { layout } = mockFigures[mockFigures.length - 1];
    expect(layout.title).toMatchObject({ text: '<b>3D force layout · |r| ≥ 0.60</b>', x: 0, xanchor: 'left' });
    expect(layout.margin).toEqual({ l: 16, r: 0, t: 34, b: 0 });
    expect(layout.height).toBe(480 + 34);
    expect(layout.legend).toMatchObject({ x: 0, y: 1 }); // inside the scene area, below the title band
    expect(layout.uirevision).toBe('network-3d');
  });

  it('puts its Format button beside its Export menu and saves through the same export', async () => {
    render(view(null));
    fireEvent.click(screen.getByRole('button', { name: 'Format' }));
    const drawer = screen.getByRole('dialog', { name: 'Format · Network (3D)' });
    expect(within(drawer).getAllByRole('button', { name: /^Save as/ }).map((b) => b.textContent)).toEqual([
      'PNG',
      'PDF',
      'SVG',
    ]);
    await act(async () => {
      fireEvent.click(within(drawer).getByRole('button', { name: 'Save as PNG' }));
    });
    expect(within(drawer).getByRole('alert')).toHaveTextContent('Could not save the PNG: The chart has not finished drawing yet.');
    expect(screen.getByRole('button', { name: /Export/ })).toBeInTheDocument();
  });
});

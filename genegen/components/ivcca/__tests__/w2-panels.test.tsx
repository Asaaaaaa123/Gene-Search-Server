/**
 * The heatmap, distribution, optimal-k and dendrogram tools with their Format buttons and drawers, rendered
 * on a mocked workspace store. Plotly is replaced by a stub that records the figure each chart is given.
 */
import '@testing-library/jest-dom'; // matcher types (jest.setup.js loads the matchers)
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { exportPlotlyFigure, exportSvgElement } from '@/components/charts/export';
import { useChartFormat } from '@/components/charts/useChartFormat';
import { DENDROGRAM_SPEC, DendrogramPanel } from '../panels/DendrogramPanel';
import { DISTRIBUTION_SPEC, DistributionPanel } from '../panels/DistributionPanel';
import { HEATMAP_SPEC, HeatmapPanel } from '../panels/HeatmapPanel';
import { ELBOW_SPEC, OptimalKPanel, SILHOUETTE_SPEC } from '../panels/OptimalKPanel';
import { PALETTES } from '../theme';
import type { MatrixData } from '../types';

type Figure = {
  data: Array<Record<string, any>>;
  layout: Record<string, any>;
  onInitialized?: (figure: unknown, gd: HTMLElement) => void;
};

/** Every render of a Plotly chart, in order. Each chart's element carries the index of its latest one. */
const mockFigures: Figure[] = [];

jest.mock('next/dynamic', () => () =>
  function MockPlot(props: Figure) {
    const { createElement } = jest.requireActual<typeof import('react')>('react');
    mockFigures.push(props);
    return createElement('div', {
      'data-testid': 'plot',
      'data-render': mockFigures.length - 1,
      ref: (el: HTMLElement | null) => {
        if (el) props.onInitialized?.({}, el);
      },
    });
  },
);

jest.mock('@/components/charts/export', () => ({
  ...jest.requireActual('@/components/charts/export'),
  exportPlotlyFigure: jest.fn(() => Promise.resolve()),
  exportSvgElement: jest.fn(() => Promise.resolve()),
}));

/** Tool states the next render starts from (by tool key). */
const mockToolStates: Record<string, Record<string, unknown>> = {};
const mockIvcca: Record<string, unknown> = {};

jest.mock('@/components/ivcca/store', () => {
  const { useCallback, useState } = jest.requireActual<typeof import('react')>('react');
  return {
    ROOT_SCOPE: 'root',
    useIvcca: () => mockIvcca,
    useToolState: <T extends object>(key: string, initial: T) => {
      const [state, setState] = useState<T>(() => ({ ...initial, ...mockToolStates[key] }));
      const update = useCallback(
        (patch: Partial<T> | ((prev: T) => Partial<T>)) =>
          setState((prev) => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) })),
        [],
      );
      return [state, update] as const;
    },
  };
});

const ARIAL = 'Arial, Helvetica, sans-serif';
const font = (size: number, color: string) => ({ family: ARIAL, size, color });

/** A symmetric n × n correlation matrix of genes G1 … Gn. */
function makeMatrix(n: number): MatrixData {
  const genes = Array.from({ length: n }, (_, i) => `G${i + 1}`);
  const values = new Float32Array(n * n);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) values[i * n + j] = i === j ? 1 : Math.round(Math.cos((i + 1) * (j + 1)) * 900) / 1000;
  }
  const sortedOrder = genes.map((_, i) => i);
  const sortedScores = sortedOrder.map((i) => 1 - i / (2 * n));
  return {
    genes,
    n,
    values,
    sortedOrder,
    sortedScores,
    clusterOrder: null,
    rankOf: Int32Array.from(sortedOrder),
    scoreOf: Float32Array.from(sortedScores),
    lookup: new Map(genes.map((g, i) => [g.toLowerCase(), i])),
  };
}

function setSession(session: Record<string, unknown>) {
  Object.assign(mockIvcca, {
    session: { correlation: { method: 'pearson' }, matrixStatus: 'ready', matrix: null, ...session },
    setToolState: jest.fn(),
    setActiveTool: jest.fn(),
    run: jest.fn(),
    busy: {},
    errors: {},
    clearError: jest.fn(),
    addGeneSets: jest.fn(() => []),
    retryMatrix: jest.fn(),
    sessionExpired: false,
  });
}

/** The card (section) whose heading is `title`. */
const card = (title: string) => screen.getByRole('heading', { name: title }).closest('section') as HTMLElement;
/** The figure the chart inside `container` was last drawn with. */
const figureIn = (container: HTMLElement) =>
  mockFigures[Number(within(container).getByTestId('plot').getAttribute('data-render'))];
const openFormat = (container: HTMLElement) => {
  fireEvent.click(within(container).getByRole('button', { name: 'Format' }));
  return screen.getByRole('dialog');
};
/** Edits reach the charts after 150 ms. */
const applyEdits = () =>
  act(() => {
    jest.advanceTimersByTime(200);
  });
const optionValues = (select: HTMLElement) =>
  within(select)
    .getAllByRole('option')
    .map((option) => (option as HTMLOptionElement).value);
const optionLabels = (select: HTMLElement) =>
  within(select)
    .getAllByRole('option')
    .map((option) => option.textContent);
const selectTarget = (dialog: HTMLElement, target: string) =>
  fireEvent.change(within(dialog).getByLabelText('Select text to edit'), { target: { value: target } });
const setFontSize = (dialog: HTMLElement, size: number) =>
  fireEvent.change(within(dialog).getByLabelText('Font size'), { target: { value: String(size) } });

let measure: jest.SpyInstance;

beforeAll(() => {
  // useElementWidth observes the chart area.
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

beforeEach(() => {
  jest.useFakeTimers();
  mockFigures.length = 0;
  for (const key of Object.keys(mockToolStates)) delete mockToolStates[key];
  jest.mocked(exportPlotlyFigure).mockClear();
  jest.mocked(exportSvgElement).mockClear();
  window.localStorage.clear();
  // Formats are kept per chart id for the whole page: every test starts from the defaults.
  for (const spec of [HEATMAP_SPEC, DISTRIBUTION_SPEC, ELBOW_SPEC, SILHOUETTE_SPEC, DENDROGRAM_SPEC]) {
    const { result, unmount } = renderHook(() => useChartFormat(spec));
    act(() => result.current.reset());
    unmount();
  }
  // The chart areas are 1200 px wide.
  measure = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, top: 0, left: 0, right: 1200, bottom: 800, width: 1200, height: 800, toJSON: () => ({}),
  } as DOMRect);
});

afterEach(() => {
  measure.mockRestore();
  jest.useRealTimers();
});

describe('Optimal k', () => {
  beforeEach(() => {
    setSession({ nGenes: 60 });
    mockToolStates['optimal-k'] = {
      result: {
        optimal_k_elbow: 3,
        optimal_k_silhouette: 4,
        inertias: [40, 20, 15, 13],
        silhouette_scores: [0.2, 0.3, 0.45, 0.35],
        k_range: [2, 3, 4, 5],
      },
    };
  });

  it('draws both curves as before', () => {
    render(<OptimalKPanel />);
    for (const title of ['Elbow curve', 'Silhouette analysis']) {
      const figure = figureIn(card(title));
      expect(figure.data[0].line.color).toBe('#2a78d6');
      expect(figure.data[0].marker.color).toBe('#2a78d6');
      expect(figure.layout.annotations[0].font).toEqual(font(12, '#0b0b0b'));
      expect(figure.layout.xaxis.title.font).toEqual(font(12, '#52514e'));
      expect(figure.layout.yaxis.tickfont).toEqual(font(11, '#52514e'));
      expect(figure.layout.font.family).toBe(ARIAL);
      expect(figure.layout.title).toBeUndefined();
      expect(figure.layout.height).toBe(340);
    }
  });

  it('gives each curve its own drawer and settings', async () => {
    render(<OptimalKPanel />);
    const elbow = card('Elbow curve');
    const silhouette = card('Silhouette analysis');
    const dialog = openFormat(elbow);
    expect(dialog).toHaveAccessibleName('Format · Elbow curve');
    expect(optionLabels(within(dialog).getByLabelText('Select text to edit'))).toEqual([
      'Chart title',
      'Axis titles',
      'Tick labels',
      'Best-k label',
    ]);

    fireEvent.change(within(dialog).getByLabelText('Line'), { target: { value: '#00aa00' } });
    fireEvent.click(within(dialog).getByLabelText('Show title in chart'));
    selectTarget(dialog, 'labels');
    setFontSize(dialog, 16);
    applyEdits();
    const figure = figureIn(elbow);
    expect(figure.data[0].line.color).toBe('#00aa00');
    expect(figure.data[0].marker.color).toBe('#00aa00');
    expect(figure.layout.annotations[0].font).toEqual(font(16, '#0b0b0b'));
    expect(figure.layout.title.text).toBe('<b>Elbow curve</b>');
    expect(figure.layout.height).toBe(340 + 34); // the plot area keeps its size
    expect(figureIn(silhouette).data[0].line.color).toBe('#2a78d6');
    expect(figureIn(silhouette).layout.title).toBeUndefined();

    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save as PDF' }));
    });
    expect(exportPlotlyFigure).toHaveBeenCalledWith(expect.any(HTMLElement), 'pdf', 'ivcca_elbow');

    // Opening the other curve's drawer closes this one.
    const other = openFormat(silhouette);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(other).toHaveAccessibleName('Format · Silhouette analysis');
    expect(within(other).getByLabelText('Line')).toHaveValue('#2a78d6');
  });
});

describe('Distribution', () => {
  beforeEach(() => setSession({ nGenes: 60, matrix: makeMatrix(60) }));

  it('formats the histogram, its mean / median labels and bar colour', async () => {
    render(<DistributionPanel />);
    const chart = card('Distribution of r');
    const before = figureIn(chart);
    expect(before.data[0].marker.color).toBe('#2a78d6');
    expect(before.layout.margin.t).toBe(44);
    expect(before.layout.annotations.map((a: { yshift: number }) => a.yshift)).toEqual([0, 16]);
    expect(before.layout.annotations[0].font).toEqual(font(11, '#52514e'));
    expect(before.layout.xaxis.tickfont).toEqual(font(11, '#52514e'));
    expect(before.layout.yaxis.title.font).toEqual(font(12, '#52514e'));
    expect(before.layout.font.family).toBe(ARIAL);
    expect(before.layout.hoverlabel.font.family).toBe(ARIAL);

    const dialog = openFormat(chart);
    expect(dialog).toHaveAccessibleName('Format · Correlation distribution');
    // Re-rendering the panel hands the chart the same figure objects (no redraw).
    expect(figureIn(chart).data).toBe(before.data);
    expect(figureIn(chart).layout).toBe(before.layout);

    selectTarget(dialog, 'labels');
    setFontSize(dialog, 22);
    applyEdits();
    const bigLabels = figureIn(chart);
    expect(bigLabels.layout.annotations.map((a: { yshift: number }) => a.yshift)).toEqual([0, 32]);
    expect(bigLabels.layout.annotations[1].font).toEqual(font(22, '#52514e'));
    expect(bigLabels.layout.margin.t).toBe(73);
    expect(bigLabels.layout.uirevision).toBe(before.layout.uirevision); // the zoom is kept

    fireEvent.change(within(dialog).getByLabelText('Bars'), { target: { value: '#ff0000' } });
    selectTarget(dialog, 'title');
    fireEvent.click(within(dialog).getByLabelText('Show title in chart'));
    applyEdits();
    const titled = figureIn(chart);
    expect(titled.data[0].marker.color).toBe('#ff0000');
    expect(titled.layout.title.text).toBe('<b>Distribution of r</b>');
    expect(titled.layout.margin.t).toBe(73 + 34);
    expect(titled.layout.height).toBe(400 + 34);

    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save as PNG' }));
    });
    expect(exportPlotlyFigure).toHaveBeenCalledWith(expect.any(HTMLElement), 'png', 'ivcca_correlation_distribution');

    fireEvent.click(within(dialog).getByRole('button', { name: /Reset to defaults/ }));
    expect(figureIn(chart).data[0].marker.color).toBe('#2a78d6');
    expect(figureIn(chart).layout.margin.t).toBe(44);
  });
});

describe('Heatmap', () => {
  beforeEach(() => setSession({ nGenes: 60, matrix: makeMatrix(60) }));

  const controlBarPalette = () =>
    screen.getByText('Palette', { selector: 'span' }).parentElement!.querySelector('select') as HTMLSelectElement;
  const panelPalette = () => within(screen.getByRole('dialog')).getByLabelText('Palette') as HTMLSelectElement;

  it('sizes gene labels to fit the cells until a size is set, and styles the colour bar', () => {
    render(<HeatmapPanel />);
    const chart = card('Original order · r');
    const before = figureIn(chart);
    // The figure keeps its size (618 × 562 px here) and 60 genes in its 538 px plot area get 7 px labels.
    expect(before.layout.height).toBe(562);
    expect(before.layout.xaxis.tickfont).toEqual(font(7, '#52514e'));
    expect(before.layout.yaxis.tickfont).toEqual(font(7, '#52514e'));
    // Colour bar title in proportion to its ticks (no sizes set: Plotly's 14 / 12 px → 13); F2 sets 12 / 11 again.
    expect(before.data[0].colorbar.title).toEqual({ text: 'r', side: 'top', font: font(13, '#52514e') });
    expect(before.data[0].colorbar.tickfont).toEqual(font(11, '#52514e'));
    expect(before.layout.title).toBeUndefined();

    const dialog = openFormat(chart);
    expect(dialog).toHaveAccessibleName('Format · Correlation heatmap');
    expect(optionLabels(within(dialog).getByLabelText('Select text to edit'))).toEqual([
      'Chart title',
      'Gene labels',
      'Colour bar',
    ]);
    selectTarget(dialog, 'ticks');
    expect(within(dialog).getByLabelText('Automatic size (fits the cells)')).toBeChecked();
    fireEvent.change(within(dialog).getByLabelText(/Font character/), { target: { value: 'Georgia' } });
    applyEdits();
    expect(figureIn(chart).layout.xaxis.tickfont).toEqual({ family: 'Georgia, "Times New Roman", serif', size: 7, color: '#52514e' });

    setFontSize(dialog, 14);
    applyEdits();
    expect(within(dialog).getByLabelText('Automatic size (fits the cells)')).not.toBeChecked();
    expect(figureIn(chart).layout.xaxis.tickfont.size).toBe(14);
    expect(figureIn(chart).layout.yaxis.tickfont.size).toBe(14);
    expect(figureIn(chart).layout.height).toBe(562);

    // With the title shown the figure grows by the title band; the plot area keeps its size.
    selectTarget(dialog, 'title');
    fireEvent.click(within(dialog).getByLabelText('Show title in chart'));
    applyEdits();
    expect(figureIn(chart).layout.title.text).toBe('<b>Original order · r</b>');
    expect(figureIn(chart).layout.height).toBe(562 + 34);
    expect(figureIn(chart).layout.margin).toMatchObject({ t: 8 + 34, b: 12, l: 12, r: 64 });
  });

  it('shows the Palette control’s value and follows Values (r / |r|)', () => {
    render(<HeatmapPanel />);
    let chart = card('Original order · r');
    openFormat(chart);
    expect(panelPalette().value).toBe('blue-red');
    expect(optionValues(panelPalette())).toEqual(['blue-red', 'purple-green']);
    expect(optionValues(controlBarPalette())).toEqual(['blue-red', 'purple-green']);
    expect(controlBarPalette().value).toBe('blue-red');

    fireEvent.change(panelPalette(), { target: { value: 'purple-green' } });
    expect(controlBarPalette().value).toBe('purple-green');
    expect(figureIn(chart).data[0].colorscale).toBe(PALETTES['purple-green'].scale);

    fireEvent.change(controlBarPalette(), { target: { value: 'blue-red' } });
    expect(panelPalette().value).toBe('blue-red');
    expect(figureIn(chart).data[0].colorscale).toBe(PALETTES['blue-red'].scale);

    fireEvent.click(screen.getByRole('radio', { name: '|r|' }));
    chart = card('Original order · |r|');
    expect(optionValues(panelPalette())).toEqual(['blues', 'reds', 'heat', 'viridis']);
    expect(panelPalette().value).toBe('blues');
    expect(controlBarPalette().value).toBe('blues');
    fireEvent.change(panelPalette(), { target: { value: 'heat' } });
    expect(controlBarPalette().value).toBe('heat');
    expect(figureIn(chart).data[0].colorscale).toBe(PALETTES.heat.scale);

    // Back to r: the r palette is the one chosen before.
    fireEvent.click(screen.getByRole('radio', { name: 'r' }));
    expect(panelPalette().value).toBe('blue-red');

    // Reset to defaults resets the palettes as well.
    fireEvent.change(panelPalette(), { target: { value: 'purple-green' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /Reset to defaults/ }));
    expect(controlBarPalette().value).toBe('blue-red');
    fireEvent.click(screen.getByRole('radio', { name: '|r|' }));
    expect(controlBarPalette().value).toBe('blues');
    expect(panelPalette().value).toBe('blues');
  });

  it('gives the side-by-side heatmaps one format, their own drawers and their own titles', () => {
    render(<HeatmapPanel />);
    fireEvent.click(screen.getByRole('radio', { name: 'Side by side' }));
    const left = card('Original order · r');
    const main = card('Sorted by mean |r| · r');

    const leftDialog = openFormat(left);
    fireEvent.click(within(leftDialog).getByLabelText('Show title in chart'));
    const titleText = within(leftDialog).getByLabelText('Title text');
    expect(titleText).toHaveValue('Original order · r');
    fireEvent.focus(titleText);
    fireEvent.change(titleText, { target: { value: 'Untouched <order>' } });
    fireEvent.blur(titleText);
    applyEdits();
    expect(figureIn(left).layout.title.text).toBe('<b>Untouched &lt;order&gt;</b>');
    expect(figureIn(main).layout.title.text).toBe('<b>Sorted by mean |r| · r</b>'); // its own default title
    expect(figureIn(left).layout.height).toBe(figureIn(main).layout.height);

    const mainDialog = openFormat(main);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(within(mainDialog).getByLabelText('Title text')).toHaveValue('Sorted by mean |r| · r');
    expect(within(mainDialog).getByLabelText('Show title in chart')).toBeChecked(); // one format for both

    // Values |r|: the left heatmap still shows r, so its drawer offers no (|r|) palette.
    fireEvent.click(screen.getByRole('radio', { name: '|r|' }));
    expect(panelPalette().value).toBe('blues');
    openFormat(card('Original order · r'));
    expect(within(screen.getByRole('dialog')).queryByLabelText('Palette')).toBeNull();
    expect(figureIn(card('Original order · r')).data[0].colorscale).toBe(PALETTES['blue-red'].scale);
  });
});

describe('Dendrogram', () => {
  beforeEach(() => {
    setSession({ nGenes: 4 });
    mockToolStates.dendrogram = {
      k: 2,
      result: {
        method: 'ward',
        genes: ['Actb', 'Gapdh', 'Tnf', 'Il6'],
        linkage: [
          [0, 1, 0.1, 2],
          [2, 3, 0.2, 2],
          [4, 5, 0.5, 4],
        ],
        leaves: [0, 1, 2, 3],
      },
    };
  });

  const tree = () => screen.getByRole('img', { name: /Dendrogram of 4 genes/ });
  const textStyle = (el: Element) => ({
    family: el.getAttribute('font-family'),
    size: el.getAttribute('font-size'),
    color: el.getAttribute('fill'),
  });
  const textOf = (content: string | RegExp) => within(tree()).getByText(content);
  const branches = () =>
    Array.from(tree().querySelectorAll('path')).map((path) => [path.getAttribute('stroke'), path.getAttribute('stroke-width')]);

  it('draws the tree as before', () => {
    render(<DendrogramPanel />);
    const svg = tree();
    expect(svg).toHaveAttribute('height', String(28 + 4 * 14 + 52));
    expect(svg.style.fontFamily).toBe(ARIAL);
    expect(textStyle(textOf('Actb'))).toEqual({ family: ARIAL, size: '11', color: '#0b0b0b' });
    expect(textStyle(textOf('0.50'))).toEqual({ family: ARIAL, size: '10', color: '#898781' });
    expect(textOf('0.50')).toHaveAttribute('y', String(136 - 52 + 24));
    expect(textStyle(textOf('Linkage distance'))).toEqual({ family: ARIAL, size: '11', color: '#52514e' });
    expect(textOf('Linkage distance')).toHaveAttribute('y', String(136 - 6));
    expect(textStyle(textOf(/^cut at 0\.350/))).toEqual({ family: ARIAL, size: '11', color: '#52514e' });
    expect(textOf(/^cut at 0\.350/)).toHaveAttribute('y', '12');
    // Two clusters in their colours below the cut, the root link in grey above it.
    expect(branches()).toEqual([
      ['#2a78d6', '1.5'],
      ['#eb6834', '1.5'],
      ['#52514e', '1.25'],
    ]);
    expect(within(svg).queryByText('Ward linkage · 4 genes')).toBeNull();
  });

  it('applies the format: title, sizes, branch colour and cluster colouring', () => {
    render(<DendrogramPanel />);
    const dialog = openFormat(document.body);
    expect(dialog).toHaveAccessibleName('Format · Dendrogram');
    expect(optionLabels(within(dialog).getByLabelText('Select text to edit'))).toEqual([
      'Chart title',
      'Axis titles',
      'Tick labels',
      'Gene labels',
      'Cut-line label',
    ]);

    fireEvent.click(within(dialog).getByLabelText('Show title in chart'));
    applyEdits();
    const title = textOf('Ward linkage · 4 genes');
    expect(textStyle(title)).toEqual({ family: ARIAL, size: '14', color: '#0b0b0b' });
    expect(title).toHaveAttribute('font-weight', 'bold');
    expect(title).toHaveAttribute('y', '22');
    expect(tree()).toHaveAttribute('height', String(136 + 34));
    expect(textOf(/^cut at/)).toHaveAttribute('y', String(34 + 12));

    selectTarget(dialog, 'labels');
    setFontSize(dialog, 16);
    fireEvent.change(within(dialog).getByLabelText(/Font character/), { target: { value: 'Times New Roman' } });
    applyEdits();
    expect(textStyle(textOf('Actb'))).toEqual({ family: '"Times New Roman", Times, serif', size: '16', color: '#0b0b0b' });
    expect(tree()).toHaveAttribute('height', String(34 + 28 + 4 * 19 + 52)); // rows of 16 + 3 px

    fireEvent.change(within(dialog).getByLabelText('Branch colour'), { target: { value: '#123456' } });
    applyEdits();
    expect(branches()).toEqual([
      ['#2a78d6', '1.5'],
      ['#eb6834', '1.5'],
      ['#123456', '1.25'],
    ]);
    fireEvent.click(within(dialog).getByLabelText('Colour branches by cluster'));
    applyEdits();
    expect(branches()).toEqual([['#123456', '1.25']]);
    // The cluster strip keeps the cluster colours.
    expect(tree().querySelector('rect[fill="#2a78d6"]')).not.toBeNull();
  });

  it('saves PNG, SVG and PDF from the Export menu and the drawer', async () => {
    render(<DendrogramPanel />);
    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'PNG image3× resolution',
      'SVG vectorfor papers',
      'PDF documentvector',
      'Cluster membershipCSV',
    ]);
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /PDF document/ }));
    });
    expect(exportSvgElement).toHaveBeenLastCalledWith(tree(), 'pdf', 'ivcca_dendrogram_ward');

    const dialog = openFormat(document.body);
    for (const [button, format] of [
      ['Save as PNG', 'png'],
      ['Save as SVG', 'svg'],
      ['Save as PDF', 'pdf'],
    ]) {
      await act(async () => {
        fireEvent.click(within(dialog).getByRole('button', { name: button }));
      });
      expect(exportSvgElement).toHaveBeenLastCalledWith(tree(), format, 'ivcca_dendrogram_ward');
    }

    jest.mocked(exportSvgElement).mockRejectedValueOnce(new Error('svg2pdf failed'));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save as PDF' }));
    });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Could not save the PDF: svg2pdf failed');
  });
});

/**
 * Chart formats of the gene-set tools (PathwayPanels): the specs' defaults, the Venn diagram layout, and
 * the tools rendered on a mocked workspace store, with Plotly replaced by a stub that records the figure
 * each chart is given.
 */
import '@testing-library/jest-dom'; // matcher types (jest.setup.js loads the matchers)
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { exportSvgElement } from '@/components/charts/export';
import { defaultChartFormat, titleBandHeight, type ChartFormat, type ChartFormatSpec } from '@/components/charts/format';
import {
  CECI_SPEC,
  CONNECTIVITY_SPEC,
  COUPLING_SPEC,
  CROSS_HEATMAP_SPEC,
  CeciPanel,
  CompareSetsPanel,
  GeneToGenesPanel,
  GeneToPathwaysPanel,
  PARTNERS_SPEC,
  PATHWAY_DETAIL_SPEC,
  PATHWAY_HEATMAP_SPEC,
  R_DISTRIBUTION_SPEC,
  SinglePathwayPanel,
  VENN_SPEC,
  topLegendMargin,
  vennLayout,
  type TextMeasure,
  type VennSets,
} from '../panels/PathwayPanels';
import { PALETTES } from '../theme';
import type { GeneSet, MatrixData } from '../types';

type Figure = { data: Array<Record<string, any>>; layout: Record<string, any> };

/** Every render of a Plotly chart, in order. */
const mockFigures: Figure[] = [];

jest.mock('next/dynamic', () => () =>
  function MockPlot(props: Figure) {
    mockFigures.push(props);
    return null;
  },
);

jest.mock('@/components/charts/export', () => ({
  ...jest.requireActual('@/components/charts/export'),
  exportSvgElement: jest.fn(() => Promise.resolve()),
}));

/** Tool states the next render starts from (by tool key). */
const mockToolStates: Record<string, Record<string, unknown>> = {};
const mockIvcca: Record<string, unknown> = {};

jest.mock('../store', () => {
  const { useCallback, useState } = jest.requireActual<typeof import('react')>('react');
  return {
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

jest.mock('../pickers', () => ({
  GeneCombobox: () => null,
  GeneSetPicker: () => null,
  selectedSets: (sets: Array<{ id: string }>, ids: string[]) =>
    ids.map((id) => sets.find((s) => s.id === id)).filter((s) => s !== undefined),
}));

jest.mock('../panels/common', () => ({
  RequireRootMatrix: ({ children }: { children: (matrix: unknown) => unknown }) => children(mockMatrix),
}));

const ARIAL = 'Arial, Helvetica, sans-serif';
const font = (size: number, color: string) => ({ family: ARIAL, size, color });

/** A symmetric correlation matrix with positive and negative values. */
function makeMatrix(genes: string[]): MatrixData {
  const n = genes.length;
  const values = new Float32Array(n * n);
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) values[i * n + j] = i === j ? 1 : Math.round(Math.cos((i + 1) * (j + 1)) * 900) / 1000;
  }
  const order = genes.map((_, i) => i);
  return {
    genes,
    n,
    values,
    sortedOrder: order,
    sortedScores: order.map((i) => 1 - i / (2 * n)),
    clusterOrder: null,
    rankOf: Int32Array.from(order),
    scoreOf: new Float32Array(n),
    lookup: new Map(genes.map((g, i) => [g.toLowerCase(), i])),
  };
}

const mockMatrix = makeMatrix(['Ptgs2', 'Il6', 'Tnf', 'Cxcl1', 'Ccl2', 'Socs3', 'Gapdh', 'Actb']);

const SET_A: GeneSet = { id: 'a', name: 'Inflammation', genes: ['Ptgs2', 'Il6', 'Tnf', 'Cxcl1', 'Ccl2'], source: 'paste', createdAt: 0 };
const SET_B: GeneSet = { id: 'b', name: 'Housekeeping', genes: ['Tnf', 'Gapdh', 'Actb', 'Socs3'], source: 'paste', createdAt: 0 };

beforeEach(() => {
  mockFigures.length = 0;
  for (const key of Object.keys(mockToolStates)) delete mockToolStates[key];
  Object.assign(mockIvcca, {
    geneSets: [SET_A, SET_B],
    run: jest.fn(() => Promise.resolve(undefined)),
    busy: {},
    errors: {},
    clearError: jest.fn(),
    createPathwayScope: jest.fn(),
    setActiveTool: jest.fn(),
    setActiveScope: jest.fn(),
    removeScope: jest.fn(),
    scopes: [],
    session: null,
  });
  // jsdom has no canvas: the Venn diagram measures its text with the built-in estimate.
  jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  (exportSvgElement as jest.Mock).mockClear();
});

/** The latest figure that matches. */
function lastFigure(match: (figure: Figure) => boolean): Figure {
  for (let i = mockFigures.length - 1; i >= 0; i -= 1) if (match(mockFigures[i])) return mockFigures[i];
  throw new Error('No such chart was drawn');
}

const isHeatmap = (f: Figure) => f.data[0]?.type === 'heatmap';
const isSignedBars = (f: Figure) => f.data.length === 1 && f.data[0]?.type === 'bar' && f.data[0]?.orientation === 'h' && !f.data[0]?.customdata;

/** The card (section) whose title is `title`. */
function card(title: string): HTMLElement {
  const heading = screen.getByRole('heading', { name: title });
  const section = heading.closest('section');
  if (!section) throw new Error(`No card titled ${title}`);
  return section;
}

/** Opens a card's Format drawer and returns it. */
function openFormat(title: string, drawerName: string): HTMLElement {
  fireEvent.click(within(card(title)).getByRole('button', { name: 'Format' }));
  return screen.getByRole('dialog', { name: `Format · ${drawerName}` });
}

/** Lets an edit reach the charts (they apply format changes after 150 ms). */
function settle() {
  act(() => {
    jest.advanceTimersByTime(200);
  });
}

function targetOptions(drawer: HTMLElement): string[] {
  return within(within(drawer).getByLabelText('Select text to edit'))
    .getAllByRole('option')
    .map((option) => option.textContent ?? '');
}

/* ------------------------------------------------------------------ */
/* Specs                                                              */
/* ------------------------------------------------------------------ */

describe('chart format specs', () => {
  const text = (spec: ChartFormatSpec) => defaultChartFormat(spec).text;

  it('have unique ids, browser fonts (Arial) and an optional in-chart title', () => {
    const specs = [
      PATHWAY_HEATMAP_SPEC,
      CROSS_HEATMAP_SPEC,
      CONNECTIVITY_SPEC,
      PARTNERS_SPEC,
      R_DISTRIBUTION_SPEC,
      COUPLING_SPEC,
      PATHWAY_DETAIL_SPEC,
      CECI_SPEC,
      VENN_SPEC,
    ];
    expect(specs.map((s) => s.id)).toEqual([
      'ivcca.pathway.heatmap',
      'ivcca.compare.cross-heatmap',
      'ivcca.pathway.connectivity',
      'ivcca.gene-genes.partners',
      'ivcca.gene-genes.histogram',
      'ivcca.gene-pathways.coupling',
      'ivcca.gene-pathways.detail',
      'ivcca.ceci',
      'ivcca.compare.venn',
    ]);
    for (const spec of specs) {
      const format = defaultChartFormat(spec);
      expect(spec.fonts).toBe('browser');
      expect(spec.title).toBe('optional');
      expect(format.showTitle).toBe(false);
      expect(format.text.title).toEqual({ fontFamily: 'Arial', fontSize: 14, fontColor: '#0b0b0b' });
      expect(spec.formats).toBeUndefined(); // PNG, PDF and SVG
    }
  });

  it('block heatmaps (#15, #16): gene labels 10 px and the colour bar 12 px in ink, blue – red or purple – green', () => {
    for (const spec of [PATHWAY_HEATMAP_SPEC, CROSS_HEATMAP_SPEC]) {
      expect(spec.targetLabels).toEqual({ ticks: 'Gene labels', legend: 'Colour bar' });
      expect(text(spec).ticks).toEqual({ fontFamily: 'Arial', fontSize: 10, fontColor: '#0b0b0b' });
      expect(text(spec).legend).toEqual({ fontFamily: 'Arial', fontSize: 12, fontColor: '#0b0b0b' });
      expect(spec.palette?.options.map((o) => o.value)).toEqual(['blue-red', 'purple-green']);
      expect(defaultChartFormat(spec).palette).toBe('blue-red');
    }
    expect(PATHWAY_HEATMAP_SPEC.targets).toEqual(['title', 'ticks', 'legend']);
    expect(CROSS_HEATMAP_SPEC.targets).toEqual(['title', 'axis', 'ticks', 'legend']);
    expect(text(CROSS_HEATMAP_SPEC).axis).toEqual({ fontFamily: 'Arial', fontSize: 12, fontColor: '#52514e' });
  });

  it('bar charts of genes (#17, #18, #21): numbers 11 px grey, gene labels 11 px ink on the y axis', () => {
    for (const spec of [CONNECTIVITY_SPEC, PARTNERS_SPEC, PATHWAY_DETAIL_SPEC]) {
      expect(spec.targets).toEqual(['title', 'axis', 'ticks', 'labels']);
      expect(spec.targetLabels).toEqual({ labels: 'Gene labels' });
      expect(spec.tickTargets).toEqual({ yaxis: 'labels' });
      expect(text(spec).axis).toEqual({ fontFamily: 'Arial', fontSize: 12, fontColor: '#52514e' });
      expect(text(spec).ticks).toEqual({ fontFamily: 'Arial', fontSize: 11, fontColor: '#52514e' });
      expect(text(spec).labels).toEqual({ fontFamily: 'Arial', fontSize: 11, fontColor: '#0b0b0b' });
    }
    expect(defaultChartFormat(CONNECTIVITY_SPEC).colors).toEqual({ bar: '#2a78d6' });
    expect(defaultChartFormat(PARTNERS_SPEC).colors).toEqual({ positive: '#e34948', negative: '#2a78d6' });
    expect(defaultChartFormat(PATHWAY_DETAIL_SPEC).colors).toEqual({ positive: '#e34948', negative: '#2a78d6' });
  });

  it('distribution of r (#19) and coupling (#20)', () => {
    expect(R_DISTRIBUTION_SPEC.targets).toEqual(['title', 'axis', 'ticks']);
    expect(defaultChartFormat(R_DISTRIBUTION_SPEC).colors).toEqual({ positive: '#e34948', negative: '#2a78d6' });

    expect(COUPLING_SPEC.targets).toEqual(['title', 'axis', 'ticks', 'labels', 'legend']);
    expect(COUPLING_SPEC.targetLabels).toEqual({ labels: 'Pathway labels' });
    expect(COUPLING_SPEC.tickTargets).toEqual({ yaxis: 'labels' });
    expect(text(COUPLING_SPEC).labels).toEqual({ fontFamily: 'Arial', fontSize: 11, fontColor: '#0b0b0b' });
    expect(text(COUPLING_SPEC).legend).toEqual({ fontFamily: 'Arial', fontSize: 12, fontColor: '#52514e' });
    expect(defaultChartFormat(COUPLING_SPEC).colors).toEqual({ meanAbs: '#2a78d6', mean: '#eb6834' });
    expect(COUPLING_SPEC.colors?.map((c) => c.label)).toEqual(['Mean |r|', 'Mean r']);
  });

  it('CECI (#22): one tick style for both axes (ink), the threshold label 11 px grey', () => {
    expect(CECI_SPEC.targets).toEqual(['title', 'axis', 'ticks', 'labels']);
    expect(CECI_SPEC.targetLabels).toEqual({ labels: 'Threshold label' });
    expect(CECI_SPEC.tickTargets).toBeUndefined();
    expect(text(CECI_SPEC).ticks).toEqual({ fontFamily: 'Arial', fontSize: 11, fontColor: '#0b0b0b' });
    expect(text(CECI_SPEC).labels).toEqual({ fontFamily: 'Arial', fontSize: 11, fontColor: '#52514e' });
    expect(CECI_SPEC.colors).toEqual([
      { key: 'significant', label: 'Significant (z ≥ 1.96)', default: '#2a78d6' },
      { key: 'other', label: 'Other pathways', default: '#9ec5f4' },
    ]);
  });

  it('Venn (#23): counts 20 px ink, set names 13 px slate', () => {
    expect(VENN_SPEC.targets).toEqual(['title', 'labels', 'legend']);
    expect(VENN_SPEC.targetLabels).toEqual({ labels: 'Counts', legend: 'Set names' });
    expect(text(VENN_SPEC).labels).toEqual({ fontFamily: 'Arial', fontSize: 20, fontColor: '#0b0b0b' });
    expect(text(VENN_SPEC).legend).toEqual({ fontFamily: 'Arial', fontSize: 13, fontColor: '#334155' });
    expect(defaultChartFormat(VENN_SPEC).colors).toEqual({ a: '#2a78d6', b: '#eb6834' });
  });
});

describe('topLegendMargin', () => {
  it('holds a one-row legend above the plot, as Plotly would push the margin for it', () => {
    // Legend 29 px high (12 px text) + 2 % of the 192 px plot = 32.2 px.
    expect(topLegendMargin(12, 240, 48)).toBe(33);
    expect(topLegendMargin(8, 240, 48)).toBe(33); // a legend row is at least 16 px high
    expect(topLegendMargin(24, 240, 48)).toBe(48);
    expect(topLegendMargin(12, 900, 48)).toBe(46);
  });
});

/* ------------------------------------------------------------------ */
/* Venn layout                                                        */
/* ------------------------------------------------------------------ */

/** The diagram as the Venn component drew it before chart formats (HEAD), for comparison. */
function previousDiagram({ onlyA, both, onlyB }: VennSets) {
  const W = 520;
  const H = 260;
  const sizeA = Math.max(1, onlyA + both);
  const sizeB = Math.max(1, onlyB + both);
  const rA = Math.sqrt(sizeA / Math.PI);
  const rB = Math.sqrt(sizeB / Math.PI);
  const lens = (d: number) => {
    if (d >= rA + rB) return 0;
    if (d <= Math.abs(rA - rB)) return Math.PI * Math.min(rA, rB) ** 2;
    const a = rA * rA * Math.acos((d * d + rA * rA - rB * rB) / (2 * d * rA));
    const b = rB * rB * Math.acos((d * d + rB * rB - rA * rA) / (2 * d * rB));
    const c = 0.5 * Math.sqrt((-d + rA + rB) * (d + rA - rB) * (d - rA + rB) * (d + rA + rB));
    return a + b - c;
  };
  let d = rA + rB + Math.max(rA, rB) * 0.15;
  if (both > 0) {
    let lo = Math.abs(rA - rB);
    let hi = rA + rB;
    for (let i = 0; i < 60; i += 1) {
      const mid = (lo + hi) / 2;
      if (lens(mid) > both) lo = mid;
      else hi = mid;
    }
    d = (lo + hi) / 2;
  }
  const left = Math.min(-rA, d - rB);
  const right = Math.max(rA, d + rB);
  const scale = Math.min((W - 40) / (right - left), (H - 24) / (2 * Math.max(rA, rB)));
  const cx0 = W / 2 - ((left + right) / 2) * scale;
  const cx1 = cx0 + d * scale;
  const cy = H / 2;
  const leftA = cx0 - rA * scale;
  const rightA = cx0 + rA * scale;
  const leftB = cx1 - rB * scale;
  const rightB = cx1 + rB * scale;
  const nested = onlyA === 0 || onlyB === 0;
  const counts = [];
  if (onlyA > 0) counts.push({ key: 'a', x: nested && onlyB === 0 ? cx0 - rA * scale * 0.55 : (leftA + Math.min(leftB, rightA)) / 2, y: cy + 6, value: onlyA });
  if (both > 0) counts.push({ key: 'both', x: (Math.max(leftA, leftB) + Math.min(rightA, rightB)) / 2, y: cy + 6, value: both });
  if (onlyB > 0) counts.push({ key: 'b', x: nested && onlyA === 0 ? cx1 + rB * scale * 0.55 : (Math.max(rightA, leftB) + rightB) / 2, y: cy + 6, value: onlyB });
  return { circles: { a: { cx: cx0, cy, r: rA * scale }, b: { cx: cx1, cy, r: rB * scale } }, counts };
}

describe('vennLayout', () => {
  /** Half an em per character (bold or not), so widths are easy to follow. */
  const measure: TextMeasure = (text, f) => text.length * f.size * 0.5;
  const defaults = defaultChartFormat(VENN_SPEC);
  const withFormat = (patch: Partial<ChartFormat>): ChartFormat => ({ ...defaults, ...patch });
  const sets = (patch: Partial<VennSets> = {}): VennSets => ({ nameA: 'Set one', nameB: 'Set two', onlyA: 10, both: 4, onlyB: 6, ...patch });

  it.each([
    ['partial overlap', sets()],
    ['disjoint sets', sets({ both: 0 })],
    ['A inside B', sets({ onlyA: 0, both: 5, onlyB: 12 })],
    ['B inside A', sets({ onlyA: 9, both: 3, onlyB: 0 })],
    ['identical sets', sets({ onlyA: 0, both: 7, onlyB: 0 })],
  ])('draws the diagram exactly as before by default (%s)', (_, input) => {
    const layout = vennLayout(input, defaults, 'Title', measure);
    expect(layout.width).toBe(520);
    expect(layout.title).toBeNull();
    expect(layout.circles).toEqual(previousDiagram(input).circles);
    expect(layout.counts).toEqual(previousDiagram(input).counts);
  });

  it('draws the set names and sizes below the diagram, centred in one row', () => {
    const layout = vennLayout(sets({ both: 0, onlyA: 10, onlyB: 10 }), defaults, 'Title', measure);
    // 260 diagram + 8 gap + 21 row (13 px text) + 12 padding.
    expect(layout.height).toBe(301);
    const [a, b] = layout.legend;
    expect(a.key).toBe('a');
    expect(b.key).toBe('b');
    expect(a.name.text).toBe('Set one');
    expect(a.size.text).toBe('10');
    // Each entry: 12 px swatch, 8 px, name (7 × 6.5 px), 8 px, size (2 × 6.5 px) = 86.5 px; 24 px between.
    expect(a.swatch).toEqual({ cx: 167.5, cy: 278.5, r: 5 });
    expect(a.name.x).toBe(181.5);
    expect(a.size.x).toBe(235);
    expect(b.swatch.cx).toBe(278);
    expect(b.size.x + 13).toBeCloseTo(520 - 161.5); // the row is centred
    expect(a.y).toBeCloseTo(278.5 + 13 * 0.35);
    expect(b.y).toBe(a.y);
  });

  it('puts the set names on two rows when one row is too narrow, and shortens a name that cannot fit', () => {
    const twoRows = vennLayout(sets({ nameA: 'A'.repeat(30), nameB: 'B'.repeat(30) }), defaults, 'Title', measure);
    expect(twoRows.height).toBe(301 + 21 + 4);
    const [a, b] = twoRows.legend;
    expect(b.y - a.y).toBe(25);
    expect(a.name.text).toBe('A'.repeat(30));
    expect(a.swatch.cx - 6).toBeCloseTo((520 - (12 + 8 + 195 + 8 + 13)) / 2); // centred on its own

    const long = vennLayout(sets({ nameA: 'Pathway '.repeat(20).trim() }), defaults, 'Title', measure);
    const name = long.legend[0].name.text;
    expect(name.endsWith('…')).toBe(true);
    const entryRight = long.legend[0].size.x + measure(long.legend[0].size.text, { family: ARIAL, size: 13, weight: 400 });
    expect(entryRight - (long.legend[0].swatch.cx - 6)).toBeLessThanOrEqual(480);
  });

  it('adds a title band above the diagram (bold, left-aligned) and shortens a title that is too long', () => {
    const input = sets();
    const shown = withFormat({ showTitle: true });
    const band = titleBandHeight(VENN_SPEC, shown);
    expect(band).toBe(34);
    const layout = vennLayout(input, shown, 'Overlap of Set one and Set two', measure);
    expect(layout.title).toEqual({ x: 20, y: 8 + 14 * 0.7, text: 'Overlap of Set one and Set two' });
    expect(layout.height).toBe(vennLayout(input, defaults, '', measure).height + band);
    const before = previousDiagram(input);
    expect(layout.circles.a).toEqual({ ...before.circles.a, cy: before.circles.a.cy + band });
    expect(layout.counts.map((c) => c.y)).toEqual(before.counts.map((c) => c.y + band));

    const long = vennLayout(input, shown, 'x'.repeat(200), measure);
    expect(long.title?.text.endsWith('…')).toBe(true);
    expect(measure(long.title?.text ?? '', { family: ARIAL, size: 14, weight: 700 })).toBeLessThanOrEqual(480);
  });

  it('follows the count and set-name sizes', () => {
    const big = withFormat({
      text: {
        ...defaults.text,
        labels: { ...defaults.text.labels, fontSize: 30 },
        legend: { ...defaults.text.legend, fontSize: 20 },
      },
    });
    const layout = vennLayout(sets(), big, '', measure);
    expect(layout.counts[0].y).toBe(130 + 9); // 0.3 em below the centre
    expect(layout.legend[0].swatch.r).toBe(Math.round(20 * 0.46) - 1);
    expect(layout.height).toBe(260 + 8 + 32 + 12);
  });
});

/* ------------------------------------------------------------------ */
/* Tools                                                              */
/* ------------------------------------------------------------------ */

describe('Single pathway (#15, #17)', () => {
  beforeEach(() => {
    mockToolStates.pathway = { setIds: ['a'] };
  });

  it('draws the pathway heatmap as before, with the palette from its Format drawer', () => {
    jest.useFakeTimers();
    render(<SinglePathwayPanel />);
    const heatmap = lastFigure(isHeatmap);
    expect(heatmap.layout.xaxis.tickfont).toEqual(font(10, '#0b0b0b'));
    expect(heatmap.layout.yaxis.tickfont).toEqual(font(10, '#0b0b0b'));
    expect(heatmap.data[0].colorbar.tickfont).toEqual(font(12, '#0b0b0b'));
    // As drawn before the chart format: Plotly's default 14 px title over 12 px ticks.
    expect(heatmap.data[0].colorbar.title).toEqual({ text: 'r', side: 'top', font: font(14, '#0b0b0b') });
    expect(heatmap.data[0].colorscale).toBe(PALETTES['blue-red'].scale);
    expect(heatmap.layout.title).toBeUndefined();
    expect(heatmap.layout.font.family).toBe(ARIAL);

    const drawer = openFormat('Inflammation · 5 × 5', 'Pathway matrix');
    expect(targetOptions(drawer)).toEqual(['Chart title', 'Gene labels', 'Colour bar']);
    fireEvent.change(within(drawer).getByLabelText('Colour scale'), { target: { value: 'purple-green' } });
    settle();
    expect(lastFigure(isHeatmap).data[0].colorscale).toBe(PALETTES['purple-green'].scale);

    fireEvent.click(within(drawer).getByLabelText('Show title in chart'));
    settle();
    const titled = lastFigure(isHeatmap);
    expect(titled.layout.title.text).toBe('<b>Inflammation · 5 × 5</b>');
    expect(titled.layout.height).toBe(heatmap.layout.height + 34);
    fireEvent.click(within(drawer).getByRole('button', { name: /Reset to defaults/ }));
    expect(lastFigure(isHeatmap).data[0].colorscale).toBe(PALETTES['blue-red'].scale);
  });

  it('draws the connectivity bars in their colour, gene labels in ink, and names the pathway in its title', () => {
    jest.useFakeTimers();
    render(<SinglePathwayPanel />);
    const bars = lastFigure(isSignedBars);
    expect(bars.data[0].marker.color).toBe('#2a78d6');
    expect(bars.layout.yaxis.tickfont).toEqual(font(11, '#0b0b0b'));
    expect(bars.layout.xaxis.tickfont).toEqual(font(11, '#52514e'));
    expect(bars.layout.xaxis.title.font).toEqual(font(12, '#52514e'));
    expect(bars.layout.xaxis.range).toEqual([0, 1]);

    const drawer = openFormat('Genes by connectivity within the pathway', 'Genes by connectivity');
    expect(targetOptions(drawer)).toEqual(['Chart title', 'Axis titles', 'Tick labels', 'Gene labels']);
    fireEvent.click(within(drawer).getByLabelText('Show title in chart'));
    fireEvent.change(within(drawer).getByLabelText('Bars'), { target: { value: '#00aa00' } });
    settle();
    expect(lastFigure(isSignedBars).layout.title.text).toBe('<b>Genes by connectivity within Inflammation</b>');
    expect(lastFigure(isSignedBars).data[0].marker.color).toBe('#00aa00');
    fireEvent.click(within(drawer).getByRole('button', { name: /Reset to defaults/ }));
  });
});

describe('Gene → genes (#18, #19)', () => {
  beforeEach(() => {
    mockToolStates['gene-genes'] = { gene: 0 };
  });

  it('keys the partners’ colours in the subtitle with swatches that follow the format', () => {
    jest.useFakeTimers();
    render(<GeneToGenesPanel />);
    const partners = card('Strongest partners of Ptgs2');
    const subtitle = within(partners).getByText(/Top 7 by \|r\|/);
    expect(subtitle).toHaveTextContent('Top 7 by |r| · positive, negative');
    expect(subtitle).not.toHaveTextContent(/red|blue/);
    const swatches = () => Array.from(subtitle.querySelectorAll('span')).map((s) => s.style.backgroundColor);
    expect(swatches()).toEqual(['rgb(227, 73, 72)', 'rgb(42, 120, 214)']);

    const bars = lastFigure(isSignedBars);
    const values = bars.data[0].x as number[];
    expect(bars.data[0].marker.color).toEqual(values.map((v) => (v >= 0 ? '#e34948' : '#2a78d6')));

    const drawer = openFormat('Strongest partners of Ptgs2', 'Strongest partners');
    fireEvent.change(within(drawer).getByLabelText('Positive r'), { target: { value: '#00aa00' } });
    settle();
    expect(swatches()).toEqual(['rgb(0, 170, 0)', 'rgb(42, 120, 214)']);
    expect(lastFigure(isSignedBars).data[0].marker.color).toEqual(values.map((v) => (v >= 0 ? '#00aa00' : '#2a78d6')));
    fireEvent.click(within(drawer).getByRole('button', { name: /Reset to defaults/ }));
  });

  it('colours the histogram’s bins by sign', () => {
    jest.useFakeTimers();
    render(<GeneToGenesPanel />);
    const isHistogram = (f: Figure) => f.data[0]?.type === 'bar' && f.data[0]?.orientation === undefined;
    const histogram = lastFigure(isHistogram);
    const centers = histogram.data[0].x as number[];
    expect(histogram.data[0].marker.color).toEqual(centers.map((c) => (c >= 0 ? '#e34948' : '#2a78d6')));
    expect(histogram.layout.xaxis.title.font).toEqual(font(12, '#52514e'));

    const drawer = openFormat('Distribution of r with Ptgs2', 'Distribution of r');
    expect(targetOptions(drawer)).toEqual(['Chart title', 'Axis titles', 'Tick labels']);
    fireEvent.change(within(drawer).getByLabelText('Negative r'), { target: { value: '#123456' } });
    settle();
    expect(lastFigure(isHistogram).data[0].marker.color).toEqual(centers.map((c) => (c >= 0 ? '#e34948' : '#123456')));
    fireEvent.click(within(drawer).getByRole('button', { name: /Reset to defaults/ }));
  });
});

describe('Gene → pathways (#20, #21)', () => {
  const isCoupling = (f: Figure) => f.data.length === 2;

  beforeEach(() => {
    mockToolStates['gene-pathways'] = { gene: 0, setIds: ['a', 'b'] };
  });

  it('draws the coupling chart as before and keeps an in-chart title clear of its legend', () => {
    jest.useFakeTimers();
    render(<GeneToPathwaysPanel />);
    const coupling = lastFigure(isCoupling);
    expect(coupling.data.map((trace) => trace.marker.color)).toEqual(['#2a78d6', '#eb6834']);
    expect(coupling.layout.margin.t).toBe(8);
    expect(coupling.layout.legend.font).toEqual(font(12, '#52514e'));
    expect(coupling.layout.yaxis.tickfont).toEqual(font(11, '#0b0b0b'));
    expect(coupling.layout.xaxis.tickfont).toEqual(font(11, '#52514e'));

    const drawer = openFormat('Ptgs2 · coupling to 2 pathways', 'Coupling to pathways');
    expect(targetOptions(drawer)).toEqual(['Chart title', 'Axis titles', 'Tick labels', 'Pathway labels', 'Legend']);
    fireEvent.click(within(drawer).getByLabelText('Show title in chart'));
    settle();
    const titled = lastFigure(isCoupling);
    expect(titled.layout.uirevision).toBe(coupling.layout.uirevision); // same data: zoom is kept
    expect(titled.layout.title.text).toBe('<b>Ptgs2 · coupling to 2 pathways</b>');
    // The legend's room (33 px for a 240 px chart) plus the title band (34 px).
    expect(titled.layout.margin.t).toBe(33 + 34);
    expect(titled.layout.height).toBe(240 + 34);
    fireEvent.click(within(drawer).getByRole('button', { name: /Reset to defaults/ }));
    expect(lastFigure(isCoupling).layout.margin.t).toBe(8);
  });

  it('keys the detail chart’s colours with swatches', () => {
    render(<GeneToPathwaysPanel />);
    const detail = lastFigure(isSignedBars);
    expect(detail.layout.yaxis.tickfont).toEqual(font(11, '#0b0b0b'));
    const title = screen.getByRole('heading', { name: /^Ptgs2 vs each gene of / });
    const subtitle = title.parentElement?.querySelector('p') as HTMLElement;
    expect(subtitle).toHaveTextContent(/^Sorted by \|r\| · positive, negative$/);
    expect(subtitle.querySelectorAll('span')).toHaveLength(2);
  });
});

describe('CECI (#22)', () => {
  const isCeci = (f: Figure) => Array.isArray(f.data[0]?.customdata);

  beforeEach(() => {
    mockToolStates.ceci = {
      result: {
        n_pathways: 2,
        requested: ['Inflammation', 'Housekeeping'],
        pathways: [
          { pathway_file: 'Inflammation.txt', total_genes_in_pathway: 5, genes_found_in_set: 5, pai: 1, pci_a: 0.4, pci_b: 0.5, ceci: 14.2, z_score: 3 },
          { pathway_file: 'Housekeeping.txt', total_genes_in_pathway: 4, genes_found_in_set: 3, pai: 0.75, pci_a: 0.2, pci_b: null, ceci: 6.1, z_score: -0.9 },
        ],
      },
    };
  });

  it('styles the threshold label with “Threshold label” and colours the bars by significance', () => {
    jest.useFakeTimers();
    render(<CeciPanel />);
    const ceci = lastFigure(isCeci);
    expect(ceci.data[0].marker.color).toEqual(['#2a78d6', '#9ec5f4']);
    expect(ceci.layout.annotations).toHaveLength(1);
    expect(ceci.layout.annotations[0]).toMatchObject({ text: 'z = 1.96', font: font(11, '#52514e') });
    expect(ceci.layout.margin.t).toBe(24);
    expect(ceci.layout.yaxis.tickfont).toEqual(font(11, '#0b0b0b'));
    expect(ceci.layout.xaxis.tickfont).toEqual(font(11, '#0b0b0b'));

    const subtitle = within(card('CECI by pathway')).getByText(/dotted line marks/);
    expect(subtitle).toHaveTextContent('z ≥ 1.96 · other pathways · dotted line marks z = 1.96');
    expect(Array.from(subtitle.querySelectorAll('span')).map((s) => s.style.backgroundColor)).toEqual([
      'rgb(42, 120, 214)',
      'rgb(158, 197, 244)',
    ]);

    const drawer = openFormat('CECI by pathway', 'CECI by pathway');
    expect(targetOptions(drawer)).toEqual(['Chart title', 'Axis titles', 'Tick labels', 'Threshold label']);
    expect(within(drawer).getByLabelText('Significant (z ≥ 1.96)')).toHaveValue('#2a78d6');
    fireEvent.change(within(drawer).getByLabelText('Select text to edit'), { target: { value: 'labels' } });
    fireEvent.change(within(drawer).getByLabelText('Font size'), { target: { value: '20' } });
    fireEvent.change(within(drawer).getByLabelText('Other pathways'), { target: { value: '#cccccc' } });
    settle();
    const edited = lastFigure(isCeci);
    expect(edited.layout.annotations[0].font).toEqual(font(20, '#52514e'));
    expect(edited.layout.margin.t).toBe(36); // the label's margin grows with it
    expect(edited.data[0].marker.color).toEqual(['#2a78d6', '#cccccc']);
    fireEvent.click(within(drawer).getByRole('button', { name: /Reset to defaults/ }));
  });
});

describe('Pathway ↔ pathway (#16, #23)', () => {
  beforeEach(() => {
    mockToolStates.compare = { a: ['a'], b: ['b'] };
  });

  const venn = () => screen.getByRole('img', { name: /^Venn diagram/ });

  it('draws the Venn diagram with its set names inside the SVG, at an explicit size', () => {
    render(<CompareSetsPanel />);
    const svg = venn();
    expect(svg).toHaveAttribute('width', '520');
    expect(svg).toHaveAttribute('height', '301');
    expect(svg).toHaveAttribute('viewBox', '0 0 520 301');
    expect(svg).toHaveAttribute('font-family', ARIAL);
    expect(svg.parentElement?.children).toHaveLength(1); // no HTML legend below it any more

    const texts = Array.from(svg.querySelectorAll('text'));
    // Inflammation: 4 of its own, Tnf shared; Housekeeping: 3 of its own.
    expect(texts.map((t) => t.textContent)).toEqual(['4', '1', '3', 'Inflammation', '5', 'Housekeeping', '4']);
    for (const count of texts.slice(0, 3)) {
      expect(count).toHaveAttribute('font-size', '20');
      expect(count).toHaveAttribute('font-weight', '600');
      expect(count).toHaveAttribute('fill', '#0b0b0b');
      expect(count).toHaveAttribute('font-family', ARIAL);
    }
    expect(texts[3]).toHaveAttribute('font-size', '13');
    expect(texts[3]).toHaveAttribute('fill', '#334155');
    expect(texts[4]).toHaveAttribute('fill', '#667180'); // the size, a lighter shade of the name
    const circles = Array.from(svg.querySelectorAll('circle')).map((c) => c.getAttribute('stroke'));
    expect(circles).toEqual(['#2a78d6', '#eb6834', '#2a78d6', '#eb6834']);
  });

  it('saves the Venn diagram from its Export menu and its Format drawer', async () => {
    render(<CompareSetsPanel />);
    const overlap = card('Overlap');
    fireEvent.click(within(overlap).getByRole('button', { name: /Export/ }));
    expect(within(overlap).getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'PNG image3× resolution',
      'SVG vectorfor papers',
      'PDF documentvector',
    ]);
    await act(async () => {
      fireEvent.click(within(overlap).getByRole('menuitem', { name: /SVG vector/ }));
    });
    expect(exportSvgElement).toHaveBeenLastCalledWith(venn(), 'svg', 'ivcca_pathway_overlap');

    const drawer = openFormat('Overlap', 'Overlap');
    expect(targetOptions(drawer)).toEqual(['Chart title', 'Counts', 'Set names']);
    await act(async () => {
      fireEvent.click(within(drawer).getByRole('button', { name: 'Save as PDF' }));
    });
    expect(exportSvgElement).toHaveBeenLastCalledWith(venn(), 'pdf', 'ivcca_pathway_overlap');
  });

  it('draws the title, colours and text sizes chosen in the Format drawer into the SVG', () => {
    jest.useFakeTimers();
    render(<CompareSetsPanel />);
    const drawer = openFormat('Overlap', 'Overlap');
    fireEvent.click(within(drawer).getByLabelText('Show title in chart'));
    fireEvent.change(within(drawer).getByLabelText('Set A'), { target: { value: '#00aa00' } });
    settle();
    const svg = venn();
    expect(svg).toHaveAttribute('height', String(301 + 34));
    const title = svg.querySelector('text') as SVGTextElement;
    expect(title).toHaveTextContent('Overlap of Inflammation and Housekeeping');
    expect(title).toHaveAttribute('font-weight', '700');
    expect(title).toHaveAttribute('x', '20');
    expect(svg.querySelector('circle')).toHaveAttribute('stroke', '#00aa00');

    fireEvent.change(within(drawer).getByLabelText('Select text to edit'), { target: { value: 'legend' } });
    fireEvent.change(within(drawer).getByLabelText('Font size'), { target: { value: '16' } });
    fireEvent.change(within(drawer).getByLabelText('Font character'), { target: { value: 'Georgia' } });
    settle();
    const name = Array.from(venn().querySelectorAll('text')).find((t) => t.textContent === 'Inflammation');
    expect(name).toHaveAttribute('font-size', '16');
    expect(name).toHaveAttribute('font-family', 'Georgia, "Times New Roman", serif');
    fireEvent.click(within(drawer).getByRole('button', { name: /Reset to defaults/ }));
    expect(venn()).toHaveAttribute('height', '301');
  });

  it('draws the cross-correlation heatmap with titled axes', () => {
    render(<CompareSetsPanel />);
    const heatmap = lastFigure(isHeatmap);
    expect(heatmap.layout.xaxis.title).toEqual({ text: 'Housekeeping', font: font(12, '#52514e') });
    expect(heatmap.layout.yaxis.title).toEqual({ text: 'Inflammation', font: font(12, '#52514e') });
    expect(heatmap.layout.xaxis.tickfont).toEqual(font(10, '#0b0b0b'));
    expect(heatmap.data[0].colorbar.tickfont).toEqual(font(12, '#0b0b0b'));
    const drawer = openFormat('Cross-correlation · Inflammation (rows) × Housekeeping (columns)', 'Cross-correlation');
    expect(targetOptions(drawer)).toEqual(['Chart title', 'Axis titles', 'Gene labels', 'Colour bar']);
  });
});

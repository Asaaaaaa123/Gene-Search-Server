import '@testing-library/jest-dom'; // matcher types (jest.setup.js loads the matchers)
import { useEffect, type ComponentProps } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { titleBandHeight, defaultChartFormat, type ChartFormatSpec } from '@/components/charts/format';
import { useChartFormat } from '@/components/charts/useChartFormat';
import { EmbeddingScatter, SCATTER_SPECS, SCREE_SPEC, ScreePlot } from '../panels/EmbeddingPanel';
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

const lastFigure = () => mockFigures[mockFigures.length - 1];
const ARIAL = 'Arial, Helvetica, sans-serif';

const MATRIX = { genes: ['Ptgs2', 'Il6', 'Tnf', 'Cxcl1'], n: 4 } as unknown as MatrixData;
type Result = ComponentProps<typeof EmbeddingScatter>['result'];
const RESULT_3D: Result = {
  scores: [
    [0, 0, 0],
    [1, 2, 3],
    [2, 1, 0],
    [3, 0, 1],
  ],
  dims: 3,
  clusters: null,
  explained: [0.5, 0.3, 0.15, 0.05],
  cumulative: [0.5, 0.8, 0.95, 1],
};
const RESULT_2D: Result = {
  scores: [
    [0, 0],
    [1, 2],
    [2, 1],
    [3, 0],
  ],
  dims: 2,
  clusters: 2,
  assignments: { 1: ['Ptgs2', 'Il6'], 2: ['Tnf', 'Cxcl1'] },
};

/** Formats are shared per chart id for the whole page: every test starts from the defaults. */
function Reset({ spec }: { spec: ChartFormatSpec }) {
  const { reset } = useChartFormat(spec);
  useEffect(() => reset(), [reset]);
  return null;
}

beforeEach(() => {
  jest.useFakeTimers();
  window.localStorage.clear();
  render(
    <>
      <Reset spec={SCATTER_SPECS.pca} />
      <Reset spec={SCATTER_SPECS.tsne} />
      <Reset spec={SCREE_SPEC} />
    </>,
  ).unmount();
  mockFigures.length = 0;
});

afterEach(() => {
  jest.useRealTimers();
});

/** Opens the chart's Format drawer. */
function openFormat() {
  fireEvent.click(screen.getByRole('button', { name: 'Format' }));
  return screen.getByRole('dialog');
}

/** Edits reach the chart after 150 ms. */
function settle() {
  act(() => {
    jest.advanceTimersByTime(200);
  });
}

describe('PCA / t-SNE scatter format (#10, #11)', () => {
  it('draws the 3D view as before, with 3D ticks now like 2D (11 px #52514e)', () => {
    render(<EmbeddingScatter kind="pca" matrix={MATRIX} result={RESULT_3D} highlight={1} height={500} />);
    const { data, layout } = lastFigure();

    expect(data[0]).toMatchObject({ type: 'scatter3d', name: 'Genes', marker: { color: '#2a78d6' } });
    // highlighted gene: 13 px near-black label
    expect(data[1].textfont).toEqual({ family: ARIAL, size: 13, color: '#0b0b0b' });
    for (const axis of ['xaxis', 'yaxis', 'zaxis']) {
      expect(layout.scene[axis].tickfont).toEqual({ family: ARIAL, size: 11, color: '#52514e' });
      expect(layout.scene[axis].title.font).toEqual({ family: ARIAL, size: 12, color: '#52514e' });
    }
    expect(layout.scene.xaxis.title.text).toBe('PC1 (50.0%)');
    expect(layout.scene.camera).toEqual({ eye: { x: 1.45, y: 1.45, z: 1.1 } });
    expect(layout.legend).toMatchObject({ x: 0, y: 1, font: { family: ARIAL, size: 12, color: '#52514e' } });
    expect(layout.margin).toEqual({ l: 0, r: 0, t: 0, b: 0 });
    expect(layout.title).toBeUndefined();
    expect(layout.height).toBe(500);
    expect(typeof layout.uirevision).toBe('number');
  });

  it('keeps the camera (uirevision) through font and colour changes, and resets it for new data', () => {
    const { rerender } = render(<EmbeddingScatter kind="pca" matrix={MATRIX} result={RESULT_3D} highlight={null} height={500} />);
    const first = lastFigure();
    const drawer = openFormat();
    expect(drawer).toHaveAccessibleName('Format · PCA scatter plot');

    fireEvent.change(within(drawer).getByLabelText('Select text to edit'), { target: { value: 'ticks' } });
    fireEvent.change(within(drawer).getByLabelText('Font size'), { target: { value: '15' } });
    settle();
    const second = lastFigure();
    expect(second.layout.scene.xaxis.tickfont.size).toBe(15);
    // Each figure gets its own copies of the traces; the same arrays show the traces were not rebuilt.
    expect(second.data[0].x).toBe(first.data[0].x);
    expect(second.layout.uirevision).toBe(first.layout.uirevision);

    fireEvent.change(within(drawer).getByLabelText('Points (no clusters)'), { target: { value: '#ff0000' } });
    settle();
    const third = lastFigure();
    expect(third.data[0].marker.color).toBe('#ff0000');
    expect(third.layout.uirevision).toBe(first.layout.uirevision); // a colour is a format change too

    rerender(<EmbeddingScatter kind="pca" matrix={MATRIX} result={{ ...RESULT_3D }} highlight={null} height={500} />);
    expect(lastFigure().layout.uirevision).not.toBe(first.layout.uirevision); // new result: fresh view
  });

  it('draws an in-chart title into the 3D view above the scene', () => {
    render(<EmbeddingScatter kind="pca" matrix={MATRIX} result={RESULT_3D} highlight={null} height={500} />);
    const drawer = openFormat();
    fireEvent.click(within(drawer).getByLabelText('Show title in chart'));
    settle();
    const { layout } = lastFigure();
    const band = titleBandHeight(SCATTER_SPECS.pca, { ...defaultChartFormat(SCATTER_SPECS.pca), showTitle: true });
    expect(layout.title).toMatchObject({ text: '<b>PCA 3D · 4 genes</b>', font: { family: ARIAL, size: 14, color: '#0b0b0b' } });
    expect(layout.height).toBe(500 + band);
    // the scene keeps its height; the title starts 8 px in (16 px from the card edge, as the card title)
    expect(layout.margin).toEqual({ l: 8, r: 0, t: band, b: 0 });
  });

  it('colours unclustered points only, and keeps a 2D legend below the in-chart title', () => {
    render(<EmbeddingScatter kind="tsne" matrix={MATRIX} result={RESULT_2D} highlight={null} height={500} />);
    let { data, layout } = lastFigure();
    expect(data.map((trace) => trace.marker.color)).toEqual(['#2a78d6', '#eb6834']); // cluster colours
    expect(layout.legend).toMatchObject({ orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom' });
    expect(layout.legend.yref).toBeUndefined();
    expect(layout.xaxis.tickfont).toEqual({ family: ARIAL, size: 11, color: '#52514e' });

    const drawer = openFormat();
    expect(drawer).toHaveAccessibleName('Format · t-SNE scatter plot');
    fireEvent.change(within(drawer).getByLabelText('Points (no clusters)'), { target: { value: '#00aa00' } });
    fireEvent.click(within(drawer).getByLabelText('Show title in chart'));
    settle();
    ({ data, layout } = lastFigure());
    expect(data.map((trace) => trace.marker.color)).toEqual(['#2a78d6', '#eb6834']); // clusters unchanged
    const band = layout.height - 500;
    expect(band).toBeGreaterThan(0);
    expect(layout.title.text).toBe('<b>t-SNE 2D · 4 genes</b>');
    expect(layout.margin.t).toBe(16 + band);
    // anchored to the chart just below the title band (Plotly keeps the plot area below the legend)
    expect(layout.legend).toMatchObject({
      orientation: 'h',
      x: 0,
      yref: 'container',
      yanchor: 'top',
      y: 1 - (band + 4) / (500 + band),
    });
  });
});

describe('Scree plot format (#12)', () => {
  const explained = [0.4, 0.3, 0.2, 0.1];
  const cumulative = [0.4, 0.7, 0.9, 1];

  it('draws as before by default, and keeps its figure while nothing changes', () => {
    const { rerender } = render(<ScreePlot explained={explained} cumulative={cumulative} />);
    const first = lastFigure();
    expect(first.data[0]).toMatchObject({ type: 'bar', marker: { color: '#2a78d6' } });
    expect(first.data[1]).toMatchObject({
      type: 'scatter',
      line: { color: '#eb6834', width: 2 },
      marker: { color: '#eb6834', size: 7, line: { color: '#ffffff', width: 1.5 } },
    });
    expect(first.layout.legend).toMatchObject({ orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom' });
    expect(first.layout.xaxis.title.font).toEqual({ family: ARIAL, size: 12, color: '#52514e' });
    expect(first.layout.yaxis.tickfont).toEqual({ family: ARIAL, size: 11, color: '#52514e' });
    expect(first.layout.height).toBe(300);

    rerender(<ScreePlot explained={explained} cumulative={cumulative} />);
    expect(lastFigure().data).toBe(first.data);
    expect(lastFigure().layout).toBe(first.layout);
  });

  it('recolours bars and line without losing the zoom, and draws the title above the legend', () => {
    render(<ScreePlot explained={explained} cumulative={cumulative} />);
    const first = lastFigure();
    const drawer = openFormat();
    expect(drawer).toHaveAccessibleName('Format · Scree plot');
    fireEvent.change(within(drawer).getByLabelText('Bars'), { target: { value: '#111111' } });
    fireEvent.change(within(drawer).getByLabelText('Cumulative line'), { target: { value: '#222222' } });
    fireEvent.click(within(drawer).getByLabelText('Show title in chart'));
    settle();
    const { data, layout } = lastFigure();
    expect(data[0].marker.color).toBe('#111111');
    expect(data[1].line.color).toBe('#222222');
    expect(data[1].marker.color).toBe('#222222');
    expect(layout.uirevision).toBe(first.layout.uirevision);
    const band = layout.height - 300;
    expect(layout.title.text).toBe('<b>Scree plot</b>');
    expect(layout.legend).toMatchObject({ yref: 'container', yanchor: 'top', y: 1 - (band + 4) / (300 + band) });
  });

  it('saves PNG, PDF and SVG from the drawer through the chart’s own export, and shows failures', async () => {
    render(<ScreePlot explained={explained} cumulative={cumulative} />);
    const drawer = openFormat();
    expect(within(drawer).getAllByRole('button', { name: /^Save as/ }).map((b) => b.textContent)).toEqual([
      'PNG',
      'PDF',
      'SVG',
    ]);
    // the recorded chart never finishes drawing, so the export reports it
    await act(async () => {
      fireEvent.click(within(drawer).getByRole('button', { name: 'Save as PDF' }));
    });
    expect(within(drawer).getByRole('alert')).toHaveTextContent(
      'Could not save the PDF: The chart has not finished drawing yet.',
    );
  });
});

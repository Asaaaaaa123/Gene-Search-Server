import '@testing-library/jest-dom'; // matcher types (jest.setup.js loads the matchers)
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { CountPerMousePanel, type OrganRow } from '../CountPerMouse';
import { COUNT_PER_MOUSE_SPEC } from '../chartSpecs';
import { chartFormatStorageKey } from '@/components/charts/format';
import { useChartFormat } from '@/components/charts/useChartFormat';
import { exportPlotlyFigure } from '@/components/charts/export';

type PlotProps = {
  data: Array<Record<string, any>>;
  layout: Record<string, any>;
  onInitialized?: (figure: unknown, gd: HTMLElement) => void;
};

/** Props of every Plotly render (react-plotly is replaced by a stand-in that records them). */
const mockPlotProps: PlotProps[] = [];

jest.mock('next/dynamic', () => ({
  __esModule: true,
  default: () => {
    const React = jest.requireActual<typeof import('react')>('react');
    return function MockPlot(props: PlotProps) {
      mockPlotProps.push(props);
      const ref = React.useRef<HTMLDivElement>(null);
      React.useEffect(() => {
        if (ref.current) props.onInitialized?.({}, ref.current);
      });
      return React.createElement('div', { ref, 'data-testid': 'plot' });
    };
  },
}));

jest.mock('@/components/charts/export', () => ({
  ...jest.requireActual('@/components/charts/export'),
  exportPlotlyFigure: jest.fn(() => Promise.resolve()),
}));

const ARIAL = 'Arial, Helvetica, sans-serif';
const STATS_LIVER = 'Fold change 1.256 · P-value 0.010 · FDR 0.200';

const counts = (group: string, values: number[]) =>
  values.map((count, i) => ({ group, mouse: `m${i + 1}`, count }));

const RESULTS: OrganRow[] = [
  {
    organ: 'Liver',
    gene_symbol: 'Ptgs2',
    p_value: '0.01',
    fdr_step_up: '0.2',
    fold_change: '1.25633',
    mouse_counts: [...counts('control', [10, 12, 11]), ...counts('10mg', [20, 22])],
  },
  {
    organ: 'Heart',
    gene_symbol: 'Ptgs2',
    p_value: '0.5',
    fdr_step_up: '0.9',
    fold_change: '-1.1',
    mouse_counts: [...counts('control', [5, 6]), ...counts('10mg', [7, 8])],
  },
];

const lastPlot = () => mockPlotProps[mockPlotProps.length - 1];
const settle = () =>
  act(() => {
    jest.advanceTimersByTime(150);
  });

function openFormat() {
  fireEvent.click(screen.getByRole('button', { name: 'Format' }));
  return screen.getByRole('dialog', { name: 'Format · Count per mouse' });
}

beforeEach(() => {
  jest.useFakeTimers();
  mockPlotProps.length = 0;
  window.localStorage.clear();
});

afterEach(() => {
  // Formats are shared per chart for the whole page (module state): back to the defaults for the next test.
  const { result, unmount } = renderHook(() => useChartFormat(COUNT_PER_MOUSE_SPEC));
  act(() => result.current.reset());
  unmount();
  jest.useRealTimers();
});

describe('CountPerMousePanel format', () => {
  it('draws the chart as before, in Arial', () => {
    render(<CountPerMousePanel results={RESULTS} />);
    const { data, layout } = lastPlot();
    expect(layout.title.text).toBe(
      `<b>Ptgs2</b> · Liver<br><span style="font-size:11px;color:#52514e">${STATS_LIVER}</span>`,
    );
    expect(layout.title.font).toEqual({ family: ARIAL, size: 15, color: '#0b0b0b' });
    expect(layout.title).toMatchObject({ x: 0, xanchor: 'left', y: 0.97, yref: 'container', yanchor: 'top' });
    expect(layout.xaxis.tickfont).toEqual({ family: ARIAL, size: 13, color: '#0b0b0b' }); // group names
    expect(layout.yaxis.tickfont).toEqual({ family: ARIAL, size: 11, color: '#52514e' }); // counts
    expect(layout.yaxis.title).toEqual({ text: 'Count', font: { family: ARIAL, size: 12, color: '#52514e' } });
    expect(layout.font.family).toBe(ARIAL);
    expect(layout.height).toBe(420); // the title is part of the chart: no extra band
    expect(layout.margin).toEqual({ l: 64, r: 16, t: 72, b: 48 });

    expect(data.map((trace) => trace.marker.color)).toEqual(['#2a78d6', '#eb6834']);
    expect(data.map((trace) => trace.line.color)).toEqual(['#2a78d6', '#eb6834']);
    expect(data.map((trace) => trace.fillcolor)).toEqual(['rgba(42, 120, 214, 0.12)', 'rgba(235, 104, 52, 0.12)']);
    expect(data.map((trace) => trace.x[0])).toEqual(['Control (n=3)', '10 mg/kg (n=2)']);
    expect(screen.getByRole('columnheader', { name: 'Control' })).toHaveStyle({ color: '#2a78d6' });
    expect(screen.getByRole('columnheader', { name: '10 mg/kg' })).toHaveStyle({ color: '#eb6834' });
  });

  it('has a Format button left of Export that opens the chart’s own text elements', () => {
    render(<CountPerMousePanel results={RESULTS} />);
    const format = screen.getByRole('button', { name: 'Format' });
    const exportButton = screen.getByRole('button', { name: /Export/ });
    expect(format.compareDocumentPosition(exportButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const dialog = openFormat();
    expect(format).toHaveAttribute('aria-expanded', 'true');
    const targets = within(within(dialog).getByLabelText('Select text to edit')).getAllByRole('option');
    expect(targets.map((option) => option.textContent)).toEqual(['Chart title', 'Axis titles', 'Tick labels', 'Group labels']);
    expect((within(dialog).getByLabelText('Title text') as HTMLInputElement).value).toBe('Ptgs2 · Liver');
    expect(within(dialog).queryByLabelText('Show title in chart')).toBeNull(); // the chart always has its title
  });

  it('colours the boxes, dots and table headers from the format', () => {
    render(<CountPerMousePanel results={RESULTS} />);
    const dialog = openFormat();
    fireEvent.change(within(dialog).getByLabelText('Control'), { target: { value: '#00aa00' } });
    fireEvent.change(within(dialog).getByLabelText('10 mg/kg'), { target: { value: '#aa00aa' } });
    expect(lastPlot().data[0].marker.color).toBe('#2a78d6'); // after the 150 ms delay
    settle();
    const { data } = lastPlot();
    expect(data.map((trace) => trace.marker.color)).toEqual(['#00aa00', '#aa00aa']);
    expect(data[0].fillcolor).toBe('rgba(0, 170, 0, 0.12)');
    expect(screen.getByRole('columnheader', { name: 'Control' })).toHaveStyle({ color: '#00aa00' });
    expect(screen.getByRole('columnheader', { name: '10 mg/kg' })).toHaveStyle({ color: '#aa00aa' });

    act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(JSON.parse(window.localStorage.getItem(chartFormatStorageKey('chemotox.count-per-mouse')) ?? '{}')).toMatchObject(
      { colors: { control: '#00aa00', '10mg': '#aa00aa' } },
    );
  });

  it('replaces the first title line only, for this organ, and sizes the statistics from the title', () => {
    render(<CountPerMousePanel results={RESULTS} />);
    const dialog = openFormat();
    const uirevision = lastPlot().layout.uirevision;
    const titleText = within(dialog).getByLabelText('Title text');
    fireEvent.focus(titleText);
    fireEvent.change(titleText, { target: { value: 'Ptgs2 <liver>' } });
    fireEvent.blur(titleText);
    fireEvent.change(within(dialog).getByLabelText('Font size'), { target: { value: '20' } });
    fireEvent.change(within(dialog).getByLabelText('Font character'), { target: { value: 'Georgia' } });
    settle();

    let { layout } = lastPlot();
    expect(layout.title.text).toBe(
      `<b>Ptgs2 &lt;liver&gt;</b><br><span style="font-size:15px;color:#52514e">${STATS_LIVER}</span>`,
    );
    expect(layout.title.font).toEqual({ family: 'Georgia, "Times New Roman", serif', size: 20, color: '#0b0b0b' });
    expect(layout.uirevision).toBe(uirevision); // same traces: the zoom is kept

    fireEvent.click(screen.getByRole('radio', { name: 'Heart' }));
    ({ layout } = lastPlot());
    expect(layout.title.text).toBe(
      '<b>Ptgs2</b> · Heart<br><span style="font-size:15px;color:#52514e">Fold change -1.100 · P-value 0.500 · FDR 0.900</span>',
    );
    expect((within(dialog).getByLabelText('Title text') as HTMLInputElement).value).toBe('Ptgs2 · Heart');
  });

  it('styles group labels, counts and the axis title separately', () => {
    render(<CountPerMousePanel results={RESULTS} />);
    const dialog = openFormat();
    const target = within(dialog).getByLabelText('Select text to edit');
    fireEvent.change(target, { target: { value: 'labels' } });
    fireEvent.change(within(dialog).getByLabelText('Font size'), { target: { value: '16' } });
    fireEvent.change(target, { target: { value: 'ticks' } });
    fireEvent.change(within(dialog).getByLabelText('Font size'), { target: { value: '9' } });
    fireEvent.change(target, { target: { value: 'axis' } });
    fireEvent.change(within(dialog).getByLabelText('Font size'), { target: { value: '14' } });
    settle();
    const { layout } = lastPlot();
    expect(layout.xaxis.tickfont.size).toBe(16);
    expect(layout.yaxis.tickfont.size).toBe(9);
    expect(layout.yaxis.title.font.size).toBe(14);
  });

  it('saves from the drawer and from the Export menu, with the same file name', async () => {
    render(<CountPerMousePanel results={RESULTS} />);
    const dialog = openFormat();
    expect(within(dialog).getAllByRole('button', { name: /^Save as/ }).map((b) => b.textContent)).toEqual([
      'PNG',
      'PDF',
      'SVG',
    ]);
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save as PDF' }));
    });
    expect(jest.mocked(exportPlotlyFigure)).toHaveBeenLastCalledWith(
      screen.getByTestId('plot'),
      'pdf',
      'Ptgs2_Liver_count_per_mouse',
    );

    jest.mocked(exportPlotlyFigure).mockRejectedValueOnce(new Error('svg2pdf failed'));
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save as SVG' }));
    });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Could not save the SVG: svg2pdf failed');

    fireEvent.click(screen.getByRole('button', { name: /Export/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: /PNG image/ }));
    });
    expect(jest.mocked(exportPlotlyFigure)).toHaveBeenLastCalledWith(
      screen.getByTestId('plot'),
      'png',
      'Ptgs2_Liver_count_per_mouse',
    );
  });

  it('resets to the defaults', () => {
    render(<CountPerMousePanel results={RESULTS} />);
    const dialog = openFormat();
    fireEvent.change(within(dialog).getByLabelText('Control'), { target: { value: '#00aa00' } });
    settle();
    fireEvent.click(within(dialog).getByRole('button', { name: /Reset to defaults/ }));
    expect(lastPlot().data[0].marker.color).toBe('#2a78d6');
    expect(screen.getByRole('columnheader', { name: 'Control' })).toHaveStyle({ color: '#2a78d6' });
  });
});

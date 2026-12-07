import '@testing-library/jest-dom'; // matcher types (jest.setup.js loads the matchers)
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { ChartFormatPanel, type ChartFormatPanelProps } from '../ChartFormatPanel';
import { CHART_FORMAT_DRAWER_ID, ChartFormatButton, ChartFormatDrawer, useChartFormatDrawer } from '../ChartFormatDrawer';
import { defaultChartFormat, type ChartFormat, type ChartFormatSpec } from '../format';
import { Menu } from '@/components/ivcca/ui';

const SPEC: ChartFormatSpec = {
  id: 'ivcca.heatmap',
  name: 'Heatmap',
  fonts: 'browser',
  targets: ['title', 'ticks', 'legend'],
  targetLabels: { ticks: 'Gene labels', legend: 'Colour bar' },
  title: 'optional',
  autoTickSize: true,
  colors: [
    { key: 'pos', label: 'Positive r', default: '#e34948' },
    { key: 'neg', label: 'Negative r', default: '#2a78d6' },
  ],
  palette: {
    label: 'Colour scale',
    options: [
      { value: 'blue-red', label: 'Blue – red' },
      { value: 'purple-green', label: 'Purple – green' },
    ],
    default: 'blue-red',
  },
  toggles: [{ key: 'clusters', label: 'Colour branches by cluster', default: true }],
  formats: ['png', 'pdf'],
};

function setup(format: Partial<ChartFormat> = {}, props: Partial<ChartFormatPanelProps> = {}) {
  const onChange = jest.fn();
  const onReset = jest.fn();
  const onExport = jest.fn();
  const value = { ...defaultChartFormat(SPEC), ...format };
  render(
    <ChartFormatPanel
      spec={SPEC}
      format={value}
      onChange={onChange}
      onReset={onReset}
      onExport={onExport}
      defaultTitle="Original order · r"
      {...props}
    />,
  );
  const lastChange = (): ChartFormat => onChange.mock.calls[onChange.mock.calls.length - 1][0];
  return { onChange, onReset, onExport, value, lastChange };
}

describe('ChartFormatPanel', () => {
  it('lists only the chart’s own text elements and the browser fonts', () => {
    setup();
    const target = screen.getByLabelText('Select text to edit');
    expect(within(target).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Chart title',
      'Gene labels',
      'Colour bar',
    ]);
    const fonts = within(screen.getByLabelText('Font character')).getAllByRole('option');
    expect(fonts.map((o) => (o as HTMLOptionElement).value)).toEqual([
      'Arial',
      'Helvetica',
      'Times New Roman',
      'Georgia',
      'Courier New',
      'Verdana',
    ]);
  });

  it('changes the selected element and its style', () => {
    const { onChange, lastChange } = setup();
    fireEvent.change(screen.getByLabelText('Select text to edit'), { target: { value: 'legend' } });
    expect(lastChange().selectedTarget).toBe('legend');
    fireEvent.change(screen.getByLabelText('Font character'), { target: { value: 'Georgia' } });
    expect(lastChange().text.title.fontFamily).toBe('Georgia');
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('switches the in-chart title and edits its text', () => {
    const { lastChange } = setup();
    const titleText = screen.getByLabelText('Title text') as HTMLInputElement;
    expect(titleText.value).toBe('Original order · r');
    expect(titleText).toBeDisabled(); // the title is hidden
    fireEvent.click(screen.getByLabelText('Show title in chart'));
    expect(lastChange().showTitle).toBe(true);
  });

  it('stores a custom title against the current default title', () => {
    const { lastChange } = setup({ showTitle: true });
    const titleText = screen.getByLabelText('Title text') as HTMLInputElement;
    fireEvent.focus(titleText);
    fireEvent.change(titleText, { target: { value: 'My heatmap' } });
    expect(lastChange().titles).toEqual({ 'Original order · r': 'My heatmap' });
    // The box may be emptied while typing; that removes the custom title.
    fireEvent.change(titleText, { target: { value: '' } });
    expect(titleText.value).toBe('');
    expect(lastChange().titles).toBeUndefined();
    fireEvent.blur(titleText);
    expect(titleText.value).toBe('Original order · r');
  });

  it('shows a custom title only while it belongs to the chart', () => {
    setup({ showTitle: true, titles: { 'Another title': 'Old gene' } });
    expect((screen.getByLabelText('Title text') as HTMLInputElement).value).toBe('Original order · r');
  });

  it('reads and writes the custom title under the chart’s title key', () => {
    const { lastChange } = setup(
      { showTitle: true, titles: { 'data A|Original order · r': 'Left', 'data B|Original order · r': 'Other' } },
      { titleKey: 'data A|Original order · r' },
    );
    const titleText = screen.getByLabelText('Title text') as HTMLInputElement;
    expect(titleText.value).toBe('Left');
    fireEvent.focus(titleText);
    fireEvent.change(titleText, { target: { value: 'Left 2' } });
    expect(lastChange().titles).toEqual({ 'data B|Original order · r': 'Other', 'data A|Original order · r': 'Left 2' });
  });

  it('shows a notice about the last save', () => {
    setup({}, { notice: 'This PDF holds an image of the chart.' });
    expect(screen.getByRole('status')).toHaveTextContent('This PDF holds an image of the chart.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ends the automatic tick size when a size is set by hand', () => {
    const { lastChange } = setup({ selectedTarget: 'ticks' });
    const auto = screen.getByLabelText('Automatic size (fits the cells)') as HTMLInputElement;
    expect(auto.checked).toBe(true);
    fireEvent.change(screen.getByLabelText('Font size'), { target: { value: '15' } });
    expect(lastChange().text.ticks.fontSize).toBe(15);
    expect(lastChange().autoTickSize).toBe(false);
    expect(screen.queryByLabelText('Show title in chart')).toBeNull();
  });

  it('edits colours, palette and switches', () => {
    const { lastChange } = setup();
    fireEvent.change(screen.getByLabelText('Positive r'), { target: { value: '#00ff00' } });
    expect(lastChange().colors).toEqual({ pos: '#00ff00', neg: '#2a78d6' });
    fireEvent.change(screen.getByLabelText('Colour scale'), { target: { value: 'purple-green' } });
    expect(lastChange().palette).toBe('purple-green');
    fireEvent.click(screen.getByLabelText('Colour branches by cluster'));
    expect(lastChange().toggles).toEqual({ clusters: false });
  });

  it('falls back to the last valid colour when a hex box is left incomplete', () => {
    const { onChange, lastChange } = setup({ colors: { pos: '#12', neg: '#2a78d6' } });
    const picker = screen.getByLabelText('Positive r') as HTMLInputElement;
    expect(picker.value).toBe('#000000'); // a colour input never gets an invalid value
    const hexBox = (value: string) =>
      screen.getAllByDisplayValue(value).find((el) => el.getAttribute('type') === 'text') as HTMLInputElement;
    fireEvent.blur(hexBox('#12'));
    expect(lastChange().colors.pos).toBe('#000000');
    onChange.mockClear();
    fireEvent.blur(hexBox('#2a78d6'));
    expect(onChange).not.toHaveBeenCalled(); // already valid: nothing to do
  });

  it('keeps a colour control on screen while its box is empty', () => {
    setup({ colors: { pos: '', neg: '#2a78d6' } });
    expect(screen.getByLabelText('Positive r')).toBeInTheDocument();
  });

  it('labels the hex boxes and keeps them from squeezing the swatches on narrow screens', () => {
    setup();
    const hex = screen.getByLabelText('Positive r (hex)');
    expect(hex).toHaveValue('#e34948');
    expect(hex).toHaveClass('min-w-0', 'flex-1');
    expect(screen.getByLabelText('Positive r')).toHaveClass('shrink-0', 'w-14');
    expect(screen.getByLabelText('Font color (hex)')).toHaveClass('min-w-0');
  });

  it('offers the chart’s export formats and reports progress', () => {
    const { onExport } = setup({}, { exportNote: 'SVG is not available for this chart.' });
    expect(screen.getByRole('button', { name: 'Save as PNG' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save as SVG' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save as PDF' }));
    expect(onExport).toHaveBeenCalledWith('pdf');
    expect(screen.getByText('SVG is not available for this chart.')).toBeInTheDocument();
  });

  it('disables saving while a file is being saved and shows errors', () => {
    setup({}, { exporting: 'pdf', error: 'Could not save the PDF: failed' });
    const busy = screen.getByRole('button', { name: 'Saving PDF' });
    expect(busy).toHaveTextContent('…');
    expect(busy).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save as PNG' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save the PDF: failed');
  });

  it('shows Apply only for server charts and resets on request', () => {
    const { onReset } = setup();
    expect(screen.queryByRole('button', { name: /Apply changes/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Reset to defaults/ }));
    expect(onReset).toHaveBeenCalled();
  });

  it('applies server charts on request', () => {
    const onApply = jest.fn();
    setup({}, { onApply, applying: true });
    const apply = screen.getByRole('button', { name: /Apply changes/ });
    expect(apply).toBeDisabled();
  });
});

/** A chart card: its Format button and drawer, and its Export menu. */
function Harness({ id, label, chartName }: { id: string; label: string; chartName?: string }) {
  const drawer = useChartFormatDrawer(id);
  return (
    <div data-testid={label}>
      <ChartFormatButton open={drawer.open} onClick={drawer.toggle} chartName={chartName} />
      <Menu label="Export" items={[{ label: 'PNG image', onSelect: () => undefined }]} />
      <ChartFormatDrawer open={drawer.open} onClose={() => drawer.setOpen(false)} title={label}>
        <p>Controls of {label}</p>
      </ChartFormatDrawer>
    </div>
  );
}

describe('ChartFormatButton', () => {
  it('is named after its chart and points at the drawer while it is open', () => {
    render(
      <>
        <Harness id="ivcca.optimal-k.elbow" label="Elbow" chartName="Elbow curve" />
        <Harness id="ivcca.optimal-k.silhouette" label="Silhouette" chartName="Silhouette analysis" />
      </>,
    );
    const elbow = screen.getByRole('button', { name: 'Format Elbow curve' });
    expect(screen.getByRole('button', { name: 'Format Silhouette analysis' })).toBeInTheDocument();
    expect(elbow).toHaveTextContent('Format');
    expect(elbow).not.toHaveAttribute('aria-controls');
    fireEvent.click(elbow);
    expect(elbow).toHaveAttribute('aria-controls', CHART_FORMAT_DRAWER_ID);
    expect(screen.getByRole('dialog')).toHaveAttribute('id', CHART_FORMAT_DRAWER_ID);
    fireEvent.click(elbow);
  });
});

describe('ChartFormatDrawer on wide screens', () => {
  /** The (only) media query the drawers ask for; the tests set whether it matches. */
  const query = {
    matches: false,
    media: '(min-width: 80rem)',
    listeners: new Set<() => void>(),
    addEventListener(_type: string, listener: () => void) {
      this.listeners.add(listener);
    },
    removeEventListener(_type: string, listener: () => void) {
      this.listeners.delete(listener);
    },
    change(matches: boolean) {
      this.matches = matches;
      act(() => this.listeners.forEach((listener) => listener()));
    },
  };
  let resizes = 0;
  const countResize = () => {
    resizes += 1;
  };

  beforeAll(() => {
    window.matchMedia = jest.fn(() => query as unknown as MediaQueryList);
    window.addEventListener('resize', countResize);
  });

  afterAll(() => {
    query.matches = false;
    delete (window as { matchMedia?: unknown }).matchMedia;
    window.removeEventListener('resize', countResize);
  });

  beforeEach(() => {
    resizes = 0;
    query.matches = false;
    document.body.style.paddingRight = '';
  });

  it('moves the page aside while a drawer is open from 1280 px up, and gives it back', () => {
    query.matches = true;
    document.body.style.paddingRight = '3px'; // the page's own value comes back
    render(
      <>
        <Harness id="ivcca.pca.scatter" label="PCA" />
        <Harness id="ivcca.pca.scree" label="Scree" />
      </>,
    );
    const formatButton = (label: string) => within(screen.getByTestId(label)).getByRole('button', { name: 'Format' });
    fireEvent.click(formatButton('PCA'));
    expect(document.body.style.paddingRight).toBe('22rem');
    expect(resizes).toBe(1); // charts that follow the window measure themselves again
    expect(screen.getByRole('dialog')).toHaveClass('xl:top-16'); // below the site navbar
    fireEvent.click(formatButton('Scree')); // another chart's drawer: the page stays as it is
    expect(document.body.style.paddingRight).toBe('22rem');
    expect(resizes).toBe(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.body.style.paddingRight).toBe('3px');
    expect(resizes).toBe(2);
    expect(query.listeners.size).toBe(0);
  });

  it('lies over the page on smaller screens, and follows the width while open', () => {
    render(<Harness id="ivcca.distribution" label="Distribution" />);
    fireEvent.click(within(screen.getByTestId('Distribution')).getByRole('button', { name: 'Format' }));
    expect(document.body.style.paddingRight).toBe('');
    expect(resizes).toBe(0);
    query.change(true);
    expect(document.body.style.paddingRight).toBe('22rem');
    expect(resizes).toBe(1);
    query.change(false);
    expect(document.body.style.paddingRight).toBe('');
    expect(resizes).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Close format panel' }));
    expect(resizes).toBe(2);
  });

  it('gives the page back when the chart with the open drawer goes away', () => {
    query.matches = true;
    const { rerender } = render(<Harness id="ivcca.dendrogram" label="Dendrogram" />);
    fireEvent.click(within(screen.getByTestId('Dendrogram')).getByRole('button', { name: 'Format' }));
    expect(document.body.style.paddingRight).toBe('22rem');
    act(() => rerender(<p>Another tool</p>));
    expect(document.body.style.paddingRight).toBe('');
    expect(resizes).toBe(2);
  });
});

describe('ChartFormatDrawer', () => {
  const formatButton = (label: string) => within(screen.getByTestId(label)).getByRole('button', { name: 'Format' });
  /** A real click focuses the button before it acts (fireEvent.click alone does not). */
  const clickFormat = (label: string) => {
    act(() => formatButton(label).focus());
    fireEvent.click(formatButton(label));
  };

  it('opens one drawer at a time, even for charts sharing an id', () => {
    render(
      <>
        <Harness id="ivcca.heatmap" label="Main heatmap" />
        <Harness id="ivcca.heatmap" label="Left heatmap" />
      </>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(formatButton('Main heatmap'));
    expect(screen.getByRole('dialog', { name: 'Format · Main heatmap' })).toBeInTheDocument();
    expect(formatButton('Main heatmap')).toHaveAttribute('aria-expanded', 'true');

    fireEvent.click(formatButton('Left heatmap'));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'Format · Left heatmap' })).toBeInTheDocument();
    expect(formatButton('Main heatmap')).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(formatButton('Left heatmap'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes with Esc and with its close button, without a backdrop', () => {
    render(<Harness id="ivcca.distribution" label="Distribution" />);
    fireEvent.click(formatButton('Distribution'));
    const dialog = screen.getByRole('dialog');
    expect(dialog.parentElement).toBe(document.body); // portalled, nothing covers the chart
    expect(dialog).toHaveTextContent('Controls of Distribution');
    // Above the site navbar (z-50), below the workspace's modal help and activity drawers (z-[70]).
    expect(dialog).toHaveClass('z-[60]');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(formatButton('Distribution'));
    fireEvent.click(screen.getByRole('button', { name: 'Close format panel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('returns focus to the Format button of the drawer that closes, also after switching drawers', () => {
    render(
      <>
        <Harness id="ivcca.pca.scatter" label="PCA" />
        <Harness id="ivcca.pca.scree" label="Scree" />
      </>,
    );
    clickFormat('PCA');
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Format · PCA' }));
    clickFormat('Scree');
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Format · Scree' }));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(formatButton('Scree'));

    clickFormat('PCA');
    fireEvent.click(screen.getByRole('button', { name: 'Close format panel' }));
    expect(document.activeElement).toBe(formatButton('PCA'));

    // Safari does not focus a clicked button: focus must not jump to the other chart's Format button.
    clickFormat('PCA');
    fireEvent.click(formatButton('Scree'));
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Format · Scree' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).not.toBe(formatButton('PCA'));
  });

  it('leaves focus where the user moved it', () => {
    render(
      <>
        <Harness id="ivcca.network.2d" label="Network" />
        <input aria-label="Gene" />
      </>,
    );
    clickFormat('Network');
    const gene = screen.getByLabelText('Gene');
    act(() => gene.focus());
    fireEvent.keyDown(gene, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(gene);
  });

  it('lets Esc close an open menu or modal first', () => {
    const { rerender } = render(<Harness id="ivcca.ceci" label="CECI" />);
    fireEvent.click(formatButton('CECI'));
    fireEvent.click(within(screen.getByTestId('CECI')).getByRole('button', { name: /Export/ }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Format · CECI' })).toBeInTheDocument();

    // A modal opened over the drawer (e.g. the workspace's help) takes the Esc as well.
    rerender(
      <>
        <Harness id="ivcca.ceci" label="CECI" />
        <div role="dialog" aria-modal="true" aria-label="Help" />
      </>,
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Format · CECI' })).toBeInTheDocument();
    rerender(<Harness id="ivcca.ceci" label="CECI" />);

    // Esc that ends an IME composition (e.g. typing a title in Chinese) is not meant for the drawer.
    fireEvent.keyDown(document, { key: 'Escape', isComposing: true });
    expect(screen.getByRole('dialog', { name: 'Format · CECI' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes when the chart that opened it goes away', () => {
    const { rerender } = render(<Harness id="ivcca.pca.scree" label="Scree" />);
    fireEvent.click(formatButton('Scree'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    act(() => rerender(<p>Another tool</p>));
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<Harness id="ivcca.pca.scree" label="Scree" />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

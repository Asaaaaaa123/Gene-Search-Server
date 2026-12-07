import '@testing-library/jest-dom'; // matcher types (jest.setup.js loads the matchers)
import { act, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import GeneSearch from '../page';
import { downloadChartFromBase64 } from '@/lib/chart-style';
import { useChartFormat } from '@/components/charts/useChartFormat';
import { FOLD_CHANGE_SPEC, LSMEAN_10MGKG_SPEC, LSMEAN_CONTROL_SPEC } from '@/components/chemotox/chartSpecs';

jest.mock('@/components/platform/PlatformPage', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    PlatformPage: ({ children, headerRight }: { children: React.ReactNode; headerRight?: React.ReactNode }) =>
      React.createElement('div', null, headerRight, children),
  };
});
jest.mock('@/components/chemotox/CountPerMouse', () => ({ CountPerMousePanel: () => null }));
jest.mock('@/lib/chart-style', () => ({
  ...jest.requireActual('@/lib/chart-style'),
  downloadChartFromBase64: jest.fn(),
}));

const PNG = 'iVBORw0KGgoAAAANSUhEUg==';
const ROW = {
  organ: 'Liver',
  gene_symbol: 'Ptgs2',
  gene_name: 'prostaglandin-endoperoxide synthase 2',
  p_value: '0.01',
  fdr_step_up: '0.2',
  ratio: '1.2',
  fold_change: '1.25',
  lsmean_10mgkg: '5',
  lsmean_control: '4',
  mouse_counts: null,
};

type Reply = { status?: number; body?: unknown } | Error | Promise<{ status?: number; body?: unknown }>;
/** Chart requests made, and the replies the next chart requests get (default: a PNG). */
let chartUrls: URL[] = [];
let chartReplies: Reply[] = [];

function respond(reply: { status?: number; body?: unknown }) {
  const status = reply.status ?? 200;
  return { ok: status >= 200 && status < 300, status, json: async () => reply.body };
}

const fetchMock = jest.fn(async (input: string) => {
  const url = new URL(input, 'http://localhost');
  if (url.pathname === '/api/health') return respond({ body: { status: 'ok' } });
  if (url.pathname === '/api/gene/symbol/search') {
    return respond({ body: { gene_symbol: url.searchParams.get('gene_symbol'), data: [ROW] } });
  }
  chartUrls.push(url);
  const reply = chartReplies.shift() ?? {
    body: { gene_symbol: url.searchParams.get('gene_symbol'), image_base64: PNG, format: 'png', media_type: 'image/png' },
  };
  if (reply instanceof Error) throw reply;
  return respond(await reply);
});

const lastChart = () => chartUrls[chartUrls.length - 1];
const params = (url: URL) => Object.fromEntries(url.searchParams.entries());
const textStyles = (url: URL) => JSON.parse(url.searchParams.get('text_styles') ?? '{}');

async function click(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element);
  });
}

async function searchFor(gene: string) {
  fireEvent.change(screen.getByLabelText('Gene Symbol'), { target: { value: gene } });
  await click(screen.getByRole('button', { name: 'Search Gene' }));
}

/** The panel beside the drawn chart (Appearance, Apply changes, Save chart). */
const panel = () => screen.getByRole('complementary');

beforeAll(() => {
  global.fetch = fetchMock as unknown as typeof fetch;
});

beforeEach(async () => {
  chartUrls = [];
  chartReplies = [];
  window.localStorage.clear();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await act(async () => {
    render(<GeneSearch />);
  });
  await searchFor('Ptgs2');
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.mocked(downloadChartFromBase64).mockClear();
  // Chart formats are shared for the whole page (module state): back to the defaults for the next test.
  for (const spec of [FOLD_CHANGE_SPEC, LSMEAN_CONTROL_SPEC, LSMEAN_10MGKG_SPEC]) {
    const { result, unmount } = renderHook(() => useChartFormat(spec));
    act(() => result.current.reset());
    unmount();
  }
});

describe('ChemoTox Explore server charts', () => {
  it('draws a chart as a PNG with its default look and shows the Appearance panel', async () => {
    await click(screen.getByRole('button', { name: 'Show Fold Change' }));
    expect(lastChart().pathname).toBe('/api/gene/symbol/showFoldChange');
    expect(params(lastChart())).toEqual({
      gene_symbol: 'Ptgs2',
      text_styles: expect.any(String),
      bar_color: '#0000ff',
      bar_color_negative: '#ff0000',
      chart_format: 'png',
    });
    expect(textStyles(lastChart()).title).toEqual({ font_family: 'DejaVu Sans', font_size: 12, font_color: '#000000' });

    expect(screen.getByRole('heading', { name: 'Fold Change for Ptgs2' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Fold Change for Ptgs2' })).toHaveAttribute('src', `data:image/png;base64,${PNG}`);
    expect(within(panel()).getByLabelText('Up-regulated bars')).toBeInTheDocument();
    expect(within(panel()).getByLabelText('Down-regulated bars')).toBeInTheDocument();
    expect((within(panel()).getByLabelText('Title text') as HTMLInputElement).value).toBe('Fold Change for Ptgs2');
    const fonts = within(within(panel()).getByLabelText('Font character')).getAllByRole('option');
    expect(fonts.map((option) => (option as HTMLOptionElement).value)).toEqual([
      'DejaVu Sans',
      'DejaVu Serif',
      'DejaVu Sans Mono',
      'STIXGeneral',
    ]);
  });

  it('encodes the gene name in the chart request', async () => {
    await searchFor('  A&B #1+2 ');
    await click(screen.getByRole('button', { name: 'Show LSmean (Control)' }));
    expect(lastChart().search).toMatch(/^\?gene_symbol=A%26B\+%231%2B2&/);
    expect(lastChart().searchParams.get('gene_symbol')).toBe('A&B #1+2');
    expect(lastChart().searchParams.get('bar_color')).toBe('#0000ff');
    expect(lastChart().searchParams.has('bar_color_negative')).toBe(false);
  });

  it('applies the edited format at once, to the drawn chart and gene (not the search box)', async () => {
    await click(screen.getByRole('button', { name: 'Show LSmean (10mg/kg)' }));
    fireEvent.change(screen.getByLabelText('Gene Symbol'), { target: { value: 'Xpo7' } });

    fireEvent.change(within(panel()).getByLabelText('Font size'), { target: { value: '18' } });
    fireEvent.change(within(panel()).getByLabelText('Bar colour'), { target: { value: '#123456' } });
    const titleText = within(panel()).getByLabelText('Title text');
    fireEvent.focus(titleText);
    fireEvent.change(titleText, { target: { value: 'Ptgs2 in 10 mg/kg $ 100%' } });
    // No wait for the 150 ms delay: Apply reads what the panel shows.
    await click(within(panel()).getByRole('button', { name: /Apply changes/ }));

    expect(lastChart().pathname).toBe('/api/gene/symbol/showLSMeanTenMgKg');
    expect(params(lastChart())).toMatchObject({
      gene_symbol: 'Ptgs2',
      bar_color: '#123456',
      chart_title_override: 'Ptgs2 in 10 mg/kg $ 100%',
      chart_format: 'png',
    });
    expect(textStyles(lastChart()).title.font_size).toBe(18);
    expect(screen.getByRole('heading', { name: 'LSmean(10mg/kg) for Ptgs2' })).toBeInTheDocument();
  });

  it('keeps the last valid colour while one is being typed', async () => {
    await click(screen.getByRole('button', { name: 'Show Fold Change' }));
    const hexBox = within(panel())
      .getAllByDisplayValue('#ff0000')
      .find((input) => input.getAttribute('type') === 'text') as HTMLInputElement;
    fireEvent.change(hexBox, { target: { value: '#00ff00' } });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200)); // the chart format settles
    });
    fireEvent.change(hexBox, { target: { value: '#12' } });
    await click(within(panel()).getByRole('button', { name: /Apply changes/ }));
    expect(lastChart().searchParams.get('bar_color_negative')).toBe('#00ff00');
  });

  it('saves PNG, PDF and SVG files drawn by the server', async () => {
    await click(screen.getByRole('button', { name: 'Show Fold Change' }));
    fireEvent.change(screen.getByLabelText('Gene Symbol'), { target: { value: 'Xpo7' } });
    for (const [format, media, data] of [
      ['png', 'image/png', PNG],
      ['pdf', 'application/pdf', 'JVBERi0xLjQ='],
      ['svg', 'image/svg+xml', 'PD94bWw='],
    ]) {
      chartReplies.push({ body: { gene_symbol: 'Ptgs2', image_base64: data, format, media_type: media } });
      await click(within(panel()).getByRole('button', { name: `Save as ${format.toUpperCase()}` }));
      expect(params(lastChart())).toMatchObject({ gene_symbol: 'Ptgs2', chart_format: format });
      expect(downloadChartFromBase64).toHaveBeenLastCalledWith(data, format, 'Ptgs2_fold_change', media);
    }
    expect(within(panel()).queryByRole('alert')).toBeNull();
  });

  it('shows failed saves and applies in the panel', async () => {
    await click(screen.getByRole('button', { name: 'Show Fold Change' }));

    chartReplies.push({ status: 500, body: { detail: 'Error creating plot' } });
    await click(within(panel()).getByRole('button', { name: 'Save as SVG' }));
    expect(within(panel()).getByRole('alert')).toHaveTextContent('Could not save the SVG: Failed to generate fold change plot');

    // A server from before chart formats ignores chart_format and sends a JPEG.
    chartReplies.push({ body: { gene_symbol: 'Ptgs2', image_base64: '/9j/4AAQ' } });
    await click(within(panel()).getByRole('button', { name: 'Save as PDF' }));
    expect(within(panel()).getByRole('alert')).toHaveTextContent(
      'Could not save the PDF: The server could not make this file type. It may need an update.',
    );
    expect(downloadChartFromBase64).not.toHaveBeenCalled();

    chartReplies.push(new TypeError('Failed to fetch'));
    await click(within(panel()).getByRole('button', { name: /Apply changes/ }));
    expect(within(panel()).getByRole('alert')).toHaveTextContent(
      'Unable to connect to the server. Please check your connection and try again.',
    );
    expect(screen.getByRole('img', { name: 'Fold Change for Ptgs2' })).toHaveAttribute('src', `data:image/png;base64,${PNG}`);

    await click(within(panel()).getByRole('button', { name: /Apply changes/ }));
    expect(within(panel()).queryByRole('alert')).toBeNull();
  });

  it('shows a chart from an older server (JPEG without a media type)', async () => {
    chartReplies.push({ body: { gene_symbol: 'Ptgs2', image_base64: '/9j/4AAQ' } });
    await click(screen.getByRole('button', { name: 'Show Fold Change' }));
    expect(screen.getByRole('img', { name: 'Fold Change for Ptgs2' })).toHaveAttribute('src', 'data:image/jpeg;base64,/9j/4AAQ');
  });

  it('keeps one format per chart', async () => {
    await click(screen.getByRole('button', { name: 'Show Fold Change' }));
    fireEvent.change(within(panel()).getByLabelText('Up-regulated bars'), { target: { value: '#00aa00' } });
    await click(screen.getByRole('button', { name: 'Show LSmean (Control)' }));
    expect(lastChart().searchParams.get('bar_color')).toBe('#0000ff');
    expect(within(panel()).queryByLabelText('Up-regulated bars')).toBeNull();
    await click(screen.getByRole('button', { name: 'Show Fold Change' }));
    expect(lastChart().searchParams.get('bar_color')).toBe('#00aa00');
  });

  it('clears the chart on a new search, also when its answer comes later', async () => {
    await click(screen.getByRole('button', { name: 'Show Fold Change' }));
    expect(screen.getByRole('img', { name: 'Fold Change for Ptgs2' })).toBeInTheDocument();
    await searchFor('Ptgs2');
    expect(screen.queryByRole('img')).toBeNull();

    let answer: (reply: { body: unknown }) => void = () => undefined;
    chartReplies.push(new Promise((resolve) => (answer = resolve)));
    await click(screen.getByRole('button', { name: 'Show Fold Change' }));
    const generating = screen.getAllByRole('button', { name: 'Generating...' });
    expect(generating).toHaveLength(3);
    generating.forEach((button) => expect(button).toBeDisabled());
    await searchFor('Ptgs2');
    await act(async () => {
      answer({ body: { gene_symbol: 'Ptgs2', image_base64: PNG, format: 'png', media_type: 'image/png' } });
    });
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByRole('button', { name: 'Show Fold Change' })).toBeEnabled();
  });

  it('reports a chart that cannot be drawn on the page, as before', async () => {
    chartReplies.push({ status: 404, body: { detail: 'No data found for this gene symbol' } });
    await click(screen.getByRole('button', { name: 'Show LSmean (Control)' }));
    expect(screen.getByText('Failed to generate LSmean(Control) plot')).toBeInTheDocument();
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});

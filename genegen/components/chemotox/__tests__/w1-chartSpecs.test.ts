import {
  CHEMOTOX_CHARTS,
  COUNT_PER_MOUSE_SPEC,
  FOLD_CHANGE_SPEC,
  LSMEAN_10MGKG_SPEC,
  LSMEAN_CONTROL_SPEC,
  chemoToxChartQuery,
  countPerMouseDefaultTitle,
  countPerMouseTitle,
} from '../chartSpecs';
import {
  defaultChartFormat,
  sanitizeChartFormat,
  targetOptionsFor,
  withTitleOverride,
  type ChartFormat,
  type ChartFormatSpec,
} from '@/components/charts/format';

const MATPLOTLIB_TEXT = {
  title: { fontFamily: 'DejaVu Sans', fontSize: 12, fontColor: '#000000' },
  axis: { fontFamily: 'DejaVu Sans', fontSize: 10, fontColor: '#000000' },
  ticks: { fontFamily: 'DejaVu Sans', fontSize: 10, fontColor: '#000000' },
};

describe('ChemoTox server chart specs', () => {
  const cases: Array<[string, ChartFormatSpec, Record<string, string>, string[]]> = [
    ['chemotox.fold-change', FOLD_CHANGE_SPEC, { up: '#0000ff', down: '#ff0000' }, ['Up-regulated bars', 'Down-regulated bars']],
    ['chemotox.lsmean-control', LSMEAN_CONTROL_SPEC, { bar: '#0000ff' }, ['Bar colour']],
    ['chemotox.lsmean-10mgkg', LSMEAN_10MGKG_SPEC, { bar: '#008000' }, ['Bar colour']],
  ];

  it.each(cases)('%s defaults to the look matplotlib draws today', (id, spec, colors, colorLabels) => {
    expect(spec.id).toBe(id);
    expect(spec.fonts).toBe('server');
    expect(spec.title).toBe('always');
    expect(targetOptionsFor(spec).map((option) => option.label)).toEqual(['Chart title', 'Axis titles', 'Tick labels']);
    const format = defaultChartFormat(spec);
    expect(format.text).toMatchObject(MATPLOTLIB_TEXT);
    expect(format.colors).toEqual(colors);
    expect((spec.colors ?? []).map((role) => role.label)).toEqual(colorLabels);
    expect(format.showTitle).toBe(true);
    expect(format.titles).toBeUndefined();
  });

  it('knows each chart’s route, default title (as the server draws it) and file name', () => {
    expect(
      Object.values(CHEMOTOX_CHARTS).map((chart) => [chart.path, chart.defaultTitle('Ptgs2'), chart.filename('Ptgs2')]),
    ).toEqual([
      ['/api/gene/symbol/showFoldChange', 'Fold Change for Ptgs2', 'Ptgs2_fold_change'],
      ['/api/gene/symbol/showLSMeanControl', 'LSmean(Control) for Ptgs2', 'Ptgs2_lsmean_control'],
      ['/api/gene/symbol/showLSMeanTenMgKg', 'LSmean(10mg/kg) for Ptgs2', 'Ptgs2_lsmean_10mgkg'],
    ]);
  });
});

describe('chemoToxChartQuery', () => {
  it('sends the gene (encoded), the text styles, the colours and the file format', () => {
    const query = chemoToxChartQuery('fold-change', 'A&B #1+2/ü', defaultChartFormat(FOLD_CHANGE_SPEC), 'png');
    expect(query.toString()).toMatch(/^gene_symbol=A%26B\+%231%2B2%2F%C3%BC&/);
    expect(query.get('gene_symbol')).toBe('A&B #1+2/ü');
    expect(JSON.parse(query.get('text_styles') ?? '')).toEqual({
      title: { font_family: 'DejaVu Sans', font_size: 12, font_color: '#000000' },
      axis: { font_family: 'DejaVu Sans', font_size: 10, font_color: '#000000' },
      ticks: { font_family: 'DejaVu Sans', font_size: 10, font_color: '#000000' },
    });
    expect(query.get('bar_color')).toBe('#0000ff');
    expect(query.get('bar_color_negative')).toBe('#ff0000');
    expect(query.has('chart_title_override')).toBe(false);
    expect(query.get('chart_format')).toBe('png');
  });

  it('sends a custom title only for the chart it was written for', () => {
    const edited: ChartFormat = {
      ...defaultChartFormat(LSMEAN_CONTROL_SPEC),
      text: {
        ...defaultChartFormat(LSMEAN_CONTROL_SPEC).text,
        title: { fontFamily: 'DejaVu Serif', fontSize: 30, fontColor: '#ABC' },
      },
      colors: { bar: '#12ab34' },
    };
    const format = withTitleOverride(
      sanitizeChartFormat(LSMEAN_CONTROL_SPEC, edited),
      'My $ title 100%',
      'LSmean(Control) for Ptgs2',
    );
    const query = chemoToxChartQuery('lsmean-control', 'Ptgs2', format, 'pdf');
    expect(JSON.parse(query.get('text_styles') ?? '').title).toEqual({
      font_family: 'DejaVu Serif',
      font_size: 24,
      font_color: '#AABBCC',
    });
    expect(query.get('bar_color')).toBe('#12ab34');
    expect(query.has('bar_color_negative')).toBe(false);
    expect(query.get('chart_title_override')).toBe('My $ title 100%');
    expect(query.get('chart_format')).toBe('pdf');

    // Another gene's chart has its own default title.
    expect(chemoToxChartQuery('lsmean-control', 'Xpo7', format, 'svg').has('chart_title_override')).toBe(false);
  });
});

describe('Count per Mouse', () => {
  const STATS = 'Fold change 1.256 · P-value 0.010 · FDR 0.200';

  it('defaults to the look the chart had (Arial instead of the site font)', () => {
    expect(COUNT_PER_MOUSE_SPEC.id).toBe('chemotox.count-per-mouse');
    expect(COUNT_PER_MOUSE_SPEC.title).toBe('always');
    expect(targetOptionsFor(COUNT_PER_MOUSE_SPEC).map((option) => option.label)).toEqual([
      'Chart title',
      'Axis titles',
      'Tick labels',
      'Group labels',
    ]);
    expect(COUNT_PER_MOUSE_SPEC.tickTargets).toEqual({ xaxis: 'labels' });
    const format = defaultChartFormat(COUNT_PER_MOUSE_SPEC);
    expect(format.text).toMatchObject({
      title: { fontFamily: 'Arial', fontSize: 15, fontColor: '#0b0b0b' },
      axis: { fontFamily: 'Arial', fontSize: 12, fontColor: '#52514e' },
      ticks: { fontFamily: 'Arial', fontSize: 11, fontColor: '#52514e' },
      labels: { fontFamily: 'Arial', fontSize: 13, fontColor: '#0b0b0b' },
    });
    expect(format.colors).toEqual({ control: '#2a78d6', '10mg': '#eb6834' });
  });

  it('builds the same two-line title as before by default', () => {
    expect(countPerMouseDefaultTitle('Ptgs2', 'Liver')).toBe('Ptgs2 · Liver');
    expect(countPerMouseTitle(defaultChartFormat(COUNT_PER_MOUSE_SPEC), 'Ptgs2', 'Liver', STATS)).toBe(
      `<b>Ptgs2</b> · Liver<br><span style="font-size:11px;color:#52514e">${STATS}</span>`,
    );
  });

  it('replaces only the first line with a custom title, escaped and bold', () => {
    const defaults = defaultChartFormat(COUNT_PER_MOUSE_SPEC);
    const bigger = { ...defaults, text: { ...defaults.text, title: { ...defaults.text.title, fontSize: 20 } } };
    const custom = withTitleOverride(bigger, 'Ptgs2 <in> "liver" & more', 'Ptgs2 · Liver');
    expect(countPerMouseTitle(custom, 'Ptgs2', 'Liver', STATS)).toBe(
      `<b>Ptgs2 &lt;in&gt; &#34;liver&#34; &amp; more</b><br><span style="font-size:15px;color:#52514e">${STATS}</span>`,
    );
    // The custom title belongs to the Liver chart: Heart shows its default title.
    expect(countPerMouseTitle(custom, 'Ptgs2', 'Heart', 'x')).toBe(
      '<b>Ptgs2</b> · Heart<br><span style="font-size:15px;color:#52514e">x</span>',
    );
  });

  it('escapes gene and organ names', () => {
    expect(countPerMouseTitle(defaultChartFormat(COUNT_PER_MOUSE_SPEC), 'A<b>', 'X&Y', '<i>')).toBe(
      '<b>A&lt;b&gt;</b> · X&amp;Y<br><span style="font-size:11px;color:#52514e">&lt;i&gt;</span>',
    );
  });
});

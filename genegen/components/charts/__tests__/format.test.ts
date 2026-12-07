import {
  FORMAT_TARGET_LABELS,
  MAX_CUSTOM_TITLES,
  applyPlotlyFormat,
  chartFormatStorageKey,
  cssFontFamily,
  defaultChartFormat,
  escapeHtml,
  fontOptionsFor,
  measureTextWidth,
  resolveTitle,
  sanitizeChartFormat,
  targetOptionsFor,
  titleBandHeight,
  titleFont,
  titleMaxWidth,
  withTitleOverride,
  wrapTitleLines,
  type ChartFormat,
  type ChartFormatSpec,
  type TextMeasure,
} from '../format';

const BROWSER_SPEC: ChartFormatSpec = {
  id: 'test.browser',
  name: 'Browser chart',
  fonts: 'browser',
  targets: ['title', 'axis', 'ticks', 'legend', 'labels'],
  targetLabels: { labels: 'Gene labels' },
  title: 'optional',
  colors: [
    { key: 'positive', label: 'Positive r', default: '#e34948' },
    { key: 'negative', label: 'Negative r', default: '#2a78d6' },
  ],
  palette: {
    label: 'Colour scale',
    options: [
      { value: 'blue-red', label: 'Blue – red' },
      { value: 'purple-green', label: 'Purple – green' },
    ],
    default: 'blue-red',
  },
  toggles: [{ key: 'clusterColours', label: 'Colour branches by cluster', default: true }],
};

const SERVER_SPEC: ChartFormatSpec = {
  id: 'test.server',
  name: 'Server chart',
  fonts: 'server',
  targets: ['title', 'axis', 'ticks'],
  title: 'always',
  colors: [{ key: 'bar', label: 'Bar colour', default: '#0000ff' }],
};

const HEATMAP_SPEC: ChartFormatSpec = {
  id: 'test.heatmap',
  name: 'Heatmap',
  fonts: 'browser',
  targets: ['title', 'ticks', 'legend'],
  targetLabels: { ticks: 'Gene labels', legend: 'Colour bar' },
  text: { legend: { fontSize: 11 } },
  title: 'optional',
  autoTickSize: true,
};

/** Freezes a value deeply so any mutation by the code under test throws. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value as Record<string, unknown>).forEach((child) => deepFreeze(child));
    Object.freeze(value);
  }
  return value;
}

function formatWith(spec: ChartFormatSpec, patch: Partial<ChartFormat>): ChartFormat {
  return { ...defaultChartFormat(spec), ...patch };
}

describe('FORMAT_TARGET_LABELS and option helpers', () => {
  it('labels every target', () => {
    expect(FORMAT_TARGET_LABELS).toEqual({
      title: 'Chart title',
      axis: 'Axis titles',
      ticks: 'Tick labels',
      legend: 'Legend',
      labels: 'Value labels',
    });
  });

  it('lists only the spec targets, in order, with renamed labels', () => {
    expect(targetOptionsFor(HEATMAP_SPEC)).toEqual([
      { value: 'title', label: 'Chart title' },
      { value: 'ticks', label: 'Gene labels' },
      { value: 'legend', label: 'Colour bar' },
    ]);
  });

  it('offers browser fonts or matplotlib fonts', () => {
    expect(fontOptionsFor(BROWSER_SPEC).map((o) => o.value)).toContain('Arial');
    expect(fontOptionsFor(SERVER_SPEC).map((o) => o.value)).toContain('DejaVu Sans');
    expect(fontOptionsFor(SERVER_SPEC).map((o) => o.value)).not.toContain('Arial');
  });

  it('builds the storage key from the chart id', () => {
    expect(chartFormatStorageKey('ivcca.distribution')).toBe('genegen.chartFormat.v1:ivcca.distribution');
  });
});

describe('defaultChartFormat', () => {
  it('uses Arial and the browser sizes and colours', () => {
    const format = defaultChartFormat(BROWSER_SPEC);
    expect(format.v).toBe(1);
    expect(format.text).toEqual({
      title: { fontFamily: 'Arial', fontSize: 14, fontColor: '#0b0b0b' },
      axis: { fontFamily: 'Arial', fontSize: 12, fontColor: '#52514e' },
      ticks: { fontFamily: 'Arial', fontSize: 11, fontColor: '#52514e' },
      legend: { fontFamily: 'Arial', fontSize: 12, fontColor: '#52514e' },
      labels: { fontFamily: 'Arial', fontSize: 11, fontColor: '#52514e' },
    });
    expect(format.colors).toEqual({ positive: '#e34948', negative: '#2a78d6' });
    expect(format.palette).toBe('blue-red');
    expect(format.toggles).toEqual({ clusterColours: true });
    expect(format.showTitle).toBe(false);
    expect(format.autoTickSize).toBe(false);
    expect(format.selectedTarget).toBe('title');
    expect(format.titles).toBeUndefined();
  });

  it('uses DejaVu Sans and the matplotlib sizes for server charts', () => {
    const format = defaultChartFormat(SERVER_SPEC);
    expect(format.text.title).toEqual({ fontFamily: 'DejaVu Sans', fontSize: 12, fontColor: '#000000' });
    expect(format.text.axis).toEqual({ fontFamily: 'DejaVu Sans', fontSize: 10, fontColor: '#000000' });
    expect(format.text.ticks.fontSize).toBe(10);
    expect(format.text.legend.fontSize).toBe(10);
    expect(format.text.labels.fontSize).toBe(10);
    expect(format.showTitle).toBe(true); // 'always'
    expect(format.palette).toBeUndefined();
    expect(format.colors).toEqual({ bar: '#0000ff' });
  });

  it('layers the spec text defaults and starts on the first target', () => {
    const format = defaultChartFormat({
      ...HEATMAP_SPEC,
      targets: ['ticks', 'title'],
      text: {
        ticks: { fontSize: 10, fontColor: '#0B0B0B' },
        labels: { fontFamily: 'Georgia' },
        title: { fontFamily: 'Comic Sans MS', fontSize: 40 },
      },
    });
    expect(format.selectedTarget).toBe('ticks');
    expect(format.text.ticks).toEqual({ fontFamily: 'Arial', fontSize: 10, fontColor: '#0B0B0B' });
    expect(format.text.labels.fontFamily).toBe('Georgia');
    // An unknown font falls back to the default font; the size is clamped.
    expect(format.text.title).toEqual({ fontFamily: 'Arial', fontSize: 24, fontColor: '#0b0b0b' });
    expect(format.autoTickSize).toBe(true);
  });

  it('never shows a title for title "none"', () => {
    expect(defaultChartFormat({ ...SERVER_SPEC, title: 'none' }).showTitle).toBe(false);
  });
});

describe('sanitizeChartFormat', () => {
  it('returns the defaults for anything that is not an object', () => {
    const defaults = defaultChartFormat(BROWSER_SPEC);
    for (const raw of [undefined, null, 42, 'format', true, [1, 2, 3]]) {
      expect(sanitizeChartFormat(BROWSER_SPEC, raw)).toEqual(defaults);
    }
  });

  it('keeps a valid format as it is (and survives a JSON round trip)', () => {
    const format: ChartFormat = {
      ...defaultChartFormat(BROWSER_SPEC),
      selectedTarget: 'labels',
      colors: { positive: '#112233', negative: '#445566' },
      palette: 'purple-green',
      toggles: { clusterColours: false },
      showTitle: true,
      titles: { 'Distribution of r': 'My title', 'scope|Elbow curve': 'Elbow' },
    };
    format.text = { ...format.text, axis: { fontFamily: 'Georgia', fontSize: 18, fontColor: '#123456' } };
    expect(sanitizeChartFormat(BROWSER_SPEC, JSON.parse(JSON.stringify(format)))).toEqual(format);
  });

  it('rounds and clamps font sizes to 8–24', () => {
    const raw = {
      text: {
        title: { fontSize: 30 },
        axis: { fontSize: 7.4 },
        ticks: { fontSize: 12.6 },
        legend: { fontSize: Number.NaN },
        labels: { fontSize: '12' },
      },
    };
    const { text } = sanitizeChartFormat(BROWSER_SPEC, raw);
    expect(text.title.fontSize).toBe(24);
    expect(text.axis.fontSize).toBe(8);
    expect(text.ticks.fontSize).toBe(13);
    expect(text.legend.fontSize).toBe(12); // default
    expect(text.labels.fontSize).toBe(11); // default
  });

  it('accepts only fonts from the chart font table', () => {
    const raw = {
      text: {
        title: { fontFamily: 'Georgia' },
        axis: { fontFamily: 'Comic Sans MS' },
        ticks: { fontFamily: 'DejaVu Sans' },
        legend: { fontFamily: 42 },
      },
    };
    const { text } = sanitizeChartFormat(BROWSER_SPEC, raw);
    expect(text.title.fontFamily).toBe('Georgia');
    expect(text.axis.fontFamily).toBe('Arial');
    expect(text.ticks.fontFamily).toBe('Arial'); // a matplotlib font is not a browser font
    expect(text.legend.fontFamily).toBe('Arial');
    expect(sanitizeChartFormat(SERVER_SPEC, { text: { title: { fontFamily: 'Arial' } } }).text.title.fontFamily).toBe(
      'DejaVu Sans',
    );
  });

  it('normalizes colours and falls back to the default for invalid ones', () => {
    const raw = {
      text: { title: { fontColor: '#ABC' }, axis: { fontColor: 'blue' }, ticks: { fontColor: 'abcdef' } },
      colors: { positive: 'f00', negative: 'not a colour', extra: '#000000' },
    };
    const format = sanitizeChartFormat(BROWSER_SPEC, raw);
    expect(format.text.title.fontColor).toBe('#AABBCC');
    expect(format.text.axis.fontColor).toBe('#52514e');
    expect(format.text.ticks.fontColor).toBe('#abcdef');
    expect(format.colors).toEqual({ positive: '#ff0000', negative: '#2a78d6' });
  });

  it('keeps only the colour, toggle and palette keys of the spec', () => {
    const format = sanitizeChartFormat(BROWSER_SPEC, {
      colors: { bogus: '#111111' },
      toggles: { clusterColours: 'yes', bogus: true },
      palette: 'viridis',
    });
    expect(format.colors).toEqual({ positive: '#e34948', negative: '#2a78d6' });
    expect(format.toggles).toEqual({ clusterColours: true });
    expect(format.palette).toBe('blue-red');
    expect(sanitizeChartFormat(SERVER_SPEC, { palette: 'blue-red' }).palette).toBeUndefined();
    expect(sanitizeChartFormat(BROWSER_SPEC, { palette: 'purple-green' }).palette).toBe('purple-green');
  });

  it('keeps the selected target only when the chart has it', () => {
    expect(sanitizeChartFormat(HEATMAP_SPEC, { selectedTarget: 'legend' }).selectedTarget).toBe('legend');
    expect(sanitizeChartFormat(HEATMAP_SPEC, { selectedTarget: 'axis' }).selectedTarget).toBe('title');
    expect(sanitizeChartFormat(HEATMAP_SPEC, { selectedTarget: 7 }).selectedTarget).toBe('title');
  });

  it('lets the user switch the title only when it is optional', () => {
    expect(sanitizeChartFormat(BROWSER_SPEC, { showTitle: true }).showTitle).toBe(true);
    expect(sanitizeChartFormat(BROWSER_SPEC, { showTitle: 'yes' }).showTitle).toBe(false);
    expect(sanitizeChartFormat(SERVER_SPEC, { showTitle: false }).showTitle).toBe(true);
    expect(sanitizeChartFormat({ ...SERVER_SPEC, title: 'none' }, { showTitle: true }).showTitle).toBe(false);
  });

  it('checks and trims the custom titles', () => {
    const long = 'x'.repeat(250);
    expect(sanitizeChartFormat(BROWSER_SPEC, { titles: { Base: long, Other: 'Mine' } }).titles).toEqual({
      Base: 'x'.repeat(200),
      Other: 'Mine',
    });
    const odd = { a: 5, b: '   ', c: null, d: ['x'], e: 'Kept' };
    expect(sanitizeChartFormat(BROWSER_SPEC, { titles: odd }).titles).toEqual({ e: 'Kept' });
    expect(sanitizeChartFormat(BROWSER_SPEC, { titles: { a: 5 } }).titles).toBeUndefined();
    expect('titles' in sanitizeChartFormat(BROWSER_SPEC, { titles: {} })).toBe(false);
    for (const titles of ['Mine', ['Mine'], null, 7]) {
      expect(sanitizeChartFormat(BROWSER_SPEC, { titles }).titles).toBeUndefined();
    }
    expect(sanitizeChartFormat({ ...BROWSER_SPEC, title: 'none' }, { titles: { B: 'Mine' } }).titles).toBeUndefined();
    // A `__proto__` key read from JSON is dropped, not turned into a prototype.
    const parsed = sanitizeChartFormat(BROWSER_SPEC, JSON.parse('{"titles":{"__proto__":"x","ok":"y"}}'));
    expect(parsed.titles).toEqual({ ok: 'y' });
    expect(Object.getPrototypeOf(parsed.titles)).toBe(Object.prototype);
  });

  it('keeps only the newest custom titles', () => {
    const titles: Record<string, string> = {};
    for (let i = 0; i < MAX_CUSTOM_TITLES + 5; i += 1) titles[`key ${i}`] = `Title ${i}`;
    const kept = sanitizeChartFormat(BROWSER_SPEC, { titles }).titles ?? {};
    expect(Object.keys(kept)).toHaveLength(MAX_CUSTOM_TITLES);
    expect(Object.keys(kept)[0]).toBe('key 5');
    expect(kept[`key ${MAX_CUSTOM_TITLES + 4}`]).toBe(`Title ${MAX_CUSTOM_TITLES + 4}`);
  });

  it('keeps a title saved before titles were keyed, under its default title', () => {
    expect(sanitizeChartFormat(BROWSER_SPEC, { title: { text: 'Mine', base: 'Base' } }).titles).toEqual({ Base: 'Mine' });
    expect(sanitizeChartFormat(BROWSER_SPEC, { title: { text: 'Base', base: 'Base' } }).titles).toBeUndefined();
    expect(sanitizeChartFormat(BROWSER_SPEC, { title: { text: 'Mine', base: 3 } }).titles).toBeUndefined();
    expect(sanitizeChartFormat(BROWSER_SPEC, { title: { text: 5, base: 'Base' } }).titles).toBeUndefined();
    expect(sanitizeChartFormat(BROWSER_SPEC, { title: 'Mine' }).titles).toBeUndefined();
    expect('title' in sanitizeChartFormat(BROWSER_SPEC, { title: { text: 'Mine', base: 'Base' } })).toBe(false);
  });

  it('turns the automatic tick size on only for charts that support it', () => {
    expect(sanitizeChartFormat(HEATMAP_SPEC, {}).autoTickSize).toBe(true);
    expect(sanitizeChartFormat(HEATMAP_SPEC, { autoTickSize: false }).autoTickSize).toBe(false);
    expect(sanitizeChartFormat(BROWSER_SPEC, { autoTickSize: true }).autoTickSize).toBe(false);
  });

  it('fills invalid values from the fallback format when one is given', () => {
    const fallback = formatWith(BROWSER_SPEC, { colors: { positive: '#010203', negative: '#040506' } });
    const format = sanitizeChartFormat(
      BROWSER_SPEC,
      { ...fallback, colors: { positive: '#12', negative: '#abcdef' }, titles: undefined },
      { ...fallback, titles: { Base: 'Old' } },
    );
    expect(format.colors).toEqual({ positive: '#010203', negative: '#abcdef' });
    expect(format.titles).toBeUndefined(); // a removed custom title is not brought back
  });

  it('never takes the custom titles from the fallback, whatever `raw` is', () => {
    const fallback = formatWith(BROWSER_SPEC, {
      colors: { positive: '#010203', negative: '#040506' },
      showTitle: true,
      titles: { Base: 'Old' },
    });
    for (const raw of [undefined, null, 'garbage', 42, [fallback], {}]) {
      const format = sanitizeChartFormat(BROWSER_SPEC, raw, fallback);
      expect(format.titles).toBeUndefined();
      expect('titles' in format).toBe(false);
      // Everything else still comes from the fallback.
      expect(format.colors).toEqual({ positive: '#010203', negative: '#040506' });
      expect(format.showTitle).toBe(true);
    }
    expect(fallback.titles).toEqual({ Base: 'Old' }); // the fallback itself is not changed
  });

  it('never throws on odd input', () => {
    const odd = [{ text: null, colors: 'x', toggles: [], title: null }, { text: { title: 'big' } }, { v: 99 }];
    for (const raw of odd) expect(() => sanitizeChartFormat(BROWSER_SPEC, raw)).not.toThrow();
  });
});

describe('custom titles', () => {
  const format = defaultChartFormat(BROWSER_SPEC);

  it('shows the default title without an override', () => {
    expect(resolveTitle(format, 'Distribution of r')).toBe('Distribution of r');
  });

  it('applies an override while its default title is current', () => {
    const custom = withTitleOverride(format, 'My distribution', 'Distribution of r');
    expect(custom.titles).toEqual({ 'Distribution of r': 'My distribution' });
    expect(resolveTitle(custom, 'Distribution of r')).toBe('My distribution');
    expect(format.titles).toBeUndefined(); // the input is not modified
  });

  it('drops the override once the default title changes, and brings it back with it', () => {
    const custom = withTitleOverride(format, 'Ptgs2 in liver', 'Ptgs2 · Liver');
    expect(resolveTitle(custom, 'Ptgs2 · Kidney')).toBe('Ptgs2 · Kidney');
    expect(resolveTitle(custom, 'Ptgs2 · Liver')).toBe('Ptgs2 in liver');
  });

  it('keeps one title per binding key (charts sharing a format, or one chart over time)', () => {
    const left = withTitleOverride(format, 'A: file order', 'Original order · r', 'data|Original order · r');
    const both = withTitleOverride(left, 'B: sorted', 'Sorted by mean |r| · r', 'data|Sorted by mean |r| · r');
    expect(resolveTitle(both, 'Original order · r', 'data|Original order · r')).toBe('A: file order');
    expect(resolveTitle(both, 'Sorted by mean |r| · r', 'data|Sorted by mean |r| · r')).toBe('B: sorted');
    // Same default title on other data (another dataset or analysis scope): the default, until it comes back.
    expect(resolveTitle(both, 'Original order · r', 'other data|Original order · r')).toBe('Original order · r');
    // Without a key, the default title is the key.
    expect(resolveTitle(both, 'Original order · r')).toBe('Original order · r');
    expect(resolveTitle(withTitleOverride(both, 'Mine', 'Plain'), 'Plain', 'Plain')).toBe('Mine');
  });

  it('clears an override for empty text or the default text, and leaves the other keys', () => {
    const custom = withTitleOverride(withTitleOverride(format, 'Mine', 'Default'), 'Other', 'Default', 'k2');
    expect(withTitleOverride(custom, '', 'Default').titles).toEqual({ k2: 'Other' });
    expect(withTitleOverride(custom, '   ', 'Default').titles).toEqual({ k2: 'Other' });
    expect(withTitleOverride(custom, 'Default', 'Default').titles).toEqual({ k2: 'Other' });
    const single = withTitleOverride(format, 'Mine', 'Default');
    expect('titles' in withTitleOverride(single, '', 'Default')).toBe(false);
    expect(withTitleOverride(format, '', 'Default')).toBe(format);
    expect(withTitleOverride(single, 'Mine', 'Default')).toBe(single); // nothing to change
  });

  it('keeps the newest titles first-in-last, up to the limit', () => {
    let many = format;
    for (let i = 0; i < MAX_CUSTOM_TITLES + 2; i += 1) many = withTitleOverride(many, `Title ${i}`, 'Default', `key ${i}`);
    const keys = Object.keys(many.titles ?? {});
    expect(keys).toHaveLength(MAX_CUSTOM_TITLES);
    expect(keys[0]).toBe('key 2');
    // Editing an existing title makes it the newest.
    const edited = withTitleOverride(many, 'Changed', 'Default', 'key 2');
    expect(Object.keys(edited.titles ?? {}).slice(-1)).toEqual(['key 2']);
    expect(withTitleOverride(format, 'x', 'Default', '__proto__')).toBe(format); // not a usable key
  });

  it('cuts the text to 200 characters', () => {
    expect(withTitleOverride(format, 'y'.repeat(300), 'Default').titles?.Default).toHaveLength(200);
  });
});

describe('cssFontFamily', () => {
  it.each([
    ['Arial', 'Arial, Helvetica, sans-serif'],
    ['Helvetica', 'Helvetica, Arial, sans-serif'],
    ['Times New Roman', '"Times New Roman", Times, serif'],
    ['Georgia', 'Georgia, "Times New Roman", serif'],
    ['Courier New', '"Courier New", Courier, monospace'],
    ['Verdana', 'Verdana, Geneva, sans-serif'],
    ['DejaVu Sans', '"DejaVu Sans", Arial, sans-serif'],
    ['DejaVu Serif', '"DejaVu Serif", "Times New Roman", serif'],
    ['DejaVu Sans Mono', '"DejaVu Sans Mono", "Courier New", monospace'],
    ['STIXGeneral', 'STIXGeneral, "Times New Roman", serif'],
    ['Comic Sans MS', 'Arial, Helvetica, sans-serif'],
    ['constructor', 'Arial, Helvetica, sans-serif'],
  ])('%s → %s', (family, stack) => {
    expect(cssFontFamily(family)).toBe(stack);
  });
});

describe('titleBandHeight', () => {
  it('reserves room for an optional title that is shown', () => {
    expect(titleBandHeight(BROWSER_SPEC, formatWith(BROWSER_SPEC, { showTitle: true }))).toBe(34); // 14 × 1.3 → 18, + 16
    const big = formatWith(BROWSER_SPEC, { showTitle: true });
    big.text = { ...big.text, title: { ...big.text.title, fontSize: 24 } };
    expect(titleBandHeight(BROWSER_SPEC, big)).toBe(47); // 31.2 → 31, + 16
  });

  it('is 0 when the title is hidden or not optional', () => {
    expect(titleBandHeight(BROWSER_SPEC, defaultChartFormat(BROWSER_SPEC))).toBe(0);
    expect(titleBandHeight(SERVER_SPEC, defaultChartFormat(SERVER_SPEC))).toBe(0);
    expect(titleBandHeight(SERVER_SPEC, defaultChartFormat(SERVER_SPEC), 3)).toBe(0);
  });

  it('grows with the number of title lines', () => {
    const shown = formatWith(BROWSER_SPEC, { showTitle: true });
    expect(titleBandHeight(BROWSER_SPEC, shown, 1)).toBe(34);
    expect(titleBandHeight(BROWSER_SPEC, shown, 2)).toBe(52); // 14 × 1.3 × 2 = 36.4 → 36, + 16
    expect(titleBandHeight(BROWSER_SPEC, shown, 3)).toBe(71); // 54.6 → 55, + 16
    const big = { ...shown, text: { ...shown.text, title: { ...shown.text.title, fontSize: 24 } } };
    expect(titleBandHeight(BROWSER_SPEC, big, 3)).toBe(110); // 93.6 → 94, + 16
    expect(titleBandHeight(BROWSER_SPEC, shown, 0)).toBe(34); // at least one line
  });
});

describe('title lines', () => {
  /** 10 px per character (any font), so line widths are easy to follow. */
  const tenPx: TextMeasure = (text) => Array.from(text).length * 10;
  const font = { family: 'Arial, Helvetica, sans-serif', size: 14, weight: 700 };

  it('keeps a title that fits, or one with no known width, on one line as it is', () => {
    expect(wrapTitleLines('Distribution of r', font, 400, 3, tenPx)).toEqual(['Distribution of r']);
    expect(wrapTitleLines('A  title', font, 400, 3, tenPx)).toEqual(['A  title']);
    expect(wrapTitleLines('Long title that would wrap', font, 0, 3, tenPx)).toEqual(['Long title that would wrap']);
    expect(wrapTitleLines('Long title', font, Number.NaN, 3, tenPx)).toEqual(['Long title']);
    expect(wrapTitleLines('', font, 50, 3, tenPx)).toEqual(['']);
  });

  it('breaks at spaces, filling each line', () => {
    expect(wrapTitleLines('Genes by connectivity within Inflammation', font, 220, 3, tenPx)).toEqual([
      'Genes by connectivity',
      'within Inflammation',
    ]);
  });

  it('breaks a word that is too long for a line, after "_" or "-" where it can', () => {
    const title = 'Cross-correlation · HALLMARK_EPITHELIAL_MESENCHYMAL_TRANSITION (rows)';
    const lines = wrapTitleLines(title, font, 250, 3, tenPx);
    expect(lines).toEqual(['Cross-correlation ·', 'HALLMARK_EPITHELIAL_', 'MESENCHYMAL_TRANSITION (…']);
    for (const line of lines) expect(tenPx(line, font)).toBeLessThanOrEqual(250);
    // Without a break character a word is cut where the line is full.
    expect(wrapTitleLines('ABCDEFGHIJKL', font, 50, 3, tenPx)).toEqual(['ABCDE', 'FGHIJ', 'KL']);
  });

  it('ends the last line with "…" when the text goes on', () => {
    const lines = wrapTitleLines('one two three four five six seven eight nine ten', font, 100, 3, tenPx);
    expect(lines).toEqual(['one two', 'three four', 'five six…']);
    expect(wrapTitleLines('one two three four', font, 100, 1, tenPx)).toEqual(['one two t…']);
    for (const line of lines) expect(tenPx(line, font)).toBeLessThanOrEqual(100);
  });

  it('continues a cut word on the last line without a space', () => {
    expect(wrapTitleLines('ABCDEFGHIJKLMNOPQRST', font, 50, 2, tenPx)).toEqual(['ABCDE', 'FGHI…']);
  });

  it('measures with the canvas in a browser and estimates without one', () => {
    // jsdom has no canvas: about 0.6 em per character.
    expect(measureTextWidth('abcde', { family: 'Arial', size: 10 })).toBe(30);
    expect(measureTextWidth('', { family: 'Arial', size: 10 })).toBe(0);
  });

  it('measures titles in their bold font, inside the side padding', () => {
    const format = { ...defaultChartFormat(BROWSER_SPEC), showTitle: true };
    format.text = { ...format.text, title: { fontFamily: 'Georgia', fontSize: 20, fontColor: '#111111' } };
    expect(titleFont(format)).toEqual({ family: 'Georgia, "Times New Roman", serif', size: 20, weight: 700 });
    expect(titleMaxWidth(700)).toBe(676);
    expect(titleMaxWidth(700, 220)).toBe(456);
    expect(titleMaxWidth(700, -5)).toBe(676);
  });
});

describe('escapeHtml', () => {
  it('escapes the HTML special characters', () => {
    expect(escapeHtml(`<b>R&D "x" 'y'</b>`)).toBe('&lt;b&gt;R&amp;D &#34;x&#34; &#39;y&#39;&lt;/b&gt;');
    expect(escapeHtml('plain')).toBe('plain');
  });
});

describe('applyPlotlyFormat', () => {
  const custom = (() => {
    const format = defaultChartFormat(BROWSER_SPEC);
    format.text = {
      title: { fontFamily: 'Georgia', fontSize: 20, fontColor: '#111111' },
      axis: { fontFamily: 'Verdana', fontSize: 15, fontColor: '#222222' },
      ticks: { fontFamily: 'Courier New', fontSize: 9, fontColor: '#333333' },
      legend: { fontFamily: 'Helvetica', fontSize: 13, fontColor: '#444444' },
      labels: { fontFamily: 'Times New Roman', fontSize: 16, fontColor: '#555555' },
    };
    return format;
  })();
  const TITLE = { family: 'Georgia, "Times New Roman", serif', size: 20, color: '#111111' };
  const AXIS = { family: 'Verdana, Geneva, sans-serif', size: 15, color: '#222222' };
  const TICKS = { family: '"Courier New", Courier, monospace', size: 9, color: '#333333' };
  const LEGEND = { family: 'Helvetica, Arial, sans-serif', size: 13, color: '#444444' };
  const LABELS = { family: '"Times New Roman", Times, serif', size: 16, color: '#555555' };

  const layout = () =>
    deepFreeze({
      font: { family: 'Geist', size: 12, color: '#0b0b0b' },
      hoverlabel: { bgcolor: '#ffffff', font: { family: 'Geist', size: 12 } },
      margin: { l: 56, r: 16, t: 16, b: 48 },
      xaxis: { title: { text: 'r' }, tickfont: { size: 11, color: '#52514e' }, range: [-1, 1] },
      yaxis: { title: 'Gene pairs', tickfont: { size: 7 } },
      xaxis2: { title: { text: 'second', font: { size: 10 } } },
      scene: {
        xaxis: { title: { text: 'PC1' } },
        yaxis: { title: { text: 'PC2' }, tickfont: { size: 10 } },
        camera: { eye: { x: 1, y: 1, z: 1 } },
      },
      scene2: { xaxis: {} },
      legend: { bgcolor: 'rgba(255,255,255,0.85)', font: { size: 12 } },
      annotations: [{ text: 'Mean 0.1', x: 0.1, font: { size: 11, color: '#52514e', weight: 600 } }, 'odd'],
    });

  const data = () =>
    deepFreeze([
      { type: 'bar', x: [1], y: [2] },
      { type: 'heatmap', z: [[1]], colorbar: { title: { text: 'r', side: 'top' }, tickfont: { size: 11 }, thickness: 12 } },
      { type: 'scatter', marker: { colorbar: { title: 'z' } } },
      { type: 'scatter', mode: 'text', textfont: { size: 13, color: '#0b0b0b' } },
      { type: 'scatter3d', textfont: { size: [11, 14], color: '#0b0b0b', weight: 700 } },
      null,
    ]);

  const apply = (spec: ChartFormatSpec, format: ChartFormat, defaultTitle?: string) =>
    applyPlotlyFormat({ data: data(), layout: layout(), spec, format, defaultTitle });

  it('does not modify its inputs', () => {
    expect(() => apply(BROWSER_SPEC, { ...custom, showTitle: true }, 'Title')).not.toThrow();
  });

  it('sets the global and hover font family from the tick labels', () => {
    const { layout: out } = apply(BROWSER_SPEC, custom);
    expect(out.font).toEqual({ family: TICKS.family, size: 12, color: '#0b0b0b' });
    expect(out.hoverlabel).toEqual({ bgcolor: '#ffffff', font: { family: TICKS.family, size: 12 } });
  });

  it('styles axis titles and tick labels on every cartesian axis', () => {
    const { layout: out } = apply(BROWSER_SPEC, custom);
    expect(out.xaxis).toEqual({ title: { text: 'r', font: AXIS }, tickfont: TICKS, range: [-1, 1] });
    expect(out.yaxis).toEqual({ title: { text: 'Gene pairs', font: AXIS }, tickfont: TICKS });
    expect(out.xaxis2).toEqual({ title: { text: 'second', font: AXIS }, tickfont: TICKS });
  });

  it('styles all three axes of every 3D scene and keeps the rest of the scene', () => {
    const { layout: out } = apply(BROWSER_SPEC, custom);
    const scene = out.scene as Record<string, unknown>;
    expect(scene.xaxis).toEqual({ title: { text: 'PC1', font: AXIS }, tickfont: TICKS });
    expect(scene.yaxis).toEqual({ title: { text: 'PC2', font: AXIS }, tickfont: TICKS });
    expect(scene.zaxis).toEqual({ title: { font: AXIS }, tickfont: TICKS });
    expect(scene.camera).toEqual({ eye: { x: 1, y: 1, z: 1 } });
    expect((out.scene2 as Record<string, unknown>).xaxis).toEqual({ title: { font: AXIS }, tickfont: TICKS });
  });

  it('uses tickTargets for xaxis / yaxis only, never for other or 3D axes', () => {
    const spec: ChartFormatSpec = { ...BROWSER_SPEC, tickTargets: { xaxis: 'labels' } };
    const { layout: out } = apply(spec, custom);
    expect((out.xaxis as Record<string, unknown>).tickfont).toEqual(LABELS);
    expect((out.yaxis as Record<string, unknown>).tickfont).toEqual(TICKS);
    expect((out.xaxis2 as Record<string, unknown>).tickfont).toEqual(TICKS);
    expect(((out.scene as Record<string, unknown>).xaxis as Record<string, unknown>).tickfont).toEqual(TICKS);

    const yLabels = apply({ ...BROWSER_SPEC, tickTargets: { yaxis: 'labels' } }, custom).layout;
    expect((yLabels.yaxis as Record<string, unknown>).tickfont).toEqual(LABELS);
    expect((yLabels.xaxis as Record<string, unknown>).tickfont).toEqual(TICKS);
  });

  it('keeps the chart’s own tick size while the automatic size is on', () => {
    const format = { ...defaultChartFormat(HEATMAP_SPEC), text: custom.text };
    const auto = apply(HEATMAP_SPEC, format).layout;
    expect((auto.yaxis as Record<string, unknown>).tickfont).toEqual({ size: 7, family: TICKS.family, color: TICKS.color });
    expect((auto.xaxis as Record<string, unknown>).tickfont).toEqual({ size: 11, family: TICKS.family, color: TICKS.color });

    const manual = apply(HEATMAP_SPEC, { ...format, autoTickSize: false }).layout;
    expect((manual.yaxis as Record<string, unknown>).tickfont).toEqual(TICKS);
  });

  it('leaves out the parts of the chart its spec does not list', () => {
    const spec: ChartFormatSpec = { ...BROWSER_SPEC, targets: ['title'] };
    const input = layout();
    const { data: outData, layout: out } = applyPlotlyFormat({ data: data(), layout: input, spec, format: custom });
    expect(out.xaxis).toEqual(input.xaxis);
    expect(out.yaxis).toEqual(input.yaxis);
    expect(out.legend).toEqual(input.legend);
    expect(out.annotations).toEqual(input.annotations);
    expect(outData).toEqual(data());
    // The heatmap spec has no axis titles: tick labels change, titles keep their own font.
    const heat = apply(HEATMAP_SPEC, { ...defaultChartFormat(HEATMAP_SPEC), text: custom.text, autoTickSize: false }).layout;
    expect(heat.xaxis2).toEqual({ title: { text: 'second', font: { size: 10 } }, tickfont: TICKS });
  });

  it('styles the legend and every colour bar with the legend style', () => {
    const { layout: out, data: outData } = apply(BROWSER_SPEC, custom);
    expect(out.legend).toEqual({ bgcolor: 'rgba(255,255,255,0.85)', font: LEGEND });
    // Colour bar titles keep their size in proportion to the tick labels: here 11 px ticks and a title
    // without a size (Plotly's 1.2 × the 12 px layout font = 14) → 13 × 14 / 11 = 16.5 → 17.
    expect(outData[1]).toEqual({
      type: 'heatmap',
      z: [[1]],
      colorbar: { title: { text: 'r', side: 'top', font: { ...LEGEND, size: 17 } }, tickfont: LEGEND, thickness: 12 },
    });
    // No sizes at all: ticks 12 and title 14 by default → 13 and 13 × 14 / 12 = 15.2 → 15.
    expect(outData[2]).toEqual({
      type: 'scatter',
      marker: { colorbar: { title: { text: 'z', font: { ...LEGEND, size: 15 } }, tickfont: LEGEND } },
    });
  });

  it('keeps a colour bar looking as the chart drew it with the default legend style', () => {
    const run = (colorbar: Record<string, unknown>, legendSize: number, layoutFont?: Record<string, unknown>) => {
      const format = defaultChartFormat(HEATMAP_SPEC);
      format.text = { ...format.text, legend: { ...format.text.legend, fontSize: legendSize } };
      const out = applyPlotlyFormat({
        data: [{ type: 'heatmap', colorbar }],
        layout: layoutFont ? { font: layoutFont } : {},
        spec: HEATMAP_SPEC,
        format,
      });
      const bar = (out.data[0] as { colorbar: { title: { font: { size: number } }; tickfont: { size: number } } }).colorbar;
      return [bar.title.font.size, bar.tickfont.size];
    };
    // Explicit sizes (title 12, ticks 11) with the 11 px default "Colour bar": unchanged; larger: in step.
    expect(run({ title: { text: 'r', font: { size: 12 } }, tickfont: { size: 11 } }, 11)).toEqual([12, 11]);
    expect(run({ title: { text: 'r', font: { size: 12 } }, tickfont: { size: 11 } }, 22)).toEqual([24, 22]);
    // No sizes: Plotly's defaults from the layout font (12 → ticks 12, title 14), as #15 / #16 drew them.
    expect(run({ title: { text: 'r' } }, 12, { size: 12 })).toEqual([14, 12]);
    expect(run({ title: { text: 'r' } }, 12)).toEqual([14, 12]);
    expect(run({ title: { text: 'r' } }, 20, { size: 10 })).toEqual([24, 20]); // ticks 10, title 12 → 20, 24
  });

  it('styles annotations and trace text with the labels style', () => {
    const { layout: out, data: outData } = apply(BROWSER_SPEC, custom);
    expect(out.annotations).toEqual([{ text: 'Mean 0.1', x: 0.1, font: { ...LABELS, weight: 600 } }, 'odd']);
    expect(outData[0]).toEqual({ type: 'bar', x: [1], y: [2] });
    expect(outData[3]).toEqual({ type: 'scatter', mode: 'text', textfont: LABELS });
    // Per-point sizes stay; scalar colour and the family follow the format.
    expect(outData[4]).toEqual({
      type: 'scatter3d',
      textfont: { size: [11, 14], color: LABELS.color, family: LABELS.family, weight: 700 },
    });
    expect(outData[5]).toBeNull();
  });

  it('draws an optional title in bold, left-aligned on the whole chart, in its own band', () => {
    const format = { ...custom, showTitle: true };
    const { layout: out } = apply(BROWSER_SPEC, format, 'Distribution of r');
    expect(out.title).toEqual({
      text: '<b>Distribution of r</b>',
      font: TITLE,
      x: 0,
      xref: 'container',
      xanchor: 'left',
      y: 1,
      yref: 'container',
      yanchor: 'top',
      pad: { l: 12, r: 12, t: 8 },
    });
    expect(out.margin).toEqual({ l: 56, r: 16, t: 16 + 42, b: 48 }); // 20 × 1.3 = 26, + 16
  });

  it('draws wrapped title lines, each in bold, with a band for all of them', () => {
    const format = { ...custom, showTitle: true };
    const lines = ['Cross-correlation ·', 'HALLMARK_A (rows) ×', 'B <cols> & more…'];
    const { layout: out } = applyPlotlyFormat({ data: [], layout: layout(), spec: BROWSER_SPEC, format, titleLines: lines });
    const title = out.title as Record<string, unknown>;
    expect(title.text).toBe('<b>Cross-correlation ·</b><br><b>HALLMARK_A (rows) ×</b><br><b>B &lt;cols&gt; &amp; more…</b>');
    // Plotly lowers only a one-line title by its cap height (0.7 em); several lines get it as padding.
    expect(title.pad).toEqual({ l: 12, r: 12, t: 8 + 14 });
    expect(title.y).toBe(1);
    expect(out.margin).toEqual({ l: 56, r: 16, t: 16 + 94, b: 48 }); // 20 × 1.3 × 3 = 78, + 16
    // An empty list of lines falls back to the resolved title.
    const single = applyPlotlyFormat({ data: [], layout: layout(), spec: BROWSER_SPEC, format, defaultTitle: 'T', titleLines: [] });
    expect((single.layout.title as Record<string, unknown>).text).toBe('<b>T</b>');
  });

  it('escapes the title and uses the custom title while it still belongs to the chart', () => {
    const format = withTitleOverride({ ...custom, showTitle: true }, 'A <b> & "B"', 'Original');
    expect((apply(BROWSER_SPEC, format, 'Original').layout.title as Record<string, unknown>).text).toBe(
      '<b>A &lt;b&gt; &amp; &#34;B&#34;</b>',
    );
    expect((apply(BROWSER_SPEC, format, 'New gene').layout.title as Record<string, unknown>).text).toBe('<b>New gene</b>');
  });

  it('finds the custom title under the chart’s title key', () => {
    const format = withTitleOverride({ ...custom, showTitle: true }, 'Left', 'Original order · r', 'scope A|Original order · r');
    const draw = (titleKey?: string) =>
      (applyPlotlyFormat({ data: [], layout: {}, spec: BROWSER_SPEC, format, defaultTitle: 'Original order · r', titleKey })
        .layout.title as Record<string, unknown>).text;
    expect(draw('scope A|Original order · r')).toBe('<b>Left</b>');
    expect(draw('scope B|Original order · r')).toBe('<b>Original order · r</b>');
    expect(draw()).toBe('<b>Original order · r</b>');
  });

  it('adds the band to Plotly’s default top margin when the layout has none', () => {
    const format = { ...defaultChartFormat(BROWSER_SPEC), showTitle: true };
    const out = applyPlotlyFormat({ data: [], layout: { margin: { l: 0 } }, spec: BROWSER_SPEC, format });
    expect(out.layout.margin).toEqual({ l: 0, t: 100 + 34 });
    expect(applyPlotlyFormat({ data: [], layout: {}, spec: BROWSER_SPEC, format }).layout.margin).toEqual({ t: 134 });
  });

  it('removes the title when the optional title is off', () => {
    const out = applyPlotlyFormat({
      data: [],
      layout: deepFreeze({ title: { text: 'old' }, margin: { t: 20 } }),
      spec: BROWSER_SPEC,
      format: custom,
    });
    expect('title' in out.layout).toBe(false);
    expect(out.layout.margin).toEqual({ t: 20 });
  });

  it('only restyles a chart’s own title (text and position unchanged)', () => {
    const spec: ChartFormatSpec = { ...BROWSER_SPEC, title: 'always' };
    const input = deepFreeze({ title: { text: '<b>Ptgs2</b> · Liver', x: 0, y: 0.97, font: { size: 15, weight: 400 } } });
    const out = applyPlotlyFormat({ data: [], layout: input, spec, format: custom, defaultTitle: 'ignored' });
    expect(out.layout.title).toEqual({ text: '<b>Ptgs2</b> · Liver', x: 0, y: 0.97, font: { ...TITLE, weight: 400 } });
    expect(out.layout.margin).toBeUndefined();
  });

  it('leaves the title alone for title "none"', () => {
    const spec: ChartFormatSpec = { ...BROWSER_SPEC, title: 'none' };
    const input = deepFreeze({ title: { text: 'kept', font: { size: 9 } } });
    expect(applyPlotlyFormat({ data: [], layout: input, spec, format: custom }).layout.title).toEqual(input.title);
  });
});

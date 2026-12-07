/**
 * Vector PDF export through the real jsPDF and svg2pdf.js. Jest cannot load their ESM builds (which the
 * "browser" condition picks), so this file maps both packages to their UMD builds.
 */
import { inflateSync } from 'zlib';
import { PDF_IMAGE_NOTICE, exportPlotlyFigure, exportSvgElement } from '../export';

/** The Plotly instance export.ts loads lazily (set by a test). */
let mockPlotly: Record<string, unknown> = {};
/** The title of the stand-in Plotly chart's SVG. */
let mockTitle = '';
jest.mock('@/components/ivcca/Chart', () => ({ loadPlotly: () => Promise.resolve(mockPlotly) }));

jest.mock('jspdf', () => {
  // jsdom has no TextEncoder / TextDecoder, which jsPDF needs when it loads.
  const util = jest.requireActual<typeof import('util')>('util');
  const scope = globalThis as Record<string, unknown>;
  scope.TextEncoder ??= util.TextEncoder;
  scope.TextDecoder ??= util.TextDecoder;
  return jest.requireActual('jspdf/dist/jspdf.umd.js');
});
jest.mock('svg2pdf.js', () => {
  const actual = jest.requireActual('svg2pdf.js/dist/svg2pdf.umd.js');
  return { ...actual, svg2pdf: jest.fn(actual.svg2pdf) }; // records the SVG it converts
});

const SVG_OPEN = '<svg xmlns="http://www.w3.org/2000/svg" width="520" height="300" viewBox="0 0 520 300"';

function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

const latin1 = (bytes: Uint8Array) => Array.from(bytes, (b) => String.fromCharCode(b)).join('');

/** The decompressed content streams of a jsPDF file. */
function pdfContent(pdf: string): string {
  let content = '';
  for (const [, data] of pdf.matchAll(/(?<!end)stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try {
      content += latin1(inflateSync(Uint8Array.from(data, (c) => c.charCodeAt(0))));
    } catch {
      // not a deflated stream (e.g. image data)
    }
  }
  return content;
}

/** Where each text run of a jsPDF file is set: its text matrix origin (in the page's units, pt). */
function pdfTextRuns(pdf: string): Array<{ text: string; x: number; y: number }> {
  return Array.from(pdfContent(pdf).matchAll(/([-\d.]+) ([-\d.]+) Tm\s*\(((?:\\.|[^\\)])*)\) Tj/g), ([, x, y, text]) => ({
    text,
    x: Number(x),
    y: Number(y),
  }));
}

/** The PDF font each text run of a jsPDF file is set in (text → base font). */
function pdfTextFonts(pdf: string): Record<string, string> {
  const baseFonts = new Map<string, string>();
  for (const [, id, name] of pdf.matchAll(/(\d+) 0 obj\s*<<[^>]*?\/BaseFont \/([\w-]+)/g)) baseFonts.set(id, name);
  const fontNames = new Map<string, string>();
  const resources = /\/Font\s*<<([^>]*)>>/.exec(pdf)?.[1] ?? '';
  for (const [, name, id] of resources.matchAll(/\/(F\d+)\s+(\d+)\s+0\s+R/g)) fontNames.set(name, baseFonts.get(id) ?? '?');
  let content = '';
  for (const [, data] of pdf.matchAll(/(?<!end)stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    content += latin1(inflateSync(Uint8Array.from(data, (c) => c.charCodeAt(0))));
  }
  const fonts: Record<string, string> = {};
  for (const [, name, text] of content.matchAll(/\/(F\d+) [\d.]+ Tf[\s\S]*?\(((?:\\.|[^\\)])*)\) Tj/g)) {
    fonts[text] = fontNames.get(name) ?? '?';
  }
  return fonts;
}

describe('vector PDF export', () => {
  let saved: Blob[] = [];
  let measuring: PropertyDescriptor | undefined;
  const realCreate = URL.createObjectURL;
  const realRevoke = URL.revokeObjectURL;

  beforeAll(() => {
    // svg2pdf.js measures text with getBBox, which jsdom lacks.
    measuring = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox');
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value(this: SVGElement) {
        return { x: 0, y: 0, width: (this.textContent ?? '').length * 6, height: 12 };
      },
    });
  });

  afterAll(() => {
    if (measuring) Object.defineProperty(SVGElement.prototype, 'getBBox', measuring);
    else delete (SVGElement.prototype as { getBBox?: unknown }).getBBox;
  });

  beforeEach(() => {
    saved = [];
    // jsdom has no object URLs.
    URL.createObjectURL = jest.fn((blob: Blob) => {
      saved.push(blob);
      return `blob:test/${saved.length}`;
    });
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    // jsdom has no canvas; svg2pdf.js then measures text with getBBox only.
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    URL.createObjectURL = realCreate;
    URL.revokeObjectURL = realRevoke;
    document.body.innerHTML = '';
  });

  async function exportPdf(markup: string) {
    document.body.innerHTML = markup;
    const svg = document.querySelector('svg') as SVGSVGElement;
    const before = svg.outerHTML;
    await exportSvgElement(svg, 'pdf', 'chart');
    expect(svg.outerHTML).toBe(before); // the chart on the page is not changed
    const pdf = latin1(await readBlobBytes(saved[saved.length - 1]));
    expect(pdf.startsWith('%PDF-')).toBe(true);
    return pdfTextFonts(pdf);
  }

  it('sets semibold and other weights in Helvetica, bold above 500 (never in Times)', async () => {
    const fonts = await exportPdf(
      `${SVG_OPEN} style="font-family: Arial, Helvetica, sans-serif;">` +
        '<text x="10" y="20" text-anchor="middle" font-size="20" font-weight="600">12</text>' +
        '<text x="10" y="40" font-weight="bold">7</text>' +
        '<text x="10" y="60">Set A</text>' +
        '<text x="10" y="80" style="font-weight: 500">Medium</text>' +
        '<text x="10" y="100" style="font-weight: 800 !important">Heavy</text>' +
        '<text x="10" y="120" font-weight="300">Light</text>' +
        '<text x="10" y="140" font-weight="700" font-style="oblique">Slanted</text>' +
        '<text x="10" y="160" font-style="italic">Italic</text>' +
        '<g font-weight="600"><text x="10" y="180" font-weight="inherit">Inherited</text></g>' +
        '<text x="10" y="200" font-family="Georgia, serif" font-weight="600">Serif</text>' +
        '</svg>',
    );
    expect(fonts).toEqual({
      '12': 'Helvetica-Bold',
      '7': 'Helvetica-Bold',
      'Set A': 'Helvetica',
      Medium: 'Helvetica',
      Heavy: 'Helvetica-Bold',
      Light: 'Helvetica',
      Slanted: 'Helvetica-BoldOblique',
      Italic: 'Helvetica-Oblique',
      Inherited: 'Helvetica-Bold',
      Serif: 'Times-Bold',
    });
  });

  it('rewrites fonts in a <style> element without touching the rules that follow', async () => {
    // jsdom builds no style sheet for svg2pdf.js to read <style> rules from (browsers do), so this checks
    // the CSS svg2pdf.js is given.
    const { svg2pdf } = jest.requireMock<{ svg2pdf: jest.Mock }>('svg2pdf.js');
    svg2pdf.mockClear();
    await exportPdf(
      `${SVG_OPEN}><style>text{font-family:Georgia}.cut{fill:#ff0000;stroke:#0000ff}` +
        '.count{font-weight:600!important;font-style:oblique}.name{font-family:inherit}</style>' +
        '<rect class="cut" x="10" y="10" width="50" height="50"/>' +
        '<text class="count" x="10" y="100">12</text>' +
        '</svg>',
    );
    expect(svg2pdf).toHaveBeenCalledTimes(1);
    const converted = svg2pdf.mock.calls[0][0] as SVGSVGElement;
    expect(converted.querySelector('style')?.textContent).toBe(
      'text{font-family: times}.cut{fill:#ff0000;stroke:#0000ff}' +
        '.count{font-weight: bold !important;font-style: italic}.name{}',
    );
  });

  it('sets text without a font of its own in the page font', async () => {
    const markup = `${SVG_OPEN}><text x="10" y="20">Shared</text></svg>`;
    expect(await exportPdf(markup)).toEqual({ Shared: 'Helvetica' }); // jsdom computes no page font
    jest.spyOn(window, 'getComputedStyle').mockReturnValue({ fontFamily: 'Georgia, serif' } as CSSStyleDeclaration);
    expect(await exportPdf(markup)).toEqual({ Shared: 'Times-Roman' });
  });

  /** Saves the markup as a PDF and returns where its text runs are set (y in px, from the top). */
  async function exportRuns(markup: string) {
    document.body.innerHTML = markup;
    await exportSvgElement(document.querySelector('svg') as SVGSVGElement, 'pdf', 'chart');
    const pdf = latin1(await readBlobBytes(saved[saved.length - 1]));
    return pdfTextRuns(pdf).map((run) => ({ ...run, y: Math.round((run.y / 0.75) * 100) / 100 }));
  }

  it('spaces a smaller second title line as on screen (em offsets in px of the line that sets them)', async () => {
    // Count per Mouse's title as Plotly writes it: each line moves 1.3em of the 15 px title, the statistics
    // are set in an inner 11 px tspan. On screen the second baseline is at 12.6 + 1.3 × 15 = 32.1 px.
    const runs = await exportRuns(
      `${SVG_OPEN}><g class="g-gtitle"><text class="gtitle" x="48" y="12.6" text-anchor="start" dy="0.7em" ` +
        'style="font-family: Arial, Helvetica, sans-serif; font-size: 15px; fill: rgb(11, 11, 11); white-space: pre;">' +
        '<tspan class="line" dy="0em" x="48" y="12.6"><tspan style="font-weight:bold">Ptgs2</tspan> · Liver</tspan>' +
        '<tspan class="line" dy="1.3em" x="48" y="12.6"><tspan style="font-size:11px;fill:#52514e">Fold change 1.256</tspan></tspan>' +
        '</text></g></svg>',
    );
    expect(runs.find((run) => run.text === 'Ptgs2')?.y).toBe(12.6);
    expect(runs.find((run) => run.text === 'Fold change 1.256')?.y).toBe(32.1); // 26.9 before (1.3 × 11)
  });

  it('keeps the line spacing of a wrapped in-chart title', async () => {
    // A three-line title as applyPlotlyFormat lays it out (14 px; top padding 8 + 0.7 × 14 = 17.8 px).
    const line = (n: number, text: string) =>
      `<tspan class="line" dy="${(n * 1.3).toFixed(1)}em" x="12" y="17.8"><tspan style="font-weight:bold">${text}</tspan></tspan>`;
    const runs = await exportRuns(
      `${SVG_OPEN}><text class="gtitle" x="12" y="17.8" dy="0.7em" style="font-family: Arial; font-size: 14px;">` +
        `${line(0, 'First line')}${line(1, 'Second line')}${line(2, 'Third…')}</text>` +
        '<text x="10" y="200" dy="0.35em" font-size="10">Tick</text></svg>',
    );
    expect(runs.map((run) => [run.text, run.y])).toEqual([
      ['First line', 17.8], // where the browser draws it too (a line's own y drops the text's 0.7em)
      ['Second line', 36],
      ['Third\x85', 54.2], // "…" in WinAnsi
      ['Tick', 203.5], // an em offset on a plain text element: 0.35 × 10 px, as before
    ]);
  });
});

/** A 1 × 1 PNG. */
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pngBytes = () => Uint8Array.from(Buffer.from(PNG_BASE64, 'base64'));

describe('PDF of a chart with characters the PDF fonts lack', () => {
  let saved: Blob[] = [];
  const realCreate = URL.createObjectURL;
  const realRevoke = URL.revokeObjectURL;
  const realImage = window.Image;
  let drawn: Array<{ width: number; height: number }> = [];
  let measuring: PropertyDescriptor | undefined;

  beforeAll(() => {
    // svg2pdf.js measures text with getBBox, which jsdom lacks.
    measuring = Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox');
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value(this: SVGElement) {
        return { x: 0, y: 0, width: (this.textContent ?? '').length * 6, height: 12 };
      },
    });
  });

  afterAll(() => {
    if (measuring) Object.defineProperty(SVGElement.prototype, 'getBBox', measuring);
    else delete (SVGElement.prototype as { getBBox?: unknown }).getBBox;
  });

  beforeEach(() => {
    saved = [];
    drawn = [];
    URL.createObjectURL = jest.fn((blob: Blob) => {
      saved.push(blob);
      return `blob:test/${saved.length}`;
    });
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    // jsdom draws no images: the SVG "loads" at once and the canvas yields a real (tiny) PNG.
    window.Image = class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_url: string) {
        setTimeout(() => this.onload?.(), 0);
      }
    } as unknown as typeof Image;
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      return {
        fillStyle: '',
        font: '',
        fillRect: () => undefined,
        drawImage: () => drawn.push({ width: this.width, height: this.height }),
        measureText: (text: string) => ({ width: text.length * 6 }), // svg2pdf.js measures text with it
      } as unknown as CanvasRenderingContext2D;
    } as unknown as HTMLCanvasElement['getContext']);
    jest
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((callback: BlobCallback) => callback(new Blob([pngBytes()], { type: 'image/png' })));
  });

  afterEach(() => {
    jest.restoreAllMocks();
    URL.createObjectURL = realCreate;
    URL.revokeObjectURL = realRevoke;
    window.Image = realImage;
    document.body.innerHTML = '';
  });

  it('saves an image of an SVG chart at 3× instead, and says so', async () => {
    document.body.innerHTML = `${SVG_OPEN}><text x="10" y="20">肝脏通路 Overlap</text><text x="10" y="60">Set A</text></svg>`;
    const result = await exportSvgElement(document.querySelector('svg') as SVGSVGElement, 'pdf', 'venn');
    expect(result).toEqual({ notice: PDF_IMAGE_NOTICE });
    expect(drawn).toEqual([{ width: 1560, height: 900 }]); // 520 × 300 at 3×
    const pdf = latin1(await readBlobBytes(saved[saved.length - 1]));
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf).toMatch(/\/Subtype \/Image/);
    expect(pdf).toMatch(/\/MediaBox \[0 0 390\.?0* 225\.?0*\]/); // the chart's size in pt
    expect(pdfTextRuns(pdf)).toEqual([]); // no text set in a font that would print "?"
  });

  it('keeps vector text when every character has a glyph (Greek letters are spelled out)', async () => {
    document.body.innerHTML = `${SVG_OPEN}><text x="10" y="20">TGF-β · r ≥ 0.5</text></svg>`;
    const result = await exportSvgElement(document.querySelector('svg') as SVGSVGElement, 'pdf', 'venn');
    expect(result).toEqual({});
    expect(drawn).toEqual([]);
    const pdf = latin1(await readBlobBytes(saved[saved.length - 1]));
    expect(pdfTextRuns(pdf).map((run) => run.text)).toEqual(['TGF-beta \xb7 r >= 0.5']);
  });

  it('takes a 3× picture of a Plotly chart from Plotly itself', async () => {
    const svgMarkup = (title: string) =>
      `${SVG_OPEN}><g class="g-gtitle"><text class="gtitle" x="12" y="8" dy="0.7em" style="font-size: 14px;">${title}</text></g></svg>`;
    const toImage = jest.fn(async (_gd: HTMLElement, options: Record<string, unknown>) =>
      options.format === 'png' ? `data:image/png;base64,${PNG_BASE64}` : svgMarkup(String(mockTitle)),
    );
    mockPlotly = { toImage, downloadImage: jest.fn() };
    const gd = document.createElement('div');
    Object.defineProperties(gd, { clientWidth: { value: 520 }, clientHeight: { value: 300 } });

    mockTitle = 'Distribution of r';
    expect(await exportPlotlyFigure(gd, 'pdf', 'distribution')).toEqual({});
    expect(toImage).toHaveBeenCalledTimes(1);
    expect(pdfTextRuns(latin1(await readBlobBytes(saved[saved.length - 1]))).map((run) => run.text)).toEqual([
      'Distribution of r',
    ]);

    toImage.mockClear();
    mockTitle = '肝脏通路的相关性';
    expect(await exportPlotlyFigure(gd, 'pdf', 'distribution')).toEqual({ notice: PDF_IMAGE_NOTICE });
    expect(toImage).toHaveBeenLastCalledWith(gd, { format: 'png', width: 520, height: 300, scale: 3 });
    const pdf = latin1(await readBlobBytes(saved[saved.length - 1]));
    expect(pdf).toMatch(/\/Subtype \/Image/);
    expect(pdfTextRuns(pdf)).toEqual([]);
  });
});

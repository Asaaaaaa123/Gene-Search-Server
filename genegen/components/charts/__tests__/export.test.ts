import {
  exportErrorReason,
  exportRasterImage,
  exportSvgElement,
  hasCharsPdfFontsLack,
  isChunkLoadError,
  pdfSafeText,
  pdfStandardFont,
} from '../export';

describe('failed code loads', () => {
  const chunkError = () => {
    const error = new Error('Loading chunk 6210 failed.\n(error: https://example.org/_next/static/chunks/6210.js)');
    error.name = 'ChunkLoadError';
    return error;
  };

  it('recognises webpack and browser messages for a code chunk that cannot be loaded', () => {
    expect(isChunkLoadError(chunkError())).toBe(true);
    expect(isChunkLoadError(new Error('Loading CSS chunk 12 failed.'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/y.js'))).toBe(true);
    expect(isChunkLoadError(new Error('svg2pdf failed'))).toBe(false);
    expect(isChunkLoadError('Loading chunk 1 failed.')).toBe(false);
  });

  it('explains them plainly, and keeps other messages', () => {
    expect(exportErrorReason(chunkError())).toBe(
      'Part of the page could not be loaded; the site may have been updated. Reload the page and try again.',
    );
    expect(exportErrorReason(new Error('The chart is not visible, so it cannot be saved.'))).toBe(
      'The chart is not visible, so it cannot be saved.',
    );
    expect(exportErrorReason(new Error(''))).toBe('unknown error');
    expect(exportErrorReason('odd')).toBe('unknown error');
  });
});

describe('pdfStandardFont', () => {
  it.each([
    ['Arial, Helvetica, sans-serif', 'helvetica'],
    ['Helvetica, Arial, sans-serif', 'helvetica'],
    ['Verdana, Geneva, sans-serif', 'helvetica'],
    ['"DejaVu Sans", Arial, sans-serif', 'helvetica'],
    ["'Times New Roman', Times, serif", 'times'],
    ['Georgia, "Times New Roman", serif', 'times'],
    ['"DejaVu Serif", "Times New Roman", serif', 'times'],
    ['STIXGeneral, "Times New Roman", serif', 'times'],
    ['"Courier New", Courier, monospace', 'courier'],
    ['"DejaVu Sans Mono", "Courier New", monospace', 'courier'],
    ['var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif', 'helvetica'],
    ['"Some Font", serif', 'times'],
    ['Wingdings', 'helvetica'],
    ['constructor', 'helvetica'],
  ])('%s → %s', (stack, font) => {
    expect(pdfStandardFont(stack)).toBe(font);
  });
});

describe('pdfSafeText', () => {
  const char = (code: number) => String.fromCodePoint(code);
  const MINUS = char(0x2212);
  const EN_DASH = char(0x2013);

  it('keeps text the standard fonts can show', () => {
    const latin1AndCp1252 = `Ptgs2 ${char(0xb7)} Liver ${char(0x2014)} 10 ${char(0xb5)}m ${char(0xd7)} 2 ${char(0xb0)}C ${char(0x201c)}ok${char(0x201d)} ${char(0x2026)}`;
    expect(pdfSafeText(latin1AndCp1252)).toBe(latin1AndCp1252);
  });

  it('replaces characters the standard fonts lack', () => {
    expect(pdfSafeText(`r = ${MINUS}0.52`)).toBe(`r = ${EN_DASH}0.52`);
    expect(pdfSafeText(`z ${char(0x2265)} 1.96, p ${char(0x2264)} 0.05`)).toBe('z >= 1.96, p <= 0.05');
    expect(pdfSafeText(`cut ${char(0x2192)} 5 clusters`)).toBe('cut -> 5 clusters');
    expect(pdfSafeText(`TGF-${char(0x3b2)} and NF-${char(0x3ba)}B`)).toBe('TGF-beta and NF-kappaB');
    expect(pdfSafeText(`${char(0x394)} expression, 5 ${char(0x3bc)}m, ${char(0x3a3)}, ${char(0x392)}`)).toBe(
      `Delta expression, 5 ${char(0xb5)}m, Sigma, B`,
    );
    expect(pdfSafeText(`a${char(0x2009)}b${char(0x200b)}c`)).toBe('a bc');
  });

  it('turns unknown characters into "?" and drops control characters', () => {
    expect(pdfSafeText(`${char(0x6f22)}${char(0x5b57)} ${char(0x1f600)}`)).toBe('?? ?');
    expect(pdfSafeText(`a${char(0x07)}b${char(0x85)}c`)).toBe('abc');
  });

  it('tells text the PDF fonts cannot show at all (Chinese, emoji …) from text they can', () => {
    expect(hasCharsPdfFontsLack('肝脏通路')).toBe(true);
    expect(hasCharsPdfFontsLack(`Overlap ${char(0x1f9ec)}`)).toBe(true);
    expect(hasCharsPdfFontsLack(`TGF-${char(0x3b2)} ${MINUS}0.5 ${char(0x2265)} ${char(0xb7)} ${char(0x2026)}`)).toBe(false);
    expect(hasCharsPdfFontsLack(`a${char(0x07)}b`)).toBe(false); // dropped, not missing
    expect(hasCharsPdfFontsLack('Distribution of r')).toBe(false);
  });
});

/** jsdom's Blob has no text() / arrayBuffer() (browsers do), so tests read blobs with FileReader. */
function readBlob(blob: Blob, as: 'text'): Promise<string>;
function readBlob(blob: Blob, as: 'buffer'): Promise<ArrayBuffer>;
function readBlob(blob: Blob, as: 'text' | 'buffer'): Promise<string | ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string | ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    if (as === 'text') reader.readAsText(blob);
    else reader.readAsArrayBuffer(blob);
  });
}

describe('downloads', () => {
  const created: Blob[] = [];
  const clicked: string[] = [];
  const realCreate = URL.createObjectURL;
  const realRevoke = URL.revokeObjectURL;
  const hadArrayBuffer = typeof Blob.prototype.arrayBuffer === 'function';

  beforeAll(() => {
    if (!hadArrayBuffer) {
      Blob.prototype.arrayBuffer = function arrayBuffer(this: Blob) {
        return readBlob(this, 'buffer');
      };
    }
  });

  afterAll(() => {
    if (!hadArrayBuffer) delete (Blob.prototype as Partial<Blob>).arrayBuffer;
  });

  beforeEach(() => {
    jest.useFakeTimers();
    created.length = 0;
    clicked.length = 0;
    URL.createObjectURL = jest.fn((blob: Blob) => {
      created.push(blob);
      return `blob:test/${created.length}`;
    });
    URL.revokeObjectURL = jest.fn();
    jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
      clicked.push(this.download);
    });
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
    jest.restoreAllMocks();
    URL.createObjectURL = realCreate;
    URL.revokeObjectURL = realRevoke;
    document.body.innerHTML = '';
  });

  it('saves a standalone copy of an SVG chart and leaves the chart unchanged', async () => {
    document.body.innerHTML =
      '<svg width="200" height="100" style="font-family: Arial"><rect width="10" height="10"/><text x="1" y="2">Hi</text></svg>';
    const svg = document.querySelector('svg') as SVGSVGElement;
    const before = svg.outerHTML;

    await exportSvgElement(svg, 'svg', 'dendrogram');

    expect(clicked).toEqual(['dendrogram.svg']);
    const markup = await readBlob(created[0], 'text');
    expect(markup.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(markup).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(markup).toContain('viewBox="0 0 200 100"');
    expect(markup).toMatch(/<svg[^>]*><rect x="0" y="0" width="200" height="100" fill="#ffffff"/);
    expect(markup).not.toContain('font-family="'); // the chart's own font is kept
    expect(svg.outerHTML).toBe(before);
    expect(document.querySelectorAll('a')).toHaveLength(0);

    jest.advanceTimersByTime(10_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test/1');
  });

  it('gives text without a font of its own the page font, so the file is not drawn in serif', async () => {
    const rootTag = async () => {
      document.body.innerHTML = '<svg width="200" height="100"><text x="1" y="2">12</text></svg>';
      await exportSvgElement(document.querySelector('svg') as SVGSVGElement, 'svg', 'venn');
      const markup = await readBlob(created[created.length - 1], 'text');
      return /<svg[^>]*>/.exec(markup)?.[0] ?? '';
    };
    const pageFont = (fontFamily: string) =>
      jest.spyOn(window, 'getComputedStyle').mockReturnValue({ fontFamily } as CSSStyleDeclaration);

    pageFont('Geist, ui-sans-serif, system-ui, sans-serif');
    expect(await rootTag()).toContain('font-family="Geist, ui-sans-serif, system-ui, sans-serif"');
    pageFont('Georgia');
    expect(await rootTag()).toContain('font-family="Georgia, sans-serif"'); // always ends in a generic family
    pageFont('');
    expect(await rootTag()).toContain('font-family="Arial, Helvetica, sans-serif"');
  });

  it('saves a PNG blob as it is', async () => {
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], { type: 'image/png' });
    await exportRasterImage(png, 'png', 'network');
    expect(clicked).toEqual(['network.png']);
    expect(created[0]).toBe(png);
  });

  it('rejects an image that is not a PNG', async () => {
    await expect(exportRasterImage(new Blob(['x'], { type: 'image/jpeg' }), 'pdf', 'network')).rejects.toThrow(
      'not a PNG',
    );
    await expect(exportRasterImage(new Blob(['not a png']), 'pdf', 'network')).rejects.toThrow('not a PNG');
    expect(clicked).toEqual([]);
  });
});

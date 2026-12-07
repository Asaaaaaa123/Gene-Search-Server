/**
 * Saving browser-drawn charts as PNG, SVG or PDF.
 *
 * PDF is vector: jsPDF and svg2pdf.js are loaded only when a PDF is requested, and text stays text,
 * set in the PDF standard fonts (Helvetica, Times, Courier). A chart with characters those fonts do not
 * have (Chinese, emoji …) is saved as a PDF holding an image of it instead, with a notice saying so.
 * Every export rejects when it fails, so the caller can show the error, and resolves to an ExportResult.
 */
import type { ChartExportFormat } from '@/lib/chart-style';
import type { PlotlyLike } from '@/components/ivcca/Chart';
import { cssFontFamily } from './format';

/** What a finished export reports: a note for the user (not an error), if any. */
export type ExportResult = { notice?: string };

/** Notice of a PDF that holds an image of the chart instead of vector text. */
export const PDF_IMAGE_NOTICE =
  'This PDF holds an image of the chart, because the chart has characters (such as Chinese) that the PDF fonts cannot show.';

const PDF_TOOLS_FAILED =
  'The PDF tools could not be loaded; the site may have been updated. Reload the page and try again.';
const PAGE_CODE_FAILED =
  'Part of the page could not be loaded; the site may have been updated. Reload the page and try again.';

/**
 * Whether an error is a failed dynamic import: after a redeploy the old code chunks are gone (webpack's
 * ChunkLoadError, or the browser's own message for module scripts).
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === 'ChunkLoadError' ||
    /Loading (CSS )?chunk \S+ failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(
      error.message,
    )
  );
}

/** The reason to show for a failed export (a failed code load gets a plain explanation). */
export function exportErrorReason(error: unknown): string {
  if (isChunkLoadError(error)) return PAGE_CODE_FAILED;
  return error instanceof Error && error.message ? error.message : 'unknown error';
}

/** Loads a PDF library; a failed load (e.g. after a redeploy) gets a plain explanation. */
async function loadPdfModule<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    throw isChunkLoadError(error) ? new Error(PDF_TOOLS_FAILED) : error;
  }
}

const loadJsPdf = () => loadPdfModule(() => import('jspdf')).then((module) => module.jsPDF);
const loadSvg2pdf = () => loadPdfModule(() => import('svg2pdf.js')).then((module) => module.svg2pdf);

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

/** CSS pixels → PDF points. */
const PX_TO_PT = 0.75;
/** PNG files are drawn at 3× the on-screen size. */
const PNG_SCALE = 3;
/** Largest page side a PDF allows (200 inches). */
const MAX_PDF_SIDE_PT = 14400;
/** Canvas limits that every current desktop browser accepts. */
const MAX_CANVAS_SIDE = 16384;
const MAX_CANVAS_AREA = 64_000_000;
/** Some browsers read the file after click() returns, so the object URL is released a little later. */
const REVOKE_DELAY_MS = 10_000;
/** Only inline images are embedded in PDFs (no network requests). */
const INLINE_IMAGE_URL = /^\s*data:image\//i;

/** Saves a blob under `filename` (including its extension). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  }
}

async function getPlotly(): Promise<PlotlyLike> {
  // Chart.tsx imports this module, so its Plotly loader is reached lazily: no import cycle at load time.
  const { loadPlotly } = await import('@/components/ivcca/Chart');
  return loadPlotly();
}

/**
 * Saves a Plotly chart (`gd` is the graph div). PNG is 3× the on-screen size and SVG comes straight from
 * Plotly; PDF converts Plotly's SVG to a vector PDF of the same size (or holds a 3× image of the chart when
 * its text has characters the PDF fonts lack, and says so in the result's notice).
 */
export async function exportPlotlyFigure(
  gd: HTMLElement,
  format: ChartExportFormat,
  filename: string,
): Promise<ExportResult> {
  const width = gd.clientWidth;
  const height = gd.clientHeight;
  if (!width || !height) throw new Error('The chart is not visible, so it cannot be saved.');
  const Plotly = await getPlotly();
  if (format === 'pdf') {
    const image = await Plotly.toImage(gd, { format: 'svg', width, height, imageDataOnly: true });
    const svg = parseSvgMarkup(svgMarkupFromImage(image));
    if (svgHasTextPdfFontsLack(svg)) {
      const png = await Plotly.toImage(gd, { format: 'png', width, height, scale: PNG_SCALE });
      await savePngAsPdf(bytesFromDataUrl(png), { width, height }, filename);
      return { notice: PDF_IMAGE_NOTICE };
    }
    return svgElementToPdf(svg, filename, { width, height });
  }
  await Plotly.downloadImage(gd, { format, filename, scale: format === 'png' ? PNG_SCALE : 1, width, height });
  return {};
}

function base64Bytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** The bytes of a base64 data URL such as Plotly's PNG (a bare string is taken as base64). */
function bytesFromDataUrl(url: string): Uint8Array {
  const text = url.trim();
  const comma = text.indexOf(',');
  return base64Bytes(text.startsWith('data:') && comma >= 0 ? text.slice(comma + 1) : text);
}

/** Plotly returns an SVG either as markup or as a data URL, depending on `imageDataOnly`. */
function svgMarkupFromImage(image: string): string {
  const text = image.trim();
  if (!text.startsWith('data:')) return text;
  const comma = text.indexOf(',');
  if (comma < 0) throw new Error('The chart could not be converted to SVG.');
  const payload = text.slice(comma + 1);
  if (/;base64$/i.test(text.slice(0, comma))) return new TextDecoder().decode(base64Bytes(payload));
  return decodeURIComponent(payload);
}

function parseSvgMarkup(markup: string): SVGSVGElement {
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const root = parsed.documentElement;
  if (parsed.getElementsByTagName('parsererror').length > 0 || root.namespaceURI !== SVG_NS) {
    throw new Error('The chart could not be converted to SVG.');
  }
  const svg: Node = document.importNode(root, true);
  if (!(svg instanceof SVGSVGElement)) throw new Error('The chart could not be converted to SVG.');
  return svg;
}

function checkedSize(size: { width: number; height: number }): { width: number; height: number } {
  const { width, height } = size;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('The chart has no size, so it cannot be saved.');
  }
  return { width, height };
}

/** PDF page size (points) for a picture of `width` × `height` CSS pixels, within the PDF page limit. */
function pdfPageSize(width: number, height: number): { w: number; h: number } {
  const w = width * PX_TO_PT;
  const h = height * PX_TO_PT;
  const fit = Math.min(1, MAX_PDF_SIDE_PT / Math.max(w, h));
  return { w: w * fit, h: h * fit };
}

/** A one-page PDF of exactly `page` (points) with a white background. */
function whitePdfPage(JsPdf: Awaited<ReturnType<typeof loadJsPdf>>, page: { w: number; h: number }) {
  const doc = new JsPdf({
    unit: 'pt',
    format: [page.w, page.h],
    orientation: page.w > page.h ? 'landscape' : 'portrait',
    compress: true,
    putOnlyUsedFonts: true,
  });
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, page.w, page.h, 'F');
  return doc;
}

type PdfStandardFont = 'helvetica' | 'times' | 'courier';

const PDF_FONT_BY_FAMILY = new Map<string, PdfStandardFont>([
  ...['arial', 'helvetica', 'helvetica neue', 'verdana', 'geneva', 'tahoma', 'segoe ui', 'open sans', 'dejavu sans',
    'sans-serif', 'system-ui', 'ui-sans-serif', '-apple-system'].map((name): [string, PdfStandardFont] => [name, 'helvetica']),
  ...['times new roman', 'times', 'georgia', 'dejavu serif', 'stixgeneral', 'stix', 'serif', 'ui-serif'].map(
    (name): [string, PdfStandardFont] => [name, 'times'],
  ),
  ...['courier new', 'courier', 'dejavu sans mono', 'monospace', 'ui-monospace', 'consolas', 'menlo'].map(
    (name): [string, PdfStandardFont] => [name, 'courier'],
  ),
]);

/**
 * The PDF standard font for a CSS font stack: the first family it recognises decides
 * (sans → helvetica, serif → times, monospace → courier); anything unknown is helvetica.
 */
export function pdfStandardFont(fontFamily: string): PdfStandardFont {
  for (const part of fontFamily.split(',')) {
    const name = part.trim().replace(/^["']|["']$/g, '').trim().toLowerCase();
    const font = PDF_FONT_BY_FAMILY.get(name);
    if (font) return font;
  }
  return 'helvetica';
}

/** Unicode characters beyond Latin-1 that the PDF standard fonts have (Windows-1252 extras). */
const CP1252_EXTRAS = new Set([
  0x152, 0x153, 0x160, 0x161, 0x178, 0x17d, 0x17e, 0x192, 0x2c6, 0x2dc, 0x2013, 0x2014, 0x2018, 0x2019, 0x201a,
  0x201c, 0x201d, 0x201e, 0x2020, 0x2021, 0x2022, 0x2026, 0x2030, 0x2039, 0x203a, 0x20ac, 0x2122,
]);

const GREEK_NAMES = [
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu', 'nu',
  'xi', 'omicron', 'pi', 'rho', 'sigma', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega',
];

/** Capital Greek letters that look like Latin letters (Alpha, Beta, Epsilon ...). */
const GREEK_LATIN_LOOKALIKES: Array<[number, string]> = [
  [0x391, 'A'], [0x392, 'B'], [0x395, 'E'], [0x396, 'Z'], [0x397, 'H'], [0x399, 'I'], [0x39a, 'K'],
  [0x39c, 'M'], [0x39d, 'N'], [0x39f, 'O'], [0x3a1, 'P'], [0x3a4, 'T'], [0x3a5, 'Y'], [0x3a7, 'X'],
];

const EN_DASH = String.fromCharCode(0x2013);
const EM_DASH = String.fromCharCode(0x2014);
const MIDDLE_DOT = String.fromCharCode(0xb7);
const MICRO_SIGN = String.fromCharCode(0xb5);

/** Replacements, by code point, for characters the PDF standard fonts lack (other unknown ones become "?"). */
const PDF_TEXT_REPLACEMENTS: ReadonlyMap<number, string> = (() => {
  const map = new Map<number, string>([
    [0x2212, EN_DASH], // minus sign: the en dash is the closest glyph the standard fonts have
    [0x2010, '-'], // hyphen
    [0x2011, '-'], // non-breaking hyphen
    [0x2012, EN_DASH], // figure dash
    [0x2015, EM_DASH], // horizontal bar
    [0x2264, '<='],
    [0x2265, '>='],
    [0x2260, '!='],
    [0x2248, '~'],
    [0x223c, '~'],
    [0x221e, 'inf'],
    [0x2190, '<-'],
    [0x2192, '->'],
    [0x2194, '<->'],
    [0x21d2, '=>'],
    [0x2032, "'"], // prime
    [0x2033, '"'], // double prime
    [0x2044, '/'], // fraction slash
    [0x2215, '/'], // division slash
    [0x2217, '*'], // asterisk operator
    [0x22c5, MIDDLE_DOT], // dot operator
    [0x2219, MIDDLE_DOT], // bullet operator
    [0x202f, ' '], // narrow no-break space
    [0x205f, ' '], // medium mathematical space
  ]);
  for (let code = 0x2000; code <= 0x200a; code += 1) map.set(code, ' '); // typographic spaces
  for (const code of [0x200b, 0x200c, 0x200d, 0x2060, 0xfeff]) map.set(code, ''); // zero-width characters
  // Greek letters are spelled out (pathway names such as "TGF-beta" or "NF-kappaB").
  GREEK_NAMES.forEach((name, i) => {
    map.set(0x3b1 + i, name);
    if (0x391 + i !== 0x3a2) map.set(0x391 + i, name.charAt(0).toUpperCase() + name.slice(1)); // U+03A2 is unassigned
  });
  for (const [code, latin] of GREEK_LATIN_LOOKALIKES) map.set(code, latin);
  map.set(0x3bc, MICRO_SIGN); // mu becomes the micro sign
  map.set(0x3d5, 'phi'); // phi symbol
  map.set(0x3f5, 'epsilon'); // lunate epsilon
  return map;
})();

/**
 * How the PDF standard fonts show one character: itself, a replacement ('' drops a control character),
 * or null when they have no glyph for it at all.
 */
function pdfChar(char: string): string | null {
  const code = char.codePointAt(0) ?? 0;
  if (
    (code >= 0x20 && code <= 0x7e) ||
    (code >= 0xa0 && code <= 0xff) ||
    code === 0x09 ||
    code === 0x0a ||
    code === 0x0d ||
    CP1252_EXTRAS.has(code)
  ) {
    return char;
  }
  const replacement = PDF_TEXT_REPLACEMENTS.get(code);
  if (replacement !== undefined) return replacement;
  return code > 0x9f ? null : '';
}

/**
 * Text as the PDF standard fonts can show it (Windows-1252). Other characters would make jsPDF garble
 * the whole string, so they are replaced (a minus sign by an en dash, the greater-or-equal sign by ">=",
 * Greek letters by their names ...) or, when unknown, become "?".
 */
export function pdfSafeText(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  let out = '';
  for (const char of text) out += pdfChar(char) ?? '?';
  return out;
}

/** Whether a text has characters the PDF standard fonts cannot show at all (Chinese, emoji …). */
export function hasCharsPdfFontsLack(text: string): boolean {
  if (/^[\x20-\x7e]*$/.test(text)) return false;
  for (const char of text) if (pdfChar(char) === null) return true;
  return false;
}

/** Whether any text an SVG draws has characters the PDF standard fonts cannot show. */
function svgHasTextPdfFontsLack(svg: Element): boolean {
  for (const el of Array.from(svg.querySelectorAll('text, tspan, textPath'))) {
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE && hasCharsPdfFontsLack(node.nodeValue ?? '')) return true;
    }
  }
  return false;
}

/** The font properties svgForPdf rewrites, as attributes and as CSS declarations. */
const PDF_FONT_PROPERTIES = ['font-family', 'font-weight', 'font-style'] as const;

/** Values that make an element inherit the property, which svg2pdf.js does when the property is absent. */
const INHERITING_VALUES = new Set(['inherit', 'unset', 'revert', 'revert-layer']);

/**
 * A font property value as svg2pdf.js can render it with the PDF standard fonts, or null to drop it (the
 * element then inherits it). svg2pdf.js only knows the weights normal / bold (400 / 700) and the styles
 * normal / italic: any other weight (500, 600 …) or an oblique style makes it set the text in Times-Roman.
 * The standard fonts have two weights, so weights above 500 are bold, as CSS picks them for such a font.
 */
function pdfFontValue(property: string, value: string): string | null {
  const keyword = value.trim().toLowerCase();
  if (keyword === '' || INHERITING_VALUES.has(keyword)) return null;
  switch (property.toLowerCase()) {
    case 'font-family':
      return pdfStandardFont(value);
    case 'font-weight':
      return keyword === 'bold' || keyword === 'bolder' || Number(keyword) > 500 ? 'bold' : 'normal';
    default:
      return keyword.startsWith('italic') || keyword.startsWith('oblique') ? 'italic' : 'normal';
  }
}

/**
 * A font declaration in CSS text (a style attribute or a <style> element). The value ends where the
 * declaration ends (`;`, a brace or `!important`), so the rules after it are never touched.
 */
const FONT_DECLARATION = /(font-family|font-weight|font-style)\s*:\s*((?:"[^"]*"|'[^']*'|[^;{}"'!])+)(!\s*important)?/gi;

function pdfFontCss(css: string): string {
  return css.replace(FONT_DECLARATION, (_match, property: string, value: string, important?: string) => {
    const next = pdfFontValue(property, value);
    return next === null ? '' : `${property}: ${next}${important ? ' !important' : ''}`;
  });
}

function allElements(root: Element): Element[] {
  return [root, ...Array.from(root.querySelectorAll('*'))];
}

/** Whether an element sets its own font family (attribute or inline style). */
function declaresFontFamily(el: Element): boolean {
  return el.hasAttribute('font-family') || /font-family/i.test(el.getAttribute('style') ?? '');
}

const GENERIC_FONT_FAMILY =
  /(^|,)\s*(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|math|emoji|fangsong)\s*(,|$)/i;

/**
 * The font an SVG's text inherits on the page (ending in a generic family), or Arial for an SVG that is not
 * in the page. A saved copy no longer sits in the page, so text without a font of its own would otherwise
 * fall back to the viewer's default serif font.
 */
function pageFontFamily(svg: SVGSVGElement): string {
  const view = svg.ownerDocument.defaultView;
  const family = svg.isConnected && view ? view.getComputedStyle(svg).fontFamily.trim() : '';
  if (!family) return cssFontFamily('Arial');
  return GENERIC_FONT_FAMILY.test(family) ? family : `${family}, sans-serif`;
}

/** Makes the SVG self-contained: namespaces, explicit pixel size and a viewBox. */
function frameSvg(svg: SVGSVGElement, width: number, height: number): void {
  if (!svg.hasAttribute('xmlns')) svg.setAttributeNS(XMLNS_NS, 'xmlns', SVG_NS);
  if (!svg.hasAttribute('xmlns:xlink') && svg.querySelector('[*|href]')) {
    svg.setAttributeNS(XMLNS_NS, 'xmlns:xlink', XLINK_NS);
  }
  if (!svg.hasAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
}

/** Font size of SVG text when nothing sets one (the browsers' default). */
const DEFAULT_FONT_SIZE_PX = 16;
const FONT_SIZE_VALUE = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(px|pt|em|rem|%)?$/i;
const EM_LENGTH = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)em\s*$/i;

/** A font-size value in px (`parent`: the inherited size, for em and %), or null when it is not a length. */
function parseFontSize(value: string | null, parent: number): number | null {
  const match = value ? FONT_SIZE_VALUE.exec(value.trim()) : null;
  if (!match) return null;
  const n = parseFloat(match[1]);
  switch ((match[2] ?? 'px').toLowerCase()) {
    case 'pt':
      return (n * 4) / 3;
    case 'em':
      return n * parent;
    case 'rem':
      return n * DEFAULT_FONT_SIZE_PX;
    case '%':
      return (n * parent) / 100;
    default:
      return n;
  }
}

/**
 * The font size (px) of each element of an SVG: what the page computed for it when the SVG is on the page,
 * else what its font-size style and attributes (its own, then its ancestors') give.
 */
function fontSizeResolver(original: Element, clone: Element): (el: Element) => number {
  const view = original.ownerDocument.defaultView;
  const live = original.isConnected && view ? allElements(original) : null;
  const copies = allElements(clone);
  const index = new Map(copies.map((el, i) => [el, i]));
  const cache = new Map<Element, number>();
  const declared = (el: Element | null): number => {
    if (!el || !index.has(el)) return DEFAULT_FONT_SIZE_PX;
    const known = cache.get(el);
    if (known !== undefined) return known;
    const parent = declared(el.parentElement);
    const style = /(?:^|;)\s*font-size\s*:\s*([^;!]+)/i.exec(el.getAttribute('style') ?? '')?.[1] ?? null;
    const size = parseFontSize(style, parent) ?? parseFontSize(el.getAttribute('font-size'), parent) ?? parent;
    cache.set(el, size);
    return size;
  };
  return (el) => {
    const i = index.get(el);
    if (live && view && i !== undefined && live.length === copies.length) {
      const size = parseFloat(view.getComputedStyle(live[i]).fontSize);
      if (size > 0) return size;
    }
    return declared(el);
  };
}

/**
 * svg2pdf.js converts a `dx` / `dy` in em with the font size of the text it moves, not of the element that
 * sets it: a line spaced 1.3em by its tspan but set in a smaller inner tspan moves too little. So em values
 * become px, from the font size of the element that sets them.
 */
function resolveEmOffsets(original: Element, clone: Element): void {
  const fontSize = fontSizeResolver(original, clone);
  for (const el of Array.from(clone.querySelectorAll('text, tspan'))) {
    for (const attr of ['dx', 'dy']) {
      const match = EM_LENGTH.exec(el.getAttribute(attr) ?? '');
      if (match) el.setAttribute(attr, String(Math.round(parseFloat(match[1]) * fontSize(el) * 1000) / 1000));
    }
  }
}

/**
 * A copy of the SVG that svg2pdf.js renders faithfully with the PDF standard fonts: font families, weights
 * and styles are rewritten to ones it knows (attributes, inline styles and <style> elements), and em
 * offsets of text lines become px.
 */
function svgForPdf(svg: SVGSVGElement, width: number, height: number): SVGSVGElement {
  const clone = svg.cloneNode(true);
  if (!(clone instanceof SVGSVGElement)) throw new Error('The chart could not be copied for the PDF.');
  resolveEmOffsets(svg, clone);
  frameSvg(clone, width, height);
  for (const el of allElements(clone)) {
    for (const property of PDF_FONT_PROPERTIES) {
      const value = el.getAttribute(property);
      if (value === null) continue;
      const next = pdfFontValue(property, value);
      if (next === null) el.removeAttribute(property);
      else el.setAttribute(property, next);
    }
    const style = el.getAttribute('style');
    if (style && /font-(family|weight|style)/i.test(style)) el.setAttribute('style', pdfFontCss(style));
    if (el.localName === 'style' && el.textContent) el.textContent = pdfFontCss(el.textContent);
  }
  // Text without a font inherits the page font on screen; svg2pdf.js would default to Times.
  if (!declaresFontFamily(clone)) clone.setAttribute('font-family', pdfStandardFont(pageFontFamily(svg)));
  for (const el of Array.from(clone.querySelectorAll('text, tspan, textPath'))) {
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const text = node.nodeValue ?? '';
      const safe = pdfSafeText(text);
      if (safe !== text) node.nodeValue = safe;
    }
  }
  return clone;
}

/**
 * Converts an SVG element to a vector PDF page of `width` × `height` CSS pixels and saves it as
 * `${filename}.pdf`. The element itself is not changed. When its text has characters the PDF fonts lack,
 * the page holds a 3× image of the SVG instead, and the result has a notice saying so.
 */
export async function svgElementToPdf(
  svg: SVGSVGElement,
  filename: string,
  size: { width: number; height: number },
): Promise<ExportResult> {
  const { width, height } = checkedSize(size);
  if (svgHasTextPdfFontsLack(svg)) {
    const png = await rasterizeSvg(standaloneMarkup(svg, width, height), width, height, PNG_SCALE);
    await savePngAsPdf(await blobBytes(png), { width, height }, filename);
    return { notice: PDF_IMAGE_NOTICE };
  }
  const [jsPDF, svg2pdf] = await Promise.all([loadJsPdf(), loadSvg2pdf()]);
  const page = pdfPageSize(width, height);
  const clone = svgForPdf(svg, width, height);
  // svg2pdf.js reads styles from the live DOM, so the copy is attached off screen while it converts.
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-100000px;top:0;width:0;height:0;overflow:hidden;pointer-events:none;';
  host.appendChild(clone);
  document.body.appendChild(host);
  try {
    const doc = whitePdfPage(jsPDF, page);
    await svg2pdf(clone, doc, {
      x: 0,
      y: 0,
      width: page.w,
      height: page.h,
      loadExternalStyleSheets: false,
      loadImages: INLINE_IMAGE_URL,
    });
    downloadBlob(doc.output('blob'), `${filename}.pdf`);
  } finally {
    host.remove();
  }
  return {};
}

/** The bytes of a blob (jsdom's Blob has no arrayBuffer()). */
function blobBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error('The image could not be read.'));
    reader.readAsArrayBuffer(blob);
  });
}

/** Saves a PNG as a one-page PDF of `size` (CSS px) holding the image, as `${filename}.pdf`. */
async function savePngAsPdf(png: Uint8Array, size: { width: number; height: number }, filename: string): Promise<void> {
  const { width, height } = checkedSize(size);
  const JsPdf = await loadJsPdf();
  const page = pdfPageSize(width, height);
  const doc = whitePdfPage(JsPdf, page);
  doc.addImage(png, 'PNG', 0, 0, page.w, page.h, undefined, 'FAST');
  downloadBlob(doc.output('blob'), `${filename}.pdf`);
}

/** The size an SVG is drawn at: its width/height attributes, else its on-screen box, else its viewBox. */
function svgSize(svg: SVGSVGElement): { width: number; height: number } {
  const attr = (name: 'width' | 'height') => {
    const value = svg.getAttribute(name)?.trim() ?? '';
    return /^\d+(\.\d+)?(px)?$/.test(value) ? parseFloat(value) : 0;
  };
  const box = svg.getBoundingClientRect();
  const viewBox = svg.viewBox?.baseVal;
  const width = attr('width') || box.width || viewBox?.width || 0;
  const height = attr('height') || box.height || viewBox?.height || 0;
  return checkedSize({ width, height });
}

/**
 * Font stacks that use CSS variables (e.g. the site font) do not resolve outside the page, so the copy
 * gets the font the browser actually computed.
 */
function inlineVariableFonts(original: SVGSVGElement, clone: SVGSVGElement): void {
  const view = original.ownerDocument.defaultView;
  if (!view) return;
  const from = allElements(original);
  const to = allElements(clone);
  if (from.length !== to.length) return;
  to.forEach((el, i) => {
    const attr = el.getAttribute('font-family') ?? '';
    const style = el.getAttribute('style') ?? '';
    if (!attr.includes('var(') && !/font-family[^;]*var\(/i.test(style)) return;
    const family = view.getComputedStyle(from[i]).fontFamily;
    if (!family) return;
    if (attr.includes('var(')) el.setAttribute('font-family', family);
    if (/font-family[^;]*var\(/i.test(style) && el instanceof SVGElement) el.style.fontFamily = family;
  });
}

/** A standalone copy for SVG / PNG files: namespaces, explicit size, white background, resolved fonts. */
function standaloneSvg(svg: SVGSVGElement, width: number, height: number): SVGSVGElement {
  const clone = svg.cloneNode(true);
  if (!(clone instanceof SVGSVGElement)) throw new Error('The chart could not be copied.');
  inlineVariableFonts(svg, clone);
  // Text without a font of its own inherits the page font on screen, which the file (and the image the PNG
  // is drawn from) does not have. As an attribute, it still gives way to any font the SVG's own CSS sets.
  if (!declaresFontFamily(clone)) clone.setAttribute('font-family', pageFontFamily(svg));
  frameSvg(clone, width, height);
  const viewBox = (clone.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const [x, y, w, h] = viewBox.length === 4 && viewBox.every(Number.isFinite) ? viewBox : [0, 0, width, height];
  const background = clone.ownerDocument.createElementNS(SVG_NS, 'rect');
  background.setAttribute('x', String(x));
  background.setAttribute('y', String(y));
  background.setAttribute('width', String(w));
  background.setAttribute('height', String(h));
  background.setAttribute('fill', '#ffffff');
  clone.insertBefore(background, clone.firstChild);
  return clone;
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('The image is too large to save as PNG.'))),
        'image/png',
      );
    } catch (error) {
      reject(error instanceof Error ? error : new Error('The image could not be saved as PNG.'));
    }
  });
}

/** Draws SVG markup on a white canvas at `scale` (reduced if the browser's canvas limits require it). */
async function rasterizeSvg(markup: string, width: number, height: number, scale: number): Promise<Blob> {
  const factor = Math.min(
    scale,
    MAX_CANVAS_SIDE / width,
    MAX_CANVAS_SIDE / height,
    Math.sqrt(MAX_CANVAS_AREA / (width * height)),
  );
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
  const canvas = document.createElement('canvas');
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The chart image could not be drawn.'));
      image.src = url;
    });
    canvas.width = Math.max(1, Math.round(width * factor));
    canvas.height = Math.max(1, Math.round(height * factor));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser cannot draw the chart image.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await canvasToPng(canvas);
  } finally {
    URL.revokeObjectURL(url);
    // Releases the bitmap memory right away instead of waiting for garbage collection.
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** The markup of an SVG file of the chart (see standaloneSvg). */
function standaloneMarkup(svg: SVGSVGElement, width: number, height: number): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(
    standaloneSvg(svg, width, height),
  )}`;
}

/**
 * Saves an SVG chart (dendrogram, Venn …). The element is copied first and gets namespaces, an explicit
 * size and a white background. PNG is 3× the SVG size; PDF is vector (see svgElementToPdf).
 */
export async function exportSvgElement(
  svg: SVGSVGElement,
  format: ChartExportFormat,
  filename: string,
): Promise<ExportResult> {
  const { width, height } = svgSize(svg);
  if (format === 'pdf') return svgElementToPdf(svg, filename, { width, height });
  const markup = standaloneMarkup(svg, width, height);
  if (format === 'svg') {
    downloadBlob(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }), `${filename}.svg`);
    return {};
  }
  downloadBlob(await rasterizeSvg(markup, width, height, PNG_SCALE), `${filename}.png`);
  return {};
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Pixel size from a PNG header. */
function pngSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 24 || PNG_SIGNATURE.some((value, i) => bytes[i] !== value)) {
    throw new Error('The image to save is not a PNG.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return checkedSize({ width: view.getUint32(16), height: view.getUint32(20) });
}

/**
 * Saves a raster picture (the Cytoscape network) as PNG or as a PDF page of the same size holding the PNG.
 * `source` is a PNG blob or a canvas. `pixelRatio` is how many image pixels make one CSS pixel
 * (3 for `cy.png({ scale: 3 })`); it sets the PDF page size and defaults to 1.
 */
export async function exportRasterImage(
  source: Blob | HTMLCanvasElement,
  format: 'png' | 'pdf',
  filename: string,
  options: { pixelRatio?: number } = {},
): Promise<ExportResult> {
  const png = source instanceof Blob ? source : await canvasToPng(source);
  if (png.type && png.type !== 'image/png') throw new Error('The image to save is not a PNG.');
  if (format === 'png') {
    downloadBlob(png, `${filename}.png`);
    return {};
  }
  const bytes = await blobBytes(png);
  const { width, height } = pngSize(bytes);
  const ratio = options.pixelRatio && Number.isFinite(options.pixelRatio) && options.pixelRatio > 0 ? options.pixelRatio : 1;
  await savePngAsPdf(bytes, { width: width / ratio, height: height / ratio }, filename);
  return {};
}

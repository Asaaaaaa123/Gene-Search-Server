/**
 * After a redeploy the page still asks for its old code chunks, which are gone: the PDF libraries then fail
 * to load with webpack's ChunkLoadError. The user gets a plain explanation instead of webpack's text.
 */
import { exportRasterImage, exportSvgElement } from '../export';

jest.mock('jspdf', () => {
  const error = new Error('Loading chunk 6210 failed.\n(error: https://example.org/_next/static/chunks/6210.js)');
  error.name = 'ChunkLoadError';
  throw error;
});
jest.mock('svg2pdf.js', () => ({ svg2pdf: jest.fn() }));

const FRIENDLY = 'The PDF tools could not be loaded; the site may have been updated. Reload the page and try again.';

/** A 1 × 1 PNG. */
const PNG = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
);

describe('PDF export after a redeploy', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('explains that the PDF tools could not be loaded (vector PDF)', async () => {
    document.body.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><text x="1" y="12">Hi</text></svg>';
    await expect(exportSvgElement(document.querySelector('svg') as SVGSVGElement, 'pdf', 'chart')).rejects.toThrow(
      FRIENDLY,
    );
  });

  it('explains that the PDF tools could not be loaded (image PDF)', async () => {
    await expect(exportRasterImage(new Blob([PNG], { type: 'image/png' }), 'pdf', 'network')).rejects.toThrow(FRIENDLY);
  });
});

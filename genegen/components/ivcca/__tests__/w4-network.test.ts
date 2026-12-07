import cytoscape from 'cytoscape';
import { cssFontFamily } from '@/components/charts/format';
import {
  LABEL_SIZE_RANGE,
  TITLE_INSET_PX,
  TITLE_TOP_PX,
  drawTitledImage,
  labelSizeStep,
  networkStylesheet,
  type NetworkStyle,
} from '../network';
import { INK, SERIES } from '../theme';

const ARIAL = cssFontFamily('Arial');

/** The network's look with the default chart format. */
const DEFAULT_STYLE: NetworkStyle = {
  labelFont: ARIAL,
  labelSize: 9,
  labelColor: INK.primary,
  positiveEdge: SERIES[7],
  negativeEdge: SERIES[0],
};

/** The stylesheet NetworkPanel had before chart formats (node data then carried `fontSize`). */
const PREVIOUS_STYLESHEET = [
  {
    selector: 'node',
    style: {
      'background-color': 'data(color)',
      width: 'data(size)',
      height: 'data(size)',
      'border-width': 1.5,
      'border-color': '#ffffff',
      label: '',
      'font-size': 'data(fontSize)',
      'font-family': 'ui-sans-serif, system-ui, sans-serif',
      color: INK.primary,
      'text-valign': 'top',
      'text-margin-y': -3,
      'text-background-color': '#ffffff',
      'text-background-opacity': 0.8,
      'text-background-padding': '1px',
      'z-index': 200,
    },
  },
  { selector: 'node.hub', style: { label: 'data(label)' } },
  {
    selector: 'edge',
    style: {
      width: 'data(width)',
      'line-color': SERIES[7],
      opacity: 'data(opacity)',
      'z-index': 'data(z)',
      'curve-style': 'haystack',
    },
  },
  { selector: 'edge[sign = "neg"]', style: { 'line-color': SERIES[0] } },
  { selector: '.faded', style: { opacity: 0.08 } },
  { selector: 'node.focus', style: { label: 'data(label)', 'border-color': INK.primary, 'border-width': 2.5, 'z-index': 10 } },
  { selector: 'node.neighbour', style: { label: 'data(label)' } },
];

describe('labelSizeStep', () => {
  it('gives the same whole-pixel label sizes as before (9 px + 0 … 5 px by degree)', () => {
    for (let i = 0; i <= 1000; i += 1) {
      const t = i / 1000;
      expect(9 + labelSizeStep(t)).toBe(Math.round(9 + 5 * t));
    }
    expect(labelSizeStep(0)).toBe(0);
    expect(labelSizeStep(1)).toBe(LABEL_SIZE_RANGE);
  });
});

describe('networkStylesheet', () => {
  it('keeps the previous look with the default format, apart from the font (Arial) and the size mapper', () => {
    const sheet = networkStylesheet(DEFAULT_STYLE);
    expect(sheet.map((block) => block.selector)).toEqual(PREVIOUS_STYLESHEET.map((block) => block.selector));
    sheet.forEach((block, i) => {
      const previous: Record<string, unknown> = { ...PREVIOUS_STYLESHEET[i].style };
      const next: Record<string, unknown> = { ...block.style };
      if (block.selector === 'node') {
        expect(next['font-size']).toBe('mapData(labelStep, 0, 5, 9, 14)');
        expect(next['font-family']).toBe('Arial, Helvetica, sans-serif');
        delete previous['font-size'];
        delete previous['font-family'];
        delete next['font-size'];
        delete next['font-family'];
      }
      expect(next).toEqual(previous);
    });
  });

  it('takes the label font, size and colour and the edge colours from the format', () => {
    const sheet = networkStylesheet({
      labelFont: cssFontFamily('Georgia'),
      labelSize: 12,
      labelColor: '#123456',
      positiveEdge: '#00aa00',
      negativeEdge: '#aa00aa',
    });
    const style = (selector: string) => sheet.find((block) => block.selector === selector)?.style;
    expect(style('node')).toMatchObject({
      'font-size': 'mapData(labelStep, 0, 5, 12, 17)',
      'font-family': 'Georgia, "Times New Roman", serif',
      color: '#123456',
    });
    expect(style('edge')).toMatchObject({ 'line-color': '#00aa00' });
    expect(style('edge[sign = "neg"]')).toEqual({ 'line-color': '#aa00aa' });
    // the focused gene's ring is not part of the format
    expect(style('node.focus')).toMatchObject({ 'border-color': INK.primary });
  });

  it('sizes labels by degree step in whole pixels and restyles a network in place', () => {
    const cy = cytoscape({
      headless: true,
      styleEnabled: true,
      elements: [
        ...Array.from({ length: LABEL_SIZE_RANGE + 1 }, (_, step) => ({
          data: { id: `n${step}`, label: `G${step}`, color: '#b4b2aa', size: 10, labelStep: step },
          position: { x: step * 40, y: step * 10 },
        })),
        { data: { id: 'pos', source: 'n0', target: 'n1', sign: 'pos', width: 1, opacity: 0.5, z: 1 } },
        { data: { id: 'neg', source: 'n1', target: 'n2', sign: 'neg', width: 1, opacity: 0.5, z: 1 } },
      ],
      // mapData() strings are valid style values but not in Cytoscape's typings
      style: networkStylesheet(DEFAULT_STYLE) as unknown as cytoscape.StylesheetJson,
    });
    const sizes = () => cy.nodes().map((node) => node.numericStyle('font-size'));
    const positions = cy.nodes().map((node) => ({ ...node.position() }));

    expect(sizes()).toEqual([9, 10, 11, 12, 13, 14]);
    expect(cy.$id('n0').style('font-family')).toBe('Arial, Helvetica, sans-serif');
    expect(cy.$id('n0').style('color')).toBe('rgb(11,11,11)');
    expect(cy.$id('pos').style('line-color')).toBe('rgb(227,73,72)');
    expect(cy.$id('neg').style('line-color')).toBe('rgb(42,120,214)');

    cy.style()
      .fromJson(networkStylesheet({ ...DEFAULT_STYLE, labelSize: 16, labelColor: '#ff0000', positiveEdge: '#00ff00' }))
      .update();

    expect(sizes()).toEqual([16, 17, 18, 19, 20, 21]);
    expect(cy.$id('n3').style('color')).toBe('rgb(255,0,0)');
    expect(cy.$id('pos').style('line-color')).toBe('rgb(0,255,0)');
    expect(cy.$id('neg').style('line-color')).toBe('rgb(42,120,214)');
    expect(cy.nodes().map((node) => ({ ...node.position() }))).toEqual(positions); // nothing moved
    cy.destroy();
  });
});

describe('drawTitledImage', () => {
  type DrawState = { font: string; fillStyle: string; textAlign: string; textBaseline: string };
  type Drawn = DrawState & { args: unknown[] };

  function fakeContext() {
    const drawn: { rects: Drawn[]; texts: Drawn[]; images: unknown[][] } = { rects: [], texts: [], images: [] };
    const context = {
      font: '',
      fillStyle: '',
      textAlign: '',
      textBaseline: '',
      measureText: jest.fn((text: string) => ({ width: text.length * 10 })),
      fillRect: jest.fn((...args: unknown[]) => drawn.rects.push({ ...snapshot(), args })),
      fillText: jest.fn((...args: unknown[]) => drawn.texts.push({ ...snapshot(), args })),
      drawImage: jest.fn((...args: unknown[]) => drawn.images.push(args)),
    };
    function snapshot(): DrawState {
      const { font, fillStyle, textAlign, textBaseline } = context;
      return { font, fillStyle, textAlign, textBaseline };
    }
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    return drawn;
  }

  const title = { text: 'Force-directed layout · |r| ≥ 0.75', font: ARIAL, size: 14, color: '#0b0b0b', band: 34 };

  afterEach(() => jest.restoreAllMocks());

  it('draws the picture below a bold, left-aligned title band on white', () => {
    const drawn = fakeContext();
    const image = { width: 1800, height: 1200 } as unknown as HTMLCanvasElement;
    const canvas = drawTitledImage(image, title, 3);

    expect(canvas.width).toBe(1800);
    expect(canvas.height).toBe(1200 + 34 * 3);
    expect(drawn.rects).toEqual([
      expect.objectContaining({ fillStyle: '#ffffff', args: [0, 0, 1800, 1200 + 102] }),
    ]);
    expect(drawn.texts).toEqual([
      {
        font: 'bold 42px Arial, Helvetica, sans-serif',
        fillStyle: '#0b0b0b',
        textAlign: 'left',
        textBaseline: 'top',
        args: [title.text, TITLE_INSET_PX * 3, TITLE_TOP_PX * 3],
      },
    ]);
    expect(drawn.images).toEqual([[image, 0, 102]]);
  });

  it('widens the canvas for a title wider than the picture and centres the picture', () => {
    const drawn = fakeContext();
    const image = { width: 200, height: 90 } as unknown as HTMLCanvasElement;
    const canvas = drawTitledImage(image, { ...title, band: 40 }, 2);
    const textWidth = title.text.length * 10;
    expect(canvas.width).toBe(Math.ceil(textWidth + 2 * TITLE_INSET_PX * 2));
    expect(canvas.height).toBe(90 + 80);
    expect(drawn.images).toEqual([[image, Math.round((canvas.width - 200) / 2), 80]]);
  });

  it('fails visibly when the browser cannot draw', () => {
    jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(() => drawTitledImage({ width: 10, height: 10 } as unknown as HTMLCanvasElement, title, 3)).toThrow(
      'This browser cannot draw the network image.',
    );
  });
});

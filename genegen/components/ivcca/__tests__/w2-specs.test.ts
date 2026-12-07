/**
 * Chart formats of the heatmap, distribution, optimal-k and dendrogram tools: their defaults must give the
 * look these charts had before they had a format (except the font, now Arial), and the layout helpers must
 * keep today's geometry at the default sizes and make room for larger text.
 */
import {
  applyPlotlyFormat,
  defaultChartFormat,
  targetOptionsFor,
  titleBandHeight,
  type ChartFormat,
  type ChartFormatSpec,
} from '@/components/charts/format';
import { DENDROGRAM_SPEC, dendrogramLayout } from '../panels/DendrogramPanel';
import { DISTRIBUTION_SPEC, markerLabelLayout } from '../panels/DistributionPanel';
import { HEATMAP_SPEC } from '../panels/HeatmapPanel';
import { ELBOW_SPEC, SILHOUETTE_SPEC } from '../panels/OptimalKPanel';
import { INK, SERIES, baseLayout } from '../theme';

const ARIAL = 'Arial, Helvetica, sans-serif';
const arial = (fontSize: number, fontColor: string) => ({ fontFamily: 'Arial', fontSize, fontColor });
const font = (size: number, color: string) => ({ family: ARIAL, size, color });

const SIZES = Array.from({ length: 17 }, (_, i) => i + 8); // every size the format allows (8–24)

function formatWith(spec: ChartFormatSpec, patch: Partial<ChartFormat>): ChartFormat {
  return { ...defaultChartFormat(spec), ...patch };
}

describe('heatmap spec (main and side-by-side left heatmap)', () => {
  it('offers the chart title, the gene labels and the colour bar', () => {
    expect(HEATMAP_SPEC.id).toBe('ivcca.heatmap');
    expect(targetOptionsFor(HEATMAP_SPEC)).toEqual([
      { value: 'title', label: 'Chart title' },
      { value: 'ticks', label: 'Gene labels' },
      { value: 'legend', label: 'Colour bar' },
    ]);
  });

  it('defaults to today’s colours, an automatic gene label size and no palette of its own', () => {
    const format = defaultChartFormat(HEATMAP_SPEC);
    expect(format.text.title).toEqual(arial(14, INK.primary));
    expect(format.text.ticks).toEqual(arial(11, INK.secondary));
    expect(format.text.legend).toEqual(arial(11, INK.secondary));
    expect(format.autoTickSize).toBe(true);
    expect(format.showTitle).toBe(false);
    expect(format.colors).toEqual({});
    expect(format.palette).toBeUndefined(); // the palette stays with the Palette control (tool state)
  });

  it('keeps the size that fits the cells until a size is set by hand', () => {
    const data = [{ type: 'heatmap', z: [[1]], colorbar: { title: { text: 'r', side: 'top' }, thickness: 12 } }];
    const layout = baseLayout({ xaxis: { tickfont: { size: 7 } }, yaxis: { tickfont: { size: 7 } } });
    const auto = applyPlotlyFormat({ data, layout, spec: HEATMAP_SPEC, format: defaultChartFormat(HEATMAP_SPEC) });
    expect((auto.layout.xaxis as Record<string, unknown>).tickfont).toEqual(font(7, INK.secondary));
    expect((auto.layout.yaxis as Record<string, unknown>).tickfont).toEqual(font(7, INK.secondary));
    const colorbar = (auto.data[0] as { colorbar: { title: Record<string, unknown>; tickfont: unknown } }).colorbar;
    // The title keeps Plotly's default title / tick proportion (14 / 12 px): 11 × 14 / 12 → 13.
    expect(colorbar.title).toEqual({ text: 'r', side: 'top', font: font(13, INK.secondary) });
    expect(colorbar.tickfont).toEqual(font(11, INK.secondary));

    const base = defaultChartFormat(HEATMAP_SPEC);
    const byHand = formatWith(HEATMAP_SPEC, { autoTickSize: false, text: { ...base.text, ticks: arial(14, '#123456') } });
    const manual = applyPlotlyFormat({ data, layout, spec: HEATMAP_SPEC, format: byHand });
    expect((manual.layout.xaxis as Record<string, unknown>).tickfont).toEqual(font(14, '#123456'));
  });
});

describe('distribution spec', () => {
  it('offers title, axes, ticks and the mean / median labels, with today’s sizes and bar colour', () => {
    expect(DISTRIBUTION_SPEC.id).toBe('ivcca.distribution');
    expect(targetOptionsFor(DISTRIBUTION_SPEC).map((o) => o.label)).toEqual([
      'Chart title',
      'Axis titles',
      'Tick labels',
      'Mean / median labels',
    ]);
    const format = defaultChartFormat(DISTRIBUTION_SPEC);
    expect(format.text.axis).toEqual(arial(12, INK.secondary)); // the theme's axis titles
    expect(format.text.ticks).toEqual(arial(11, INK.secondary)); // the theme's tick labels
    expect(format.text.labels).toEqual(arial(11, INK.secondary)); // the old annotation font
    expect(format.colors).toEqual({ bars: SERIES[0] });
    expect(format.showTitle).toBe(false);
  });

  it('styles both annotations with the label font', () => {
    const layout = { annotations: [{ text: 'Mean 0.1', yshift: 0 }, { text: 'Median 0.2', yshift: 16 }] };
    const out = applyPlotlyFormat({ data: [], layout, spec: DISTRIBUTION_SPEC, format: defaultChartFormat(DISTRIBUTION_SPEC) });
    expect(out.layout.annotations).toEqual([
      { text: 'Mean 0.1', yshift: 0, font: font(11, INK.secondary) },
      { text: 'Median 0.2', yshift: 16, font: font(11, INK.secondary) },
    ]);
  });
});

describe('markerLabelLayout', () => {
  it('keeps today’s 16 px offset and 44 px top margin at the default size', () => {
    expect(markerLabelLayout(11)).toEqual({ offset: 16, marginTop: 44 });
  });

  it('spaces the two labels by more than a line of text at every size, with room above them', () => {
    let previous = 0;
    for (const size of SIZES) {
      const { offset, marginTop } = markerLabelLayout(size);
      expect(offset).toBeGreaterThanOrEqual(Math.ceil(size * 1.2)); // the labels never overlap
      expect(offset).toBeGreaterThanOrEqual(previous); // the offset grows with the font
      expect(marginTop).toBeGreaterThanOrEqual(44);
      expect(marginTop).toBeGreaterThanOrEqual(offset + Math.ceil(size * 1.2) + 8); // both rows fit
      previous = offset;
    }
    expect(markerLabelLayout(24).offset).toBeGreaterThan(markerLabelLayout(11).offset);
  });
});

describe('optimal-k specs', () => {
  it('are two charts with their own settings', () => {
    expect(ELBOW_SPEC.id).toBe('ivcca.optimal-k.elbow');
    expect(SILHOUETTE_SPEC.id).toBe('ivcca.optimal-k.silhouette');
    expect(ELBOW_SPEC.name).toBe('Elbow curve');
    expect(SILHOUETTE_SPEC.name).toBe('Silhouette analysis');
  });

  it.each([ELBOW_SPEC, SILHOUETTE_SPEC])('$id defaults to today’s line colour and best-k label', (spec) => {
    expect(targetOptionsFor(spec).map((o) => o.label)).toEqual([
      'Chart title',
      'Axis titles',
      'Tick labels',
      'Best-k label',
    ]);
    const format = defaultChartFormat(spec);
    expect(format.text.labels).toEqual(arial(12, INK.primary));
    expect(format.text.axis).toEqual(arial(12, INK.secondary));
    expect(format.text.ticks).toEqual(arial(11, INK.secondary));
    expect(format.colors).toEqual({ line: SERIES[0] });
  });

  it('styles the best-k annotation as before', () => {
    const layout = { annotations: [{ text: 'k = 4', showarrow: true, bgcolor: '#ffffff' }] };
    const out = applyPlotlyFormat({ data: [], layout, spec: ELBOW_SPEC, format: defaultChartFormat(ELBOW_SPEC) });
    expect(out.layout.annotations).toEqual([
      { text: 'k = 4', showarrow: true, bgcolor: '#ffffff', font: font(12, INK.primary) },
    ]);
  });
});

describe('dendrogram spec', () => {
  it('offers its five text elements, the branch colour and cluster colouring', () => {
    expect(DENDROGRAM_SPEC.id).toBe('ivcca.dendrogram');
    expect(targetOptionsFor(DENDROGRAM_SPEC).map((o) => o.label)).toEqual([
      'Chart title',
      'Axis titles',
      'Tick labels',
      'Gene labels',
      'Cut-line label',
    ]);
    const format = defaultChartFormat(DENDROGRAM_SPEC);
    expect(format.text.title).toEqual(arial(14, INK.primary));
    expect(format.text.axis).toEqual(arial(11, INK.secondary)); // "Linkage distance"
    expect(format.text.ticks).toEqual(arial(10, INK.muted));
    expect(format.text.labels).toEqual(arial(11, INK.primary)); // was 10.5 px (sizes are whole pixels)
    expect(format.text.legend).toEqual(arial(11, INK.secondary)); // was 10.5 px
    expect(format.colors).toEqual({ branch: INK.secondary }); // links above the cut
    expect(format.toggles).toEqual({ clusters: true });
    expect(format.showTitle).toBe(false);
  });
});

describe('dendrogramLayout', () => {
  const defaults = defaultChartFormat(DENDROGRAM_SPEC).text;
  const defaultSizes = {
    axis: defaults.axis.fontSize,
    ticks: defaults.ticks.fontSize,
    labels: defaults.labels.fontSize,
    legend: defaults.legend.fontSize,
  };

  it('gives today’s layout at the default sizes without a title', () => {
    expect(dendrogramLayout({ n: 4, showLabels: true, longestGene: 5, sizes: defaultSizes, titleBand: 0 })).toEqual({
      rowH: 14,
      labelW: 70,
      padTop: 28,
      tickY: 24,
      padBottom: 52,
    });
    // Long names were capped at 180 px; without gene names the rows share 640 px.
    expect(dendrogramLayout({ n: 4, showLabels: true, longestGene: 30, sizes: defaultSizes, titleBand: 0 }).labelW).toBe(180);
    expect(dendrogramLayout({ n: 20, showLabels: true, longestGene: 12, sizes: defaultSizes, titleBand: 0 }).labelW).toBeCloseTo(12 * 6.6 + 12);
    const fit = dendrogramLayout({ n: 400, showLabels: false, longestGene: 0, sizes: defaultSizes, titleBand: 0 });
    expect(fit).toMatchObject({ rowH: 1.6, labelW: 0, padTop: 28, padBottom: 52 });
    expect(dendrogramLayout({ n: 1000, showLabels: false, longestGene: 0, sizes: defaultSizes, titleBand: 0 }).rowH).toBe(1.2);
  });

  it('grows the top margin by the title band only while the title is shown', () => {
    const shown = titleBandHeight(DENDROGRAM_SPEC, { showTitle: true, text: defaultChartFormat(DENDROGRAM_SPEC).text });
    expect(shown).toBe(34);
    expect(dendrogramLayout({ n: 4, showLabels: true, longestGene: 5, sizes: defaultSizes, titleBand: shown }).padTop).toBe(62);
    expect(titleBandHeight(DENDROGRAM_SPEC, defaultChartFormat(DENDROGRAM_SPEC))).toBe(0);
  });

  it('makes gene rows at least the label size + 3 and widens the label column for larger labels', () => {
    for (const size of SIZES) {
      const layout = dendrogramLayout({ n: 4, showLabels: true, longestGene: 10, sizes: { ...defaultSizes, labels: size }, titleBand: 0 });
      expect(layout.rowH).toBe(Math.max(14, size + 3));
      expect(layout.labelW).toBeGreaterThanOrEqual(dendrogramLayout({ n: 4, showLabels: true, longestGene: 10, sizes: defaultSizes, titleBand: 0 }).labelW);
    }
    const big = dendrogramLayout({ n: 4, showLabels: true, longestGene: 10, sizes: { ...defaultSizes, labels: 22 }, titleBand: 0 });
    expect(big.labelW).toBeCloseTo(10 * 6.6 * 2 + 12); // 10 characters at twice the width of 11 px ones
  });

  it('keeps the cut-line label, tick labels and axis title apart at every size', () => {
    for (const size of SIZES) {
      const sizes = { axis: size, ticks: size, labels: size, legend: size };
      for (const titleBand of [0, 34]) {
        const { padTop, tickY, padBottom } = dendrogramLayout({ n: 4, showLabels: true, longestGene: 5, sizes, titleBand });
        // The cut-line label (baseline 16 px above the tree) stays below the title band.
        expect(padTop - 16 - size * 0.8).toBeGreaterThanOrEqual(titleBand + 2);
        // Tick labels clear the tick marks (12 px below the tree); the axis title (baseline 6 px above the
        // bottom) clears the tick labels.
        expect(tickY - size * 0.8).toBeGreaterThan(12);
        expect(padBottom - 6 - size * 0.8).toBeGreaterThan(tickY + size * 0.25);
      }
    }
  });
});

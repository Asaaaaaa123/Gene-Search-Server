import { defaultChartFormat, targetOptionsFor, type ChartFormatSpec } from '@/components/charts/format';
import { SCATTER_SPECS, SCREE_SPEC } from '../panels/EmbeddingPanel';
import { NETWORK_2D_SPEC, NETWORK_3D_SPEC } from '../panels/NetworkPanel';
import { INK, SERIES, baseLayout } from '../theme';

type Font = { size: number; color: string };
/** The workspace theme's text: what the charts showed before they had a format. */
const theme = baseLayout() as {
  xaxis: { tickfont: Font; title: { font: Font } };
  legend: { font: Font };
};
const style = (font: Font) => ({ fontFamily: 'Arial', fontSize: font.size, fontColor: font.color });

const labels = (spec: ChartFormatSpec) => targetOptionsFor(spec).map((option) => option.label);

describe('W4 chart format specs', () => {
  it.each([
    ['ivcca.pca.scatter', SCATTER_SPECS.pca],
    ['ivcca.tsne.scatter', SCATTER_SPECS.tsne],
  ])('%s: today’s scatter text and the uncoloured points (one spec for 2D and 3D)', (id, spec) => {
    expect(spec.id).toBe(id);
    expect(spec.fonts).toBe('browser');
    expect(spec.title).toBe('optional');
    expect(labels(spec)).toEqual(['Chart title', 'Axis titles', 'Tick labels', 'Legend', 'Highlighted gene']);
    const format = defaultChartFormat(spec);
    expect(format.text.axis).toEqual(style(theme.xaxis.title.font)); // 12 px #52514e
    // 2D ticks as before; 3D ticks change from 10 px #898781 to the same (accepted change)
    expect(format.text.ticks).toEqual(style(theme.xaxis.tickfont)); // 11 px #52514e
    expect(format.text.legend).toEqual(style(theme.legend.font)); // 12 px #52514e
    expect(format.text.labels).toEqual({ fontFamily: 'Arial', fontSize: 13, fontColor: INK.primary });
    expect(format.colors).toEqual({ points: SERIES[0] });
    expect(spec.colors?.[0].label).toBe('Points (no clusters)');
    expect(format.showTitle).toBe(false);
    expect(spec.formats).toBeUndefined(); // PNG, PDF and SVG
  });

  it('ivcca.pca.scree: today’s text, blue bars and an orange cumulative line', () => {
    expect(SCREE_SPEC.id).toBe('ivcca.pca.scree');
    expect(labels(SCREE_SPEC)).toEqual(['Chart title', 'Axis titles', 'Tick labels', 'Legend']);
    const format = defaultChartFormat(SCREE_SPEC);
    expect(format.text.axis).toEqual(style(theme.xaxis.title.font));
    expect(format.text.ticks).toEqual(style(theme.xaxis.tickfont));
    expect(format.text.legend).toEqual(style(theme.legend.font));
    expect(format.colors).toEqual({ bars: '#2a78d6', cumulative: '#eb6834' });
    expect(SCREE_SPEC.colors?.map((role) => role.label)).toEqual(['Bars', 'Cumulative line']);
  });

  it('ivcca.network.2d: 9 px near-black gene labels, red / blue edges, PNG and PDF only', () => {
    expect(NETWORK_2D_SPEC.id).toBe('ivcca.network.2d');
    expect(labels(NETWORK_2D_SPEC)).toEqual(['Chart title', 'Gene labels']);
    const format = defaultChartFormat(NETWORK_2D_SPEC);
    expect(format.text.labels).toEqual({ fontFamily: 'Arial', fontSize: 9, fontColor: '#0b0b0b' });
    expect(format.colors).toEqual({ positive: '#e34948', negative: '#2a78d6' });
    expect(NETWORK_2D_SPEC.colors?.map((role) => role.label)).toEqual(['Positive r edges', 'Negative r edges']);
    expect(NETWORK_2D_SPEC.formats).toEqual(['png', 'pdf']);
    expect(format.showTitle).toBe(false);
  });

  it('ivcca.network.3d: 11 px partner labels, today’s legend and the same edge colours', () => {
    expect(NETWORK_3D_SPEC.id).toBe('ivcca.network.3d');
    expect(labels(NETWORK_3D_SPEC)).toEqual(['Chart title', 'Legend', 'Gene labels']);
    const format = defaultChartFormat(NETWORK_3D_SPEC);
    expect(format.text.labels).toEqual({ fontFamily: 'Arial', fontSize: 11, fontColor: '#0b0b0b' });
    expect(format.text.legend).toEqual(style(theme.legend.font));
    expect(format.colors).toEqual({ positive: '#e34948', negative: '#2a78d6' });
    expect(NETWORK_3D_SPEC.formats).toBeUndefined();
  });

  it('gives every chart its own id', () => {
    const ids = [SCATTER_SPECS.pca, SCATTER_SPECS.tsne, SCREE_SPEC, NETWORK_2D_SPEC, NETWORK_3D_SPEC].map((spec) => spec.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

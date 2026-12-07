import { renderHook } from '@testing-library/react';
import { ivccaTitleKey, ivccaTitleScope, useIvccaTitleScope } from '../chartTitleScope';
import type { AnalysisScope, DatasetInfo } from '../types';

let mockIvcca: Record<string, unknown> = {};
jest.mock('../store', () => ({
  ROOT_SCOPE: 'root',
  useIvcca: () => mockIvcca,
}));

const DATASET: DatasetInfo = {
  fileName: 'hero-expression.csv',
  fileSize: 52340,
  nSamples: 7,
  nGenes: 236,
  preview: null,
  missing: 0,
  filter: null,
  loadedAt: 1,
};

const scope = (id: string, method: 'pearson' | 'spearman' | null = 'pearson') =>
  ({
    id,
    kind: id === 'root' ? 'dataset' : 'pathway',
    label: id,
    analyzerId: `a-${id}`,
    nGenes: 10,
    correlation: method ? { method, size: [10, 10], stats: { mean: 0, std: 0, min: 0, max: 0, median: 0 }, computedAt: 1 } : null,
    matrix: null,
    matrixStatus: 'ready',
    createdAt: 1,
  }) as AnalysisScope;

describe('ivccaTitleScope', () => {
  it('names the dataset and the analysis scope', () => {
    expect(ivccaTitleScope(DATASET, scope('root'))).toBe('hero-expression.csv:52340:7x236:|root:pearson');
    expect(ivccaTitleScope(DATASET, scope('k3f9'))).toBe('hero-expression.csv:52340:7x236:|k3f9:pearson');
  });

  it('changes with the dataset, its gene filter, the scope and the correlation method', () => {
    const base = ivccaTitleScope(DATASET, scope('root'));
    expect(ivccaTitleScope({ ...DATASET, fileName: 'other.csv' }, scope('root'))).not.toBe(base);
    expect(ivccaTitleScope({ ...DATASET, nGenes: 235 }, scope('root'))).not.toBe(base);
    expect(ivccaTitleScope({ ...DATASET, filter: { name: 'Liver genes', requested: 50 } }, scope('root'))).not.toBe(base);
    expect(ivccaTitleScope(DATASET, scope('pathway-1'))).not.toBe(base);
    expect(ivccaTitleScope(DATASET, scope('root', 'spearman'))).not.toBe(base);
    // Loading the same file again keeps it (and the titles bound to it).
    expect(ivccaTitleScope({ ...DATASET, loadedAt: 99 }, scope('root'))).toBe(base);
  });

  it('is empty without a dataset', () => {
    expect(ivccaTitleScope(null, scope('root'))).toBe('');
    expect(ivccaTitleScope(DATASET, null)).toBe('hero-expression.csv:52340:7x236:|');
  });
});

describe('ivccaTitleKey', () => {
  it('joins the scope, the default title and the inputs the title does not name', () => {
    expect(ivccaTitleKey('s', 'Distribution of r')).toBe('s|Distribution of r');
    expect(ivccaTitleKey('s', 'Ptgs2 · coupling to 2 pathways', 'set-a,set-b', 3, null, undefined)).toBe(
      's|Ptgs2 · coupling to 2 pathways|set-a,set-b|3||',
    );
  });
});

describe('useIvccaTitleScope', () => {
  it('follows the active scope, or the full dataset for the gene-set tools', () => {
    const pathway = scope('pathway-1');
    mockIvcca = { session: { dataset: DATASET, scope: pathway }, scopes: [scope('root'), pathway] };
    expect(renderHook(() => useIvccaTitleScope()).result.current).toBe(ivccaTitleScope(DATASET, pathway));
    expect(renderHook(() => useIvccaTitleScope('root')).result.current).toBe(ivccaTitleScope(DATASET, scope('root')));
  });

  it('is empty before a dataset is loaded (or with a store stand-in)', () => {
    mockIvcca = { session: null, scopes: [] };
    expect(renderHook(() => useIvccaTitleScope()).result.current).toBe('');
    mockIvcca = {};
    expect(renderHook(() => useIvccaTitleScope('root')).result.current).toBe('');
  });
});

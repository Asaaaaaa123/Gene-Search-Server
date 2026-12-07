'use client';

import { ROOT_SCOPE, useIvcca } from './store';
import type { AnalysisScope, DatasetInfo } from './types';

/**
 * A stable string naming the data IVCCA charts show: the dataset (file, size, shape and gene filter) and
 * the analysis scope (its id and correlation method). '' while no dataset is loaded.
 */
export function ivccaTitleScope(
  dataset: DatasetInfo | null | undefined,
  scope: Pick<AnalysisScope, 'id' | 'correlation'> | null | undefined,
): string {
  if (!dataset) return '';
  const filter = dataset.filter ? `${dataset.filter.name}:${dataset.filter.requested}` : '';
  const data = [dataset.fileName, dataset.fileSize, `${dataset.nSamples}x${dataset.nGenes}`, filter].join(':');
  return `${data}|${scope ? `${scope.id}:${scope.correlation?.method ?? ''}` : ''}`;
}

/**
 * The binding key of an IVCCA chart's custom title (ChartFormatProp / ChartFormatPanel `titleKey`): the
 * title scope (useIvccaTitleScope), the default title, and any input the default title does not name
 * (compared gene sets, pathway lists …), so a custom title stays with the data it was written for.
 */
export function ivccaTitleKey(scope: string, defaultTitle: string, ...inputs: Array<string | number | null | undefined>): string {
  return [scope, defaultTitle, ...inputs.map((input) => (input === null || input === undefined ? '' : String(input)))].join('|');
}

/**
 * The title scope (see ivccaTitleScope) of the current dataset and analysis scope. Tools that always use the
 * full dataset (the gene-set tools) pass 'root', so their titles do not change with the active scope.
 */
export function useIvccaTitleScope(matrix: 'active' | 'root' = 'active'): string {
  // Partial: tests render panels with a stand-in for the store.
  const { session, scopes } = useIvcca() as Partial<ReturnType<typeof useIvcca>>;
  const scope = matrix === 'root' ? scopes?.find((s) => s.id === ROOT_SCOPE) : session?.scope;
  return ivccaTitleScope(session?.dataset, scope);
}

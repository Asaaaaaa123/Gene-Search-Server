'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { API_BASE_URL, API_PUBLIC_BASE_URL } from '@/lib/api-base';
import { downloadChartFromBase64, type ChartExportFormat } from '@/lib/chart-style';
import { PlatformPage } from '@/components/platform/PlatformPage';
import { siteConfig } from '@/lib/site';
import { ServerChartPanel } from '@/components/charts/ServerChartPanel';
import { sanitizeChartFormat, type ChartFormat } from '@/components/charts/format';
import { useChartFormat, useExportAction } from '@/components/charts/useChartFormat';
import {
  CHEMOTOX_CHARTS,
  FOLD_CHANGE_SPEC,
  LSMEAN_10MGKG_SPEC,
  LSMEAN_CONTROL_SPEC,
  chemoToxChartQuery,
  type ChemoToxChartKind,
} from '@/components/chemotox/chartSpecs';
import { CountPerMousePanel, type MouseCount } from '@/components/chemotox/CountPerMouse';

interface GeneData {
  organ: string;
  gene_symbol: string;
  gene_name: string;
  p_value: string;
  fdr_step_up: string;
  ratio: string;
  fold_change: string;
  lsmean_10mgkg: string;
  lsmean_control: string;
  // null: no per-mouse table for this organ; []: gene not in it; absent: backend predates per-mouse counts
  mouse_counts?: MouseCount[] | null;
}

interface SearchResponse {
  gene_symbol?: string;
  data: GeneData[];
  message?: string;
  hint?: string;
  mongodb_connected?: boolean;
  excel_rows_indexed?: number;
}

interface PlotResponse {
  gene_symbol: string;
  image_base64: string;
  // What the server drew; servers from before chart formats leave these out (and always send a JPEG).
  format?: ChartExportFormat;
  media_type?: string;
}

/** The chart on screen: which chart and which gene (Apply and Save redraw this, not the search box). */
interface DrawnChart {
  kind: ChemoToxChartKind;
  gene: string;
  src: string;
}

/** Message for a chart request that failed. */
function chartErrorMessage(kind: ChemoToxChartKind, error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      return 'Chart generation timed out. Please try again.';
    }
    if (error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) {
      return 'Unable to connect to the server. Please check your connection and try again.';
    }
  }
  return `Failed to generate ${CHEMOTOX_CHARTS[kind].errorName} plot`;
}

/** Asks the server for a chart of `gene` drawn with `format` (sanitized), as `fileFormat`. */
async function fetchChart(
  kind: ChemoToxChartKind,
  gene: string,
  format: ChartFormat,
  fileFormat: ChartExportFormat,
): Promise<PlotResponse> {
  const query = chemoToxChartQuery(kind, gene, format, fileFormat);
  const response = await fetch(`${API_BASE_URL}${CHEMOTOX_CHARTS[kind].path}?${query}`, {
    method: 'GET',
    signal: AbortSignal.timeout(20000) // 20 second timeout for chart generation
  });
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`);
  }
  return response.json();
}

export default function GeneSearch() {
  const [error, setError] = useState('');
  
  // Gene search functionality
  const [selectedGeneSymbol, setSelectedGeneSymbol] = useState<string>('');
  const [searchResults, setSearchResults] = useState<GeneData[]>([]);
  const [chart, setChart] = useState<DrawnChart | null>(null);
  const [chartError, setChartError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [isGeneratingPlot, setIsGeneratingPlot] = useState<boolean>(false);
  const [apiStatus, setApiStatus] = useState<'checking' | 'connected' | 'disconnected'>('checking');
  const [connectionDetails, setConnectionDetails] = useState<string>('');
  // Every chart request gets a number: an answer that arrives after a newer request or a new search is dropped.
  const chartRequest = useRef(0);

  // Each chart keeps its own format (saved in this browser).
  const foldChangeFormat = useChartFormat(FOLD_CHANGE_SPEC);
  const lsmeanControlFormat = useChartFormat(LSMEAN_CONTROL_SPEC);
  const lsmean10mgkgFormat = useChartFormat(LSMEAN_10MGKG_SPEC);
  const chartFormats = {
    'fold-change': foldChangeFormat,
    'lsmean-control': lsmeanControlFormat,
    'lsmean-10mgkg': lsmean10mgkgFormat,
  };

  // Safe number formatting function
  const safeNumberFormat = (value: any, decimals: number = 3): string => {
    if (value === null || value === undefined || value === '') return 'N/A';
    const num = Number(value);
    if (isNaN(num)) return 'N/A';
    return num.toFixed(decimals);
  };

  useEffect(() => {
    checkApiStatus();
  }, []);

  const checkApiStatus = async () => {
    try {
      setApiStatus('checking');
      setConnectionDetails('Testing API connection...');
      
      // Try multiple endpoints to determine connection status
      // Try fast endpoints first to avoid blocking on slow data endpoints
      // Same-origin only: `/` and `/docs` hit Next.js, not FastAPI. Proxy covers `/api/*`.
      const endpoints = ['/api/health'];
      
      let connected = false;
      let lastError = '';
      
      for (const endpoint of endpoints) {
        try {
          const response = await fetch(`${API_BASE_URL}${endpoint}`, {
            method: 'GET',
            signal: AbortSignal.timeout(15000) // slow TLS / cold start through reverse proxy
          });
          
          if (response.ok) {
            connected = true;
            setApiStatus('connected');
            setConnectionDetails(`API is responding at ${endpoint}`);
            break;
          }
        } catch (error) {
          lastError = error instanceof Error ? error.message : 'Unknown error';
          console.log(`Failed to connect to ${endpoint}:`, error);
        }
      }
      
      if (!connected) {
        setApiStatus('disconnected');
        setConnectionDetails(`Could not connect to any API endpoints. Last error: ${lastError}`);
      }
    } catch (error) {
      console.log('API health check failed:', error);
      setApiStatus('disconnected');
      setConnectionDetails('API health check failed completely. Please check your backend configuration.');
    }
  };

  // Gene search functionality
  const searchGene = async () => {
    if (!selectedGeneSymbol) {
      setError('Please enter a gene symbol');
      return;
    }

    setIsSearching(true);
    setError('');
    setSearchResults([]);
    chartRequest.current += 1;
    setChart(null);
    setChartError(null);
    setIsGeneratingPlot(false);

    try {
      console.log('Searching for gene:', selectedGeneSymbol);
      console.log('API URL:', `${API_BASE_URL}/api/gene/symbol/search?gene_symbol=${selectedGeneSymbol}`);
      
      // First check if we can connect to the API
      if (apiStatus === 'disconnected') {
        setError('Cannot connect to the API. Please check your connection and try again.');
        return;
      }
      
      const response = await fetch(`${API_BASE_URL}/api/gene/symbol/search?gene_symbol=${selectedGeneSymbol}`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(15000) // 15 second timeout for search
      });
      
      console.log('Search response status:', response.status);
      
      if (!response.ok) {
        if (response.status === 404) {
          setError('No results found for this gene symbol');
        } else {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        return;
      }
      
      const data: SearchResponse = await response.json();
      console.log('Search response data:', data);
      
      // Validate the response data structure
      if (data && data.data && Array.isArray(data.data)) {
        // Filter out any invalid entries and ensure all required fields exist
        const validResults = data.data.filter(result => 
          result && 
          typeof result === 'object' &&
          result.gene_symbol &&
          result.organ
        );
        
        if (validResults.length > 0) {
          setSearchResults(validResults);
        } else {
          setSearchResults([]);
          const parts: string[] = ['No results for this gene symbol.'];
          if (data.hint) parts.push(data.hint);
          if (typeof data.excel_rows_indexed === 'number') {
            parts.push(
              `At server startup, ${data.excel_rows_indexed} row(s) were loaded from backend/data/*.xlsx.`,
            );
          }
          if (data.mongodb_connected === false) {
            parts.push('MongoDB is not connected; search uses Excel files only.');
          }
          setError(parts.join(' '));
        }
      } else {
        setSearchResults([]);
        setError('Invalid response format from server');
      }
    } catch (error) {
      console.error('Error searching gene:', error);
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          setError('Search request timed out. Please try again.');
        } else if (error.message.includes('Failed to fetch') || error.message.includes('NetworkError')) {
          setError(`Unable to connect to the API (proxied to ${API_PUBLIC_BASE_URL}). Check backend and redeploy frontend with correct NEXT_PUBLIC_API_URL.`);
        } else {
          setError(`Failed to search for gene: ${error.message}`);
        }
      } else {
        setError('An unexpected error occurred. Please try again.');
      }
    } finally {
      setIsSearching(false);
    }
  };

  /** The format a chart is requested with, read at the click (the drawn format lags 150 ms behind edits). */
  const requestFormat = (kind: ChemoToxChartKind): ChartFormat => {
    const { format, applied } = chartFormats[kind];
    // A value still being typed (a half-entered colour) keeps its last valid value.
    return sanitizeChartFormat(CHEMOTOX_CHARTS[kind].spec, format, applied);
  };

  /**
   * Draws a chart (PNG) and remembers which chart and gene it shows, for Apply and Save. A failure is shown by
   * `showError`: on the page for a new chart, in the chart's panel for Apply.
   */
  const drawChart = async (
    kind: ChemoToxChartKind,
    gene: string,
    format: ChartFormat,
    showError: (message: string) => void,
  ) => {
    const request = ++chartRequest.current;
    setIsGeneratingPlot(true);

    try {
      const data = await fetchChart(kind, gene, format, 'png');
      if (request !== chartRequest.current) return;
      setChart({ kind, gene, src: `data:${data.media_type ?? 'image/jpeg'};base64,${data.image_base64}` });
    } catch (error) {
      if (request !== chartRequest.current) return;
      console.error(`Error generating ${CHEMOTOX_CHARTS[kind].errorName} plot:`, error);
      showError(chartErrorMessage(kind, error));
    } finally {
      if (request === chartRequest.current) setIsGeneratingPlot(false);
    }
  };

  // Saved files are drawn by the server as well (PNG, PDF or SVG), with the format the panel shows.
  const chartSave = useExportAction(async (fileFormat: ChartExportFormat) => {
    if (!chart) throw new Error('There is no chart to save.');
    const { kind, gene } = chart;
    let data: PlotResponse;
    try {
      data = await fetchChart(kind, gene, requestFormat(kind), fileFormat);
    } catch (error) {
      console.error(`Error saving ${CHEMOTOX_CHARTS[kind].errorName} plot:`, error);
      throw new Error(chartErrorMessage(kind, error));
    }
    if (data.format !== fileFormat) {
      throw new Error('The server could not make this file type. It may need an update.');
    }
    downloadChartFromBase64(data.image_base64, fileFormat, CHEMOTOX_CHARTS[kind].filename(gene), data.media_type);
  });

  const showChart = (kind: ChemoToxChartKind) => {
    const gene = selectedGeneSymbol.trim();
    if (!gene) {
      setError('Please enter a gene symbol');
      return;
    }

    setError('');
    setChartError(null);
    chartSave.clearError();
    void drawChart(kind, gene, requestFormat(kind), setError);
  };

  const applyChart = () => {
    if (!chart) return;
    setChartError(null);
    chartSave.clearError();
    void drawChart(chart.kind, chart.gene, requestFormat(chart.kind), setChartError);
  };

  const saveChart = (fileFormat: ChartExportFormat) => {
    setChartError(null);
    void chartSave.run(fileFormat);
  };

  const apiStatusBadge = (
    <div className="flex items-center gap-2">
      <span
        className={`h-2 w-2 rounded-full ${
          apiStatus === 'connected' ? 'bg-emerald-400' : apiStatus === 'disconnected' ? 'bg-red-400' : 'bg-amber-400'
        }`}
      />
      <span className="text-sm text-zinc-300">
        {apiStatus === 'connected' ? 'API connected' : apiStatus === 'disconnected' ? 'Disconnected' : 'Checking…'}
      </span>
      <button
        type="button"
        onClick={() => {
          setApiStatus('checking');
          checkApiStatus();
        }}
        className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-xs text-zinc-300 hover:bg-white/10"
      >
        Test
      </button>
    </div>
  );

  return (
    <PlatformPage
      title={siteConfig.chemoTox}
      icon={
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-[#00FFAA]/30 to-[#22D3EE]/30 text-[#00FFAA]">
          <Search className="h-5 w-5" />
        </span>
      }
      headerRight={apiStatusBadge}
    >
      {/* Connection Status Panel */}
      {apiStatus === 'disconnected' && (
        <div className="bg-red-50 border border-red-200 mx-4 sm:mx-6 lg:mx-8 mb-6 rounded-xl p-4">
          <div className="flex items-start">
            <svg className="w-5 h-5 text-red-400 mr-3 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" />
            </svg>
            <div className="flex-1">
              <h3 className="text-sm font-medium text-red-800">API Connection Issue</h3>
              <p className="text-sm text-red-700 mt-1">{connectionDetails}</p>
              <div className="mt-2 text-xs text-red-600">
                <p>
                  <strong>Backend (proxied via /api):</strong> {API_PUBLIC_BASE_URL}
                </p>
                <p><strong>Environment:</strong> {process.env.NODE_ENV || 'development'}</p>
              </div>
              <div className="mt-2 text-xs text-red-600">
                <p><strong>Troubleshooting:</strong></p>
                <ul className="list-disc list-inside ml-2 mt-1 space-y-1">
                  <li>Ensure your backend server is running</li>
                  <li>Check if the API URL is correct</li>
                  <li>Verify no firewall is blocking the connection</li>
                  <li>
                    Rebuild the frontend with <code className="bg-red-100 px-1 rounded">NEXT_PUBLIC_API_URL</code>{' '}
                    set to your FastAPI public URL (used as the server-side proxy target).
                  </li>
                </ul>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  onClick={() => {
                    setApiStatus('checking');
                    checkApiStatus();
                  }}
                  className="px-3 py-1 text-xs bg-red-100 text-red-700 rounded hover:bg-red-200 transition-colors"
                >
                  Test Connection
                </button>
                <button
                  onClick={() => {
                    // Try to open the API URL in a new tab
                    window.open(`${API_PUBLIC_BASE_URL}/docs`, '_blank');
                  }}
                  className="px-3 py-1 text-xs bg-blue-100 text-blue-700 rounded hover:bg-blue-200 transition-colors"
                >
                  Open API Docs
                </button>
                <a
                  href="/API_SETUP.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1 text-xs bg-green-100 text-green-700 rounded hover:bg-green-200 transition-colors"
                >
                  Setup Guide
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        {/* Hero Section */}
        <div className="text-center mb-12">
          <h2 className="text-3xl md:text-4xl font-bold text-gray-900 mb-4">
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-600 to-indigo-600">{siteConfig.chemoTox}</span>
          </h2>
          <p className="text-xl text-zinc-300 max-w-3xl mx-auto">
            Search and analyze gene expression data across multiple tissues with intelligent filtering and comprehensive results
          </p>
        </div>

        {/* ChemoTox Section */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-8 mb-8">
          <h3 className="text-xl font-semibold text-gray-900 mb-6">{siteConfig.chemoTox}</h3>
          
          <div className="grid md:grid-cols-2 gap-6 mb-6">
            {/* Gene Symbol Input */}
            <div>
              <label htmlFor="gene-symbol" className="block text-sm font-medium text-gray-700 mb-2">
                Gene Symbol
              </label>
              <input
                id="gene-symbol"
                type="text"
                value={selectedGeneSymbol}
                onChange={(e) => setSelectedGeneSymbol(e.target.value)}
                placeholder="Enter gene symbol (e.g., GAPDH, ACTB)"
                className="block w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
              />
            </div>

            {/* Search Button */}
            <div className="flex items-end">
              <button
                onClick={searchGene}
                disabled={isSearching || !selectedGeneSymbol}
                className="w-full px-6 py-3 bg-blue-600 text-white font-semibold rounded-xl hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {isSearching ? (
                  <>
                    <svg className="animate-spin -ml-1 mr-2 h-4 w-4 inline" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                    Searching...
                  </>
                ) : (
                  'Search Gene'
                )}
              </button>
            </div>
          </div>

          {/* Chart Generation Buttons */}
          {searchResults.length > 0 && (
            <div className="border-t border-gray-200 pt-6">
              <h4 className="text-lg font-medium text-gray-900 mb-4">Generate Charts</h4>
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => showChart('fold-change')}
                  disabled={isGeneratingPlot}
                  className="px-4 py-2 bg-green-600 text-white font-medium rounded-lg hover:bg-green-700 disabled:opacity-50 transition-colors"
                >
                  {isGeneratingPlot ? 'Generating...' : 'Show Fold Change'}
                </button>
                <button
                  onClick={() => showChart('lsmean-control')}
                  disabled={isGeneratingPlot}
                  className="px-4 py-2 bg-purple-600 text-white font-medium rounded-lg hover:bg-purple-700 disabled:opacity-50 transition-colors"
                >
                  {isGeneratingPlot ? 'Generating...' : 'Show LSmean (Control)'}
                </button>
                <button
                  onClick={() => showChart('lsmean-10mgkg')}
                  disabled={isGeneratingPlot}
                  className="px-4 py-2 bg-orange-600 text-white font-medium rounded-lg hover:bg-orange-700 disabled:opacity-50 transition-colors"
                >
                  {isGeneratingPlot ? 'Generating...' : 'Show LSmean (10mg/kg)'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Error Display */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-6">
            <div className="flex">
              <svg className="w-5 h-5 text-red-400 mr-3 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              <div>
                <h3 className="text-sm font-medium text-red-800">Error</h3>
                <p className="text-sm text-red-700 mt-1">{error}</p>
              </div>
            </div>
          </div>
        )}

        {/* Search Results Table */}
        {searchResults.length > 0 && (
          <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden mb-8">
            <div className="px-6 py-4 border-b border-gray-200 bg-gray-50">
              <h3 className="text-lg font-semibold text-gray-900">Search Results for {selectedGeneSymbol}</h3>
              <p className="text-sm text-gray-600">{searchResults.length} data points found</p>
            </div>
            
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Organ</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Gene Symbol</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Gene Name</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">P-value</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">FDR Step Up</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Ratio</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Fold Change</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">LSMean (10mg/kg)</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">LSMean (Control)</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {searchResults.map((result, index) => (
                    <tr key={index} className="hover:bg-gray-50 transition-colors">
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{result.organ || 'N/A'}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{result.gene_symbol || 'N/A'}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{result.gene_name || 'N/A'}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{safeNumberFormat(result.p_value, 3)}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{safeNumberFormat(result.fdr_step_up, 3)}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{safeNumberFormat(result.ratio, 3)}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{safeNumberFormat(result.fold_change, 3)}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{safeNumberFormat(result.lsmean_10mgkg, 3)}</td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{safeNumberFormat(result.lsmean_control, 3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Count per Mouse: pick an organ, Control vs 10 mg/kg dot plot */}
        {searchResults.length > 0 && <CountPerMousePanel results={searchResults} />}

        {/* Chart Display: the chart the server drew, with its Appearance panel (Apply changes, Save chart) */}
        {chart && (
          <div className="mb-8">
            <ServerChartPanel
              title={CHEMOTOX_CHARTS[chart.kind].defaultTitle(chart.gene)}
              subtitle={CHEMOTOX_CHARTS[chart.kind].description}
              chartSrc={chart.src}
              loading={isGeneratingPlot}
              exporting={chartSave.exporting}
              spec={CHEMOTOX_CHARTS[chart.kind].spec}
              format={chartFormats[chart.kind].format}
              onChange={chartFormats[chart.kind].setFormat}
              onReset={chartFormats[chart.kind].reset}
              defaultTitle={CHEMOTOX_CHARTS[chart.kind].defaultTitle(chart.gene)}
              onApply={applyChart}
              onExport={saveChart}
              error={chartError ?? chartSave.error}
            />
          </div>
        )}

        {/* Quick Actions */}
        <div className="mt-12 grid md:grid-cols-3 gap-6">
          <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl p-6 border border-blue-200">
            <div className="w-12 h-12 bg-blue-600 rounded-xl flex items-center justify-center mb-4">
              <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Analyze Genes</h3>
            <p className="text-gray-600 mb-4 text-sm">
              Take your search results to the next level with comprehensive ontology analysis
            </p>
            <Link 
              href="/gene-ontology"
              className="inline-flex items-center text-blue-600 hover:text-blue-700 font-medium text-sm"
            >
              ThematicGO
              <svg className="ml-1 w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </Link>
          </div>

          <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-2xl p-6 border border-green-200">
            <div className="w-12 h-12 bg-green-600 rounded-xl flex items-center justify-center mb-4">
              <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01" />
              </svg>
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Export Data</h3>
            <p className="text-gray-600 mb-4 text-sm">
              Download your search results in various formats for further analysis
            </p>
            <button className="inline-flex items-center text-green-600 hover:text-green-700 font-medium text-sm">
              Export Results
              <svg className="ml-1 w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </button>
          </div>

          <div className="bg-gradient-to-br from-purple-50 to-violet-50 rounded-2xl p-6 border border-purple-200">
            <div className="w-12 h-12 bg-purple-600 rounded-xl flex items-center justify-center mb-4">
              <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Get Help</h3>
            <p className="text-gray-600 mb-4 text-sm">
              Need assistance? Our support team is here to help you succeed
            </p>
            <button className="inline-flex items-center text-purple-600 hover:text-purple-700 font-medium text-sm">
              Contact Support
              <svg className="ml-1 w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </PlatformPage>
  );
} 
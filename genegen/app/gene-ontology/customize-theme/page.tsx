'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useAuth, useUser } from '@clerk/nextjs';
import { fetchWithClerk } from '@/lib/clerk-fetch';
import { ProducerCredit } from '@/components/layout/ProducerCredit';
import { API_BASE_URL, API_PUBLIC_BASE_URL } from '@/lib/api-base';
import {
  appendChartStyleToFormData,
  chartResponseToDataUrl,
  DEFAULT_SUMMARY_CHART_STYLE,
  DEFAULT_THEME_CHART_STYLE,
  downloadChartFromBase64,
  type ChartExportFormat,
  type ChartStyleOptions,
} from '@/lib/chart-style';
import {
  readStoredCustomTheme,
  writeStoredCustomTheme,
  type StoredCustomThemePreferences,
} from '@/lib/theme-preferences-storage';
import { parseGeneListText } from '@/lib/gene-list-utils';
import { ThematicGoChartPanel } from '../components/ThematicGoChartPanel';
import ThemeOverlapNetwork, { type ThemeOverlapData } from '../components/ThemeOverlapNetworkLazy';

interface OntologyResult {
  theme: string;
  score: number;
  terms: number;
}

interface SubtermResult {
  name: string;
  score: number;
}

interface ThemeOption {
  id: string;
  name: string;
  description: string;
  category: string;
  keywords?: string[];
  backendThemeName?: string; // Backend display name for predefined themes
}

const CATEGORY_TO_GO_ASPECT: Record<string, string> = {
  'Biological Process': 'BP',
  'Molecular Function': 'MF',
  'Cellular Component': 'CC',
};

/**
 * The original Thematic GO sample gene list (885 mouse gene symbols, one per line), which the
 * removed default-theme page offered. Same bytes as genegen/public/885_genes.txt.
 */
const SAMPLE_GENE_FILE_URL = '/data/sample-genes-885.txt';
const SAMPLE_GENE_FILE_NAME = 'sample-genes-885.txt';

/** Predefined themes (keywords must match backend server.py theme definitions). */
const PREDEFINED_THEME_OPTIONS: ThemeOption[] = [
  // Biological Processes
  { id: 'metabolism', name: 'Metabolism', description: 'Metabolic processes and pathways', category: 'Biological Process', backendThemeName: 'Metabolic re-wiring', keywords: ['metabolic', 'oxidoreductase', 'catabolic', 'fatty', 'one-carbon', 'biosynthetic'] },
  { id: 'cell_cycle', name: 'Cell Cycle', description: 'Cell division and cycle regulation', category: 'Biological Process', backendThemeName: 'Cell-cycle & Apoptosis', keywords: ['cell cycle', 'mitotic', 'chromosome', 'checkpoint', 'dna replication', 'nuclear division', 'apoptosis', 'programmed cell death', 'caspase'] },
  { id: 'apoptosis', name: 'Apoptosis', description: 'Programmed cell death', category: 'Biological Process', backendThemeName: 'Cell-cycle & Apoptosis', keywords: ['cell cycle', 'mitotic', 'chromosome', 'checkpoint', 'dna replication', 'nuclear division', 'apoptosis', 'programmed cell death', 'caspase'] },
  { id: 'immune_response', name: 'Immune Response', description: 'Immune system and defense', category: 'Biological Process', backendThemeName: 'Inflammation & immune signaling', keywords: ['inflammation', 'inflammatory', 'tnf', 'il-1', 'il-6', 'nf-kb', 'toll-like', 'interleukin', 'chemokine', 'ccl', 'cxcl', 'immune response', 'inflammasome', 'pattern recognition', 'pathogen response', 'immune system', 'inflammatory response', 'immune signaling', 'toll-like receptor'] },
  { id: 'development', name: 'Development', description: 'Organism development and differentiation', category: 'Biological Process', backendThemeName: 'Neurotrophic Signaling & Growth Factors', keywords: ['neurotrophin', 'ngf', 'bdnf', 'ntf', 'trk', 'trka', 'trkb', 'gdnf', 'growth factor', 'igf', 'egf', 'fgf', 'receptor tyrosine kinase'] },
  { id: 'signaling', name: 'Signaling', description: 'Cell signaling and communication', category: 'Biological Process', backendThemeName: 'Neurotrophic Signaling & Growth Factors', keywords: ['neurotrophin', 'ngf', 'bdnf', 'ntf', 'trk', 'trka', 'trkb', 'gdnf', 'growth factor', 'igf', 'egf', 'fgf', 'receptor tyrosine kinase'] },
  { id: 'transport', name: 'Transport', description: 'Molecular transport and trafficking', category: 'Biological Process', backendThemeName: 'Extracellular matrix & adhesion', keywords: ['extracellular', 'matrix', 'adhesion', 'integrin', 'collagen', 'remodeling', 'fibronectin', 'laminin', 'basement membrane', 'mmp', 'matrix metalloproteinase', 'tenascin', 'focal adhesion', 'ecm', 'tissue remodeling', 'stromal', 'scaffold', 'matrisome', 'cell junction', 'cell adhesion', 'cell-matrix', 'desmosome'] },
  { id: 'transcription', name: 'Transcription', description: 'Gene transcription and regulation', category: 'Biological Process', backendThemeName: 'Nucleus & Nuclear Processes', keywords: ['nucleus', 'nuclear', 'chromatin', 'dna', 'rna', 'transcription', 'nucleolus', 'nuclear envelope', 'nuclear pore', 'chromosome'] },
  { id: 'translation', name: 'Translation', description: 'Protein translation and synthesis', category: 'Biological Process', backendThemeName: 'Endoplasmic Reticulum & Golgi', keywords: ['ribosome', 'translation', 'translational', 'protein synthesis', 'endoplasmic reticulum', 'er', 'secretory', 'protein folding', 'glycosylation'] },
  { id: 'stress_response', name: 'Stress Response', description: 'Cellular stress and adaptation', category: 'Biological Process', backendThemeName: 'Stress & cytokine response', keywords: ['stress', 'interferon', 'cytokine', 'inflammatory', 'defense', 'response to stress', 'cellular response to stress', 'response to cytokine', 'cytokine production'] },
  // Molecular Functions
  { id: 'enzyme_activity', name: 'Enzyme Activity', description: 'Catalytic and enzymatic functions', category: 'Molecular Function', backendThemeName: 'Metabolic re-wiring', keywords: ['metabolic', 'oxidoreductase', 'catabolic', 'fatty', 'one-carbon', 'biosynthetic'] },
  { id: 'binding', name: 'Binding', description: 'Molecular binding and interactions', category: 'Molecular Function', backendThemeName: 'Metabolic re-wiring', keywords: ['metabolic', 'oxidoreductase', 'catabolic', 'fatty', 'one-carbon', 'biosynthetic'] },
  { id: 'receptor_activity', name: 'Receptor Activity', description: 'Receptor and signal transduction', category: 'Molecular Function', backendThemeName: 'Neurotrophic Signaling & Growth Factors', keywords: ['neurotrophin', 'ngf', 'bdnf', 'ntf', 'trk', 'trka', 'trkb', 'gdnf', 'growth factor', 'igf', 'egf', 'fgf', 'receptor tyrosine kinase'] },
  { id: 'transporter_activity', name: 'Transporter Activity', description: 'Membrane transport functions', category: 'Molecular Function', backendThemeName: 'Extracellular matrix & adhesion', keywords: ['extracellular', 'matrix', 'adhesion', 'integrin', 'collagen', 'remodeling', 'fibronectin', 'laminin', 'basement membrane', 'mmp', 'matrix metalloproteinase', 'tenascin', 'focal adhesion', 'ecm', 'tissue remodeling', 'stromal', 'scaffold', 'matrisome', 'cell junction', 'cell adhesion', 'cell-matrix', 'desmosome'] },
  { id: 'structural_molecule', name: 'Structural Molecule', description: 'Structural and architectural functions', category: 'Molecular Function', backendThemeName: 'Extracellular matrix & adhesion', keywords: ['extracellular', 'matrix', 'adhesion', 'integrin', 'collagen', 'remodeling', 'fibronectin', 'laminin', 'basement membrane', 'mmp', 'matrix metalloproteinase', 'tenascin', 'focal adhesion', 'ecm', 'tissue remodeling', 'stromal', 'scaffold', 'matrisome', 'cell junction', 'cell adhesion', 'cell-matrix', 'desmosome'] },
  // Cellular Components
  { id: 'membrane', name: 'Membrane', description: 'Membrane and membrane-bound organelles', category: 'Cellular Component', backendThemeName: 'Membrane & Cell Surface', keywords: ['membrane', 'plasma membrane', 'cell surface', 'membrane protein', 'transmembrane', 'integral membrane', 'membrane transport', 'ion channel'] },
  { id: 'nucleus', name: 'Nucleus', description: 'Nuclear components and processes', category: 'Cellular Component', backendThemeName: 'Nucleus & Nuclear Processes', keywords: ['nucleus', 'nuclear', 'chromatin', 'dna', 'rna', 'transcription', 'nucleolus', 'nuclear envelope', 'nuclear pore', 'chromosome'] },
  { id: 'cytoplasm', name: 'Cytoplasm', description: 'Cytoplasmic components and processes', category: 'Cellular Component', backendThemeName: 'Cytoplasm & Cytoskeleton', keywords: ['cytoplasm', 'cytoskeleton', 'microtubule', 'actin', 'intermediate filament', 'microfilament', 'centrosome', 'centriole', 'cilium', 'flagellum'] },
  { id: 'mitochondria', name: 'Mitochondria', description: 'Mitochondrial functions and processes', category: 'Cellular Component', backendThemeName: 'Mitochondria & Energy', keywords: ['mitochondria', 'mitochondrial', 'atp', 'energy', 'respiration', 'electron transport', 'oxidative phosphorylation', 'krebs cycle'] },
  { id: 'endoplasmic_reticulum', name: 'Endoplasmic Reticulum', description: 'ER and secretory pathway', category: 'Cellular Component', backendThemeName: 'Endoplasmic Reticulum & Golgi', keywords: ['endoplasmic reticulum', 'er', 'golgi', 'golgi apparatus', 'vesicle', 'secretory', 'protein folding', 'glycosylation', 'trafficking'] },
  { id: 'golgi', name: 'Golgi Apparatus', description: 'Golgi complex and vesicle trafficking', category: 'Cellular Component', backendThemeName: 'Endoplasmic Reticulum & Golgi', keywords: ['endoplasmic reticulum', 'er', 'golgi', 'golgi apparatus', 'vesicle', 'secretory', 'protein folding', 'glycosylation', 'trafficking'] },
  { id: 'cytoskeleton', name: 'Cytoskeleton', description: 'Cytoskeletal components and organization', category: 'Cellular Component', backendThemeName: 'Cytoplasm & Cytoskeleton', keywords: ['cytoplasm', 'cytoskeleton', 'microtubule', 'actin', 'intermediate filament', 'microfilament', 'centrosome', 'centriole', 'cilium', 'flagellum'] },
];

/** Keep only themes from the first selected theme's category. */
function filterThemesToSingleCategory(
  selectedIds: string[],
  customThemes: ThemeOption[],
): string[] {
  if (selectedIds.length === 0) return selectedIds;
  const themes = [...PREDEFINED_THEME_OPTIONS, ...customThemes];
  const firstCategory = selectedIds
    .map(id => themes.find(t => t.id === id)?.category)
    .find((c): c is string => Boolean(c));
  if (!firstCategory) return selectedIds;
  const allowed = new Set(
    themes.filter(t => t.category === firstCategory).map(t => t.id)
  );
  return selectedIds.filter(id => allowed.has(id));
}

export default function CustomizeTheme() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  /** Gene count when the selected file is the built-in sample dataset; null for an uploaded file. */
  const [sampleGeneCount, setSampleGeneCount] = useState<number | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [selectedThemes, setSelectedThemes] = useState<string[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [results, setResults] = useState<OntologyResult[]>([]);
  const [selectedTheme, setSelectedTheme] = useState<string>('');
  const [subtermResults, setSubtermResults] = useState<SubtermResult[]>([]);
  const [error, setError] = useState<string>('');
  const [success, setSuccess] = useState<string>('');
  const [currentChart, setCurrentChart] = useState<string>('');
  const [summaryChart, setSummaryChart] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  // Custom theme dialog states
  const [showAddThemeDialog, setShowAddThemeDialog] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [customThemes, setCustomThemes] = useState<ThemeOption[]>([]);
  const [newThemeName, setNewThemeName] = useState('');
  const [newThemeDescription, setNewThemeDescription] = useState('');
  const [newThemeKeywords, setNewThemeKeywords] = useState('');
  // View/Edit keywords for any theme (predefined or custom)
  const [themeKeywordOverrides, setThemeKeywordOverrides] = useState<Record<string, string[]>>({});
  const [themeMetaOverrides, setThemeMetaOverrides] = useState<Record<string, { name: string; description: string }>>({});
  const [editKeywordsTheme, setEditKeywordsTheme] = useState<ThemeOption | null>(null);
  const [editThemeNameDraft, setEditThemeNameDraft] = useState('');
  const [editThemeDescriptionDraft, setEditThemeDescriptionDraft] = useState('');
  const [editKeywordsDraft, setEditKeywordsDraft] = useState('');
  const [overlapNetworkData, setOverlapNetworkData] = useState<ThemeOverlapData | null>(null);
  const [overlapNetworkLoading, setOverlapNetworkLoading] = useState(false);
  const [summaryChartStyle, setSummaryChartStyle] = useState<ChartStyleOptions>(DEFAULT_SUMMARY_CHART_STYLE);
  const [themeChartStyle, setThemeChartStyle] = useState<ChartStyleOptions>(DEFAULT_THEME_CHART_STYLE);
  const [summaryChartLoading, setSummaryChartLoading] = useState(false);
  const [themeChartLoading, setThemeChartLoading] = useState(false);
  const [summaryExportLoading, setSummaryExportLoading] = useState(false);
  const [themeExportLoading, setThemeExportLoading] = useState(false);

  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const userId = user?.id;
  /** False until we have applied server or local preferences (avoids autosave wiping storage). */
  const [prefsHydrated, setPrefsHydrated] = useState(false);
  /** Where authoritative data came from / last successful server sync. */
  const [prefsSync, setPrefsSync] = useState<'idle' | 'cloud'>('idle');

  const applyCustomThemePayload = useCallback((ct: StoredCustomThemePreferences | null | undefined) => {
    if (!ct) return;
    if (ct.customThemes && Array.isArray(ct.customThemes)) {
      setCustomThemes(ct.customThemes as ThemeOption[]);
    }
    if (ct.themeKeywordOverrides && typeof ct.themeKeywordOverrides === 'object') {
      setThemeKeywordOverrides(ct.themeKeywordOverrides);
    }
    if (ct.themeMetaOverrides && typeof ct.themeMetaOverrides === 'object') {
      setThemeMetaOverrides(ct.themeMetaOverrides);
    }
    if (ct.selectedThemes && Array.isArray(ct.selectedThemes)) {
      const customs = Array.isArray(ct.customThemes) ? (ct.customThemes as ThemeOption[]) : [];
      setSelectedThemes(filterThemesToSingleCategory(ct.selectedThemes, customs));
    }
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn || !userId) {
      setPrefsHydrated(false);
      setPrefsSync('idle');
      return;
    }
    let cancelled = false;
    (async () => {
      let loadedFromApi = false;
      try {
        const r = await fetchWithClerk(getToken, '/api/user/preferences');
        if (!cancelled && r.ok) {
          const d = await r.json();
          const ct = d?.customTheme as StoredCustomThemePreferences | undefined;
          applyCustomThemePayload(ct);
          if (ct) {
            writeStoredCustomTheme(userId, {
              customThemes: ct.customThemes ?? [],
              themeKeywordOverrides: ct.themeKeywordOverrides ?? {},
              themeMetaOverrides: ct.themeMetaOverrides ?? {},
              selectedThemes: ct.selectedThemes ?? [],
            });
          }
          loadedFromApi = true;
          setPrefsSync('cloud');
        }
      } catch {
        /* network / no token */
      }
      if (!cancelled && !loadedFromApi) {
        const local = readStoredCustomTheme(userId);
        applyCustomThemePayload(local ?? undefined);
        setPrefsSync('idle');
      }
      if (!cancelled) setPrefsHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, userId, getToken, applyCustomThemePayload]);

  useEffect(() => {
    if (!isSignedIn || !userId || !prefsHydrated) return;
    const payload: StoredCustomThemePreferences = {
      customThemes,
      themeKeywordOverrides,
      themeMetaOverrides,
      selectedThemes,
    };
    writeStoredCustomTheme(userId, payload);
    const id = setTimeout(() => {
      (async () => {
        try {
          const r = await fetchWithClerk(getToken, '/api/user/preferences', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ customTheme: payload }),
          });
          if (r.ok) setPrefsSync('cloud');
        } catch {
          /* server sync failed; localStorage still updated above */
        }
      })();
    }, 1200);
    return () => clearTimeout(id);
  }, [
    customThemes,
    themeKeywordOverrides,
    themeMetaOverrides,
    selectedThemes,
    isSignedIn,
    userId,
    prefsHydrated,
    getToken,
  ]);

  // Safe number formatting function
  const safeNumberFormat = (value: any, decimals: number = 3): string => {
    if (value === null || value === undefined || value === '') return 'N/A';
    const num = Number(value);
    if (isNaN(num)) return 'N/A';
    return num.toFixed(decimals);
  };

  // Predefined theme options (module-level constant)
  const themeOptions = PREDEFINED_THEME_OPTIONS;

  /** Use a new gene list and drop everything computed from the previous one. */
  const selectGeneFile = (file: File, sampleCount: number | null) => {
    setSelectedFile(file);
    setSampleGeneCount(sampleCount);
    setError('');
    setSuccess('');
    setResults([]);
    setSubtermResults([]);
    setCurrentChart('');
    setSummaryChart('');
    setOverlapNetworkData(null);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.type === 'text/plain' || file.name.endsWith('.txt')) {
        selectGeneFile(file, null);
      } else {
        setError('Please select a valid text file (.txt)');
        setSelectedFile(null);
        setSampleGeneCount(null);
      }
    }
  };

  /** Load the original sample gene list as the selected file, unchanged, so no upload is needed. */
  const handleUseSampleDataset = async () => {
    setSampleLoading(true);
    setError('');
    try {
      const response = await fetch(SAMPLE_GENE_FILE_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const geneCount = parseGeneListText(await blob.text()).length;
      if (geneCount === 0) throw new Error('the file contains no gene symbols');
      // Clear the hidden input so choosing the same upload again still fires onChange.
      if (fileInputRef.current) fileInputRef.current.value = '';
      selectGeneFile(new File([blob], SAMPLE_GENE_FILE_NAME, { type: 'text/plain' }), geneCount);
    } catch (e) {
      setError(`Could not load the sample dataset: ${e instanceof Error ? e.message : 'Unknown error'}`);
    } finally {
      setSampleLoading(false);
    }
  };

  const handleFileUpload = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  const handleThemeToggle = (themeId: string) => {
    const themes = [...themeOptions, ...customThemes];
    const theme = themes.find(t => t.id === themeId);
    if (!theme) return;

    setSelectedThemes(prev => {
      if (prev.includes(themeId)) {
        return prev.filter(id => id !== themeId);
      }
      // Lock selection to one GO category (BP / MF / CC) at a time
      const sameCategoryIds = new Set(
        themes.filter(t => t.category === theme.category).map(t => t.id)
      );
      return [...prev.filter(id => sameCategoryIds.has(id)), themeId];
    });
  };

  const handleAddThemeClick = (category: string) => {
    setSelectedCategory(category);
    setShowAddThemeDialog(true);
    setNewThemeName('');
    setNewThemeDescription('');
    setNewThemeKeywords('');
  };

  const handleSaveCustomTheme = () => {
    if (!newThemeName.trim()) {
      setError('Please enter a theme name');
      return;
    }
    
    if (!newThemeKeywords.trim()) {
      setError('Please enter at least one keyword');
      return;
    }

    const themeId = `custom_${Date.now()}_${newThemeName.toLowerCase().replace(/\s+/g, '_')}`;
    const keywords = newThemeKeywords.split(',').map(k => k.trim()).filter(k => k);
    
    const newTheme: ThemeOption = {
      id: themeId,
      name: newThemeName.trim(),
      description: newThemeDescription.trim() || 'Custom theme',
      category: selectedCategory,
      keywords: keywords,
    };

    setCustomThemes(prev => [...prev, newTheme]);
    setShowAddThemeDialog(false);
    setSuccess(`Custom theme "${newThemeName}" added successfully!`);
    setTimeout(() => setSuccess(''), 3000);
  };

  const handleDeleteCustomTheme = (themeId: string) => {
    setCustomThemes(prev => prev.filter(t => t.id !== themeId));
    setSelectedThemes(prev => prev.filter(id => id !== themeId));
  };

  // Get effective keywords for a theme (override or default)
  const getKeywordsForTheme = (theme: ThemeOption): string[] => {
    if (themeKeywordOverrides[theme.id] !== undefined) return themeKeywordOverrides[theme.id];
    return theme.keywords ?? [];
  };

  const getThemeName = (theme: ThemeOption): string => {
    return themeMetaOverrides[theme.id]?.name ?? theme.name;
  };

  const getThemeDescription = (theme: ThemeOption): string => {
    return themeMetaOverrides[theme.id]?.description ?? theme.description;
  };

  const openEditKeywords = (theme: ThemeOption) => {
    setEditKeywordsTheme(theme);
    setEditThemeNameDraft(getThemeName(theme));
    setEditThemeDescriptionDraft(getThemeDescription(theme));
    setEditKeywordsDraft(getKeywordsForTheme(theme).join(', '));
  };

  const closeEditKeywords = () => {
    setEditKeywordsTheme(null);
    setEditThemeNameDraft('');
    setEditThemeDescriptionDraft('');
    setEditKeywordsDraft('');
  };

  const saveEditKeywords = () => {
    if (!editKeywordsTheme) return;
    const editedName = editThemeNameDraft.trim();
    if (!editedName) {
      setError('Please enter a theme name');
      return;
    }
    const keywords = editKeywordsDraft.split(',').map(k => k.trim()).filter(k => k);
    if (keywords.length === 0) {
      setError('Please enter at least one keyword');
      return;
    }
    const editedDescription = editThemeDescriptionDraft.trim() || 'Custom theme';
    if (editKeywordsTheme.id.startsWith('custom_')) {
      setCustomThemes(prev =>
        prev.map(t =>
          t.id === editKeywordsTheme.id
            ? { ...t, name: editedName, description: editedDescription, keywords }
            : t
        )
      );
    } else {
      setThemeKeywordOverrides(prev => ({ ...prev, [editKeywordsTheme.id]: keywords }));
      setThemeMetaOverrides(prev => ({
        ...prev,
        [editKeywordsTheme.id]: { name: editedName, description: editedDescription },
      }));
    }
    setSuccess(`Theme updated for "${editedName}"`);
    setTimeout(() => setSuccess(''), 3000);
    closeEditKeywords();
  };

  const resetThemeKeywords = (theme: ThemeOption) => {
    setThemeKeywordOverrides(prev => {
      const next = { ...prev };
      delete next[theme.id];
      return next;
    });
    setThemeMetaOverrides(prev => {
      const next = { ...prev };
      delete next[theme.id];
      return next;
    });
    if (editKeywordsTheme?.id === theme.id) {
      setEditThemeNameDraft(theme.name);
      setEditThemeDescriptionDraft(theme.description);
    }
    if (editKeywordsTheme?.id === theme.id) setEditKeywordsDraft((theme.keywords ?? []).join(', '));
  };

  // Merge predefined and custom themes (used by buildCustomThemePayload)
  const allThemes = [...themeOptions, ...customThemes];

  /** Active GO category from current selection — locks the other two sections. */
  const activeCategory =
    selectedThemes
      .map(id => allThemes.find(t => t.id === id)?.category)
      .find((c): c is string => Boolean(c)) ?? null;

  const activeGoAspect = activeCategory ? CATEGORY_TO_GO_ASPECT[activeCategory] ?? null : null;

  const isCategoryDisabled = (category: string) =>
    activeCategory !== null && category !== activeCategory;

  /** Map API result key (checkbox id, or legacy backend display name) → theme row. */
  const resolveThemeOption = (themeKey: string): ThemeOption | undefined => {
    const byId = allThemes.find(x => x.id === themeKey);
    if (byId) return byId;
    return allThemes.find(
      x =>
        !x.id.startsWith('custom_') &&
        (x.backendThemeName === themeKey || x.name === themeKey)
    );
  };

  // One payload row per selected checkbox id — keywords are never merged across rows
  // that share the same backend bucket (e.g. Transport vs Transporter Activity).
  const buildCustomThemePayload = (): { id: string; name: string; keywords: string[] }[] => {
    const payload: { id: string; name: string; keywords: string[] }[] = [];
    for (const themeId of selectedThemes) {
      const theme = allThemes.find(t => t.id === themeId);
      if (!theme) continue;
      payload.push({
        id: theme.id,
        name: theme.id.startsWith('custom_') ? theme.name : theme.backendThemeName ?? theme.name,
        keywords: getKeywordsForTheme(theme),
      });
    }
    return payload;
  };

  const buildThemeLabelsPayload = (): Record<string, string> => {
    const labels: Record<string, string> = {};
    for (const themeId of selectedThemes) {
      const theme = allThemes.find(t => t.id === themeId);
      if (theme) labels[theme.id] = getThemeName(theme);
    }
    return labels;
  };

  const resultThemeLabel = (themeKey: string): string => {
    const theme = resolveThemeOption(themeKey);
    return theme ? getThemeName(theme) : themeKey;
  };

  /** Keywords for detailed chart — must not depend on current checkbox selection. */
  const buildSingleThemePayloadFromTheme = (
    theme: ThemeOption
  ): { id: string; name: string; keywords: string[] }[] => [
    {
      id: theme.id,
      name: theme.id.startsWith('custom_') ? theme.name : theme.backendThemeName ?? theme.name,
      keywords: getKeywordsForTheme(theme),
    },
  ];

  const generateOverlapNetwork = async () => {
    if (!selectedFile) return;
    if (selectedThemes.length === 0) {
      setError('Select at least one theme before generating the overlap network.');
      return;
    }
    setOverlapNetworkLoading(true);
    setOverlapNetworkData(null);
    setError('');
    const url = `${API_BASE_URL}/api/ontology/theme-overlap-network`;
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('themes', JSON.stringify(selectedThemes));
      if (activeGoAspect) formData.append('go_aspect', activeGoAspect);
      const customPayload = buildCustomThemePayload();
      if (customPayload.length > 0) formData.append('custom_themes', JSON.stringify(customPayload));
      const response = await fetch(url, { method: 'POST', body: formData });
      if (!response.ok) {
        const text = await response.text();
        let msg = text;
        try {
          const j = JSON.parse(text);
          if (j.detail) msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail);
        } catch {
          /* use text as-is */
        }
        if (response.status === 404) {
          setError(`Overlap network API not found (404). Ensure the backend is running and restarted so it has the theme-overlap-network endpoint. URL: ${url}`);
        } else {
          setError(`Failed to generate overlap network: ${msg}`);
        }
        return;
      }
      const data: ThemeOverlapData = await response.json();
      const labels = buildThemeLabelsPayload();
      setOverlapNetworkData({
        ...data,
        nodes: data.nodes.map(n => ({
          ...n,
          label: labels[n.id] ?? n.label ?? n.id,
        })),
      });
    } catch (e) {
      console.error('Overlap network error:', e);
      setError(`Failed to generate overlap network: ${e instanceof Error ? e.message : 'Unknown error'}. Check backend at ${API_PUBLIC_BASE_URL} and that the frontend proxy target (NEXT_PUBLIC_API_URL) is set at build.`);
    } finally {
      setOverlapNetworkLoading(false);
    }
  };

  const analyzeGenes = async () => {
    if (!selectedFile) {
      setError('Please select a gene file first');
      return;
    }

    if (selectedThemes.length === 0) {
      setError('Please select at least one theme for analysis');
      return;
    }

    setIsAnalyzing(true);
    setError('');
    setSuccess('');
    setResults([]);
    setSubtermResults([]);
    setCurrentChart('');
    setSummaryChart('');

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('themes', JSON.stringify(selectedThemes));
      if (activeGoAspect) formData.append('go_aspect', activeGoAspect);
      
      const customThemeData = buildCustomThemePayload();
      if (customThemeData.length > 0) {
        formData.append('custom_themes', JSON.stringify(customThemeData));
      }

      const response = await fetch(`${API_BASE_URL}/api/ontology/custom-analyze`, {
        method: 'POST',
        body: formData,
      });

      const responseText = await response.text();
      if (!response.ok) {
        let detail = `HTTP ${response.status}`;
        try {
          const errJson = JSON.parse(responseText) as { detail?: unknown };
          if (typeof errJson?.detail === 'string') detail = errJson.detail;
          else if (errJson?.detail !== undefined) detail = JSON.stringify(errJson.detail);
        } catch {
          if (responseText) detail = `${detail}: ${responseText.slice(0, 400)}`;
        }
        throw new Error(detail);
      }

      const data = JSON.parse(responseText) as { results?: OntologyResult[]; message?: string };
      console.log('API response data:', data);
      
      const results = data.results || [];
      console.log('Results array:', results);
      console.log('Results length:', results.length);
      
      setResults(results);
      setSuccess('Custom theme analysis completed successfully!');
      
      console.log('Analysis completed with results:', results);
      
      if (results.length > 0) {
        setSummaryChartLoading(true);
        await generateSummaryChart(summaryChartStyle, 'png');
        setSummaryChartLoading(false);
      } else {
        console.log('No results to generate chart for');
      }
    } catch (error) {
      console.error('Error analyzing genes:', error);
      setError(`Failed to analyze genes: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const generateThemeChart = async (
    themeKey: string,
    style: ChartStyleOptions = themeChartStyle,
    format: ChartExportFormat = 'png',
  ) => {
    if (!selectedFile) {
      setError('Please select a gene file first');
      return null;
    }

    const theme = resolveThemeOption(themeKey);
    if (!theme) {
      setError('Could not resolve that theme. Run "Analyze Genes" again after changing themes or keywords.');
      return null;
    }

    setError('');

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('theme', theme.id);
      formData.append('theme_display', getThemeName(theme));
      formData.append('custom_themes', JSON.stringify(buildSingleThemePayloadFromTheme(theme)));
      if (activeGoAspect) formData.append('go_aspect', activeGoAspect);
      appendChartStyleToFormData(formData, style, format);

      const response = await fetch(`${API_BASE_URL}/api/ontology/theme-chart`, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`HTTP error! status: ${response.status}, message: ${errorText}`);
      }

      const data = await response.json();
      if (format === 'png') {
        setCurrentChart(chartResponseToDataUrl(data.chart_base64, 'png', data.media_type));
      }
      setSubtermResults(data.subterms || []);
      setSelectedTheme(theme.id);
      return data as { chart_base64: string; format: ChartExportFormat; media_type?: string };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      setError(`Failed to generate chart: ${errorMessage}`);
      console.error('Error generating theme chart:', error);
      return null;
    }
  };

  const handleThemeChartApply = async () => {
    if (!selectedTheme) return;
    setThemeChartLoading(true);
    await generateThemeChart(selectedTheme, themeChartStyle, 'png');
    setThemeChartLoading(false);
  };

  const handleThemeChartExport = async (format: ChartExportFormat) => {
    if (!selectedTheme) return;
    setThemeExportLoading(true);
    const data = await generateThemeChart(selectedTheme, themeChartStyle, format);
    if (data?.chart_base64) {
      downloadChartFromBase64(
        data.chart_base64,
        format,
        `custom-theme-${selectedTheme}`,
        data.media_type,
      );
    }
    setThemeExportLoading(false);
  };

  const generateSummaryChart = async (
    style: ChartStyleOptions = summaryChartStyle,
    format: ChartExportFormat = 'png',
  ) => {
    try {
      setError('');

      if (!selectedFile) {
        setError('No file selected');
        return null;
      }

      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('themes', JSON.stringify(selectedThemes));
      if (activeGoAspect) formData.append('go_aspect', activeGoAspect);

      const customThemeData = buildCustomThemePayload();
      if (customThemeData.length > 0) {
        formData.append('custom_themes', JSON.stringify(customThemeData));
      }
      formData.append('theme_labels', JSON.stringify(buildThemeLabelsPayload()));
      appendChartStyleToFormData(formData, style, format, { isSummary: true });

      const response = await fetch(`${API_BASE_URL}/api/ontology/custom-summary-chart`, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Failed to generate summary chart: HTTP error! status: ${response.status}, message: ${errorText}`);
      }

      const data = await response.json();
      if (data.chart) {
        if (format === 'png') {
          setSummaryChart(chartResponseToDataUrl(data.chart, 'png', data.media_type));
        }
        return data as { chart: string; format: ChartExportFormat; media_type?: string };
      }
      setError('No chart data received from server');
      return null;
    } catch (error) {
      console.error('Error generating summary chart:', error);
      setError(`Failed to generate summary chart: ${error instanceof Error ? error.message : 'Unknown error'}`);
      return null;
    }
  };

  const handleSummaryChartApply = async () => {
    setSummaryChartLoading(true);
    await generateSummaryChart(summaryChartStyle, 'png');
    setSummaryChartLoading(false);
  };

  const handleSummaryChartExport = async (format: ChartExportFormat) => {
    setSummaryExportLoading(true);
    const data = await generateSummaryChart(summaryChartStyle, format);
    if (data?.chart) {
      downloadChartFromBase64(data.chart, format, 'custom-theme-summary', data.media_type);
    }
    setSummaryExportLoading(false);
  };

  const downloadResults = () => {
    if (results.length === 0) {
      setError('No results to download');
      return;
    }

    const csvContent = [
      'Theme,Score,Terms',
      ...results.map(result => {
        const label = resultThemeLabel(result.theme).replace(/"/g, '""');
        return `"${label}",${result.score},${result.terms}`;
      }),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'custom_theme_analysis_results.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  };

  const groupedThemes = allThemes.reduce((acc, theme) => {
    if (!acc[theme.category]) {
      acc[theme.category] = [];
    }
    acc[theme.category].push(theme);
    return acc;
  }, {} as Record<string, ThemeOption[]>);

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header with back button */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-4xl font-bold text-gray-900 mb-2">
              Customize Theme Analysis
            </h1>
            <p className="text-lg text-gray-600">Select specific themes for targeted functional enrichment analysis</p>
            <ProducerCredit tone="light" className="mt-2 text-base" />
            {isLoaded && !isSignedIn && (
              <p className="mt-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Sign in to save your theme selections and custom themes across visits.{' '}
                <Link href="/sign-in" className="underline font-medium">
                  Sign in
                </Link>
              </p>
            )}
            {isSignedIn && prefsHydrated && prefsSync === 'cloud' && (
              <p className="mt-3 text-sm text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                Your custom theme settings are saved to your account (server sync).
              </p>
            )}
          </div>
        </div>

        {/* File Upload Section */}
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h2 className="text-xl font-semibold mb-4 text-gray-900">Gene File Selection</h2>
          
          <div className="space-y-6">
            <div>
              <h3 className="text-lg font-medium text-gray-900 mb-2">Upload Gene File</h3>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Gene List File (.txt)
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={handleFileUpload}
                      className="px-4 py-2 bg-gray-600 text-white rounded-md hover:bg-gray-700 transition-colors"
                    >
                      Choose File
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUseSampleDataset()}
                      disabled={sampleLoading || isAnalyzing}
                      className="px-4 py-2 bg-white border border-blue-300 text-blue-700 rounded-md hover:bg-blue-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {sampleLoading ? 'Loading sample…' : 'Use sample dataset'}
                    </button>
                    <a
                      href={SAMPLE_GENE_FILE_URL}
                      download={SAMPLE_GENE_FILE_NAME}
                      className="text-sm text-blue-600 hover:text-blue-800 underline underline-offset-2"
                    >
                      Download sample file
                    </a>
                    {selectedFile && (
                      <span className="text-sm text-gray-600">
                        Selected: {selectedFile.name}
                        {sampleGeneCount !== null && ` (sample dataset, ${sampleGeneCount} genes)`}
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-500 mt-2">
                    Upload a text file containing one gene symbol per line, or use the sample dataset:
                    the original Thematic GO example list of 885 mouse genes.
                  </p>
                  {sampleGeneCount !== null && selectedThemes.length === 0 && (
                    <p className="mt-3 text-sm text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2" role="status">
                      Sample dataset loaded. Next, select one or more themes below, then click &quot;Analyze Genes&quot;.
                    </p>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt"
                  onChange={handleFileSelect}
                  className="hidden"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Theme Selection Section */}
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h2 className="text-xl font-semibold mb-4 text-gray-900">Theme Selection</h2>
          <p className="text-gray-600 mb-6">
            Select themes within one category (Biological Process, Molecular Function, or Cellular Component).
            Choosing a theme locks the other two categories until you clear your selection.
            {activeCategory && (
              <span className="block mt-2 text-sm text-blue-700">
                Analyzing within <strong>{activeCategory}</strong>
                {activeGoAspect ? ` (GO:${activeGoAspect})` : ''}. Clear all selections to switch categories.
              </span>
            )}
          </p>
          
          <div className="space-y-6">
            {Object.entries(groupedThemes).map(([category, themes]) => {
              const disabled = isCategoryDisabled(category);
              return (
              <div
                key={category}
                className={`border rounded-lg p-4 transition-opacity ${
                  disabled ? 'opacity-45 bg-gray-100 pointer-events-none grayscale' : ''
                }`}
                aria-disabled={disabled}
              >
                <h3 className={`text-lg font-semibold mb-3 ${disabled ? 'text-gray-500' : 'text-gray-900'}`}>
                  {category}
                  {disabled && (
                    <span className="ml-2 text-sm font-normal text-gray-400">(unavailable — clear other category first)</span>
                  )}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {themes.map((theme) => (
                    <div
                      key={theme.id}
                      className={`p-3 rounded-lg border transition-colors relative ${
                        disabled
                          ? 'bg-gray-100 border-gray-200 cursor-not-allowed'
                          : selectedThemes.includes(theme.id)
                          ? 'bg-blue-50 border-blue-300 cursor-pointer'
                          : 'bg-gray-50 border-gray-200 hover:bg-gray-100 cursor-pointer'
                      }`}
                      onClick={() => !disabled && handleThemeToggle(theme.id)}
                    >
                      <div className="flex items-start space-x-2">
                        <input
                          type="checkbox"
                          checked={selectedThemes.includes(theme.id)}
                          disabled={disabled}
                          onChange={() => !disabled && handleThemeToggle(theme.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="rounded mt-0.5"
                        />
                        <div className="flex-1 min-w-0">
                          <div className={`font-medium ${disabled ? 'text-gray-500' : 'text-gray-900'}`}>{getThemeName(theme)}</div>
                          <div className={`text-sm ${disabled ? 'text-gray-400' : 'text-gray-600'}`}>{getThemeDescription(theme)}</div>
                          <div className="mt-2 flex flex-wrap items-center gap-1">
                            {(getKeywordsForTheme(theme).slice(0, 4)).map((kw, i) => (
                              <span key={i} className={`inline-flex items-center px-1.5 py-0.5 rounded text-xs ${disabled ? 'bg-gray-200 text-gray-500' : 'bg-gray-200 text-gray-700'}`}>
                                {kw}
                              </span>
                            ))}
                            {getKeywordsForTheme(theme).length > 4 && (
                              <span className="text-xs text-gray-500">+{getKeywordsForTheme(theme).length - 4} more</span>
                            )}
                            {!disabled && (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); openEditKeywords(theme); }}
                                className="text-xs text-blue-600 hover:text-blue-800 font-medium ml-0.5"
                              >
                                Edit theme
                              </button>
                            )}
                          </div>
                        </div>
                        {theme.id.startsWith('custom_') && !disabled && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteCustomTheme(theme.id);
                            }}
                            className="text-red-500 hover:text-red-700 transition-colors flex-shrink-0"
                            title="Delete custom theme"
                          >
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  
                  {/* Add Theme Button */}
                  <button
                    onClick={() => !disabled && handleAddThemeClick(category)}
                    disabled={disabled}
                    className={`p-3 rounded-lg border-2 border-dashed transition-colors flex items-center justify-center ${
                      disabled
                        ? 'border-gray-200 cursor-not-allowed'
                        : 'border-gray-300 hover:border-blue-400 hover:bg-blue-50 cursor-pointer group'
                    }`}
                  >
                    <div className="text-center">
                      <svg className={`w-8 h-8 mx-auto transition-colors ${disabled ? 'text-gray-300' : 'text-gray-400 group-hover:text-blue-500'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                      </svg>
                      <div className={`text-sm mt-1 ${disabled ? 'text-gray-400' : 'text-gray-500 group-hover:text-blue-600'}`}>Add Custom Theme</div>
                    </div>
                  </button>
                </div>
              </div>
              );
            })}
          </div>

          <div className="mt-6 space-x-4">
            <button
              onClick={analyzeGenes}
              disabled={!selectedFile || selectedThemes.length === 0 || isAnalyzing}
              className="px-6 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isAnalyzing ? 'Analyzing...' : `Analyze Genes (${selectedThemes.length} themes selected)`}
            </button>
            
            {/* Debug button to test chart generation */}
            {results.length > 0 && (
              <button
                onClick={() => void handleSummaryChartApply()}
                disabled={isAnalyzing}
                className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                Generate Chart (Debug)
              </button>
            )}
          </div>
        </div>

        {/* Theme overlap uses the same enrichment path as analysis; no need to run Analyze first */}
        <div className="bg-white rounded-lg shadow-md p-6 mb-6">
          <h3 className="text-xl font-semibold text-gray-900 mb-2">Theme-Theme Gene Overlap Network</h3>
          <p className="text-gray-600 mb-4 text-sm">
            Nodes are themes; edges show how many genes are shared between themes (from GO term–gene intersections).
            Select a gene file and themes above, then generate — you can use this before or after &quot;Analyze Genes&quot;.
          </p>
          <button
            type="button"
            onClick={generateOverlapNetwork}
            disabled={!selectedFile || selectedThemes.length === 0 || overlapNetworkLoading}
            className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {overlapNetworkLoading ? 'Generating...' : 'Generate Network'}
          </button>
          <ThemeOverlapNetwork data={overlapNetworkData} loading={overlapNetworkLoading} className="mt-4" />
        </div>

        {/* Error and Success Messages */}
        {error && (
          <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-6">
            {error}
          </div>
        )}
        
        {success && (
          <div className="bg-green-100 border border-green-400 text-green-700 px-4 py-3 rounded mb-6">
            {success}
          </div>
        )}

        {/* Results and Interactive Section */}
        {results.length > 0 && (
          <>
            {/* Summary Chart Section */}
            {(summaryChart || summaryChartLoading) && (
              <ThematicGoChartPanel
                title="Analysis Summary"
                subtitle="Overview of selected themes and their enrichment scores"
                defaultChartTitle="Gene Ontology Analysis Summary by Theme"
                chartSrc={summaryChart || null}
                loading={summaryChartLoading}
                exportLoading={summaryExportLoading}
                variant="summary"
                style={summaryChartStyle}
                onStyleChange={setSummaryChartStyle}
                onApply={handleSummaryChartApply}
                onExport={handleSummaryChartExport}
              />
            )}
            
            {/* Theme Selection and Results Table */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
              {/* Left Side - Theme Selection */}
              <div className="lg:col-span-1 space-y-6">
                {/* Theme Selection */}
                <div className="bg-white rounded-lg shadow-md p-6">
                  <h3 className="text-lg font-semibold mb-4 text-gray-900">Select Theme for Detailed Analysis</h3>
                  <div className="space-y-2 max-h-96 overflow-y-auto">
                    {results.map((result) => (
                      <button
                        key={result.theme}
                        onClick={async () => {
                          setThemeChartLoading(true);
                          await generateThemeChart(result.theme, themeChartStyle, 'png');
                          setThemeChartLoading(false);
                        }}
                        disabled={isAnalyzing || themeChartLoading}
                        className={`w-full text-left p-3 rounded-lg border transition-colors ${
                          selectedTheme === result.theme
                            ? 'bg-blue-50 border-blue-300 text-black'
                            : 'bg-gray-50 border-gray-200 hover:bg-gray-100 text-black'
                        } ${isAnalyzing ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                      >
                        <div className="font-bold text-black">{resultThemeLabel(result.theme)}</div>
                        <div className="text-sm text-gray-700 mt-1">
                          Score: {safeNumberFormat(result.score)} | Terms: {result.terms}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Subterm Results */}
                {subtermResults.length > 0 && (
                  <div className="bg-white rounded-lg shadow-md p-6">
                    <h3 className="text-lg font-semibold mb-4 text-gray-900">
                      Top GO Terms in {resultThemeLabel(selectedTheme)}
                    </h3>
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {subtermResults.map((subterm, index) => (
                        <div key={index} className="flex justify-between items-center p-2 bg-gray-50 rounded">
                          <span className="text-sm text-gray-900">{subterm.name}</span>
                          <span className="text-sm font-medium text-blue-600">
                            {safeNumberFormat(subterm.score)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Right Side - Results Table */}
              <div className="lg:col-span-2 space-y-6">
                {/* Main Results Table */}
                <div className="bg-white rounded-lg shadow-md p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-lg font-semibold text-gray-900">Analysis Results</h3>
                    <button
                      onClick={downloadResults}
                      className="px-4 py-2 bg-purple-600 text-white rounded-md hover:bg-purple-700 transition-colors"
                    >
                      Download Results
                    </button>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="min-w-full divide-y divide-gray-200">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-2/3">
                            Theme
                          </th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-1/6">
                            Score
                          </th>
                          <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider w-1/6">
                            Terms
                          </th>
                        </tr>
                      </thead>
                      <tbody className="bg-white divide-y divide-gray-200">
                        {results.map((result, index) => (
                          <tr key={index} className="hover:bg-gray-50">
                            <td className="px-6 py-4 text-sm font-medium text-gray-900">
                              {resultThemeLabel(result.theme)}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                              {safeNumberFormat(result.score)}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                              {result.terms}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Instructions */}
                {!currentChart && (
                  <div className="bg-blue-50 rounded-lg p-6">
                    <h3 className="text-lg font-semibold text-blue-900 mb-3">How to Use</h3>
                    <div className="text-blue-800 space-y-2 text-sm">
                      <p>1. Upload your gene list file (.txt format), or click &quot;Use sample dataset&quot;</p>
                      <p>2. Select the themes you want to analyze</p>
                      <p>3. Click &quot;Analyze Genes&quot; to perform the analysis</p>
                      <p>4. Select a theme from the left panel to generate detailed charts</p>
                      <p>5. View the interactive charts and subterm results on the right</p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Theme Chart Display - Full Width at Bottom */}
            {(currentChart || themeChartLoading) && (
              <ThematicGoChartPanel
                title={`${resultThemeLabel(selectedTheme)} - GO Terms`}
                subtitle="Top enriched GO terms within the selected theme"
                defaultChartTitle={`Top GO Terms in Theme: ${resultThemeLabel(selectedTheme)}`}
                chartSrc={currentChart || null}
                loading={themeChartLoading || isAnalyzing}
                exportLoading={themeExportLoading}
                variant="theme"
                style={themeChartStyle}
                onStyleChange={setThemeChartStyle}
                onApply={handleThemeChartApply}
                onExport={handleThemeChartExport}
              />
            )}
          </>
        )}

        {/* Information Section */}
        <div className="bg-blue-50 rounded-lg p-6">
          <h3 className="text-lg font-semibold text-blue-900 mb-3">About Customize Theme Analysis</h3>
          <div className="text-blue-800 space-y-2">
            <p>
              This analysis allows you to select specific biological themes for targeted functional enrichment analysis.
            </p>
            <p>
              Choose from predefined themes across three main categories: Biological Processes, Molecular Functions, and Cellular Components.
            </p>
            <p>
              <strong>Features:</strong>
            </p>
            <ul className="list-disc list-inside space-y-1 ml-4">
              <li>Select specific themes of interest</li>
              <li>Targeted analysis for your research focus</li>
              <li>Interactive theme selection with descriptions</li>
              <li>View and edit keywords per theme (defaults from backend, editable here)</li>
              <li>Dynamic chart generation for each selected theme</li>
              <li>Detailed subterm analysis with scores</li>
              <li>Export results to CSV format</li>
            </ul>
            <p className="mt-2 text-sm">
              <strong>Keywords:</strong> Each theme has a list of keywords used to match Gene Ontology (GO) terms. The default keywords come from the backend analysis engine (server). You can view and modify them via &quot;Edit keywords&quot; on each theme; your changes apply for the current analysis.
            </p>
          </div>
        </div>

        {/* Add Custom Theme Dialog */}
        {showAddThemeDialog && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
              <div className="p-6">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-2xl font-bold text-gray-900">
                    Add Custom Theme to {selectedCategory}
                  </h3>
                  <button
                    onClick={() => setShowAddThemeDialog(false)}
                    className="text-gray-400 hover:text-gray-600 transition-colors"
                  >
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>

                <div className="space-y-6">
                  {/* Theme Name */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Theme Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={newThemeName}
                      onChange={(e) => setNewThemeName(e.target.value)}
                      placeholder="e.g., DNA Repair, Protein Degradation"
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>

                  {/* Theme Description */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Description
                    </label>
                    <textarea
                      value={newThemeDescription}
                      onChange={(e) => setNewThemeDescription(e.target.value)}
                      placeholder="Brief description of this theme"
                      rows={3}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>

                  {/* Keywords */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Keywords <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      value={newThemeKeywords}
                      onChange={(e) => setNewThemeKeywords(e.target.value)}
                      placeholder="Enter keywords separated by commas (e.g., dna repair, double strand break, rad51, brca)"
                      rows={4}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                    <p className="text-sm text-gray-500 mt-2">
                      These keywords will be used to match GO terms. Enter multiple keywords separated by commas.
                    </p>
                  </div>

                  {/* Info Box */}
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                    <div className="flex items-start">
                      <svg className="w-5 h-5 text-blue-600 mt-0.5 mr-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      <div className="text-sm text-blue-800">
                        <p className="font-semibold mb-1">Tips for creating effective themes:</p>
                        <ul className="list-disc list-inside space-y-1 ml-2">
                          <li>Use specific biological process or pathway names</li>
                          <li>Include both full names and abbreviations (e.g., &quot;DNA&quot; and &quot;deoxyribonucleic acid&quot;)</li>
                          <li>Add related protein names or gene families</li>
                          <li>Keywords are case-insensitive</li>
                        </ul>
                      </div>
                    </div>
                  </div>

                  {/* Example */}
                  <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
                    <p className="text-sm font-semibold text-gray-700 mb-2">Example:</p>
                    <div className="space-y-2 text-sm text-gray-600">
                      <p><strong>Theme Name:</strong> DNA Repair</p>
                      <p><strong>Description:</strong> DNA damage repair and genome stability mechanisms</p>
                      <p><strong>Keywords:</strong> dna repair, double strand break, base excision, nucleotide excision, mismatch repair, rad51, brca, xrcc, parp</p>
                    </div>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center justify-end space-x-3 mt-8 pt-6 border-t">
                  <button
                    onClick={() => setShowAddThemeDialog(false)}
                    className="px-6 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveCustomTheme}
                    className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                  >
                    Add Theme
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Edit Keywords Modal */}
        {editKeywordsTheme && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-xl font-bold text-gray-900">
                    Edit Theme: &quot;{getThemeName(editKeywordsTheme)}&quot;
                  </h3>
                  <button
                    onClick={closeEditKeywords}
                    className="text-gray-400 hover:text-gray-600 transition-colors"
                  >
                    <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
                <p className="text-sm text-gray-600 mb-3">
                  Update theme name, description, and keywords. Keywords are used to match GO terms (comma-separated).
                </p>
                <p className="text-xs text-gray-500 mb-2">
                  For predefined themes, defaults come from backend and your edits are saved as overrides for your account.
                </p>
                <div className="space-y-3 mb-3">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Theme name</label>
                    <input
                      type="text"
                      value={editThemeNameDraft}
                      onChange={(e) => setEditThemeNameDraft(e.target.value)}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white text-gray-900"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                    <textarea
                      value={editThemeDescriptionDraft}
                      onChange={(e) => setEditThemeDescriptionDraft(e.target.value)}
                      rows={2}
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white text-gray-900"
                    />
                  </div>
                </div>
                <textarea
                  value={editKeywordsDraft}
                  onChange={(e) => setEditKeywordsDraft(e.target.value)}
                  placeholder="e.g., metabolic, glycolysis, biosynthesis"
                  rows={6}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent bg-white text-gray-900 placeholder:text-gray-400"
                />
                <div className="flex items-center justify-between mt-4 pt-4 border-t">
                  <div>
                    {!editKeywordsTheme.id.startsWith('custom_') && (themeKeywordOverrides[editKeywordsTheme.id] !== undefined) && (
                      <button
                        type="button"
                        onClick={() => editKeywordsTheme && resetThemeKeywords(editKeywordsTheme)}
                        className="text-sm text-gray-600 hover:text-gray-800"
                      >
                        Reset to default theme fields
                      </button>
                    )}
                  </div>
                  <div className="flex items-center space-x-3">
                    <button
                      onClick={closeEditKeywords}
                      className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={saveEditKeywords}
                      className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                    >
                      Save changes
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Loading Indicator */}
        {isAnalyzing && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg p-6 flex items-center space-x-3">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-green-600"></div>
              <span className="text-gray-700">Processing...</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
} 
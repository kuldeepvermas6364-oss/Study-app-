import {
  ArrowUpRight,
  BookOpen,
  Clock,
  FileText,
  Filter,
  History,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { applyDynamicSeoMeta } from '../../services/seoHeadManager.ts';
import { SITE_ORIGIN } from '../../shared/domain/seo.ts';
import { readSafeJsonResponse } from '../../shared/domain/jsonResponse.ts';
import {
  DEFAULT_SEO_KEYWORDS,
  SEARCH_MODIFIERS,
  STUDY_CONTENT_CATEGORIES,
  normalizeSeoText,
  type SearchableStudyItem,
  type SeoKeywordEntry,
  type SmartSearchResultItem,
} from '../../shared/domain/upBoardSeo.ts';
import { Button } from '../design-system/Button.tsx';
import { PdfReaderModal } from '../student/PdfReaderModal.tsx';

const RECENT_SEARCHES_KEY = 'vidyasetu_recent_searches_v1';

interface SearchIndexResponse {
  ok: boolean;
  results: SmartSearchResultItem[];
  totalMatches: number;
  totalCatalogCount: number;
  suggestions: string[];
  facets: {
    subjects: string[];
    years: number[];
    chapters: number[];
    languages: string[];
  };
  error?: string;
}

interface SmartSearchPyqHubProps {
  mode: 'search' | 'pyq';
  initialClassLevel?: 10 | 12 | null;
  onOpenStudyHub: (opts?: { classLevel?: 10 | 12; section?: 'pyq' | 'study_material' | 'subjects' }) => void;
}

function loadRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').slice(0, 8) : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(query: string): string[] {
  const clean = query.trim();
  if (!clean) return loadRecentSearches();
  const next = [clean, ...loadRecentSearches().filter((q) => q.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues.
  }
  return next;
}

function getSessionKey(): string {
  try {
    const k = 'vidyasetu_search_sid';
    const existing = window.sessionStorage.getItem(k);
    if (existing) return existing;
    const created = `s-${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(k, created);
    return created;
  } catch {
    return 'anon';
  }
}

function parseInitialUrlFilters(initialClassLevel?: 10 | 12 | null): {
  q: string;
  classLevel: 10 | 12 | '';
  subject: string;
  year: string;
  category: string;
} {
  if (typeof window === 'undefined') {
    return { q: '', classLevel: initialClassLevel ?? '', subject: '', year: '', category: '' };
  }
  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname.toLowerCase();
  const pathClass: 10 | 12 | '' = path.includes('/class-10')
    ? 10
    : path.includes('/class-12')
    ? 12
    : '';
  const queryClass = params.get('class');
  const resolvedClass: 10 | 12 | '' =
    queryClass === '10'
      ? 10
      : queryClass === '12'
      ? 12
      : pathClass || initialClassLevel || '';
  return {
    q: params.get('q') ?? '',
    classLevel: resolvedClass,
    subject: params.get('subject') ?? '',
    year: params.get('year') ?? '',
    category: params.get('category') ?? '',
  };
}

export function SmartSearchPyqHub({
  mode,
  initialClassLevel,
  onOpenStudyHub,
}: SmartSearchPyqHubProps) {
  const { idToken } = useAuth();
  const initial = useMemo(() => parseInitialUrlFilters(initialClassLevel), [initialClassLevel]);

  const [queryInput, setQueryInput] = useState(initial.q);
  const [activeQuery, setActiveQuery] = useState(initial.q);
  const [classFilter, setClassFilter] = useState<10 | 12 | ''>(initial.classLevel);
  const [subjectFilter, setSubjectFilter] = useState(initial.subject);
  const [chapterFilter, setChapterFilter] = useState('');
  const [yearFilter, setYearFilter] = useState(initial.year);
  const [categoryFilter, setCategoryFilter] = useState(initial.category);
  const [languageFilter, setLanguageFilter] = useState('');
  const [filtersExpanded, setFiltersExpanded] = useState(false);

  const [keywords, setKeywords] = useState<SeoKeywordEntry[]>(DEFAULT_SEO_KEYWORDS);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() =>
    typeof window !== 'undefined' ? loadRecentSearches() : []
  );

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SmartSearchResultItem[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [totalCatalogCount, setTotalCatalogCount] = useState(0);
  const [emptySuggestions, setEmptySuggestions] = useState<string[]>([]);
  const [facets, setFacets] = useState<{
    subjects: string[];
    years: number[];
    chapters: number[];
    languages: string[];
  }>({ subjects: [], years: [], chapters: [], languages: [] });

  const [activePdf, setActivePdf] = useState<SearchableStudyItem | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  // Load keyword library once for instant offline autocomplete
  useEffect(() => {
    let active = true;
    fetch('/api/seo/keywords')
      .then((res) => readSafeJsonResponse<{ ok?: boolean; keywords?: SeoKeywordEntry[] }>(res))
      .then((parsed) => {
        if (active && parsed.ok && parsed.data?.ok && Array.isArray(parsed.data.keywords) && parsed.data.keywords.length > 0) {
          setKeywords(parsed.data.keywords);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Close suggestions dropdown on outside click
  useEffect(() => {
    const onDocClick = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Sync dynamic SEO tags & structured data whenever filters or active query change
  useEffect(() => {
    const parts = [
      'UP Board',
      classFilter ? `Class ${classFilter}` : 'Class 10 & 12',
      subjectFilter || '',
      categoryFilter || (mode === 'pyq' ? 'PYQ & Solved Papers' : 'Smart Search'),
      yearFilter || '',
      activeQuery ? `— "${activeQuery}"` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const title = `${parts.slice(0, 56)} | VidyaSetu`;
    const description = `Browse and download real ${parts} PDFs, chapter-wise notes, previous year papers, and important questions in Hindi & English on VidyaSetu.`
      .replace(/\s+/g, ' ')
      .slice(0, 158);
    const canonicalPath =
      classFilter === 10
        ? '/up-board/class-10'
        : classFilter === 12
        ? '/up-board/class-12'
        : mode === 'pyq'
        ? '/pyq'
        : '/search';

    applyDynamicSeoMeta({
      title,
      description,
      keywords: [
        'UP Board PYQ',
        'UP Board Model Paper',
        classFilter ? `Class ${classFilter}` : 'Class 10 & 12',
        subjectFilter || 'All Subjects',
        'यूपी बोर्ड प्रश्न पत्र',
        'पुराने प्रश्न पत्र',
        activeQuery || 'Solved PDF',
      ].filter(Boolean),
      canonicalPath,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'VidyaSetu', item: `${SITE_ORIGIN}/` },
          {
            '@type': 'ListItem',
            position: 2,
            name: mode === 'pyq' ? 'UP Board PYQ Bank' : 'Smart Search',
            item: `${SITE_ORIGIN}${canonicalPath}`,
          },
        ],
      },
    });
  }, [activeQuery, classFilter, subjectFilter, yearFilter, categoryFilter, mode]);

  const executeSearch = useCallback(
    async (
      queryText: string,
      opts?: { trackAnalytics?: boolean; forceRefresh?: boolean }
    ) => {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (queryText.trim()) params.set('q', queryText.trim());
      if (classFilter) params.set('classLevel', String(classFilter));
      if (subjectFilter) params.set('subject', subjectFilter);
      if (chapterFilter) params.set('chapter', chapterFilter);
      if (yearFilter) params.set('year', yearFilter);
      if (categoryFilter) params.set('category', categoryFilter);
      if (languageFilter) params.set('language', languageFilter);
      if (opts?.forceRefresh) params.set('refresh', '1');
      params.set('limit', '50');

      try {
        const res = await fetch(`/api/seo/search-index?${params.toString()}`);
        const parsed = await readSafeJsonResponse<SearchIndexResponse>(res);
        const data = parsed.data;
        if (!res.ok || !parsed.ok || !data?.ok) {
          throw new Error(data?.error || parsed.errorMessage || 'Unable to fetch study material right now.');
        }
        setResults(data.results ?? []);
        setTotalMatches(data.totalMatches ?? 0);
        setTotalCatalogCount(data.totalCatalogCount ?? 0);
        setEmptySuggestions(data.suggestions ?? []);
        setFacets(data.facets ?? { subjects: [], years: [], chapters: [], languages: [] });

        // Only log completed searches (never on keystroke!)
        if (opts?.trackAnalytics && queryText.trim().length >= 2) {
          setRecentSearches(saveRecentSearch(queryText));
          void fetch('/api/seo/track-search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query: queryText.trim(),
              resultCount: data.totalMatches ?? 0,
              sessionKey: getSessionKey(),
            }),
          }).catch(() => undefined);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Search failed.');
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [classFilter, subjectFilter, chapterFilter, yearFilter, categoryFilter, languageFilter]
  );

  useEffect(() => {
    void executeSearch(activeQuery, { trackAnalytics: false });
  }, [executeSearch, activeQuery]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setShowSuggestions(false);
    const trimmed = queryInput.trim();
    setActiveQuery(trimmed);
    void executeSearch(trimmed, { trackAnalytics: trimmed.length >= 2 });
  };

  const applyQuickQuery = (text: string) => {
    setQueryInput(text);
    setActiveQuery(text);
    setShowSuggestions(false);
    void executeSearch(text, { trackAnalytics: true });
  };

  const clearAllFilters = () => {
    setQueryInput('');
    setActiveQuery('');
    setClassFilter('');
    setSubjectFilter('');
    setChapterFilter('');
    setYearFilter('');
    setCategoryFilter('');
    setLanguageFilter('');
  };

  const liveSuggestions = useMemo(() => {
    const q = normalizeSeoText(queryInput);
    if (!q) {
      return [
        'UP Board Class 12 Hindi Question Paper 2026',
        'UP Board Class 12 Hindi Question Paper 2025',
        'UP Board PYQ',
        'यूपी बोर्ड मॉडल पेपर',
        'कक्षा 12 महत्वपूर्ण प्रश्न',
        'Chapter Wise PYQ',
      ];
    }
    const matches: string[] = [];
    for (const kw of keywords) {
      const hay = normalizeSeoText(
        [kw.keyword, kw.hindiVariation, kw.hinglishVariation].filter(Boolean).join(' ')
      );
      if (hay.includes(q)) {
        matches.push(kw.keyword);
        if (matches.length >= 7) break;
      }
    }
    return matches;
  }, [queryInput, keywords]);

  const activeFilterCount = [
    classFilter,
    subjectFilter,
    chapterFilter,
    yearFilter,
    categoryFilter,
    languageFilter,
  ].filter(Boolean).length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <header className="space-y-2 border-b border-slate-200 dark:border-slate-800 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
              {mode === 'pyq'
                ? 'UP Board PYQ & Smart Search Hub'
                : 'UP Board Smart Search'}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
              Search real published Class 10 &amp; Class 12 question papers, solved PDFs, notes, and model papers in English, Hindi (देवनागरी), or Hinglish.
            </p>
          </div>
          <Button
            variant="secondary"
            onClick={() => void executeSearch(activeQuery, { forceRefresh: true })}
            disabled={loading}
            className="min-h-10 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>

        {/* Search Input with Live Dropdown Suggestions */}
        <div ref={wrapperRef} className="relative pt-2">
          <form onSubmit={handleSubmit} role="search" className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search
                className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={queryInput}
                onFocus={() => setShowSuggestions(true)}
                onChange={(e) => {
                  setQueryInput(e.target.value);
                  setShowSuggestions(true);
                }}
                placeholder="Search e.g. 12th Hindi 2026, भौतिक विज्ञान पुराने प्रश्न, UP Board PYQ..."
                aria-label="Search UP Board study materials"
                className="w-full min-h-12 pl-11 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              {queryInput && (
                <button
                  type="button"
                  onClick={() => {
                    setQueryInput('');
                    setActiveQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Clear search query"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" className="min-h-12 px-6 flex-1 sm:flex-none">
                <Search className="w-4 h-4" aria-hidden="true" />
                <span>Search</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setFiltersExpanded((prev) => !prev)}
                aria-expanded={filtersExpanded}
                className="min-h-12 px-4 shrink-0"
              >
                <Filter className="w-4 h-4" aria-hidden="true" />
                <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
              </Button>
            </div>
          </form>

          {showSuggestions && liveSuggestions.length > 0 && (
            <div className="absolute z-20 left-0 right-0 mt-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden">
              <p className="px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                Smart Suggestions (EN / HI / Hinglish)
              </p>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {liveSuggestions.map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      onClick={() => applyQuickQuery(s)}
                      className="w-full text-left px-3.5 py-2.5 text-sm text-slate-800 dark:text-slate-100 hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center gap-2 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                      <span>{s}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Quick Class & Year Shortcuts */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs sm:text-sm">
          <span className="font-semibold text-slate-500 dark:text-slate-400">Quick Browse:</span>
          {[
            { label: 'Class 12', onClick: () => setClassFilter(classFilter === 12 ? '' : 12), active: classFilter === 12 },
            { label: 'Class 10', onClick: () => setClassFilter(classFilter === 10 ? '' : 10), active: classFilter === 10 },
            { label: '2026 Papers', onClick: () => setYearFilter(yearFilter === '2026' ? '' : '2026'), active: yearFilter === '2026' },
            { label: '2025 Papers', onClick: () => setYearFilter(yearFilter === '2025' ? '' : '2025'), active: yearFilter === '2025' },
            { label: '2024 Papers', onClick: () => setYearFilter(yearFilter === '2024' ? '' : '2024'), active: yearFilter === '2024' },
            { label: 'Question Papers', onClick: () => setCategoryFilter(categoryFilter === 'Previous Year Papers' ? '' : 'Previous Year Papers'), active: categoryFilter === 'Previous Year Papers' },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={btn.onClick}
              className={`font-medium underline-offset-4 cursor-pointer ${
                btn.active
                  ? 'text-blue-700 dark:text-blue-400 underline font-bold'
                  : 'text-slate-700 dark:text-slate-300 hover:underline'
              }`}
            >
              {btn.label}
            </button>
          ))}
          {(activeFilterCount > 0 || activeQuery) && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="text-red-700 dark:text-red-400 font-semibold hover:underline cursor-pointer"
            >
              Clear All
            </button>
          )}
        </div>
      </header>

      {/* Expandable Multi-Filter Bar */}
      {filtersExpanded && (
        <section
          aria-label="Search filters"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
        >
          <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
            <span>Class</span>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value === '10' ? 10 : e.target.value === '12' ? 12 : '')}
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="">All Classes (10 &amp; 12)</option>
              <option value="12">Class 12 (Intermediate)</option>
              <option value="10">Class 10 (High School)</option>
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
            <span>Subject</span>
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="">All Subjects</option>
              {facets.subjects.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
            <span>Chapter</span>
            <select
              value={chapterFilter}
              onChange={(e) => setChapterFilter(e.target.value)}
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="">All Chapters</option>
              {facets.chapters.map((c) => (
                <option key={c} value={String(c)}>Chapter {c}</option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
            <span>Academic Year</span>
            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="">All Years</option>
              {SEARCH_MODIFIERS.years.map((y) => (
                <option key={y} value={String(y)}>{y}</option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
            <span>Content Category</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="">All Categories</option>
              {STUDY_CONTENT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </label>

          <label className="space-y-1 text-xs font-medium text-slate-700 dark:text-slate-300">
            <span>Medium / Language</span>
            <select
              value={languageFilter}
              onChange={(e) => setLanguageFilter(e.target.value)}
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            >
              <option value="">All Mediums</option>
              <option value="hindi">Hindi Medium</option>
              <option value="english">English Medium</option>
              {facets.languages
                .filter((l) => !['hindi', 'english'].includes(l.toLowerCase()))
                .map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
            </select>
          </label>
        </section>
      )}

      {/* Recent Searches */}
      {recentSearches.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1 font-semibold">
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            Recent:
          </span>
          {recentSearches.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => applyQuickQuery(item)}
              className="underline decoration-slate-300 dark:decoration-slate-600 hover:text-blue-700 dark:hover:text-blue-400 cursor-pointer"
            >
              {item}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              window.localStorage.removeItem(RECENT_SEARCHES_KEY);
              setRecentSearches([]);
            }}
            aria-label="Clear recent searches"
            className="inline-flex items-center gap-1 text-slate-500 hover:text-red-600 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" aria-hidden="true" />
            <span>Clear</span>
          </button>
        </div>
      )}

      {/* Result Count Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
        <p className="tabular-nums">
          {loading
            ? 'Searching published UP Board catalog...'
            : `Showing ${results.length} of ${totalMatches} matches (${totalCatalogCount} published items indexed)`}
        </p>
        <button
          type="button"
          onClick={() => onOpenStudyHub({ classLevel: classFilter || undefined, section: 'subjects' })}
          className="font-semibold text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
        >
          <span>Open Full Study Hub</span>
          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Error State */}
      {error && (
        <div role="alert" className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {/* Empty State with Honest Suggestions */}
      {!loading && !error && results.length === 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-4">
          <p className="text-base font-bold text-slate-900 dark:text-slate-50">
            No matching study material is currently published.
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
            VidyaSetu only shows real uploaded materials — no fake or placeholder papers. Try one of these available or broader searches:
          </p>
          <div className="flex flex-wrap justify-center gap-3 text-sm">
            {emptySuggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => applyQuickQuery(s)}
                className="font-semibold text-blue-700 dark:text-blue-400 underline underline-offset-4 cursor-pointer"
              >
                {s}
              </button>
            ))}
          </div>
          {activeFilterCount > 0 && (
            <Button variant="secondary" onClick={clearAllFilters} className="min-h-10">
              Reset Filters
            </Button>
          )}
        </div>
      )}

      {/* Ranked Results List */}
      {results.length > 0 && (
        <ul className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          {results.map(({ item, matchType, matchedReasons }) => {
            const hasPdf = Boolean(item.documentAssetId);
            const metaLine = [
              item.boardName || 'UP Board',
              item.classLevel ? `Class ${item.classLevel}` : '',
              item.subjectName,
              item.chapterNumber ? `Ch ${item.chapterNumber}` : '',
              item.year ? String(item.year) : '',
              item.contentCategory || item.sourceType.toUpperCase(),
              item.language,
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <li
                key={item.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-start gap-2.5">
                    {hasPdf || item.sourceType === 'paper' || item.sourceType === 'pyq' ? (
                      <FileText className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <BookOpen className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <h2 className="text-base font-bold text-slate-900 dark:text-slate-50 leading-snug">
                        {item.title}
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                        {metaLine}
                      </p>
                    </div>
                  </div>
                  {(matchType === 'exact' && activeQuery) || matchedReasons.length > 0 ? (
                    <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 pl-7">
                      {matchType === 'exact' ? 'Exact match' : 'Relevant match'}
                      {matchedReasons.length > 0 ? ` · ${matchedReasons.join(' · ')}` : ''}
                    </p>
                  ) : null}
                  {item.tags.length > 0 && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 pl-7 truncate">
                      {item.tags.slice(0, 6).join(' · ')}
                    </p>
                  )}
                </div>

                <div className="pl-7 sm:pl-0 shrink-0 flex items-center gap-2">
                  {hasPdf ? (
                    <Button
                      variant="primary"
                      onClick={() => setActivePdf(item)}
                      className="min-h-10"
                    >
                      <FileText className="w-4 h-4" aria-hidden="true" />
                      <span>Open PDF</span>
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() =>
                        onOpenStudyHub({
                          classLevel: item.classLevel,
                          section: item.sourceType === 'pyq' || item.sourceType === 'paper' ? 'pyq' : 'subjects',
                        })
                      }
                      className="min-h-10"
                    >
                      <History className="w-4 h-4" aria-hidden="true" />
                      <span>View</span>
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* SEO Browse Directory Footer (Crawlable Internal Links) */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          Popular UP Board Search Categories (हिंदी &amp; English)
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-2 text-xs">
          {[
            'UP Board PYQ',
            'Previous Year Paper',
            'UP Board Model Paper',
            'VVI Questions',
            'Chapter Wise PYQ',
            'Solved Paper',
            'Question Bank',
            'Handwritten Notes',
            'यूपी बोर्ड मॉडल पेपर',
            'पुराने प्रश्न पत्र',
            'अति महत्वपूर्ण प्रश्न',
            'अध्यायवार प्रश्न',
          ].map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => applyQuickQuery(label)}
              className="text-left text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 hover:underline py-1 cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {activePdf?.documentAssetId && (
        <PdfReaderModal
          assetId={activePdf.documentAssetId}
          title={activePdf.title}
          allowDownload
          token={idToken}
          boardId={activePdf.boardId}
          classLevel={activePdf.classLevel}
          streamId={activePdf.streamId}
          subjectId={activePdf.subjectId}
          subjectName={activePdf.subjectName}
          chapterId={activePdf.chapterId}
          chapterTitle={activePdf.chapterTitle}
          onClose={() => setActivePdf(null)}
        />
      )}
    </div>
  );
}

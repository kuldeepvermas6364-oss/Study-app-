import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  ChevronDown,
  FileText,
  History,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent, type MouseEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { applyDynamicSeoMeta } from '../../services/seoHeadManager.ts';
import { readSafeJsonResponse } from '../../shared/domain/jsonResponse.ts';
import { isPlainLeftClick } from '../../shared/domain/seo.ts';
import {
  buildLandingPageJsonLd,
  findSeoLandingPageByPath,
  SEO_LANDING_PAGES,
  type SeoLandingPageSpec,
} from '../../shared/domain/seoLandingPages.ts';
import type { SearchableStudyItem, SmartSearchResultItem } from '../../shared/domain/upBoardSeo.ts';
import { Button } from '../design-system/Button.tsx';
import { PdfReaderModal } from '../student/PdfReaderModal.tsx';

interface SearchIndexResponse {
  ok: boolean;
  results: SmartSearchResultItem[];
  totalMatches: number;
  totalCatalogCount: number;
  error?: string;
}

interface SeoLandingPageProps {
  page: SeoLandingPageSpec;
  onNavigatePath: (path: string) => void;
  onOpenStudyHub: (opts?: { classLevel?: 10 | 12; section?: 'pyq' | 'study_material' | 'subjects' }) => void;
}

export function SeoLandingPage({
  page,
  onNavigatePath,
  onOpenStudyHub,
}: SeoLandingPageProps) {
  const { idToken } = useAuth();
  const [searchInput, setSearchInput] = useState(page.searchQuery);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SmartSearchResultItem[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [totalCatalogCount, setTotalCatalogCount] = useState(0);
  const [activePdf, setActivePdf] = useState<SearchableStudyItem | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  // Sync dynamic client SEO meta tags & FAQPage JSON-LD
  useEffect(() => {
    setSearchInput(page.searchQuery);
    applyDynamicSeoMeta({
      title: page.title,
      description: page.description,
      keywords: page.keywords,
      canonicalPath: page.path,
      jsonLd: buildLandingPageJsonLd(page),
    });
  }, [page]);

  const loadMatchingContent = useCallback(
    async (opts?: { forceRefresh?: boolean }) => {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      if (page.searchQuery) params.set('q', page.searchQuery);
      if (page.classLevel) params.set('classLevel', String(page.classLevel));
      if (page.subject) params.set('subject', page.subject);
      if (page.year) params.set('year', String(page.year));
      if (page.category) params.set('category', page.category);
      if (page.language) params.set('language', page.language);
      if (opts?.forceRefresh) params.set('refresh', '1');
      params.set('limit', '24');

      try {
        const res = await fetch(`/api/seo/search-index?${params.toString()}`);
        const parsed = await readSafeJsonResponse<SearchIndexResponse>(res);
        const data = parsed.data;
        if (!res.ok || !parsed.ok || !data?.ok) {
          throw new Error(data?.error || parsed.errorMessage || 'Unable to load papers right now.');
        }
        setResults(data.results ?? []);
        setTotalMatches(data.totalMatches ?? 0);
        setTotalCatalogCount(data.totalCatalogCount ?? 0);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load matching papers.');
        setResults([]);
      } finally {
        setLoading(false);
      }
    },
    [page]
  );

  useEffect(() => {
    void loadMatchingContent();
  }, [loadMatchingContent]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) {
      onNavigatePath('/search');
      return;
    }
    onNavigatePath(`/search?q=${encodeURIComponent(q)}`);
  };

  const handleLinkClick = (e: MouseEvent<HTMLAnchorElement>, path: string) => {
    if (!isPlainLeftClick(e)) return;
    e.preventDefault();
    onNavigatePath(path);
  };

  const relatedPages = page.relatedPaths
    .map((p) => findSeoLandingPageByPath(p))
    .filter((p): p is SeoLandingPageSpec => Boolean(p));

  const otherTrendingPages = SEO_LANDING_PAGES.filter(
    (p) => p.path !== page.path && !page.relatedPaths.includes(p.path)
  );

  return (
    <article className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
      {/* Top Breadcrumb + Prominent Search Bar right above the fold */}
      <div className="space-y-4">
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="inline-flex items-center gap-1 hover:text-blue-700 dark:hover:text-blue-400 hover:underline font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Home</span>
          </a>
          <span aria-hidden="true">/</span>
          <a
            href="/pyq"
            onClick={(e) => handleLinkClick(e, '/pyq')}
            className="hover:text-blue-700 dark:hover:text-blue-400 hover:underline"
          >
            UP Board PYQ
          </a>
          <span aria-hidden="true">/</span>
          <span className="text-slate-900 dark:text-slate-100 font-semibold">{page.navLabel}</span>
        </nav>

        <form
          onSubmit={handleSearchSubmit}
          role="search"
          aria-label="Search UP Board papers and notes"
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <Search
              className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search PYQ 2025, Model Paper 2026, Class 12 Hindi, Physics VVI..."
              aria-label="Search UP Board study material"
              className="w-full min-h-12 pl-11 pr-4 rounded-xl border-2 border-blue-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
          <Button type="submit" variant="primary" className="min-h-12 px-6 shrink-0">
            <Search className="w-4 h-4" aria-hidden="true" />
            <span>Search</span>
          </Button>
        </form>
      </div>

      {/* Hero Heading (Keyword-first H1 for Google non-brand ranking) */}
      <header className="border-b border-slate-200 dark:border-slate-800 pb-5 space-y-2.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 max-w-3xl">
            <p className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
              {page.shortTag} · Free Online Reader
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-slate-50 leading-tight">
              {page.h1}
            </h1>
            <p className="text-sm sm:text-base font-medium text-indigo-900 dark:text-indigo-200">
              {page.hindiSubtitle}
            </p>
          </div>
          <Button
            variant="secondary"
            onClick={() => void loadMatchingContent({ forceRefresh: true })}
            disabled={loading}
            className="min-h-10 shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </Button>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
          {page.introParagraph}
        </p>
      </header>

      {/* Live Published Matching Study Materials */}
      <section aria-labelledby="live-results-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="live-results-heading"
            className="font-display text-lg font-bold text-slate-900 dark:text-slate-100"
          >
            {loading
              ? 'Loading matching published papers...'
              : totalMatches > 0
              ? `Available Published Papers & Notes (${totalMatches})`
              : `No exact PDFs published for this filter yet`}
          </h2>
          {totalCatalogCount > 0 && (
            <a
              href={`/search?q=${encodeURIComponent(page.searchQuery)}`}
              onClick={(e) =>
                handleLinkClick(e, `/search?q=${encodeURIComponent(page.searchQuery)}`)
              }
              className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
            >
              <span>Open in Smart Search ({totalCatalogCount} total items)</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-900 dark:text-red-200"
          >
            {error}
          </div>
        )}

        {!loading && !error && results.length === 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <p className="text-sm text-slate-700 dark:text-slate-300">
              Is filter ke liye abhi koi published PDF upload nahi hui hai. Koi fake file nahi dikhayi jati — aap available saare UP Board papers yahan dekh sakte hain:
            </p>
            <div className="flex flex-wrap gap-2.5">
              <Button variant="primary" onClick={() => onNavigatePath('/search')}>
                <Search className="w-4 h-4" aria-hidden="true" />
                <span>Browse All Available Papers</span>
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  onOpenStudyHub({
                    classLevel: page.classLevel,
                    section: 'pyq',
                  })
                }
              >
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>Open Study Hub</span>
              </Button>
            </div>
          </div>
        )}

        {!loading && results.length > 0 && (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            {results.map(({ item }) => {
              const hasPdf = Boolean(item.documentAssetId);
              const metaParts = [
                item.classLevel ? `Class ${item.classLevel}` : '',
                item.subjectName || '',
                item.year ? String(item.year) : '',
                item.language || '',
              ].filter(Boolean);

              return (
                <li
                  key={item.id}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-start gap-2.5">
                      {hasPdf || item.sourceType === 'paper' || item.sourceType === 'pyq' ? (
                        <FileText
                          className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : (
                        <BookOpen
                          className="w-5 h-5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      )}
                      <div className="min-w-0">
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-50 leading-snug">
                          {item.title}
                        </h3>
                        {metaParts.length > 0 && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                            {metaParts.join(' · ')}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="pl-7 sm:pl-0 shrink-0">
                    {hasPdf ? (
                      <Button variant="primary" onClick={() => setActivePdf(item)} className="min-h-10">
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
      </section>

      {/* Related High-Intent UP Board Pages (Strong Internal SEO Linking) */}
      {relatedPages.length > 0 && (
        <section aria-labelledby="related-pages-heading" className="space-y-3">
          <h2
            id="related-pages-heading"
            className="font-display text-lg font-bold text-slate-900 dark:text-slate-100"
          >
            Related UP Board Papers &amp; Model Papers
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {relatedPages.map((rel) => (
              <a
                key={rel.path}
                href={rel.path}
                onClick={(e) => handleLinkClick(e, rel.path)}
                className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500 dark:hover:border-blue-400 p-4 space-y-1 transition-colors"
              >
                <div className="text-[11px] font-bold uppercase tracking-wide text-blue-700 dark:text-blue-400">
                  {rel.shortTag}
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100 group-hover:text-blue-700 dark:group-hover:text-blue-400 flex items-center justify-between gap-2">
                  <span>{rel.navLabel}</span>
                  <ArrowUpRight className="w-4 h-4 shrink-0 opacity-70" aria-hidden="true" />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                  {rel.hindiSubtitle}
                </p>
              </a>
            ))}
          </div>
        </section>
      )}

      {/* FAQ Accordion matching FAQPage JSON-LD */}
      {page.faqs.length > 0 && (
        <section
          aria-labelledby="faq-heading"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800"
        >
          <div className="px-5 py-4">
            <h2 id="faq-heading" className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Frequently Asked Questions (FAQs)
            </h2>
          </div>
          {page.faqs.map((faq, idx) => {
            const open = openFaqIdx === idx;
            return (
              <div key={faq.question}>
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(open ? null : idx)}
                  aria-expanded={open}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {faq.question}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
                {open && (
                  <p className="px-5 pb-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {faq.answer}
                  </p>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* Full Trending Keyword Directory */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
          More Trending UP Board Pages (Class 10 &amp; Class 12)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 text-xs">
          {otherTrendingPages.map((p) => (
            <a
              key={p.path}
              href={p.path}
              onClick={(e) => handleLinkClick(e, p.path)}
              className="py-1.5 text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 hover:underline truncate"
            >
              {p.navLabel}
            </a>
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
    </article>
  );
}

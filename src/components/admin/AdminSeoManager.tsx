import {
  BarChart3,
  Check,
  FileSearch,
  GitMerge,
  Globe,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KEYWORD_CATEGORY_LABELS,
  type KeywordCategoryKey,
  type SearchAnalyticsSummary,
  type SeoKeywordEntry,
  type SeoTagEntry,
} from '../../shared/domain/upBoardSeo.ts';
import { SITE_ORIGIN } from '../../shared/domain/seo.ts';
import { readSafeJsonResponse } from '../../shared/domain/jsonResponse.ts';
import { Button } from '../design-system/Button.tsx';

interface ManagedContentItem {
  id: string;
  sourceType: string;
  title: string;
  boardName?: string;
  classLevel?: 10 | 12;
  subjectName?: string;
  chapterTitle?: string;
  year?: number | null;
  slug: string;
  seoTitle: string;
  metaDescription: string;
  tags: string[];
  keywords: string[];
  isPublic: boolean;
  hasCustomSeo: boolean;
}

interface SeoOverviewResponse {
  ok: boolean;
  keywords: SeoKeywordEntry[];
  tags: SeoTagEntry[];
  analytics: SearchAnalyticsSummary;
  contentItems: ManagedContentItem[];
  missingSeoCount: number;
  error?: string;
}

type SeoTab = 'keywords' | 'tags' | 'analytics' | 'content_seo';

interface AdminSeoManagerProps {
  highContrast?: boolean;
  token: string;
  onFeedback: (msg: string, isError?: boolean) => void;
}

function sortedEntries(map: Record<string, number> | undefined, max = 12): Array<[string, number]> {
  if (!map) return [];
  return Object.entries(map)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max);
}

export function AdminSeoManager({ token, onFeedback }: AdminSeoManagerProps) {
  const [activeTab, setActiveTab] = useState<SeoTab>('content_seo');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [keywords, setKeywords] = useState<SeoKeywordEntry[]>([]);
  const [tags, setTags] = useState<SeoTagEntry[]>([]);
  const [analytics, setAnalytics] = useState<SearchAnalyticsSummary | null>(null);
  const [contentItems, setContentItems] = useState<ManagedContentItem[]>([]);
  const [missingSeoCount, setMissingSeoCount] = useState(0);

  // Keyword tab state
  const [kwCategoryFilter, setKwCategoryFilter] = useState<'all' | KeywordCategoryKey>('all');
  const [kwSearch, setKwSearch] = useState('');
  const [newKwText, setNewKwText] = useState('');
  const [newKwCategory, setNewKwCategory] = useState<KeywordCategoryKey>('pyq');
  const [newKwHindi, setNewKwHindi] = useState('');
  const [newKwHinglish, setNewKwHinglish] = useState('');

  // Tag tab state
  const [newTagName, setNewTagName] = useState('');
  const [newTagCategory, setNewTagCategory] = useState<SeoTagEntry['category']>('custom');
  const [mergeSource, setMergeSource] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');
  const [testTitle, setTestTitle] = useState('Class 12 Physics Electric Charges and Fields PYQ 2025');
  const [testSubject, setTestSubject] = useState('Physics');
  const [testChapter, setTestChapter] = useState('Electric Charges and Fields');
  const [suggestedPreview, setSuggestedPreview] = useState<string[]>([]);

  // Content SEO tab state
  const [contentFilter, setContentFilter] = useState<'all' | 'missing'>('all');
  const [contentSearch, setContentSearch] = useState('');
  const [selectedContentId, setSelectedContentId] = useState<string | null>(null);
  const [editSeoTitle, setEditSeoTitle] = useState('');
  const [editMetaDesc, setEditMetaDesc] = useState('');
  const [editSlug, setEditSlug] = useState('');
  const [editTagsText, setEditTagsText] = useState('');
  const [editIsPublic, setEditIsPublic] = useState(true);

  const loadOverview = useCallback(
    async (forceRefresh = false) => {
      if (!token) return;
      setLoading(true);
      try {
        const res = await fetch(`/api/admin/seo/overview${forceRefresh ? '?refresh=1' : ''}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const parsed = await readSafeJsonResponse<SeoOverviewResponse>(res);
        const data = parsed.data;
        if (!res.ok || !parsed.ok || !data?.ok) {
          throw new Error(data?.error || parsed.errorMessage || 'Failed to load SEO overview.');
        }
        setKeywords(data.keywords ?? []);
        setTags(data.tags ?? []);
        setAnalytics(data.analytics ?? null);
        setContentItems(data.contentItems ?? []);
        setMissingSeoCount(data.missingSeoCount ?? 0);
        if (!selectedContentId && data.contentItems?.length > 0) {
          const first = data.contentItems[0];
          setSelectedContentId(first.id);
          setEditSeoTitle(first.seoTitle);
          setEditMetaDesc(first.metaDescription);
          setEditSlug(first.slug);
          setEditTagsText(first.tags.join(', '));
          setEditIsPublic(first.isPublic);
        }
      } catch (err) {
        onFeedback(err instanceof Error ? err.message : 'Unable to load SEO overview.', true);
      } finally {
        setLoading(false);
      }
    },
    [token, onFeedback, selectedContentId]
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const selectContentForEdit = (item: ManagedContentItem) => {
    setSelectedContentId(item.id);
    setEditSeoTitle(item.seoTitle);
    setEditMetaDesc(item.metaDescription);
    setEditSlug(item.slug);
    setEditTagsText(item.tags.join(', '));
    setEditIsPublic(item.isPublic);
  };

  const selectedContent = useMemo(
    () => contentItems.find((i) => i.id === selectedContentId) ?? null,
    [contentItems, selectedContentId]
  );

  const filteredKeywords = useMemo(() => {
    const q = kwSearch.trim().toLowerCase();
    return keywords.filter((kw) => {
      if (kwCategoryFilter !== 'all' && kw.category !== kwCategoryFilter) return false;
      if (!q) return true;
      return (
        kw.keyword.toLowerCase().includes(q) ||
        (kw.hindiVariation || '').toLowerCase().includes(q) ||
        (kw.hinglishVariation || '').toLowerCase().includes(q)
      );
    });
  }, [keywords, kwCategoryFilter, kwSearch]);

  const filteredContentItems = useMemo(() => {
    const q = contentSearch.trim().toLowerCase();
    return contentItems.filter((item) => {
      if (contentFilter === 'missing' && item.hasCustomSeo) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.subjectName || '').toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [contentItems, contentFilter, contentSearch]);

  const handleAddKeyword = () => {
    const text = newKwText.trim();
    if (!text) return;
    const entry: SeoKeywordEntry = {
      id: `kw-custom-${Date.now()}`,
      keyword: text,
      category: newKwCategory,
      hindiVariation: newKwHindi.trim(),
      hinglishVariation: newKwHinglish.trim(),
      isDefault: false,
    };
    setKeywords((prev) => [entry, ...prev]);
    setNewKwText('');
    setNewKwHindi('');
    setNewKwHinglish('');
    onFeedback('Keyword added to draft list — click Save Keywords to persist.');
  };

  const handleSaveKeywords = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/seo/keywords', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ items: keywords }),
      });
      const parsed = await readSafeJsonResponse<{ ok: boolean; keywords?: SeoKeywordEntry[]; error?: string }>(res);
      const data = parsed.data;
      if (!res.ok || !parsed.ok || !data?.ok) {
        throw new Error(data?.error || parsed.errorMessage || 'Save failed.');
      }
      setKeywords(data.keywords ?? keywords);
      onFeedback(`Saved ${data.keywords?.length ?? keywords.length} SEO keywords to Firestore.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save keywords.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTags = async (nextItems: SeoTagEntry[], merge?: { sourceTagName: string; targetTagName: string }) => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/seo/tags', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ items: nextItems, merge }),
      });
      const parsed = await readSafeJsonResponse<{ ok: boolean; error?: string }>(res);
      const data = parsed.data;
      if (!res.ok || !parsed.ok || !data?.ok) {
        throw new Error(data?.error || parsed.errorMessage || 'Tag update failed.');
      }
      onFeedback(merge ? `Merged "${merge.sourceTagName}" into "${merge.targetTagName}".` : 'Tags saved.');
      setMergeSource('');
      setMergeTarget('');
      await loadOverview(true);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update tags.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleTestSuggestTags = async () => {
    try {
      const res = await fetch('/api/admin/seo/suggest-tags', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: testTitle,
          boardName: 'UP Board',
          classLevel: testTitle.includes('10') ? 10 : 12,
          subjectName: testSubject,
          chapterTitle: testChapter,
          language: 'Hindi',
        }),
      });
      const parsed = await readSafeJsonResponse<{ ok: boolean; tags?: string[] }>(res);
      setSuggestedPreview(parsed.data?.tags ?? []);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Auto-tag test failed.', true);
    }
  };

  const handleSuggestTagsForContent = async () => {
    if (!selectedContent) return;
    try {
      const res = await fetch('/api/admin/seo/suggest-tags', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          title: selectedContent.title,
          boardName: selectedContent.boardName || 'UP Board',
          classLevel: selectedContent.classLevel,
          subjectName: selectedContent.subjectName,
          chapterTitle: selectedContent.chapterTitle,
          year: selectedContent.year,
          contentType: selectedContent.sourceType,
        }),
      });
      const parsed = await readSafeJsonResponse<{ ok: boolean; tags?: string[] }>(res);
      const suggested = parsed.data?.tags ?? [];
      if (suggested.length > 0) {
        const merged = Array.from(
          new Set([...editTagsText.split(',').map((t) => t.trim()).filter(Boolean), ...suggested])
        );
        setEditTagsText(merged.join(', '));
        onFeedback(`Added ${suggested.length} suggested UP Board tags.`);
      }
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to suggest tags.', true);
    }
  };

  const handleSaveContentSeo = async () => {
    if (!selectedContent) return;
    setSaving(true);
    try {
      const tagsList = editTagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await fetch('/api/admin/seo/content-meta', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          contentId: selectedContent.id,
          contentType: selectedContent.sourceType,
          title: selectedContent.title,
          slug: editSlug,
          seoTitle: editSeoTitle,
          metaDescription: editMetaDesc,
          tags: tagsList,
          keywords: tagsList,
          boardName: selectedContent.boardName,
          classLevel: selectedContent.classLevel,
          subjectName: selectedContent.subjectName,
          chapterName: selectedContent.chapterTitle,
          year: selectedContent.year,
          isPublic: editIsPublic,
        }),
      });
      const parsed = await readSafeJsonResponse<{ ok: boolean; error?: string }>(res);
      const data = parsed.data;
      if (!res.ok || !parsed.ok || !data?.ok) {
        throw new Error(data?.error || parsed.errorMessage || 'Failed to save SEO metadata.');
      }
      onFeedback('Content SEO metadata saved & sitemap updated.');
      await loadOverview(true);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to save content SEO.', true);
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ id: SeoTab; label: string; icon: typeof Globe }> = [
    { id: 'content_seo', label: 'Content SEO Manager', icon: Globe },
    { id: 'keywords', label: 'Keyword Manager', icon: FileSearch },
    { id: 'tags', label: 'Tag Manager', icon: Tag },
    { id: 'analytics', label: 'Search Analytics', icon: BarChart3 },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
            SEO &amp; Search Management
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Manage UP Board keywords, content tags, Google metadata, sitemap visibility, and real search analytics.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => void loadOverview(true)}
          disabled={loading}
          className="min-h-10"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Compact Real Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Keywords Tracked</p>
          <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50 mt-1">{keywords.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Tags</p>
          <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-50 mt-1">{tags.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Missing Custom SEO</p>
          <p className="text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400 mt-1">{missingSeoCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Completed Searches</p>
          <p className="text-2xl font-bold tabular-nums text-blue-700 dark:text-blue-400 mt-1">
            {analytics?.totalCompletedSearches ?? 0}
          </p>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-10 px-4 py-2 rounded-lg text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                active
                  ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                  : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {loading && contentItems.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Loading real SEO registry and published content catalog...
        </div>
      ) : null}

      {/* TAB D: CONTENT SEO MANAGER */}
      {activeTab === 'content_seo' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col max-h-[640px]">
            <div className="p-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  value={contentSearch}
                  onChange={(e) => setContentSearch(e.target.value)}
                  placeholder="Filter published content..."
                  className="w-full min-h-10 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setContentFilter('all')}
                  className={`min-h-8 px-3 rounded-md text-xs font-semibold cursor-pointer ${
                    contentFilter === 'all'
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  All ({contentItems.length})
                </button>
                <button
                  type="button"
                  onClick={() => setContentFilter('missing')}
                  className={`min-h-8 px-3 rounded-md text-xs font-semibold cursor-pointer ${
                    contentFilter === 'missing'
                      ? 'bg-amber-700 text-white dark:bg-amber-500 dark:text-slate-950'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Needs Custom SEO ({missingSeoCount})
                </button>
              </div>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 overflow-y-auto">
              {filteredContentItems.length === 0 ? (
                <p className="p-4 text-sm text-slate-500 dark:text-slate-400">
                  No published items match this filter.
                </p>
              ) : (
                filteredContentItems.map((item) => {
                  const active = selectedContentId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectContentForEdit(item)}
                      className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                        active
                          ? 'bg-blue-50 dark:bg-blue-950/40 border-l-4 border-blue-700 dark:border-blue-400'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50 border-l-4 border-transparent'
                      }`}
                    >
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2">
                        {item.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        {item.sourceType.toUpperCase()}
                        {item.classLevel ? ` · Class ${item.classLevel}` : ''}
                        {item.year ? ` · ${item.year}` : ''}
                        {item.hasCustomSeo ? ' · SEO Saved' : ' · Auto SEO'}
                        {!item.isPublic ? ' · Hidden' : ''}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            {!selectedContent ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Select a content item from the list to edit its SEO title, description, clean URL slug, and tags.
              </p>
            ) : (
              <>
                <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
                  <p className="text-xs font-medium text-blue-700 dark:text-blue-400">Editing SEO Metadata</p>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-50 mt-0.5">
                    {selectedContent.title}
                  </h3>
                </div>

                {/* Live Google SERP Preview */}
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-4 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Google Search Preview
                  </p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 truncate">
                    {SITE_ORIGIN}{editSlug.startsWith('/') ? editSlug : `/${editSlug}`}
                  </p>
                  <p className="text-base font-semibold text-blue-800 dark:text-blue-300 leading-snug">
                    {editSeoTitle || selectedContent.title}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                    {editMetaDesc || 'Add a clear meta description (120–160 characters) for better click-through rate.'}
                  </p>
                </div>

                <div className="space-y-3">
                  <div>
                    <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      <label htmlFor="seo-title-input">SEO Title</label>
                      <span className="tabular-nums text-slate-500">{editSeoTitle.length}/60 recommended</span>
                    </div>
                    <input
                      id="seo-title-input"
                      type="text"
                      value={editSeoTitle}
                      onChange={(e) => setEditSeoTitle(e.target.value)}
                      className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      <label htmlFor="seo-desc-input">Meta Description</label>
                      <span className="tabular-nums text-slate-500">{editMetaDesc.length}/160 recommended</span>
                    </div>
                    <textarea
                      id="seo-desc-input"
                      rows={3}
                      value={editMetaDesc}
                      onChange={(e) => setEditMetaDesc(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label htmlFor="seo-slug-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Clean Canonical Slug
                    </label>
                    <input
                      id="seo-slug-input"
                      type="text"
                      value={editSlug}
                      onChange={(e) => setEditSlug(e.target.value)}
                      className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label htmlFor="seo-tags-input" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        SEO Tags &amp; Search Keywords (comma-separated)
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleSuggestTagsForContent()}
                        className="text-xs font-semibold text-blue-700 dark:text-blue-400 inline-flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Auto-Suggest Tags</span>
                      </button>
                    </div>
                    <textarea
                      id="seo-tags-input"
                      rows={2}
                      value={editTagsText}
                      onChange={(e) => setEditTagsText(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editIsPublic}
                      onChange={(e) => setEditIsPublic(e.target.checked)}
                      className="w-4 h-4 accent-blue-700"
                    />
                    <span>Publicly indexable in Google Sitemap &amp; Smart Search</span>
                  </label>
                </div>

                <div className="pt-2 flex flex-wrap gap-3">
                  <Button
                    variant="primary"
                    onClick={() => void handleSaveContentSeo()}
                    disabled={saving}
                    className="min-h-10"
                  >
                    <Save className="w-4 h-4" aria-hidden="true" />
                    <span>{saving ? 'Saving...' : 'Save Content SEO'}</span>
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB A: KEYWORD MANAGER */}
      {activeTab === 'keywords' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Add Keyword</h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                placeholder="Primary keyword (EN or HI)"
                value={newKwText}
                onChange={(e) => setNewKwText(e.target.value)}
                className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <select
                value={newKwCategory}
                onChange={(e) => setNewKwCategory(e.target.value as KeywordCategoryKey)}
                className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                {Object.entries(KEYWORD_CATEGORY_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Hindi variation (e.g. पुराने प्रश्न)"
                value={newKwHindi}
                onChange={(e) => setNewKwHindi(e.target.value)}
                className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Hinglish variation"
                  value={newKwHinglish}
                  onChange={(e) => setNewKwHinglish(e.target.value)}
                  className="flex-1 min-w-0 min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <Button variant="secondary" onClick={handleAddKeyword} className="min-h-10 shrink-0">
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add</span>
                </Button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Search keywords..."
                value={kwSearch}
                onChange={(e) => setKwSearch(e.target.value)}
                className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
              <select
                value={kwCategoryFilter}
                onChange={(e) => setKwCategoryFilter(e.target.value as 'all' | KeywordCategoryKey)}
                className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="all">All Categories ({keywords.length})</option>
                {Object.entries(KEYWORD_CATEGORY_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </div>
            <Button variant="primary" onClick={() => void handleSaveKeywords()} disabled={saving} className="min-h-10">
              <Save className="w-4 h-4" aria-hidden="true" />
              <span>{saving ? 'Saving...' : 'Save Keywords'}</span>
            </Button>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Keyword</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 font-semibold">Hindi</th>
                  <th className="px-4 py-3 font-semibold">Hinglish</th>
                  <th className="px-4 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredKeywords.slice(0, 120).map((kw) => (
                  <tr key={kw.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">{kw.keyword}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{KEYWORD_CATEGORY_LABELS[kw.category]}</td>
                    <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">{kw.hindiVariation || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{kw.hinglishVariation || '—'}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setKeywords((prev) => prev.filter((item) => item.id !== kw.id))}
                        aria-label={`Remove keyword ${kw.keyword}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB B: TAG MANAGER */}
      {activeTab === 'tags' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Add or Merge Tags</h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="New tag name"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  className="flex-1 min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <select
                  value={newTagCategory}
                  onChange={(e) => setNewTagCategory(e.target.value as SeoTagEntry['category'])}
                  className="min-h-10 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                >
                  <option value="custom">Custom</option>
                  <option value="subject">Subject</option>
                  <option value="content_type">Content Type</option>
                  <option value="exam">Exam</option>
                  <option value="priority">Priority</option>
                </select>
                <Button
                  variant="primary"
                  disabled={saving || !newTagName.trim()}
                  onClick={() => {
                    const name = newTagName.trim();
                    const next: SeoTagEntry[] = [
                      ...tags,
                      { id: `tag-${Date.now()}`, name, normalized: name.toLowerCase(), category: newTagCategory, usageCount: 0 },
                    ];
                    setNewTagName('');
                    void handleSaveTags(next);
                  }}
                  className="min-h-10"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Save</span>
                </Button>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <p className="text-xs font-semibold text-slate-600 dark:text-slate-400">Merge Duplicate Tags</p>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Source duplicate tag"
                    value={mergeSource}
                    onChange={(e) => setMergeSource(e.target.value)}
                    className="flex-1 min-w-36 min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Target canonical tag"
                    value={mergeTarget}
                    onChange={(e) => setMergeTarget(e.target.value)}
                    className="flex-1 min-w-36 min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <Button
                    variant="secondary"
                    disabled={saving || !mergeSource.trim() || !mergeTarget.trim()}
                    onClick={() => void handleSaveTags(tags, { sourceTagName: mergeSource, targetTagName: mergeTarget })}
                    className="min-h-10"
                  >
                    <GitMerge className="w-4 h-4" aria-hidden="true" />
                    <span>Merge</span>
                  </Button>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Auto-Tagging Preview Tester</h3>
              <div className="space-y-2">
                <input
                  type="text"
                  value={testTitle}
                  onChange={(e) => setTestTitle(e.target.value)}
                  placeholder="Sample content title"
                  className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={testSubject}
                    onChange={(e) => setTestSubject(e.target.value)}
                    placeholder="Subject"
                    className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                  <input
                    type="text"
                    value={testChapter}
                    onChange={(e) => setTestChapter(e.target.value)}
                    placeholder="Chapter"
                    className="min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                  />
                </div>
                <Button variant="secondary" onClick={() => void handleTestSuggestTags()} className="min-h-10">
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                  <span>Generate Relevant Tags</span>
                </Button>
                {suggestedPreview.length > 0 && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 pt-1 leading-relaxed">
                    <Check className="w-3.5 h-3.5 inline mr-1 text-emerald-600" aria-hidden="true" />
                    {suggestedPreview.join(' · ')}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Tag Name</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 font-semibold text-right">Real Usage Count</th>
                  <th className="px-4 py-3 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {tags.map((tag) => (
                  <tr key={tag.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">{tag.name}</td>
                    <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400 capitalize">{tag.category.replace('_', ' ')}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums font-semibold">{tag.usageCount ?? 0}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => void handleSaveTags(tags.filter((t) => t.id !== tag.id))}
                        aria-label={`Delete tag ${tag.name}`}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-md text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB C: REAL SEARCH ANALYTICS */}
      {activeTab === 'analytics' && (
        <div className="space-y-4">
          {!analytics || analytics.totalCompletedSearches === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                No completed student searches recorded yet.
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Real search analytics are deduplicated in memory (no per-keystroke Firestore writes) and sync here when students submit searches on /search or /pyq.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[
                { title: 'Most Searched Keywords', entries: sortedEntries(analytics.keywords) },
                { title: 'Zero-Result Queries (Content Gaps)', entries: sortedEntries(analytics.zeroResultQueries) },
                { title: 'Most Searched Subjects', entries: sortedEntries(analytics.subjects) },
                { title: 'Popular PYQ Searches', entries: sortedEntries(analytics.pyqSearches) },
                { title: 'Popular Model Paper Searches', entries: sortedEntries(analytics.modelPaperSearches) },
                { title: 'Daily Search Trend', entries: sortedEntries(analytics.dailyTrends, 14) },
              ].map((panel) => (
                <div
                  key={panel.title}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5"
                >
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 pb-2">
                    {panel.title}
                  </h3>
                  {panel.entries.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">No entries recorded yet.</p>
                  ) : (
                    <ul className="space-y-1.5 text-sm">
                      {panel.entries.map(([label, count]) => (
                        <li key={label} className="flex items-center justify-between gap-2">
                          <span className="text-slate-700 dark:text-slate-300 truncate">{label}</span>
                          <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{count}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SEO_KEYWORDS,
  SEARCH_MODIFIERS,
  STUDY_CONTENT_CATEGORIES,
  buildContentSeoMeta,
  parseSmartSearchQuery,
  runSmartSearch,
  suggestTagsForContent,
  type SearchableStudyItem,
} from './upBoardSeo.ts';
import {
  __resetSeoRegistryStoreForTests,
  recordCompletedSearchInMemory,
} from '../../backend/services/seoRegistryStore.ts';

const SAMPLE_ITEMS: SearchableStudyItem[] = [
  {
    id: 'n1',
    sourceType: 'note',
    title: 'UP Board Class 12 Hindi Question Paper 2026 301 BF writebyhand',
    boardName: 'UP Board',
    classLevel: 12,
    subjectName: 'Hindi',
    year: 2026,
    contentCategory: 'Previous Year Papers',
    language: 'Hindi',
    tags: ['UP Board', 'Class 12', 'Hindi', '2026', 'PYQ', 'Handwritten Notes', 'PDF'],
  },
  {
    id: 'n2',
    sourceType: 'pyq',
    title: 'Class 12 Physics Electric Charges and Fields PYQ 2025',
    boardName: 'UP Board',
    classLevel: 12,
    subjectName: 'Physics',
    chapterNumber: 1,
    chapterTitle: 'Electric Charges and Fields',
    year: 2025,
    contentCategory: 'PYQ',
    language: 'Hindi',
    tags: ['UP Board', 'Class 12', 'Physics', 'Chapter Wise PYQ', '2025', 'PYQ'],
  },
  {
    id: 'n3',
    sourceType: 'paper',
    title: 'UP Board Class 12 Model Paper 2027 Physics',
    boardName: 'UP Board',
    classLevel: 12,
    subjectName: 'Physics',
    year: 2027,
    contentCategory: 'Model Papers',
    language: 'Hindi',
    tags: ['UP Board', 'Class 12', 'Physics', 'Model Paper', '2027'],
  },
];

test('keyword database includes all 6 categories including Hindi Devanagari and all 18 content categories', () => {
  const categories = new Set(DEFAULT_SEO_KEYWORDS.map((k) => k.category));
  assert.ok(categories.has('pyq'));
  assert.ok(categories.has('model_papers'));
  assert.ok(categories.has('important_questions'));
  assert.ok(categories.has('chapter_wise'));
  assert.ok(categories.has('study_material'));
  assert.ok(categories.has('hindi_keywords'));
  assert.equal(STUDY_CONTENT_CATEGORIES.length, 18);
  assert.ok(SEARCH_MODIFIERS.years.includes(2027));
  assert.ok(SEARCH_MODIFIERS.years.includes(2020));
});

test('smart query parser understands English, Hindi Devanagari, Hinglish, and chapter numbers', () => {
  const en = parseSmartSearchQuery('12th Physics PYQ 2025');
  assert.equal(en.detectedClass, 12);
  assert.equal(en.detectedYear, 2025);
  assert.ok(en.detectedSubjects.includes('Physics'));
  assert.equal(en.isPyqQuery, true);

  const hi = parseSmartSearchQuery('कक्षा 12 भौतिक विज्ञान पुराने प्रश्न');
  assert.equal(hi.detectedClass, 12);
  assert.ok(hi.detectedSubjects.includes('Physics'));
  assert.equal(hi.isPyqQuery, true);

  const chHi = parseSmartSearchQuery('भौतिक विज्ञान अध्याय 1 महत्वपूर्ण प्रश्न');
  assert.equal(chHi.detectedChapterNumber, 1);
  assert.ok(chHi.detectedSubjects.includes('Physics'));
});

test('smart search returns relevant UP Board content across Hindi, Hinglish, and typos', () => {
  const resHi = runSmartSearch(SAMPLE_ITEMS, 'कक्षा 12 भौतिक विज्ञान पुराने प्रश्न');
  assert.equal(resHi.results[0]?.item.id, 'n2');

  const resTypo = runSmartSearch(SAMPLE_ITEMS, '12th phisics pyq 2025');
  assert.ok(resTypo.results.some((r) => r.item.id === 'n2'));

  const resHindiPaper = runSmartSearch(SAMPLE_ITEMS, 'hindi 2026');
  assert.equal(resHindiPaper.results[0]?.item.id, 'n1');

  const resExact = runSmartSearch(
    SAMPLE_ITEMS,
    'UP Board Class 12 Model Paper 2027 Physics'
  );
  assert.equal(resExact.results[0]?.matchType, 'exact');
  assert.equal(resExact.results[0]?.item.id, 'n3');
});

test('auto-tagging suggests strictly relevant tags without inventing unrelated subjects', () => {
  const tags = suggestTagsForContent({
    title: 'Class 12 Physics Electric Charges and Fields PYQ 2025',
    boardName: 'UP Board',
    classLevel: 12,
    subjectName: 'Physics',
    chapterTitle: 'Electric Charges and Fields',
    language: 'Hindi',
  });
  assert.ok(tags.includes('UP Board'));
  assert.ok(tags.includes('Class 12'));
  assert.ok(tags.includes('Physics'));
  assert.ok(tags.includes('2025'));
  assert.ok(tags.includes('PYQ'));
  assert.ok(tags.includes('Chapter Wise PYQ'));
  assert.ok(!tags.includes('Biology'));
  assert.ok(!tags.includes('Chemistry'));
});

test('buildContentSeoMeta generates clean slug, bounded title, and meta description', () => {
  const meta = buildContentSeoMeta({
    id: 'n1',
    title: 'Hindi Question Paper 2026',
    boardName: 'UP Board',
    classLevel: 12,
    subjectName: 'Hindi',
    year: 2026,
    contentType: 'pdf_note',
    siteOrigin: 'https://study-app-ten-alpha.vercel.app',
  });
  assert.ok(meta.slug.startsWith('/up-board/class-12/'));
  assert.ok(meta.seoTitle.includes('VidyaSetu'));
  assert.ok(meta.metaDescription.length <= 160);
});

test('search analytics deduplicates identical searches inside 60s window', () => {
  __resetSeoRegistryStoreForTests();
  const first = recordCompletedSearchInMemory({
    query: 'UP Board Physics PYQ 2025',
    resultCount: 1,
    sessionKey: 'student-test',
  });
  const duplicate = recordCompletedSearchInMemory({
    query: 'UP Board Physics PYQ 2025',
    resultCount: 1,
    sessionKey: 'student-test',
  });
  assert.equal(first, true);
  assert.equal(duplicate, false);
});

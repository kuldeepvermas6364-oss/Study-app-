import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampPdfPage,
  combineOcrPagesToMarkdown,
  computeReadingProgressPercent,
  formatPdfLoadErrorMessage,
  mergeRecentMaterial,
  normalizeMultilingualQuery,
  searchStudyMaterials,
} from './studyMaterials.ts';
import { validatePdfDocumentInput } from './adminValidation.ts';

test('normalizeMultilingualQuery handles Unicode NFC normalization for Hindi Devanagari and English', () => {
  const eng = normalizeMultilingualQuery('  Electrostatics   Ch 1 ');
  assert.equal(eng, 'electrostatics ch 1');

  const hindi = normalizeMultilingualQuery('  स्थिर   वैद्युतकी  ');
  assert.equal(hindi, 'स्थिर वैद्युतकी');
});

test('searchStudyMaterials matches English and Hindi content across subjects, chapters, notes, PDFs, and OCR text', () => {
  const subjects = [
    {
      id: 'sub-phy',
      boardId: 'board-cbse',
      classLevel: 12 as const,
      streamId: 'str-sci',
      code: 'PHY12',
      name: 'Physics / भौतिक विज्ञान',
      medium: 'Hindi',
      status: 'published' as const,
      chapterCount: 1,
    },
  ];
  const chapters = [
    {
      id: 'ch-1',
      boardId: 'board-cbse',
      classLevel: 12 as const,
      streamId: 'str-sci',
      subjectId: 'sub-phy',
      chapterNumber: 1,
      title: 'वैद्युत आवेश तथा क्षेत्र',
      summary: 'Gauss law and electric flux',
      status: 'published' as const,
    },
  ];
  const topics = [
    {
      id: 'top-1',
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      orderIndex: 1,
      title: 'कूलॉम का नियम (Coulomb Law)',
      status: 'published' as const,
    },
  ];
  const notes = [
    {
      id: 'note-1',
      boardId: 'board-cbse',
      classLevel: 12 as const,
      streamId: 'str-sci',
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      topicId: 'top-1',
      title: 'Electrostatics Hindi Summary',
      language: 'Hindi',
      contentMarkdown: 'दो स्थिर बिंदु आवेशों के बीच लगने वाला बल कूलॉम के नियम से ज्ञात होता है।',
      audioContentId: null,
      status: 'published' as const,
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];
  const pdfDocuments = [
    {
      id: 'pdf-1',
      boardId: 'board-cbse',
      classLevel: 12 as const,
      streamId: 'str-sci',
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      topicId: '',
      title: 'Scanned NCERT Formula Sheet',
      language: 'English',
      pdfAssetId: 'ast-pdf-1',
      fileName: 'ncert-formulas.pdf',
      pageCount: 4,
      extractedText: '## Page 1\nElectric flux equals surface integral of electric field.',
      ocrStatus: 'completed' as const,
      verificationStatus: 'verified' as const,
      reviewComments: '',
      allowDownload: true,
      status: 'published' as const,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];

  const hindiHits = searchStudyMaterials({
    subjects,
    chapters,
    topics,
    notes,
    pdfDocuments,
    filters: { query: 'कूलॉम', boardId: 'board-cbse', classLevel: 12 },
  });
  assert.equal(hindiHits.length, 2);
  assert.ok(hindiHits.some((h) => h.kind === 'topic'));
  assert.ok(hindiHits.some((h) => h.kind === 'note'));

  const ocrHits = searchStudyMaterials({
    subjects,
    chapters,
    topics,
    notes,
    pdfDocuments,
    filters: { query: 'surface integral', resourceKind: 'ocr' },
  });
  assert.equal(ocrHits.length, 1);
  assert.equal(ocrHits[0].kind, 'ocr');
  assert.equal(ocrHits[0].assetId, 'ast-pdf-1');
});

test('PDF pagination helpers clamp bounds and track recent materials cleanly', () => {
  assert.equal(clampPdfPage(0, 12), 1);
  assert.equal(clampPdfPage(99, 12), 12);
  assert.equal(computeReadingProgressPercent(6, 12), 50);

  const recent = mergeRecentMaterial(
    [
      { id: 'n1', title: 'Old Note', type: 'note', subjectId: 'sub-1', chapterId: 'ch-1', timestamp: '2026-01-01T00:00:00Z' },
      { id: 'p1', title: 'PDF 1', type: 'pdf', subjectId: 'sub-1', chapterId: 'ch-1', lastReadPage: 2, timestamp: '2026-01-02T00:00:00Z' },
    ],
    { id: 'p1', title: 'PDF 1', type: 'pdf', subjectId: 'sub-1', chapterId: 'ch-1', lastReadPage: 5, timestamp: '2026-01-03T00:00:00Z' }
  );
  assert.equal(recent.length, 2);
  assert.equal(recent[0].lastReadPage, 5);
});

test('OCR page combiner marks unreadable pages explicitly without fabricating text', () => {
  const md = combineOcrPagesToMarkdown([
    { pageNumber: 2, text: '', language: 'English', readable: false, note: 'Blurry scan' },
    { pageNumber: 1, text: '# Chapter Heading\n\nFirst paragraph.', language: 'English', readable: true },
  ]);
  assert.match(md, /## Page 1\n# Chapter Heading/);
  assert.match(md, /## Page 2\n\[Unreadable or blank page: Blurry scan\]/);
});

test('validatePdfDocumentInput enforces verification before publishing PDF documents', () => {
  const unverified = validatePdfDocumentInput({
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'str-sci',
    subjectId: 'sub-phy',
    chapterId: 'ch-1',
    title: 'Chapter PDF',
    pdfAssetId: 'ast-1',
    verificationStatus: 'pending_review',
    status: 'published',
  });
  assert.equal(unverified.ok, false);

  const verified = validatePdfDocumentInput({
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'str-sci',
    subjectId: 'sub-phy',
    chapterId: 'ch-1',
    title: 'Chapter PDF',
    pdfAssetId: 'ast-1',
    verificationStatus: 'verified',
    status: 'published',
  });
  assert.equal(verified.ok, true);
});

test('formatPdfLoadErrorMessage surfaces backend JSON error reasons and helpful status fallbacks', () => {
  assert.equal(
    formatPdfLoadErrorMessage(401, {
      error: 'Sign in required to access this restricted study resource.',
    }),
    'Sign in required to access this restricted study resource.'
  );
  assert.equal(
    formatPdfLoadErrorMessage(502, {
      code: 'CLOUDINARY_PDF_BLOCKED',
      error: 'Cloudinary blocked PDF delivery (401).',
    }),
    'Cloudinary blocked PDF delivery (401).'
  );
  assert.match(formatPdfLoadErrorMessage(401, null), /Sign in is required/i);
  assert.match(formatPdfLoadErrorMessage(403, null), /draft or restricted/i);
  assert.match(formatPdfLoadErrorMessage(500, null, true), /HTML page/i);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregatePyqBank,
  extractYearFromText,
  inferSubjectIdFromText,
  isPyqTaggedEntity,
  resolveYearKey,
  sortYearKeys,
  GENERAL_YEAR_KEY,
  GENERAL_SUBJECT_ID,
} from './pyqBank.ts';
import type { Subject, PyqQuestion, QuestionPaper, PdfDocument } from '../types/academic.ts';
import type { PublishedMediaAsset } from '../../services/apiClient.ts';

test('extractYearFromText correctly extracts 4-digit years within range', () => {
  assert.equal(extractYearFromText('Class 12 Physics 2024 Paper Set 1.pdf'), 2024);
  assert.equal(extractYearFromText('CBSE Board Exam 2019 Compartment'), 2019);
  assert.equal(extractYearFromText('Class 10 Hindi Notes'), null);
  assert.equal(extractYearFromText('Some file with 1850 date'), null);
});

test('resolveYearKey favors explicit years and falls back to text extraction or General', () => {
  assert.deepEqual(resolveYearKey(2025, 'Some text 2022'), { yearKey: '2025', numericYear: 2025 });
  assert.deepEqual(resolveYearKey(null, 'Chemistry 2023 Solved Paper'), { yearKey: '2023', numericYear: 2023 });
  assert.deepEqual(resolveYearKey(null, 'General Formula Notes'), { yearKey: GENERAL_YEAR_KEY });
});

test('isPyqTaggedEntity flags category matches and keywords', () => {
  assert.equal(isPyqTaggedEntity({ studyCategory: 'pyq' }), true);
  assert.equal(isPyqTaggedEntity({ studyCategory: 'previous_papers' }), true);
  assert.equal(isPyqTaggedEntity({ studyCategory: 'notes', title: 'CBSE 2024 Previous Year Paper' }), true);
  assert.equal(isPyqTaggedEntity({ title: 'UP Board Class 12 Hindi 2025 301 HA' }), true);
  assert.equal(isPyqTaggedEntity({ title: 'कक्षा 12 भौतिक विज्ञान प्रश्न पत्र 2025' }), true);
  assert.equal(isPyqTaggedEntity({ studyCategory: 'notes', title: 'Chapter 1 Formulas' }), false);
});

test('sortYearKeys puts numeric years descending followed by General', () => {
  const sorted = sortYearKeys(['2022', GENERAL_YEAR_KEY, '2025', '2024']);
  assert.deepEqual(sorted, ['2025', '2024', '2022', GENERAL_YEAR_KEY]);
});

test('aggregatePyqBank organizes questions, papers, PDFs, and assets by Subject and Year', () => {
  const subjects: Subject[] = [
    {
      id: 'sub-phy',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'stream-science',
      code: 'PHY',
      name: 'Physics',
      medium: 'English',
      isActive: true,
      status: 'published',
      verificationStatus: 'verified',
    } as unknown as Subject,
    {
      id: 'sub-chem',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'stream-science',
      code: 'CHEM',
      name: 'Chemistry',
      medium: 'English',
      isActive: true,
      status: 'published',
      verificationStatus: 'verified',
    } as unknown as Subject,
  ];

  const questions: PyqQuestion[] = [
    {
      id: 'q1',
      boardId: 'board-cbse',
      classLevel: 12,
      subjectId: 'sub-phy',
      chapterId: 'ch-1',
      examYear: 2025,
      paperSetCode: 'SET-1',
      questionFormat: 'short_answer',
      marks: 3,
      difficulty: 'medium',
      questionText: 'State Gauss law in electrostatics.',
      answerText: 'The total electric flux is q/epsilon_0.',
      status: 'published',
      verificationStatus: 'verified',
    } as unknown as PyqQuestion,
  ];

  const papers: QuestionPaper[] = [
    {
      id: 'p1',
      boardId: 'board-cbse',
      classLevel: 12,
      subjectId: 'sub-phy',
      title: 'CBSE 2024 Physics Board Exam Paper',
      examYear: 2024,
      totalMarks: 70,
      language: 'English',
      pdfAssetId: 'asset-pdf-1',
      status: 'published',
      verificationStatus: 'verified',
    } as unknown as QuestionPaper,
  ];

  const pdfDocuments: PdfDocument[] = [
    {
      id: 'pdf1',
      boardId: 'board-cbse',
      classLevel: 12,
      subjectId: 'sub-chem',
      title: 'Chemistry 2023 PYQ Solutions & Marking Scheme',
      language: 'English',
      pdfAssetId: 'asset-pdf-2',
      fileName: 'chem_pyq_2023.pdf',
      pageCount: 12,
      allowDownload: true,
      status: 'published',
      verificationStatus: 'verified',
    } as unknown as PdfDocument,
  ];

  const aggregate = aggregatePyqBank({
    subjects,
    questions,
    papers,
    pdfDocuments,
  });

  assert.equal(aggregate.totalPyqItems, 3);
  assert.deepEqual(aggregate.allAvailableYears, ['2025', '2024', '2023']);

  const phyBucket = aggregate.subjectLookup.get('sub-phy');
  assert.ok(phyBucket);
  assert.equal(phyBucket.totalCount, 2);
  assert.equal(phyBucket.questionCount, 1);
  assert.equal(phyBucket.paperCount, 1);
  assert.deepEqual(phyBucket.availableYears, ['2025', '2024']);

  const chemBucket = aggregate.subjectLookup.get('sub-chem');
  assert.ok(chemBucket);
  assert.equal(chemBucket.totalCount, 1);
  assert.equal(chemBucket.pdfCount, 1);
  assert.deepEqual(chemBucket.availableYears, ['2023']);
});

test('inferSubjectIdFromText matches hyphenated filenames, aliases, and ignores ambiguity', () => {
  const subjects: Subject[] = [
    { id: 'sub-math', code: 'MATH 12', name: 'Maths' } as unknown as Subject,
    { id: 'sub-hin', code: 'HIN 12', name: 'Hindi' } as unknown as Subject,
    { id: 'sub-eng', code: 'ENG 12', name: 'English' } as unknown as Subject,
  ];

  assert.equal(
    inferSubjectIdFromText(
      'up-board-Class-12-mathematics-Question-Paper-2025-324-IC-writebyhand__1_.pdf',
      subjects
    ),
    'sub-math'
  );
  assert.equal(
    inferSubjectIdFromText('up board Class 12 hindi Question Paper 2024 301 DA writebyhand', subjects),
    'sub-hin'
  );
  assert.equal(
    inferSubjectIdFromText('Class 12 गणित मॉडल पेपर 2025', subjects),
    'sub-math'
  );
  // Ambiguous match across two subjects returns null
  assert.equal(
    inferSubjectIdFromText('Class 12 Hindi and English Combined Paper 2025', subjects),
    null
  );
  // Unrelated text returns null
  assert.equal(inferSubjectIdFromText('Class 12 General Model Paper 2025', subjects), null);
});

test('aggregatePyqBank routes unmapped and clearly mis-tagged files to matching published subjects', () => {
  const subjectsWithHindi: Subject[] = [
    { id: 'sub-math', code: 'MATH 12', name: 'Maths' } as unknown as Subject,
    { id: 'sub-hin', code: 'HIN 12', name: 'Hindi' } as unknown as Subject,
    { id: 'sub-eng', code: 'ENG 12', name: 'English' } as unknown as Subject,
  ];

  const assets: PublishedMediaAsset[] = [
    {
      id: 'asset-math-unmapped',
      kind: 'pdf',
      studyCategory: 'pyq',
      title: 'up-board-Class-12-mathematics-Question-Paper-2025-324-IC-writebyhand__1_.pdf',
      fileName: 'up-board-Class-12-mathematics-Question-Paper-2025-324-IC-writebyhand__1_.pdf',
      mimeType: 'application/pdf',
      byteSize: 204800,
      deliveryUrl: '/api/assets/asset-math-unmapped',
    } as unknown as PublishedMediaAsset,
    {
      id: 'asset-hindi-mistagged',
      kind: 'pdf',
      studyCategory: 'pyq',
      subjectId: 'sub-math',
      title: 'up board Class 12 hindi Question Paper 2024 301 DA writebyhand',
      fileName: 'up-board-Class-12-hindi-Question-Paper-2024-301-DA-writebyhand.pdf',
      mimeType: 'application/pdf',
      byteSize: 153600,
      deliveryUrl: '/api/assets/asset-hindi-mistagged',
    } as unknown as PublishedMediaAsset,
  ];

  const withHindi = aggregatePyqBank({ subjects: subjectsWithHindi, mediaAssets: assets });
  assert.equal(withHindi.totalPyqItems, 2);
  assert.equal(withHindi.subjectLookup.get('sub-math')?.totalCount, 1);
  assert.equal(withHindi.subjectLookup.get('sub-hin')?.totalCount, 1);
  assert.equal(withHindi.subjectLookup.get('sub-eng')?.totalCount, 0);
  assert.equal(withHindi.subjectLookup.get(GENERAL_SUBJECT_ID), undefined);

  // When Hindi is NOT in published subjects, keep the mis-tagged item under its explicit subjectId so nothing is hidden
  const subjectsWithoutHindi: Subject[] = [
    { id: 'sub-math', code: 'MATH 12', name: 'Maths' } as unknown as Subject,
    { id: 'sub-eng', code: 'ENG 12', name: 'English' } as unknown as Subject,
  ];
  const withoutHindi = aggregatePyqBank({ subjects: subjectsWithoutHindi, mediaAssets: assets });
  assert.equal(withoutHindi.totalPyqItems, 2);
  assert.equal(withoutHindi.subjectLookup.get('sub-math')?.totalCount, 2);
  assert.equal(withoutHindi.subjectLookup.get(GENERAL_SUBJECT_ID), undefined);
});


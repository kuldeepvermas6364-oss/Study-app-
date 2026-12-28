import assert from 'node:assert/strict';
import test from 'node:test';
import type { AcademicStream, EducationBoard, Subject } from '../types/academic.ts';
import {
  classifyPdfErrorDisposition,
  classifyPdfMetadata,
  detectClassLevel,
  detectPdfYear,
  detectScopedSubject,
  hasPdfMagicHeader,
} from './pdfDoctorBot.ts';

const boards: EducationBoard[] = [
  {
    id: 'board-up',
    code: 'UPMSP',
    name: 'UP Board',
    region: 'Uttar Pradesh',
    description: 'UPMSP Board',
    availableClasses: [10, 12],
    isActive: true,
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'board-cbse',
    code: 'CBSE',
    name: 'CBSE',
    region: 'India',
    description: 'Central Board',
    availableClasses: [10, 12],
    isActive: true,
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
];

const streams: AcademicStream[] = [
  {
    id: 'stream-10-gen',
    boardId: 'board-up',
    classLevel: 10,
    name: 'General',
    slug: 'general',
    description: 'Class 10',
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'stream-12-sci',
    boardId: 'board-up',
    classLevel: 12,
    name: 'Science',
    slug: 'science',
    description: 'Class 12 Science',
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
];

const subjects: Subject[] = [
  {
    id: 'sub-up-10-hindi',
    boardId: 'board-up',
    classLevel: 10,
    streamId: 'stream-10-gen',
    code: 'HIN10',
    name: 'Hindi',
    medium: 'Hindi',
    description: 'Class 10 Hindi',
    iconAssetId: '',
    chapterCount: 10,
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'sub-up-12-hindi',
    boardId: 'board-up',
    classLevel: 12,
    streamId: 'stream-12-sci',
    code: 'HIN12',
    name: 'Hindi',
    medium: 'Hindi',
    description: 'Class 12 Hindi',
    iconAssetId: '',
    chapterCount: 10,
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'sub-up-12-physics',
    boardId: 'board-up',
    classLevel: 12,
    streamId: 'stream-12-sci',
    code: 'PHY12',
    name: 'Physics',
    medium: 'Hindi',
    description: 'Class 12 Physics',
    iconAssetId: '',
    chapterCount: 10,
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'sub-up-10-sst',
    boardId: 'board-up',
    classLevel: 10,
    streamId: 'stream-10-gen',
    code: 'SST10',
    name: 'Social Science',
    medium: 'Hindi',
    description: 'Class 10 Social Science',
    iconAssetId: '',
    chapterCount: 10,
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'sub-up-10-sci',
    boardId: 'board-up',
    classLevel: 10,
    streamId: 'stream-10-gen',
    code: 'SCI10',
    name: 'Science',
    medium: 'Hindi',
    description: 'Class 10 Science',
    iconAssetId: '',
    chapterCount: 10,
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
];

test('detectPdfYear handles English and Devanagari exam years accurately', () => {
  assert.equal(detectPdfYear('UP Board Class 12 Physics Model Paper 2026'), 2026);
  assert.equal(detectPdfYear('यूपी बोर्ड कक्षा 12 भौतिक विज्ञान मॉडल पेपर २०२५'), 2025);
  assert.equal(detectPdfYear('UP Board Class 12 Hindi 301 HA'), null);
});

test('detectScopedSubject ignores "Hindi Medium" phrase when classifying Physics paper', () => {
  const result = classifyPdfMetadata({
    title: 'UP Board Class 12 Physics Model Paper 2025 Hindi Medium',
    fileName: 'class-12-physics-model-2025-hindi-medium.pdf',
    boards,
    streams,
    subjects,
  });

  assert.equal(result.boardId, 'board-up');
  assert.equal(result.classLevel, 12);
  assert.equal(result.subjectId, 'sub-up-12-physics');
  assert.equal(result.examYear, 2025);
  assert.equal(result.category, 'model_paper');
  assert.equal(result.examName, 'Model Paper');
  assert.equal(result.language, 'Hindi');
});

test('detectScopedSubject distinguishes Class 10 Hindi vs Class 12 Hindi and Social Science vs Science', () => {
  const hindi10 = detectScopedSubject({
    text: 'UP Board Class 10 Hindi Question Paper 2024',
    subjects,
    boardId: 'board-up',
    classLevel: 10,
  });
  assert.equal(hindi10?.id, 'sub-up-10-hindi');

  const hindi12 = detectScopedSubject({
    text: 'UP Board Class 12 Hindi Question Paper 2026 301 HA',
    subjects,
    boardId: 'board-up',
    classLevel: 12,
  });
  assert.equal(hindi12?.id, 'sub-up-12-hindi');

  const sst10 = detectScopedSubject({
    text: 'UP Board Class 10 Samajik Vigyan Model Paper 2025',
    subjects,
    boardId: 'board-up',
    classLevel: 10,
  });
  assert.equal(sst10?.id, 'sub-up-10-sst');
});

test('detectClassLevel detects 10th and 12th labels in English and Hindi', () => {
  assert.equal(detectClassLevel('कक्षा 12 रसायन विज्ञान मॉडल पेपर'), 12);
  assert.equal(detectClassLevel('10th Highschool Ganit Model Paper'), 10);
});

test('classifyPdfErrorDisposition fixes drafts, deletes broken 404/missing chunks, and protects Cloudinary 401', () => {
  assert.equal(classifyPdfErrorDisposition('DRAFT_OR_RESTRICTED'), 'auto_fix');
  assert.equal(classifyPdfErrorDisposition('ASSET_NOT_FOUND'), 'auto_delete');
  assert.equal(classifyPdfErrorDisposition('CHUNKS_MISSING'), 'auto_delete');
  assert.equal(classifyPdfErrorDisposition('RENDER_OR_CORRUPT_ERROR'), 'auto_delete');
  assert.equal(classifyPdfErrorDisposition('UPSTREAM_STORAGE_ERROR', 404), 'auto_delete');
  assert.equal(classifyPdfErrorDisposition('UPSTREAM_STORAGE_ERROR', 503), 'manual_protected');
  assert.equal(classifyPdfErrorDisposition('CLOUDINARY_PDF_BLOCKED', 401), 'manual_protected');
  assert.equal(classifyPdfErrorDisposition('NETWORK_ERROR'), 'manual_protected');
});

test('hasPdfMagicHeader validates %PDF- prefix', () => {
  assert.equal(hasPdfMagicHeader(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])), true);
  assert.equal(hasPdfMagicHeader(new Uint8Array([0x3c, 0x68, 0x74, 0x6d, 0x6c])), false);
});

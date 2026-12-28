import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type {
  AcademicStream,
  EducationBoard,
  QuestionPaper,
  Subject,
  UploadedAssetRecord,
} from '../../shared/types/academic.ts';
import { __setPdfErrorStorePathForTests } from './pdfErrorStore.ts';
import { runPdfDoctorBot, type AssetChunkDoc, type PdfDoctorBotDeps } from './pdfDoctorBotService.ts';

function createTempStore(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vidyasetu-pdfbot-test-'));
  const file = path.join(dir, 'alerts.json');
  __setPdfErrorStorePathForTests(file);
  return dir;
}

const VALID_PDF_CHUNK = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF').toString('base64');

const boards: EducationBoard[] = [
  {
    id: 'board-up',
    code: 'UPMSP',
    name: 'UP Board',
    region: 'UP',
    description: 'UP Board',
    availableClasses: [10, 12],
    isActive: true,
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
];

const streams: AcademicStream[] = [
  {
    id: 'stream-12-sci',
    boardId: 'board-up',
    classLevel: 12,
    name: 'Science',
    slug: 'science',
    description: 'Science',
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
];

const subjects: Subject[] = [
  {
    id: 'sub-12-phy',
    boardId: 'board-up',
    classLevel: 12,
    streamId: 'stream-12-sci',
    code: 'PHY12',
    name: 'Physics',
    medium: 'Hindi',
    description: 'Physics',
    iconAssetId: '',
    chapterCount: 10,
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
  {
    id: 'sub-12-chem',
    boardId: 'board-up',
    classLevel: 12,
    streamId: 'stream-12-sci',
    code: 'CHE12',
    name: 'Chemistry',
    medium: 'Hindi',
    description: 'Chemistry',
    iconAssetId: '',
    chapterCount: 10,
    status: 'published',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
];

test('runPdfDoctorBot fixes drafts, deletes broken 404/missing-chunk PDFs, preserves Cloudinary 401, and classifies Model Papers into Year & Subject', async () => {
  const dir = createTempStore();
  try {
    const db = new Map<string, Map<string, Record<string, unknown>>>([
      ['boards', new Map(boards.map((b) => [b.id, b as unknown as Record<string, unknown>]))],
      ['streams', new Map(streams.map((s) => [s.id, s as unknown as Record<string, unknown>]))],
      ['subjects', new Map(subjects.map((s) => [s.id, s as unknown as Record<string, unknown>]))],
      [
        'uploaded_assets',
        new Map<string, Record<string, unknown>>([
          // 1. Draft chunked PDF linked to published paper -> should be auto-fixed
          [
            'ast-draft',
            {
              id: 'ast-draft',
              kind: 'pdf',
              title: 'Class 12 Chemistry 2024 Paper',
              fileName: 'chem-2024.pdf',
              mimeType: 'application/pdf',
              byteSize: 1024,
              chunkCount: 1,
              storageProvider: 'firestore_chunked',
              accessLevel: 'authenticated',
              uploadedByUid: 'admin-1',
              status: 'draft',
              createdAt: '2025-01-01T00:00:00Z',
            } satisfies UploadedAssetRecord,
          ],
          // 2. Orphan Model Paper PDF -> should be classified and added to question_papers under 2026 + Physics
          [
            'ast-model-orphan',
            {
              id: 'ast-model-orphan',
              kind: 'pdf',
              title: 'UP Board Class 12 Physics Model Paper 2026 Hindi Medium',
              fileName: 'up-board-12-physics-model-paper-2026.pdf',
              mimeType: 'application/pdf',
              byteSize: 2048,
              chunkCount: 1,
              storageProvider: 'firestore_chunked',
              accessLevel: 'public',
              uploadedByUid: 'admin-1',
              status: 'published',
              createdAt: '2025-01-02T00:00:00Z',
            } satisfies UploadedAssetRecord,
          ],
          // 3. Broken chunked PDF with missing chunks -> unsolvable -> should be deleted
          [
            'ast-broken-chunks',
            {
              id: 'ast-broken-chunks',
              kind: 'pdf',
              title: 'Broken Missing Chunks Paper',
              fileName: 'broken.pdf',
              mimeType: 'application/pdf',
              byteSize: 1024,
              chunkCount: 2,
              storageProvider: 'firestore_chunked',
              accessLevel: 'public',
              uploadedByUid: 'admin-1',
              status: 'published',
              createdAt: '2025-01-03T00:00:00Z',
            } satisfies UploadedAssetRecord,
          ],
          // 4. Cloudinary 401 blocked PDF -> must NOT be deleted (protected_manual)
          [
            'ast-cloud-401',
            {
              id: 'ast-cloud-401',
              kind: 'pdf',
              title: 'Protected Cloudinary Paper',
              fileName: 'cloud-401.pdf',
              mimeType: 'application/pdf',
              byteSize: 4096,
              chunkCount: 0,
              storageProvider: 'cloudinary',
              cloudinaryPublicId: 'vidyasetu/cloud_401',
              accessLevel: 'public',
              uploadedByUid: 'admin-1',
              status: 'published',
              createdAt: '2025-01-04T00:00:00Z',
            } satisfies UploadedAssetRecord,
          ],
        ]),
      ],
      [
        'uploaded_assets_chunks',
        new Map<string, Record<string, unknown>>([
          [
            'ast-draft_c0',
            {
              id: 'ast-draft_c0',
              assetId: 'ast-draft',
              chunkIndex: 0,
              dataBase64: VALID_PDF_CHUNK,
              status: 'draft',
            } satisfies AssetChunkDoc,
          ],
          [
            'ast-model-orphan_c0',
            {
              id: 'ast-model-orphan_c0',
              assetId: 'ast-model-orphan',
              chunkIndex: 0,
              dataBase64: VALID_PDF_CHUNK,
              status: 'published',
            } satisfies AssetChunkDoc,
          ],
        ]),
      ],
      [
        'question_papers',
        new Map<string, Record<string, unknown>>([
          // Wrong year (2022 instead of 2024) + draft asset
          [
            'qp-chem-wrong-year',
            {
              id: 'qp-chem-wrong-year',
              boardId: 'board-up',
              classLevel: 12,
              streamId: 'stream-12-sci',
              subjectId: 'sub-12-chem',
              examYear: 2022,
              examName: 'Board Exam',
              title: 'UP Board Class 12 Chemistry Question Paper 2024',
              language: 'English',
              totalMarks: 70,
              pdfAssetId: 'ast-draft',
              fileName: 'chem-2024.pdf',
              verificationStatus: 'pending_review',
              status: 'draft',
              createdAt: '2025-01-01T00:00:00Z',
              updatedAt: '2025-01-01T00:00:00Z',
            } satisfies QuestionPaper,
          ],
          // Broken paper pointing to missing chunks asset
          [
            'qp-broken',
            {
              id: 'qp-broken',
              boardId: 'board-up',
              classLevel: 12,
              streamId: 'stream-12-sci',
              subjectId: 'sub-12-phy',
              examYear: 2023,
              examName: 'Board Exam',
              title: 'Broken Missing Chunks Paper',
              language: 'English',
              totalMarks: 70,
              pdfAssetId: 'ast-broken-chunks',
              fileName: 'broken.pdf',
              verificationStatus: 'verified',
              status: 'published',
              createdAt: '2025-01-03T00:00:00Z',
              updatedAt: '2025-01-03T00:00:00Z',
            } satisfies QuestionPaper,
          ],
          // Cloudinary 401 blocked paper -> must survive
          [
            'qp-cloud-401',
            {
              id: 'qp-cloud-401',
              boardId: 'board-up',
              classLevel: 12,
              streamId: 'stream-12-sci',
              subjectId: 'sub-12-phy',
              examYear: 2025,
              examName: 'Board Exam',
              title: 'Protected Cloudinary Paper',
              language: 'English',
              totalMarks: 70,
              pdfAssetId: 'ast-cloud-401',
              fileName: 'cloud-401.pdf',
              verificationStatus: 'verified',
              status: 'published',
              createdAt: '2025-01-04T00:00:00Z',
              updatedAt: '2025-01-04T00:00:00Z',
            } satisfies QuestionPaper,
          ],
        ]),
      ],
      ['pdf_documents', new Map()],
      ['notes', new Map()],
    ]);

    const deps: Partial<PdfDoctorBotDeps> = {
      listCollection: async <T>(col: string) =>
        Array.from(db.get(col)?.values() ?? []) as T[],
      getDocument: async <T>(col: string, id: string) =>
        (db.get(col)?.get(id) as T | undefined) ?? null,
      commitDocument: async (p) => {
        if (!db.has(p.collectionName)) db.set(p.collectionName, new Map());
        db.get(p.collectionName)!.set(p.docId, {
          ...p.data,
          createdAt: p.data.createdAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
      },
      deleteDocument: async (col, id) => {
        db.get(col)?.delete(id);
      },
      resolveCloudinary: async () => ({
        action: 'unavailable',
        lastStatus: 401,
        blockedByAccountSecurity: true,
      }),
    };

    const report = await runPdfDoctorBot({
      token: 'fake-admin-token',
      adminUid: 'admin-1',
      canDelete: true,
      dryRun: false,
      autoDeleteUnsolvable: true,
      autoClassify: true,
      deps,
    });

    assert.equal(report.summary.fixedCount, 1);
    assert.equal(report.summary.deletedCount, 2); // qp-broken + ast-broken-chunks
    assert.equal(report.summary.addedToYearSubjectCount, 1); // ast-model-orphan promoted
    assert.equal(report.summary.protectedCount, 1); // qp-cloud-401 protected

    // Draft paper & asset published and year corrected to 2024
    const repairedPaper = db.get('question_papers')!.get('qp-chem-wrong-year')!;
    assert.equal(repairedPaper.status, 'published');
    assert.equal(repairedPaper.verificationStatus, 'verified');
    assert.equal(repairedPaper.examYear, 2024);
    assert.equal(db.get('uploaded_assets')!.get('ast-draft')!.status, 'published');
    assert.equal(db.get('uploaded_assets_chunks')!.get('ast-draft_c0')!.status, 'published');

    // Broken paper & asset deleted
    assert.equal(db.get('question_papers')!.has('qp-broken'), false);
    assert.equal(db.get('uploaded_assets')!.has('ast-broken-chunks'), false);

    // Cloudinary 401 preserved!
    assert.equal(db.get('question_papers')!.has('qp-cloud-401'), true);
    assert.equal(db.get('uploaded_assets')!.has('ast-cloud-401'), true);

    // Orphan Physics Model Paper 2026 added automatically to question_papers
    const allPapers = Array.from(db.get('question_papers')!.values());
    const addedModelPaper = allPapers.find((p) => p.pdfAssetId === 'ast-model-orphan');
    assert.ok(addedModelPaper);
    assert.equal(addedModelPaper.examYear, 2026);
    assert.equal(addedModelPaper.subjectId, 'sub-12-phy');
    assert.equal(addedModelPaper.examName, 'Model Paper');
    assert.equal(addedModelPaper.language, 'Hindi');
    assert.equal(addedModelPaper.status, 'published');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    __setPdfErrorStorePathForTests(null);
  }
});

/**
 * VidyaSetu PDF Auto-Doctor & Model Paper Classifier Bot
 *
 * Responsibilities:
 * 1. Scan PDFs across `uploaded_assets`, `question_papers`, `pdf_documents`, and `notes`.
 * 2. Auto-Solve fixable errors:
 *    - Publish/sync Draft or Restricted assets & chunks linked to published content
 *    - Verify & publish pending question_papers / pdf_documents whose PDF asset is healthy
 *    - Resolve stale alerts in pdfErrorStore once delivery succeeds
 * 3. Safely Auto-Delete unsolvable errors (when enabled + admin has delete permission):
 *    - `ASSET_NOT_FOUND` (records pointing to deleted/missing uploaded_assets)
 *    - `CHUNKS_MISSING` (chunked assets with 0 actual chunks in Firestore)
 *    - `UPSTREAM_STORAGE_ERROR` (HTTP 404/410 from Cloudinary with 0 fallback chunks)
 *    - `RENDER_OR_CORRUPT_ERROR` (invalid non-%PDF- magic bytes)
 *    - NEVER auto-deletes `CLOUDINARY_PDF_BLOCKED` (401/403 account security setting) or 5xx/network glitches.
 * 4. Auto-Classify Year, Board, Class (10/12), Model Paper/PYQ type, Language & Subject:
 *    - Fixes mismatched/missing `examYear`, `subjectId`, `boardId`, `classLevel`, `examName` on existing question_papers
 *    - Promotes orphan healthy Model Paper / PYQ PDFs (and misplaced Model Paper `pdf_documents`)
 *      automatically into published & verified `question_papers` under the right Year + Subject.
 */

import { createSafeId, isValidEntityId } from '../../shared/domain/adminValidation.ts';
import {
  classifyPdfErrorDisposition,
  classifyPdfMetadata,
  detectScopedSubject,
  hasPdfMagicHeader,
} from '../../shared/domain/pdfDoctorBot.ts';
import type {
  AcademicStream,
  EducationBoard,
  PdfDocument,
  QuestionPaper,
  StudyNote,
  Subject,
  UploadedAssetRecord,
} from '../../shared/types/academic.ts';
import type {
  PdfDoctorBotActionItem,
  PdfDoctorBotRunReport,
  PdfErrorCode,
} from '../../shared/types/pdfErrors.ts';
import { resolveCloudinaryAssetDelivery, type CloudinaryDeliveryOutcome } from './cloudinaryDelivery.ts';
import {
  firestoreCommitDocument,
  firestoreDeleteDocument,
  firestoreGetDocument,
  firestoreListCollection,
  getFirebaseConfig,
} from './firestoreRest.ts';
import {
  deletePdfErrorAlert,
  enrichPdfErrorMetadata,
  getPdfDoctorBotState,
  listPdfErrorAlerts,
  recordPdfErrorAlert,
  resolveAlertsForAsset,
  savePdfDoctorBotRunReport,
} from './pdfErrorStore.ts';

export interface AssetChunkDoc {
  id: string;
  assetId: string;
  chunkIndex: number;
  dataBase64: string;
  status: string;
}

export interface PdfDoctorBotDeps {
  listCollection: typeof firestoreListCollection;
  getDocument: typeof firestoreGetDocument;
  commitDocument: typeof firestoreCommitDocument;
  deleteDocument: typeof firestoreDeleteDocument;
  resolveCloudinary: typeof resolveCloudinaryAssetDelivery;
  getFirebaseConfigFn: typeof getFirebaseConfig;
  fetchFn: typeof fetch;
}

const DEFAULT_DEPS: PdfDoctorBotDeps = {
  listCollection: firestoreListCollection,
  getDocument: firestoreGetDocument,
  commitDocument: firestoreCommitDocument,
  deleteDocument: firestoreDeleteDocument,
  resolveCloudinary: resolveCloudinaryAssetDelivery,
  getFirebaseConfigFn: getFirebaseConfig,
  fetchFn: fetch,
};

interface AssetHealthResult {
  healthy: boolean;
  errorCode?: PdfErrorCode;
  httpStatus?: number;
  reason?: string;
}

function buildSanitizedQuestionPaperPayload(params: {
  id: string;
  boardId: string;
  classLevel: 10 | 12;
  streamId: string;
  subjectId: string;
  examYear: number;
  examName: string;
  title: string;
  language: string;
  totalMarks?: number;
  pdfAssetId: string;
  fileName: string;
  extractedDraftCount?: number;
  verificationStatus: 'pending_review' | 'verified' | 'rejected';
  status: 'draft' | 'review' | 'verified' | 'published' | 'archived';
  createdAt?: string;
}): Record<string, unknown> {
  const safeStatus = params.status === 'published' ? 'published' : params.status;
  const safeVerification = safeStatus === 'published' ? 'verified' : params.verificationStatus;
  const payload: Record<string, unknown> = {
    id: params.id,
    boardId: params.boardId,
    classLevel: params.classLevel,
    streamId: params.streamId,
    subjectId: params.subjectId,
    examYear: Math.max(1990, Math.min(2100, Math.round(params.examYear))),
    examName: (params.examName || 'Board Question Paper').slice(0, 120),
    title: (params.title || 'Question Paper').trim().slice(0, 240),
    language: (params.language && params.language.trim().length >= 2 ? params.language.trim() : 'English').slice(0, 32),
    totalMarks: Math.max(0, Math.min(500, Math.round(Number(params.totalMarks ?? 0)))),
    pdfAssetId: params.pdfAssetId,
    fileName: (params.fileName || 'question-paper.pdf').slice(0, 240),
    extractedDraftCount: Math.max(0, Math.min(500, Math.round(Number(params.extractedDraftCount ?? 0)))),
    verificationStatus: safeVerification,
    status: safeStatus,
  };
  if (params.createdAt) {
    payload.createdAt = params.createdAt;
  }
  return payload;
}

function buildSanitizedPdfDocPayload(doc: PdfDocument, overrides?: Partial<PdfDocument>): Record<string, unknown> {
  const merged = { ...doc, ...(overrides ?? {}) };
  const safeStatus = merged.status;
  const safeVerification = safeStatus === 'published' ? 'verified' : merged.verificationStatus;
  const payload: Record<string, unknown> = {
    id: merged.id,
    boardId: merged.boardId,
    classLevel: merged.classLevel,
    streamId: merged.streamId,
    subjectId: merged.subjectId,
    chapterId: merged.chapterId,
    topicId: merged.topicId ?? '',
    title: (merged.title || 'Study PDF').slice(0, 240),
    language: (merged.language && merged.language.length >= 2 ? merged.language : 'English').slice(0, 32),
    pdfAssetId: merged.pdfAssetId,
    fileName: (merged.fileName || 'document.pdf').slice(0, 240),
    allowDownload: typeof merged.allowDownload === 'boolean' ? merged.allowDownload : true,
    ocrStatus: merged.ocrStatus ?? 'none',
    verificationStatus: safeVerification,
    status: safeStatus,
    createdAt: merged.createdAt,
  };
  if (typeof merged.pageCount === 'number' && merged.pageCount >= 1) {
    payload.pageCount = Math.min(2000, Math.round(merged.pageCount));
  }
  if (typeof merged.extractedText === 'string' && merged.extractedText.length > 0) {
    payload.extractedText = merged.extractedText.slice(0, 120000);
  }
  if (Array.isArray(merged.ocrPages) && merged.ocrPages.length > 0) {
    payload.ocrPages = merged.ocrPages.slice(0, 500);
  }
  return payload;
}

function buildSanitizedUploadedAssetPayload(
  asset: UploadedAssetRecord,
  overrides?: Partial<UploadedAssetRecord>
): Record<string, unknown> {
  const merged = { ...asset, ...(overrides ?? {}) };
  const payload: Record<string, unknown> = {
    id: merged.id,
    kind: merged.kind,
    fileName: (merged.fileName || `${merged.id}.pdf`).slice(0, 240),
    mimeType: (merged.mimeType || 'application/pdf').slice(0, 128),
    byteSize: Math.max(1, Math.min(104857600, Math.round(merged.byteSize || 1))),
    chunkCount: Math.max(0, Math.min(250, Math.round(merged.chunkCount || 0))),
    uploadedByUid: merged.uploadedByUid,
    status: merged.status === 'published' || merged.status === 'archived' ? merged.status : 'draft',
    createdAt: merged.createdAt,
  };
  if (merged.title) payload.title = merged.title.slice(0, 200);
  if (merged.storageProvider) payload.storageProvider = merged.storageProvider;
  if (merged.storagePath) payload.storagePath = merged.storagePath.slice(0, 320);
  if (merged.cloudinaryPublicId) payload.cloudinaryPublicId = merged.cloudinaryPublicId.slice(0, 320);
  if (merged.cloudinaryResourceType) payload.cloudinaryResourceType = merged.cloudinaryResourceType;
  if (merged.cloudinaryFormat) payload.cloudinaryFormat = merged.cloudinaryFormat.slice(0, 40);
  if (merged.cloudinarySecureUrl) payload.cloudinarySecureUrl = merged.cloudinarySecureUrl.slice(0, 600);
  if (merged.accessLevel) payload.accessLevel = merged.accessLevel;
  if (merged.boardId) payload.boardId = merged.boardId.slice(0, 128);
  if (merged.classLevel === 10 || merged.classLevel === 12) payload.classLevel = merged.classLevel;
  if (merged.streamId) payload.streamId = merged.streamId.slice(0, 128);
  if (merged.subjectId) payload.subjectId = merged.subjectId.slice(0, 128);
  if (merged.chapterId) payload.chapterId = merged.chapterId.slice(0, 128);
  if (merged.topicId) payload.topicId = merged.topicId.slice(0, 128);
  if (merged.studyCategory) payload.studyCategory = merged.studyCategory.slice(0, 80);
  return payload;
}

async function probeAssetBinaryHealth(
  asset: UploadedAssetRecord,
  token: string,
  deps: PdfDoctorBotDeps
): Promise<AssetHealthResult> {
  const isPdf = asset.kind === 'pdf' || asset.mimeType.toLowerCase().includes('pdf');

  // 1. Cloudinary check
  if (asset.storageProvider === 'cloudinary' && asset.cloudinaryPublicId) {
    let outcome: CloudinaryDeliveryOutcome;
    try {
      outcome = await deps.resolveCloudinary({
        asset,
        rangeHeader: 'bytes=0-15',
        fetchImpl: deps.fetchFn,
      });
    } catch {
      return {
        healthy: false,
        errorCode: 'NETWORK_ERROR',
        reason: 'Cloudinary connection timeout; protected from auto-delete.',
      };
    }

    if (outcome.action === 'redirect') {
      return { healthy: true };
    }
    if (outcome.action === 'stream') {
      if (isPdf && outcome.buffer.byteLength >= 5 && !hasPdfMagicHeader(new Uint8Array(outcome.buffer))) {
        return {
          healthy: false,
          errorCode: 'RENDER_OR_CORRUPT_ERROR',
          httpStatus: outcome.status,
          reason: 'Cloudinary returned non-PDF/corrupt file header instead of %PDF-.',
        };
      }
      return { healthy: true };
    }
    if (outcome.blockedByAccountSecurity) {
      return {
        healthy: false,
        errorCode: 'CLOUDINARY_PDF_BLOCKED',
        httpStatus: outcome.lastStatus || 401,
        reason: 'Cloudinary PDF delivery blocked by account security setting (401/403). Protected — will NOT delete.',
      };
    }
    // Check if backup chunks exist before calling it dead
    if (asset.chunkCount > 0) {
      const c0 = await deps
        .getDocument<AssetChunkDoc>('uploaded_assets_chunks', `${asset.id}_c0`, token)
        .catch(() => null);
      if (c0?.dataBase64) return { healthy: true };
    }
    if (outcome.lastStatus === 404 || outcome.lastStatus === 410) {
      return {
        healthy: false,
        errorCode: 'UPSTREAM_STORAGE_ERROR',
        httpStatus: outcome.lastStatus,
        reason: `Cloudinary par file permanently missing hai (${outcome.lastStatus}).`,
      };
    }
    return {
      healthy: false,
      errorCode: 'UPSTREAM_STORAGE_ERROR',
      httpStatus: outcome.lastStatus || 503,
      reason: `Cloudinary temporary error (${outcome.lastStatus || 'network'}); protected from auto-delete.`,
    };
  }

  // 2. Firebase Storage check
  if (asset.storageProvider === 'firebase_storage' && asset.storagePath) {
    const cfg = deps.getFirebaseConfigFn();
    if (cfg?.storageBucket) {
      try {
        const mediaUrl = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
          cfg.storageBucket
        )}/o/${encodeURIComponent(asset.storagePath)}?alt=media`;
        const res = await deps.fetchFn(mediaUrl, {
          headers: {
            Authorization: `Firebase ${token}`,
            Range: 'bytes=0-15',
          },
        });
        if (res.ok || res.status === 206) {
          const buf = new Uint8Array(await res.arrayBuffer());
          if (isPdf && buf.byteLength >= 5 && !hasPdfMagicHeader(buf)) {
            return {
              healthy: false,
              errorCode: 'RENDER_OR_CORRUPT_ERROR',
              httpStatus: res.status,
              reason: 'Firebase Storage file corrupt hai (%PDF- header missing).',
            };
          }
          return { healthy: true };
        }
        await res.body?.cancel().catch(() => {});
        if (res.status === 404) {
          return {
            healthy: false,
            errorCode: 'UPSTREAM_STORAGE_ERROR',
            httpStatus: 404,
            reason: 'Firebase Storage par PDF file missing (404).',
          };
        }
      } catch {
        // Fall through to chunk fallback check if chunks exist
      }
    }
  }

  // 3. Firestore Chunked storage check
  if (!asset.chunkCount || asset.chunkCount <= 0) {
    return {
      healthy: false,
      errorCode: 'CHUNKS_MISSING',
      httpStatus: 404,
      reason: 'PDF asset ke data chunks 0 hain (incomplete upload).',
    };
  }

  let chunkZero = await deps
    .getDocument<AssetChunkDoc>('uploaded_assets_chunks', `${asset.id}_c0`, token)
    .catch(() => null);
  if (!chunkZero) {
    const fallbackChunks = await deps
      .listCollection<AssetChunkDoc>('uploaded_assets_chunks', token, {
        where: { fieldPath: 'assetId', value: asset.id },
        limit: 2,
      })
      .catch(() => []);
    chunkZero = fallbackChunks.find((c) => c.assetId === asset.id) ?? null;
  }

  if (!chunkZero || !chunkZero.dataBase64) {
    return {
      healthy: false,
      errorCode: 'CHUNKS_MISSING',
      httpStatus: 404,
      reason: 'Firestore mein PDF chunks missing hain (broken upload).',
    };
  }

  if (isPdf) {
    try {
      const firstBytes = new Uint8Array(Buffer.from(chunkZero.dataBase64.slice(0, 32), 'base64'));
      if (firstBytes.byteLength >= 5 && !hasPdfMagicHeader(firstBytes)) {
        return {
          healthy: false,
          errorCode: 'RENDER_OR_CORRUPT_ERROR',
          httpStatus: 422,
          reason: 'Chunk data corrupted hai (valid %PDF- file nahi hai).',
        };
      }
    } catch {
      return {
        healthy: false,
        errorCode: 'RENDER_OR_CORRUPT_ERROR',
        httpStatus: 422,
        reason: 'Corrupt base64 PDF chunk data.',
      };
    }
  }

  return { healthy: true };
}

async function syncAssetAndChunksPublished(
  asset: UploadedAssetRecord,
  token: string,
  deps: PdfDoctorBotDeps,
  metaOverrides?: Partial<UploadedAssetRecord>
): Promise<void> {
  const updatedAsset = buildSanitizedUploadedAssetPayload(asset, {
    ...metaOverrides,
    status: 'published',
    accessLevel: 'public',
  });

  await deps.commitDocument({
    collectionName: 'uploaded_assets',
    docId: asset.id,
    isCreate: false,
    includeUpdatedAtServerTime: true,
    bearerToken: token,
    data: updatedAsset,
  });

  if (asset.chunkCount > 0 || asset.storageProvider === 'firestore_chunked') {
    const chunks = await deps
      .listCollection<AssetChunkDoc>('uploaded_assets_chunks', token, {
        where: { fieldPath: 'assetId', value: asset.id },
      })
      .catch(() => []);
    for (const ch of chunks.filter((c) => c.assetId === asset.id && c.status !== 'published')) {
      await deps.commitDocument({
        collectionName: 'uploaded_assets_chunks',
        docId: ch.id,
        isCreate: false,
        bearerToken: token,
        data: { ...ch, status: 'published' },
      });
    }
  }
}

async function deleteAssetAndChunks(
  assetId: string,
  token: string,
  deps: PdfDoctorBotDeps
): Promise<void> {
  const chunks = await deps
    .listCollection<AssetChunkDoc>('uploaded_assets_chunks', token, {
      where: { fieldPath: 'assetId', value: assetId },
      limit: 1000,
    })
    .catch(() => []);
  for (let i = 0; i < chunks.length; i += 10) {
    await Promise.all(
      chunks
        .slice(i, i + 10)
        .filter((c) => c.assetId === assetId)
        .map((c) => deps.deleteDocument('uploaded_assets_chunks', c.id, token).catch(() => {}))
    );
  }
  await deps.deleteDocument('uploaded_assets', assetId, token).catch(() => {});
}

export interface RunPdfDoctorBotParams {
  token: string;
  adminUid: string;
  canDelete: boolean;
  dryRun?: boolean;
  autoDeleteUnsolvable?: boolean;
  autoClassify?: boolean;
  triggeredBy?: 'manual_admin' | 'upload_hook' | 'scheduler';
  deps?: Partial<PdfDoctorBotDeps>;
}

export async function runPdfDoctorBot(params: RunPdfDoctorBotParams): Promise<PdfDoctorBotRunReport> {
  const deps: PdfDoctorBotDeps = { ...DEFAULT_DEPS, ...(params.deps ?? {}) };
  const botSettings = getPdfDoctorBotState().settings;
  const dryRun = params.dryRun === true;
  const allowDelete =
    (params.autoDeleteUnsolvable ?? botSettings.autoDeleteUnsolvable) && params.canDelete;
  const allowClassify = params.autoClassify ?? botSettings.autoClassifyModelPapers;
  const token = params.token;
  const actions: PdfDoctorBotActionItem[] = [];

  const [boards, streams, subjects, rawAssets, rawPapers, rawPdfDocs, rawNotes] = await Promise.all([
    deps.listCollection<EducationBoard>('boards', token).catch(() => []),
    deps.listCollection<AcademicStream>('streams', token).catch(() => []),
    deps.listCollection<Subject>('subjects', token).catch(() => []),
    deps.listCollection<UploadedAssetRecord>('uploaded_assets', token).catch(() => []),
    deps.listCollection<QuestionPaper>('question_papers', token).catch(() => []),
    deps.listCollection<PdfDocument>('pdf_documents', token).catch(() => []),
    deps.listCollection<StudyNote>('notes', token).catch(() => []),
  ]);

  const subjectById = new Map(subjects.map((s) => [s.id, s]));
  const assetById = new Map(rawAssets.map((a) => [a.id, a]));
  const pdfAssets = rawAssets.filter(
    (a) => a.kind === 'pdf' || a.mimeType.toLowerCase().includes('pdf')
  );

  // Probe binary health for all PDF assets (plus any referenced assetId) with bounded concurrency (4)
  const assetIdsToProbe = new Set<string>(pdfAssets.map((a) => a.id));
  for (const p of rawPapers) if (p.pdfAssetId) assetIdsToProbe.add(p.pdfAssetId);
  for (const d of rawPdfDocs) if (d.pdfAssetId) assetIdsToProbe.add(d.pdfAssetId);
  for (const n of rawNotes) {
    if (n.documentAssetId && assetById.get(n.documentAssetId)?.kind === 'pdf') {
      assetIdsToProbe.add(n.documentAssetId);
    }
  }

  const healthByAssetId = new Map<string, AssetHealthResult>();
  const probeQueue = Array.from(assetIdsToProbe);
  for (let i = 0; i < probeQueue.length; i += 4) {
    const batch = probeQueue.slice(i, i + 4);
    await Promise.all(
      batch.map(async (assetId) => {
        const asset = assetById.get(assetId);
        if (!asset) {
          healthByAssetId.set(assetId, {
            healthy: false,
            errorCode: 'ASSET_NOT_FOUND',
            httpStatus: 404,
            reason: 'Linked PDF asset File Storage mein exist nahi karta.',
          });
          return;
        }
        const result = await probeAssetBinaryHealth(asset, token, deps);
        healthByAssetId.set(assetId, result);
      })
    );
  }

  let fixedCount = 0;
  let deletedCount = 0;
  let classifiedCount = 0;
  let addedToYearSubjectCount = 0;
  let protectedCount = 0;
  let resolvedAlertsCount = 0;

  const deletedPaperIds = new Set<string>();
  const deletedDocIds = new Set<string>();
  const deletedAssetIds = new Set<string>();
  const protectedAssetIds = new Set<string>();

  const existingPaperAssetIds = new Set<string>();
  for (const p of rawPapers) {
    if (p.pdfAssetId) existingPaperAssetIds.add(p.pdfAssetId);
  }

  // Track which assets are actually broken and should be deleted
  const assetsToPurge = new Map<string, { asset?: UploadedAssetRecord; code: PdfErrorCode; reason: string }>();

  // 1. Inspect Question Papers (Health Fix + Delete + Year/Subject Classification)
  for (const paper of rawPapers) {
    const health = paper.pdfAssetId
      ? healthByAssetId.get(paper.pdfAssetId)
      : {
          healthy: false,
          errorCode: 'ASSET_NOT_FOUND' as PdfErrorCode,
          httpStatus: 404,
          reason: 'Question Paper ke paas koi pdfAssetId linked nahi hai.',
        };

    if (health && !health.healthy) {
      const code = health.errorCode ?? 'UNKNOWN_ERROR';
      const disposition = classifyPdfErrorDisposition(code, health.httpStatus);
      if (disposition === 'auto_delete') {
        if (allowDelete) {
          if (!dryRun) {
            await deps.deleteDocument('question_papers', paper.id, token).catch(() => {});
          }
          deletedPaperIds.add(paper.id);
          deletedCount += 1;
          if (paper.pdfAssetId) {
            assetsToPurge.set(paper.pdfAssetId, {
              asset: assetById.get(paper.pdfAssetId),
              code,
              reason: health.reason || 'Broken PDF',
            });
          }
          actions.push({
            id: `del-qp-${paper.id}`,
            action: 'deleted_unsolvable',
            targetType: 'question_paper',
            recordId: paper.id,
            assetId: paper.pdfAssetId,
            title: paper.title,
            reason: health.reason || 'Unsolvable broken Question Paper deleted.',
            applied: !dryRun,
          });
        } else {
          if (paper.pdfAssetId) protectedAssetIds.add(paper.pdfAssetId);
          protectedCount += 1;
          actions.push({
            id: `prot-qp-${paper.id}`,
            action: 'protected_manual',
            targetType: 'question_paper',
            recordId: paper.id,
            assetId: paper.pdfAssetId,
            title: paper.title,
            reason: `${health.reason || code} (Auto-delete disabled or insufficient role).`,
            applied: false,
          });
        }
        continue;
      } else {
        if (paper.pdfAssetId) protectedAssetIds.add(paper.pdfAssetId);
        protectedCount += 1;
        actions.push({
          id: `prot-qp-${paper.id}`,
          action: 'protected_manual',
          targetType: 'question_paper',
          recordId: paper.id,
          assetId: paper.pdfAssetId,
          title: paper.title,
          reason: health.reason || 'Manual verification needed — safely preserved.',
          applied: false,
        });
        continue;
      }
    }

    // Healthy paper! Fix draft/restricted state OR misclassified Year/Subject
    const asset = paper.pdfAssetId ? assetById.get(paper.pdfAssetId) : undefined;
    const needsPublishFix =
      paper.status !== 'published' ||
      paper.verificationStatus !== 'verified' ||
      (asset !== undefined && (asset.status !== 'published' || asset.accessLevel === 'authenticated'));

    let nextBoardId = paper.boardId;
    let nextClassLevel: 10 | 12 = paper.classLevel === 10 ? 10 : 12;
    let nextStreamId = paper.streamId;
    let nextSubjectId = paper.subjectId;
    let nextExamYear = paper.examYear;
    let nextExamName = paper.examName || 'Board Question Paper';
    let nextLanguage = paper.language || 'English';
    let classificationChanged = false;
    let detectedCategory: 'model_paper' | 'pyq' | 'study_pdf' = 'pyq';

    if (allowClassify) {
      const classified = classifyPdfMetadata({
        title: paper.title,
        fileName: paper.fileName,
        studyCategory: asset?.studyCategory,
        boards,
        streams,
        subjects,
        existingBoardId: paper.boardId,
        existingClassLevel: paper.classLevel,
        existingStreamId: paper.streamId,
      });
      detectedCategory = classified.category;

      if (classified.examYear && classified.examYear !== paper.examYear) {
        nextExamYear = classified.examYear;
        classificationChanged = true;
      }
      if (classified.classLevel && classified.classLevel !== paper.classLevel) {
        nextClassLevel = classified.classLevel;
        classificationChanged = true;
      }
      if (classified.boardId && classified.boardId !== paper.boardId) {
        nextBoardId = classified.boardId;
        classificationChanged = true;
      }

      if (classified.subjectId && classified.subjectId !== paper.subjectId) {
        const currentSubject = subjectById.get(paper.subjectId);
        const currentSubjectMatchesTitle = currentSubject
          ? detectScopedSubject({
              text: `${paper.title} ${paper.fileName}`,
              subjects: [currentSubject],
            }) !== null
          : false;
        if (!currentSubject || !currentSubjectMatchesTitle) {
          nextSubjectId = classified.subjectId;
          if (classified.streamId) nextStreamId = classified.streamId;
          classificationChanged = true;
        }
      }

      if (
        classified.category === 'model_paper' &&
        !/model|sample|guess|pre[-\s]?board/i.test(paper.examName || '')
      ) {
        nextExamName = 'Model Paper';
        classificationChanged = true;
      }

      if (classified.language && (!paper.language || paper.language !== classified.language)) {
        // Update language when explicit indicator found in title (e.g. Hindi Medium)
        if (/hindi|english|bilingual|[\u0900-\u097F]/i.test(`${paper.title} ${paper.fileName}`)) {
          nextLanguage = classified.language;
          classificationChanged = true;
        }
      }
    }

    if (needsPublishFix || classificationChanged) {
      if (!dryRun) {
        if (asset && (asset.status !== 'published' || asset.accessLevel === 'authenticated' || classificationChanged)) {
          await syncAssetAndChunksPublished(asset, token, deps, {
            boardId: nextBoardId,
            classLevel: nextClassLevel,
            streamId: nextStreamId,
            subjectId: nextSubjectId,
            studyCategory: detectedCategory === 'model_paper' ? 'model_paper' : 'pyq',
          });
        }
        await deps.commitDocument({
          collectionName: 'question_papers',
          docId: paper.id,
          isCreate: false,
          includeUpdatedAtServerTime: true,
          bearerToken: token,
          data: buildSanitizedQuestionPaperPayload({
            id: paper.id,
            boardId: nextBoardId,
            classLevel: nextClassLevel,
            streamId: nextStreamId,
            subjectId: nextSubjectId,
            examYear: nextExamYear,
            examName: nextExamName,
            title: paper.title,
            language: nextLanguage,
            totalMarks: paper.totalMarks,
            pdfAssetId: paper.pdfAssetId,
            fileName: paper.fileName,
            extractedDraftCount: paper.extractedDraftCount,
            verificationStatus: 'verified',
            status: 'published',
            createdAt: paper.createdAt,
          }),
        });
      }

      if (needsPublishFix) fixedCount += 1;
      if (classificationChanged) classifiedCount += 1;

      const resolvedSubName = subjectById.get(nextSubjectId)?.name || nextSubjectId;
      actions.push({
        id: `fix-cls-qp-${paper.id}`,
        action: classificationChanged ? 'classified_updated' : 'fixed_draft',
        targetType: 'question_paper',
        recordId: paper.id,
        assetId: paper.pdfAssetId,
        title: paper.title,
        reason: [
          needsPublishFix ? 'Draft/Restricted PDF ko Publish & Sync kiya gaya' : '',
          classificationChanged ? `Year ${nextExamYear} aur Subject "${resolvedSubName}" set kiya gaya` : '',
        ]
          .filter(Boolean)
          .join(' • '),
        detectedYear: nextExamYear,
        detectedSubjectId: nextSubjectId,
        detectedSubjectName: resolvedSubName,
        detectedClassLevel: nextClassLevel,
        detectedCategory,
        applied: !dryRun,
      });
    }

    if (!dryRun && paper.pdfAssetId) {
      resolvedAlertsCount += resolveAlertsForAsset(
        paper.pdfAssetId,
        params.adminUid,
        'Verified healthy & repaired by PDF Doctor Bot'
      );
    }
  }

  // 2. Inspect Study PDFs (`pdf_documents`) -> Solve/Delete broken ones AND auto-add Model Papers/PYQs to `question_papers`
  for (const pdfDoc of rawPdfDocs) {
    const health = pdfDoc.pdfAssetId
      ? healthByAssetId.get(pdfDoc.pdfAssetId)
      : {
          healthy: false,
          errorCode: 'ASSET_NOT_FOUND' as PdfErrorCode,
          httpStatus: 404,
          reason: 'Study PDF ke paas koi pdfAssetId linked nahi hai.',
        };

    if (health && !health.healthy) {
      const code = health.errorCode ?? 'UNKNOWN_ERROR';
      const disposition = classifyPdfErrorDisposition(code, health.httpStatus);
      if (disposition === 'auto_delete') {
        if (allowDelete) {
          if (!dryRun) {
            await deps.deleteDocument('pdf_documents', pdfDoc.id, token).catch(() => {});
          }
          deletedDocIds.add(pdfDoc.id);
          deletedCount += 1;
          if (pdfDoc.pdfAssetId) {
            assetsToPurge.set(pdfDoc.pdfAssetId, {
              asset: assetById.get(pdfDoc.pdfAssetId),
              code,
              reason: health.reason || 'Broken Study PDF',
            });
          }
          actions.push({
            id: `del-pdf-${pdfDoc.id}`,
            action: 'deleted_unsolvable',
            targetType: 'pdf_document',
            recordId: pdfDoc.id,
            assetId: pdfDoc.pdfAssetId,
            title: pdfDoc.title,
            reason: health.reason || 'Unsolvable broken Study PDF deleted.',
            applied: !dryRun,
          });
        } else {
          if (pdfDoc.pdfAssetId) protectedAssetIds.add(pdfDoc.pdfAssetId);
          protectedCount += 1;
        }
        continue;
      } else {
        if (pdfDoc.pdfAssetId) protectedAssetIds.add(pdfDoc.pdfAssetId);
        protectedCount += 1;
        actions.push({
          id: `prot-pdf-${pdfDoc.id}`,
          action: 'protected_manual',
          targetType: 'pdf_document',
          recordId: pdfDoc.id,
          assetId: pdfDoc.pdfAssetId,
          title: pdfDoc.title,
          reason: health.reason || 'Protected from auto-delete.',
          applied: false,
        });
        continue;
      }
    }

    const asset = pdfDoc.pdfAssetId ? assetById.get(pdfDoc.pdfAssetId) : undefined;
    const needsPublishFix =
      pdfDoc.status !== 'published' ||
      pdfDoc.verificationStatus !== 'verified' ||
      (asset !== undefined && (asset.status !== 'published' || asset.accessLevel === 'authenticated'));

    if (needsPublishFix) {
      if (!dryRun) {
        if (asset) {
          await syncAssetAndChunksPublished(asset, token, deps);
        }
        await deps.commitDocument({
          collectionName: 'pdf_documents',
          docId: pdfDoc.id,
          isCreate: false,
          includeUpdatedAtServerTime: true,
          bearerToken: token,
          data: buildSanitizedPdfDocPayload(pdfDoc, {
            verificationStatus: 'verified',
            status: 'published',
          }),
        });
      }
      fixedCount += 1;
      actions.push({
        id: `fix-pdf-${pdfDoc.id}`,
        action: 'fixed_draft',
        targetType: 'pdf_document',
        recordId: pdfDoc.id,
        assetId: pdfDoc.pdfAssetId,
        title: pdfDoc.title,
        reason: 'Draft/Restricted Study PDF aur uske chunks publish kar diye gaye.',
        applied: !dryRun,
      });
    }

    if (!dryRun && pdfDoc.pdfAssetId) {
      resolvedAlertsCount += resolveAlertsForAsset(
        pdfDoc.pdfAssetId,
        params.adminUid,
        'Verified healthy & repaired by PDF Doctor Bot'
      );
    }

    // If this Study PDF is actually a Model Paper / PYQ not yet in `question_papers`, promote & add it to the right Year + Subject!
    if (allowClassify && pdfDoc.pdfAssetId && !existingPaperAssetIds.has(pdfDoc.pdfAssetId)) {
      const classified = classifyPdfMetadata({
        title: pdfDoc.title,
        fileName: pdfDoc.fileName,
        studyCategory: asset?.studyCategory,
        boards,
        streams,
        subjects,
        existingBoardId: pdfDoc.boardId,
        existingClassLevel: pdfDoc.classLevel,
        existingStreamId: pdfDoc.streamId,
      });

      if (
        (classified.category === 'model_paper' || classified.category === 'pyq') &&
        classified.boardId &&
        classified.classLevel &&
        classified.streamId &&
        classified.subjectId
      ) {
        const examYear = classified.examYear ?? new Date().getFullYear();
        const newPaperId = createSafeId('qp', pdfDoc.title);
        if (!dryRun) {
          await deps.commitDocument({
            collectionName: 'question_papers',
            docId: newPaperId,
            isCreate: true,
            includeCreatedAtServerTime: true,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: buildSanitizedQuestionPaperPayload({
              id: newPaperId,
              boardId: classified.boardId,
              classLevel: classified.classLevel,
              streamId: classified.streamId,
              subjectId: classified.subjectId,
              examYear,
              examName: classified.examName,
              title: pdfDoc.title,
              language: classified.language || pdfDoc.language || 'English',
              pdfAssetId: pdfDoc.pdfAssetId,
              fileName: pdfDoc.fileName,
              verificationStatus: 'verified',
              status: 'published',
            }),
          });
        }
        existingPaperAssetIds.add(pdfDoc.pdfAssetId);
        addedToYearSubjectCount += 1;
        classifiedCount += 1;
        actions.push({
          id: `add-qp-from-doc-${pdfDoc.id}`,
          action: 'classified_added_paper',
          targetType: 'question_paper',
          recordId: newPaperId,
          assetId: pdfDoc.pdfAssetId,
          title: pdfDoc.title,
          reason: `Auto-detected ${classified.examName}: Year ${examYear} aur Subject "${classified.subjectName || classified.subjectId}" mein add kiya gaya.`,
          detectedYear: examYear,
          detectedSubjectId: classified.subjectId,
          detectedSubjectName: classified.subjectName ?? undefined,
          detectedClassLevel: classified.classLevel,
          detectedCategory: classified.category,
          applied: !dryRun,
        });
      }
    }
  }

  // 3. Inspect Notes with PDF attachments
  for (const note of rawNotes) {
    if (!note.documentAssetId) continue;
    const asset = assetById.get(note.documentAssetId);
    if (asset && asset.kind !== 'pdf') continue;
    const health = healthByAssetId.get(note.documentAssetId);
    if (health && !health.healthy) {
      const code = health.errorCode ?? 'UNKNOWN_ERROR';
      const disposition = classifyPdfErrorDisposition(code, health.httpStatus);
      if (disposition === 'auto_delete' && allowDelete) {
        if (!dryRun) {
          await deps.deleteDocument('notes', note.id, token).catch(() => {});
        }
        deletedCount += 1;
        assetsToPurge.set(note.documentAssetId, {
          asset,
          code,
          reason: health.reason || 'Broken note attachment',
        });
        actions.push({
          id: `del-note-${note.id}`,
          action: 'deleted_unsolvable',
          targetType: 'note',
          recordId: note.id,
          assetId: note.documentAssetId,
          title: note.title,
          reason: health.reason || 'Broken Study Note attachment deleted.',
          applied: !dryRun,
        });
      }
    } else if (note.status === 'published' && asset && (asset.status !== 'published' || asset.accessLevel === 'authenticated')) {
      if (!dryRun) {
        await syncAssetAndChunksPublished(asset, token, deps);
      }
      fixedCount += 1;
      actions.push({
        id: `fix-note-${note.id}`,
        action: 'fixed_draft',
        targetType: 'note',
        recordId: note.id,
        assetId: note.documentAssetId,
        title: note.title,
        reason: 'Note ke saath attached Draft PDF ko public publish kiya gaya.',
        applied: !dryRun,
      });
    }
  }

  // 4. Inspect Orphan PDFs in `uploaded_assets`: Delete unsolvable broken PDFs OR Auto-Classify Model Papers & PYQs
  for (const asset of pdfAssets) {
    if (assetsToPurge.has(asset.id)) continue;
    const health = healthByAssetId.get(asset.id);
    if (health && !health.healthy) {
      const code = health.errorCode ?? 'UNKNOWN_ERROR';
      const disposition = classifyPdfErrorDisposition(code, health.httpStatus);
      if (disposition === 'auto_delete') {
        if (allowDelete) {
          assetsToPurge.set(asset.id, {
            asset,
            code,
            reason: health.reason || 'Broken unsolvable PDF asset',
          });
        } else if (!protectedAssetIds.has(asset.id)) {
          protectedAssetIds.add(asset.id);
          protectedCount += 1;
        }
      } else if (!protectedAssetIds.has(asset.id)) {
        protectedAssetIds.add(asset.id);
        protectedCount += 1;
        actions.push({
          id: `prot-ast-${asset.id}`,
          action: 'protected_manual',
          targetType: 'uploaded_asset',
          recordId: asset.id,
          assetId: asset.id,
          title: asset.title || asset.fileName,
          reason: health.reason || 'Manual action required; preserved safely.',
          applied: false,
        });
      }
      continue;
    }

    // Healthy PDF asset: if not linked to any question_paper yet, check if it's a Model Paper or PYQ!
    if (allowClassify && !existingPaperAssetIds.has(asset.id)) {
      const classified = classifyPdfMetadata({
        title: asset.title,
        fileName: asset.fileName,
        studyCategory: asset.studyCategory,
        boards,
        streams,
        subjects,
        existingBoardId: asset.boardId,
        existingClassLevel: asset.classLevel,
        existingStreamId: asset.streamId,
      });

      if (
        (classified.category === 'model_paper' || classified.category === 'pyq') &&
        classified.boardId &&
        classified.classLevel &&
        classified.streamId &&
        classified.subjectId
      ) {
        const examYear = classified.examYear ?? new Date().getFullYear();
        const paperTitle = (asset.title || asset.fileName.replace(/\.pdf$/i, '')).trim().slice(0, 240);
        const newPaperId = createSafeId('qp', paperTitle);

        if (!dryRun) {
          await syncAssetAndChunksPublished(asset, token, deps, {
            boardId: classified.boardId,
            classLevel: classified.classLevel,
            streamId: classified.streamId,
            subjectId: classified.subjectId,
            studyCategory: classified.category === 'model_paper' ? 'model_paper' : 'pyq',
          });
          await deps.commitDocument({
            collectionName: 'question_papers',
            docId: newPaperId,
            isCreate: true,
            includeCreatedAtServerTime: true,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: buildSanitizedQuestionPaperPayload({
              id: newPaperId,
              boardId: classified.boardId,
              classLevel: classified.classLevel,
              streamId: classified.streamId,
              subjectId: classified.subjectId,
              examYear,
              examName: classified.examName,
              title: paperTitle.length >= 2 ? paperTitle : `Model Paper ${examYear}`,
              language: classified.language,
              pdfAssetId: asset.id,
              fileName: asset.fileName,
              verificationStatus: 'verified',
              status: 'published',
            }),
          });
        }

        existingPaperAssetIds.add(asset.id);
        addedToYearSubjectCount += 1;
        classifiedCount += 1;
        actions.push({
          id: `add-qp-asset-${asset.id}`,
          action: 'classified_added_paper',
          targetType: 'question_paper',
          recordId: newPaperId,
          assetId: asset.id,
          title: paperTitle,
          reason: `Auto-detected ${classified.examName}: Year ${examYear} aur Subject "${classified.subjectName || classified.subjectId}" mein auto-add kiya gaya.`,
          detectedYear: examYear,
          detectedSubjectId: classified.subjectId,
          detectedSubjectName: classified.subjectName ?? undefined,
          detectedClassLevel: classified.classLevel,
          detectedCategory: classified.category,
          applied: !dryRun,
        });
      }
    }
  }

  // 5. Purge confirmed unsolvable broken `uploaded_assets` & chunks + clean open alerts
  for (const [assetId, info] of assetsToPurge.entries()) {
    if (!allowDelete || !isValidEntityId(assetId)) continue;
    if (info.asset && !deletedAssetIds.has(assetId)) {
      if (!dryRun) {
        await deleteAssetAndChunks(assetId, token, deps);
      }
      deletedAssetIds.add(assetId);
      deletedCount += 1;
      actions.push({
        id: `del-ast-${assetId}`,
        action: 'deleted_unsolvable',
        targetType: 'uploaded_asset',
        recordId: assetId,
        assetId,
        title: info.asset.title || info.asset.fileName,
        reason: `Broken PDF storage file permanently deleted (${info.reason}).`,
        applied: !dryRun,
      });
    }
    if (!dryRun) {
      const openAlerts = listPdfErrorAlerts('open').alerts.filter((a) => a.assetId === assetId);
      for (const al of openAlerts) {
        if (deletePdfErrorAlert(al.id)) {
          resolvedAlertsCount += 1;
        }
      }
    }
  }

  // 6. Sweep any remaining open alerts in `pdfErrorStore`
  const remainingOpenAlerts = listPdfErrorAlerts('open').alerts;
  for (const alert of remainingOpenAlerts) {
    if (assetsToPurge.has(alert.assetId) || deletedAssetIds.has(alert.assetId)) continue;
    const health = healthByAssetId.get(alert.assetId);
    if (health?.healthy) {
      if (!dryRun) {
        resolvedAlertsCount += resolveAlertsForAsset(
          alert.assetId,
          params.adminUid,
          'Healthy PDF confirmed by Bot'
        );
      } else {
        resolvedAlertsCount += 1;
      }
      actions.push({
        id: `res-al-${alert.id}`,
        action: 'resolved_alert',
        targetType: 'pdf_error_alert',
        recordId: alert.id,
        assetId: alert.assetId,
        title: alert.title || alert.fileName || alert.assetId,
        reason: 'PDF ab healthy hai — alert auto-resolved.',
        applied: !dryRun,
      });
      continue;
    }

    const disposition = classifyPdfErrorDisposition(alert.code, alert.httpStatus);
    if (disposition === 'auto_delete' && allowDelete) {
      // Alert pointed to an unlinked/missing assetId not in assetById
      if (!dryRun) {
        if (isValidEntityId(alert.assetId) && assetById.has(alert.assetId)) {
          await deleteAssetAndChunks(alert.assetId, token, deps);
        }
        deletePdfErrorAlert(alert.id);
      }
      deletedCount += 1;
      resolvedAlertsCount += 1;
      actions.push({
        id: `del-al-${alert.id}`,
        action: 'deleted_unsolvable',
        targetType: 'pdf_error_alert',
        recordId: alert.id,
        assetId: alert.assetId,
        title: alert.title || alert.fileName || alert.assetId,
        reason: `Unsolvable alert (${alert.code}) cleaned up.`,
        applied: !dryRun,
      });
    } else if (disposition === 'manual_protected') {
      enrichPdfErrorMetadata(alert.assetId, { title: alert.title, fileName: alert.fileName });
      if (!health) {
        // Record if we haven't already logged a protected entry for this asset
        recordPdfErrorAlert({
          assetId: alert.assetId,
          code: alert.code,
          message: alert.message,
          httpStatus: alert.httpStatus,
          sourceType: alert.sourceType,
          recordId: alert.recordId,
          title: alert.title,
          fileName: alert.fileName,
          reportedBy: 'health_scan',
        });
      }
    }
  }

  const report: PdfDoctorBotRunReport = {
    runId: createSafeId('botrun'),
    ranAt: new Date().toISOString(),
    triggeredBy: params.triggeredBy ?? 'manual_admin',
    summary: {
      dryRun,
      scannedAssets: pdfAssets.length,
      scannedPapers: rawPapers.length,
      scannedPdfDocs: rawPdfDocs.length,
      scannedNotes: rawNotes.filter((n) => Boolean(n.documentAssetId)).length,
      fixedCount,
      deletedCount,
      classifiedCount,
      addedToYearSubjectCount,
      protectedCount,
      resolvedAlertsCount,
    },
    actions: actions.slice(0, 150),
  };

  if (!dryRun) {
    savePdfDoctorBotRunReport(report);
  }

  return report;
}

/**
 * Lightweight single-asset auto-classifier invoked automatically right after an admin uploads a PDF.
 * Automatically publishes & places detected Model Papers / PYQs into the right Year + Subject.
 */
export async function autoClassifySingleUploadedPdf(params: {
  assetId: string;
  token: string;
  deps?: Partial<PdfDoctorBotDeps>;
}): Promise<PdfDoctorBotActionItem | null> {
  const settings = getPdfDoctorBotState().settings;
  if (!settings.autoRunOnUpload || !settings.autoClassifyModelPapers) {
    return null;
  }

  const deps: PdfDoctorBotDeps = { ...DEFAULT_DEPS, ...(params.deps ?? {}) };
  const asset = await deps
    .getDocument<UploadedAssetRecord>('uploaded_assets', params.assetId, params.token)
    .catch(() => null);
  if (!asset || (asset.kind !== 'pdf' && !asset.mimeType.toLowerCase().includes('pdf'))) {
    return null;
  }

  const [boards, streams, subjects, existingPapers] = await Promise.all([
    deps.listCollection<EducationBoard>('boards', params.token).catch(() => []),
    deps.listCollection<AcademicStream>('streams', params.token).catch(() => []),
    deps.listCollection<Subject>('subjects', params.token).catch(() => []),
    deps.listCollection<QuestionPaper>('question_papers', params.token).catch(() => []),
  ]);

  if (existingPapers.some((p) => p.pdfAssetId === asset.id)) {
    return null;
  }

  const classified = classifyPdfMetadata({
    title: asset.title,
    fileName: asset.fileName,
    studyCategory: asset.studyCategory,
    boards,
    streams,
    subjects,
    existingBoardId: asset.boardId,
    existingClassLevel: asset.classLevel,
    existingStreamId: asset.streamId,
  });

  if (
    (classified.category !== 'model_paper' && classified.category !== 'pyq') ||
    !classified.boardId ||
    !classified.classLevel ||
    !classified.streamId ||
    !classified.subjectId
  ) {
    return null;
  }

  const examYear = classified.examYear ?? new Date().getFullYear();
  const paperTitle = (asset.title || asset.fileName.replace(/\.pdf$/i, '')).trim().slice(0, 240);
  const paperId = createSafeId('qp', paperTitle);

  await syncAssetAndChunksPublished(asset, params.token, deps, {
    boardId: classified.boardId,
    classLevel: classified.classLevel,
    streamId: classified.streamId,
    subjectId: classified.subjectId,
    studyCategory: classified.category === 'model_paper' ? 'model_paper' : 'pyq',
  });

  await deps.commitDocument({
    collectionName: 'question_papers',
    docId: paperId,
    isCreate: true,
    includeCreatedAtServerTime: true,
    includeUpdatedAtServerTime: true,
    bearerToken: params.token,
    data: buildSanitizedQuestionPaperPayload({
      id: paperId,
      boardId: classified.boardId,
      classLevel: classified.classLevel,
      streamId: classified.streamId,
      subjectId: classified.subjectId,
      examYear,
      examName: classified.examName,
      title: paperTitle.length >= 2 ? paperTitle : `Model Paper ${examYear}`,
      language: classified.language,
      pdfAssetId: asset.id,
      fileName: asset.fileName,
      verificationStatus: 'verified',
      status: 'published',
    }),
  });

  return {
    id: `auto-upload-qp-${asset.id}`,
    action: 'classified_added_paper',
    targetType: 'question_paper',
    recordId: paperId,
    assetId: asset.id,
    title: paperTitle,
    reason: `Upload par hi auto-detect karke ${examYear} (${classified.subjectName || classified.subjectId}) mein add kiya gaya.`,
    detectedYear: examYear,
    detectedSubjectId: classified.subjectId,
    detectedSubjectName: classified.subjectName ?? undefined,
    detectedClassLevel: classified.classLevel,
    detectedCategory: classified.category,
    applied: true,
  };
}

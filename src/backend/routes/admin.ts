/**
 * Protected Admin API Routes
 * Strictly guarded by server-side RBAC middleware (requireAdminAuth).
 * Every mutation writes an immutable audit log and executes through Firestore rules.
 */

import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  ALLOWED_PUBLISH_STATUSES,
  canPublishVerificationGatedItem,
  checkSafeDeletion,
  computeClusterFromLinkedPyqs,
  createSafeId,
  isPublishStatus,
  isValidEntityId,
  isVerificationStatus,
  validateBoardInput,
  validateChapterInput,
  validateNoteInput,
  validatePdfDocumentInput,
  validatePyqInput,
  validateQuestionPaperInput,
  validateStreamInput,
  validateSubjectInput,
  validateTopicInput,
} from '../../shared/domain/adminValidation.ts';
import {
  PUBLISHABLE_COLLECTIONS,
  REVIEWER_VERIFIABLE_COLLECTIONS,
  VERIFICATION_GATED_COLLECTIONS,
} from '../../shared/domain/publishReadiness.ts';
import {
  extractPyqsFromPaperTextWithGemini,
  extractTextWithGeminiOcr,
  formatOcrError,
  suggestRepeatedQuestionGroupsWithGemini,
} from '../services/ocrService.ts';
import {
  computeBoardLatestFiveYears,
  computeBoardPyqAnalytics,
  findDuplicatePyqMatches,
} from '../../shared/domain/pyqEngine.ts';
import {
  canDeleteRecords,
  canManageAdmins,
  canManageAppSettings,
  canManageStudents,
  canPublishContent,
  canPublishVideos,
  canUploadVideos,
  canVerifyContent,
  canWriteCurriculumAndContent,
  normalizeAdminRole,
} from '../../shared/domain/rbac.ts';
import { CONFIGURED_BOARDS_SHELL, getStreamsForClassAndBoard, isAllowedClassLevel } from '../../shared/domain/curriculum.ts';
import { computeAdminAggregateStudentReport } from '../../shared/domain/studentAnalytics.ts';
import {
  CHUNK_CHAR_LIMIT,
  DEFAULT_MAX_UPLOAD_MEGABYTES,
  MAX_CONFIGURABLE_UPLOAD_MEGABYTES,
  MAX_FIRESTORE_CHUNKS,
  buildSecureStoragePath,
  getMaxAllowedBytesForKind,
  hasMagicHeader,
  normalizeConfiguredMaxMegabytes,
  parsePyqImportCandidates,
  safelyExtractDocxPlainText,
  splitBase64IntoChunks,
  validateUploadBuffer,
  validateUploadMetadata,
} from '../../shared/domain/uploadSecurity.ts';
import {
  encodeExplanationWithAnswerKey,
  encodeQuestionTextWithPublicMeta,
  encodeTestDescriptionWithMeta,
  enrichTestRecord,
  isObjectiveQuestionType,
  normalizeDifficulty,
  normalizeQuestionType,
  parseBulkTestQuestionsText,
  parseExplanationAndAnswerKey,
  parseQuestionTextAndPublicMeta,
} from '../../shared/domain/testSystem.ts';
import type {
  AcademicClass,
  AcademicStream,
  AdminActivityLog,
  AdminRole,
  AdminUserProfile,
  AppSettingsRecord,
  AudioContentItem,
  Chapter,
  EducationBoard,
  PracticeTest,
  PublishStatus,
  PyqQuestion,
  PyqRepetitionCategory,
  QuestionPaper,
  RepeatedQuestionCluster,
  RichTestAttemptRecord,
  StudentAccountRecord,
  StudentProgressRecord,
  StudyNote,
  PdfDocument,
  Subject,
  TestAttempt,
  TestQuestion,
  Topic,
  UploadAssetKind,
  UploadedAssetRecord,
} from '../../shared/types/academic.ts';
import {
  getCachedAdminProfileRecord,
  invalidateAdminRoleCache,
  requireAdminAuth,
  requireAdminPermission,
  setCachedAdminProfileRecord,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import {
  firestoreCommitDocument,
  firestoreDeleteDocument,
  firestoreGetDocument,
  firestoreListCollection,
  getFirebaseConfig,
} from '../services/firestoreRest.ts';
import {
  recordCacheHit,
  registerServerCacheClearer,
  runSingleFlight,
} from '../services/quotaTracker.ts';
import {
  deletePdfErrorAlert,
  enrichPdfErrorMetadata,
  getPdfDoctorBotState,
  getPdfErrorAlertById,
  listPdfErrorAlerts,
  markPdfHealthScanCompleted,
  recordPdfErrorAlert,
  resolveAlertsForAsset,
  resolvePdfErrorAlert,
  updatePdfDoctorBotSettings,
} from '../services/pdfErrorStore.ts';
import {
  autoClassifySingleUploadedPdf,
  runPdfDoctorBot,
} from '../services/pdfDoctorBotService.ts';
import {
  getRichAttemptByIdAsync,
  listRichAttemptsForTestAsync,
  saveRichAttemptEvaluationAsync,
} from '../services/testSessionStore.ts';
import {
  getAggregatedAiUsageStats,
  getAiFeatureConfig,
  listAiReportsForAdmin,
  listGeneratedAiContentForAdmin,
  listSubmittedScansForAdmin,
  reviewStudentScanAsAdmin,
  updateAiFeatureConfig,
  updateAiReportReview,
  updateGeneratedAiContentReview,
} from '../services/aiStore.ts';
import {
  AiConfigurationMissingError,
  AiProviderRequestError,
  isGeminiConfigured,
} from '../services/aiTeacherService.ts';
import { generateAdminMcqsWithSearch } from '../services/adminMcqGenerator.ts';
import { getDuckDuckGoStatus, testDuckDuckGoConnection } from '../services/duckduckgoService.ts';
import { listAllExtendedHistoryEventsForAdminAsync } from '../services/studentProfileStore.ts';
import type { AiContentReviewStatus } from '../../shared/types/ai.ts';
import {
  createAnnouncementAsAdmin,
  deleteAnnouncementAsAdmin,
  emitCurriculumPublicationNotification,
  listAllAnnouncementsForAdmin,
  transitionAnnouncementStatusAsAdmin,
  updateAnnouncementAsAdmin,
  validateAnnouncementInput,
} from '../services/notificationsStore.ts';

const requireContentWrite = requireAdminPermission(
  canWriteCurriculumAndContent,
  'Reviewers and view-only staff cannot modify curriculum or document records.'
);
const requireMediaAssetUpload: ReturnType<typeof requireAdminPermission> = (req, res, next) => {
  const role = req.adminContext?.role;
  const kind = typeof req.body?.kind === 'string' ? req.body.kind : '';
  const allowed =
    Boolean(role) &&
    (canWriteCurriculumAndContent(role!) ||
      (canUploadVideos(role!) && (!kind || kind === 'video' || kind === 'image')));
  if (!allowed) {
    res.status(403).json({
      error: 'Insufficient administrator permissions',
      code: 'ADMIN_ROLE_FORBIDDEN',
      message: 'Your administrator role is not permitted to upload this media asset type.',
    });
    return;
  }
  next();
};
const requireContentDelete = requireAdminPermission(
  canDeleteRecords,
  'Your administrator role cannot delete records.'
);
const requireStudentControl = requireAdminPermission(
  canManageStudents,
  'Only Admin or Super Admin can manage student accounts.'
);
const requireSuperAdminOnly = requireAdminPermission(
  canManageAdmins,
  'Only Super Admin can authorize or modify administrator roles.'
);
const requireSettingsManage = requireAdminPermission(
  canManageAppSettings,
  'Only Admin or Super Admin can update platform settings.'
);
const requireVerify = requireAdminPermission(
  canVerifyContent,
  'Only Reviewer, Content Manager, Admin, or Super Admin can verify AI content or reports.'
);

const DEFAULT_APP_SETTINGS: Omit<AppSettingsRecord, 'updatedByUid' | 'updatedAt'> = {
  id: 'global',
  platformBanner: 'VidyaSetu Accessible Smart Education — Class 10 & Class 12',
  pyqLookbackYears: 5,
  maxUploadMegabytes: DEFAULT_MAX_UPLOAD_MEGABYTES,
  allowStudentSelfRegistration: true,
};

const ADMIN_LIST_CACHE_TTL_MS = 2 * 60 * 1000;
const adminListCache = new Map<string, { rows: unknown[]; cachedAt: number }>();
const adminDocCache = new Map<string, { doc: unknown | null; cachedAt: number }>();

registerServerCacheClearer(() => {
  adminListCache.clear();
  adminDocCache.clear();
}, ['admin']);

async function cachedAdminListCollection<T>(
  collectionName: string,
  token: string,
  options?: { limit?: number; forceRefresh?: boolean }
): Promise<T[]> {
  const cacheKey = `${collectionName}:${options?.limit ?? 'default'}`;
  const now = Date.now();
  const cached = adminListCache.get(cacheKey);
  if (!options?.forceRefresh && cached && now - cached.cachedAt < ADMIN_LIST_CACHE_TTL_MS) {
    recordCacheHit(`admin:${collectionName}`, Math.max(1, cached.rows.length));
    return cached.rows as T[];
  }
  return runSingleFlight(`adminlist:${cacheKey}`, async () => {
    const inside = adminListCache.get(cacheKey);
    if (!options?.forceRefresh && inside && Date.now() - inside.cachedAt < ADMIN_LIST_CACHE_TTL_MS) {
      return inside.rows as T[];
    }
    const rows = await firestoreListCollection<T>(collectionName, token, {
      limit: options?.limit,
    });
    adminListCache.set(cacheKey, { rows: rows as unknown[], cachedAt: Date.now() });
    return rows;
  });
}

async function cachedAdminGetDoc<T extends { id?: string }>(
  collectionName: string,
  docId: string,
  token: string
): Promise<T | null> {
  const listCached = adminListCache.get(`${collectionName}:default`);
  if (listCached && Date.now() - listCached.cachedAt < ADMIN_LIST_CACHE_TTL_MS) {
    const found = (listCached.rows as T[]).find((row) => row?.id === docId);
    if (found) {
      recordCacheHit(`admin:${collectionName}`, 1);
      return found;
    }
  }
  const docKey = `${collectionName}/${docId}`;
  const cachedDoc = adminDocCache.get(docKey);
  if (cachedDoc && Date.now() - cachedDoc.cachedAt < ADMIN_LIST_CACHE_TTL_MS) {
    recordCacheHit(`admin:${collectionName}`, 1);
    return cachedDoc.doc as T | null;
  }
  return runSingleFlight(`admindoc:${docKey}`, async () => {
    const doc = await firestoreGetDocument<T>(collectionName, docId, token);
    adminDocCache.set(docKey, { doc, cachedAt: Date.now() });
    return doc;
  });
}

async function resolveAdminMaxUploadMegabytes(bearerToken: string): Promise<number> {
  try {
    const doc = await cachedAdminGetDoc<AppSettingsRecord>('app_settings', 'global', bearerToken);
    if (doc && typeof doc.maxUploadMegabytes === 'number' && Number.isFinite(doc.maxUploadMegabytes)) {
      return normalizeConfiguredMaxMegabytes(doc.maxUploadMegabytes);
    }
  } catch {
    // Fall back to raised default when settings doc does not exist yet
  }
  return DEFAULT_MAX_UPLOAD_MEGABYTES;
}

async function tryUploadToFirebaseStorage(params: {
  storagePath: string;
  mimeType: string;
  buffer: Buffer;
  bearerToken: string;
}): Promise<boolean> {
  const cfg = getFirebaseConfig();
  if (!cfg?.storageBucket) return false;
  try {
    const endpoint = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(
      cfg.storageBucket
    )}/o?uploadType=media&name=${encodeURIComponent(params.storagePath)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Firebase ${params.bearerToken}`,
        'Content-Type': params.mimeType || 'application/octet-stream',
      },
      body: new Uint8Array(params.buffer),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function deleteAssetChunks(assetId: string, bearerToken: string): Promise<number> {
  const allChunks = await firestoreListCollection<{ id: string; assetId: string }>(
    'uploaded_assets_chunks',
    bearerToken,
    {
      where: { fieldPath: 'assetId', value: assetId },
      limit: 1000,
      selectFields: ['id', 'assetId'],
    }
  );
  const matching = allChunks.filter((c) => c.assetId === assetId);
  for (let i = 0; i < matching.length; i += 10) {
    const batch = matching.slice(i, i + 10);
    await Promise.all(
      batch.map((ch) => firestoreDeleteDocument('uploaded_assets_chunks', ch.id, bearerToken))
    );
  }
  return matching.length;
}

async function commitAssetChunksInBatches(params: {
  assetId: string;
  chunks: string[];
  status: 'draft' | 'published' | 'archived';
  bearerToken: string;
}): Promise<void> {
  for (let start = 0; start < params.chunks.length; start += 8) {
    const end = Math.min(params.chunks.length, start + 8);
    const jobs: Array<Promise<void>> = [];
    for (let i = start; i < end; i += 1) {
      const chunkId = `${params.assetId}_c${i}`;
      jobs.push(
        firestoreCommitDocument({
          collectionName: 'uploaded_assets_chunks',
          docId: chunkId,
          isCreate: true,
          bearerToken: params.bearerToken,
          data: {
            id: chunkId,
            assetId: params.assetId,
            chunkIndex: i,
            dataBase64: params.chunks[i],
            status: params.status,
          },
        })
      );
    }
    await Promise.all(jobs);
  }
}

export const adminRouter = Router();

adminRouter.use(requireAdminAuth);

function asyncHandler(
  fn: (req: AuthenticatedRequest, res: Response) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as AuthenticatedRequest, res)).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Internal admin server error';
      res.status(500).json({ error: msg });
      void next;
    });
  };
}

async function logAdminActivity(params: {
  req: AuthenticatedRequest;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
}): Promise<void> {
  const ctx = params.req.adminContext!;
  const logId = createSafeId('log');
  await firestoreCommitDocument({
    collectionName: 'admin_activity_logs',
    docId: logId,
    isCreate: true,
    includeCreatedAtServerTime: true,
    bearerToken: ctx.bearerToken,
    data: {
      id: logId,
      actorUid: ctx.uid,
      actorEmail: ctx.email,
      action: params.action.slice(0, 80),
      resourceType: params.resourceType.slice(0, 64),
      resourceId: params.resourceId.slice(0, 128),
      summary: params.summary.slice(0, 400),
    },
  });
}

async function syncLinkedAssetStatus(
  assetId: string | undefined | null,
  targetStatus: PublishStatus,
  bearerToken: string
): Promise<void> {
  if (!assetId || !isValidEntityId(assetId)) return;
  const asset = await firestoreGetDocument<UploadedAssetRecord>(
    'uploaded_assets',
    assetId,
    bearerToken
  );
  if (!asset) return;
  const normalizedAssetStatus: 'draft' | 'published' | 'archived' =
    targetStatus === 'published'
      ? 'published'
      : targetStatus === 'archived'
      ? 'archived'
      : 'draft';

  if (
    asset.status === normalizedAssetStatus &&
    (normalizedAssetStatus !== 'published' || asset.accessLevel !== 'authenticated')
  ) {
    return;
  }

  await firestoreCommitDocument({
    collectionName: 'uploaded_assets',
    docId: asset.id,
    isCreate: false,
    includeUpdatedAtServerTime: true,
    bearerToken,
    data: {
      ...asset,
      status: normalizedAssetStatus,
      accessLevel: normalizedAssetStatus === 'published' ? 'public' : asset.accessLevel ?? 'public',
    },
  });

  const chunks = await firestoreListCollection<{
    id: string;
    assetId: string;
    chunkIndex: number;
    dataBase64: string;
    status: string;
  }>('uploaded_assets_chunks', bearerToken, {
    where: { fieldPath: 'assetId', value: asset.id },
  });

  for (const ch of chunks.filter((c) => c.assetId === asset.id)) {
    await firestoreCommitDocument({
      collectionName: 'uploaded_assets_chunks',
      docId: ch.id,
      isCreate: false,
      bearerToken,
      data: {
        ...ch,
        status: normalizedAssetStatus,
      },
    });
  }
}

// ---------------------------------------------------------------------------
// 1. Session & Dashboard Overview
// ---------------------------------------------------------------------------

adminRouter.get(
  '/session',
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    let existing = getCachedAdminProfileRecord(ctx.uid);
    if (existing === undefined) {
      existing = await firestoreGetDocument<AdminUserProfile>(
        'admins',
        ctx.uid,
        ctx.bearerToken
      );
      setCachedAdminProfileRecord(ctx.uid, existing ?? null);
    }

    if (!existing) {
      const nowIso = new Date().toISOString();
      const bootstrapRecord: AdminUserProfile = {
        uid: ctx.uid,
        email: ctx.email,
        fullName: ctx.fullName,
        role: ctx.role,
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await firestoreCommitDocument({
        collectionName: 'admins',
        docId: ctx.uid,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken: ctx.bearerToken,
        data: {
          uid: ctx.uid,
          email: ctx.email,
          fullName: ctx.fullName,
          role: ctx.role,
          status: 'active',
        },
      });
      setCachedAdminProfileRecord(ctx.uid, bootstrapRecord);
      existing = bootstrapRecord;
    }

    res.json({
      authenticated: true,
      admin: existing,
    });
  })
);

const ADMIN_OVERVIEW_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedAdminOverview: { payload: Record<string, unknown>; timestamp: number } | null = null;
registerServerCacheClearer(() => {
  cachedAdminOverview = null;
}, ['admin']);

adminRouter.get(
  '/overview',
  asyncHandler(async (req, res) => {
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    if (
      !forceRefresh &&
      cachedAdminOverview &&
      Date.now() - cachedAdminOverview.timestamp < ADMIN_OVERVIEW_CACHE_TTL_MS
    ) {
      res.json({ ...cachedAdminOverview.payload, servedFromCache: true });
      return;
    }

    const token = req.adminContext!.bearerToken;
    const [boards, streams, subjects, chapters, notes, pyqs, papers, students, tests, logs] =
      await Promise.all([
        cachedAdminListCollection<EducationBoard>('boards', token, { forceRefresh }),
        cachedAdminListCollection<AcademicStream>('streams', token, { forceRefresh }),
        cachedAdminListCollection<Subject>('subjects', token, { forceRefresh }),
        cachedAdminListCollection<Chapter>('chapters', token, { forceRefresh }),
        cachedAdminListCollection<StudyNote>('notes', token, { forceRefresh }),
        cachedAdminListCollection<PyqQuestion>('pyqs', token, { forceRefresh }),
        cachedAdminListCollection<QuestionPaper>('question_papers', token, { forceRefresh }),
        cachedAdminListCollection<StudentAccountRecord>('students', token, { forceRefresh }),
        cachedAdminListCollection<PracticeTest>('tests', token, { forceRefresh }),
        cachedAdminListCollection<AdminActivityLog>('admin_activity_logs', token, { forceRefresh }),
      ]);

    const sortedLogs = [...logs]
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 20);

    const payload: Record<string, unknown> = {
      totalClasses: 2, // Strictly Class 10 & Class 12
      totalBoards: boards.length,
      totalStreams: streams.length,
      totalSubjects: subjects.length,
      totalChapters: chapters.length,
      totalPublishedNotes: notes.filter((n) => n.status === 'published').length,
      totalPyqs: pyqs.length,
      totalQuestionPapers: papers.length,
      totalStudents: students.length,
      totalTests: tests.length,
      recentActivities: sortedLogs,
    };
    cachedAdminOverview = { payload, timestamp: Date.now() };
    res.json(payload);
  })
);

// ---------------------------------------------------------------------------
// 2. Board Management + Explicit Default Initialization
// ---------------------------------------------------------------------------

adminRouter.get(
  '/boards',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const [boards, streams, subjects] = await Promise.all([
      cachedAdminListCollection<EducationBoard>('boards', token, { forceRefresh }),
      cachedAdminListCollection<AcademicStream>('streams', token, { forceRefresh }),
      cachedAdminListCollection<Subject>('subjects', token, { forceRefresh }),
    ]);

    const enriched = boards.map((b) => ({
      ...b,
      streamCount: streams.filter((s) => s.boardId === b.id).length,
      subjectCount: subjects.filter((s) => s.boardId === b.id).length,
    }));
    res.json({ boards: enriched });
  })
);

adminRouter.post(
  '/boards/init-defaults',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const existingBoards = await firestoreListCollection<EducationBoard>('boards', token);
    const existingClasses = await firestoreListCollection<AcademicClass & { classLevel?: number }>(
      'classes',
      token
    );
    const existingStreams = await firestoreListCollection<AcademicStream>('streams', token);

    let createdBoards = 0;
    let createdStreams = 0;

    for (const shell of CONFIGURED_BOARDS_SHELL) {
      if (!existingBoards.some((b) => b.id === shell.id || b.code === shell.code)) {
        await firestoreCommitDocument({
          collectionName: 'boards',
          docId: shell.id,
          isCreate: true,
          includeCreatedAtServerTime: true,
          includeUpdatedAtServerTime: true,
          bearerToken: token,
          data: {
            id: shell.id,
            code: shell.code,
            name: shell.name,
            region: shell.region,
            description: `${shell.name} configurable curriculum and 5-year PYQ archive.`,
            availableClasses: [10, 12],
            isActive: true,
            status: 'published',
          },
        });
        createdBoards += 1;
      }

      for (const lvl of [10, 12] as const) {
        const classId = `${shell.id}-class-${lvl}`;
        if (!existingClasses.some((c) => c.id === classId)) {
          await firestoreCommitDocument({
            collectionName: 'classes',
            docId: classId,
            isCreate: true,
            includeCreatedAtServerTime: true,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: {
              id: classId,
              boardId: shell.id,
              classLevel: lvl,
              label: lvl === 10 ? 'Class 10' : 'Class 12',
              description: `${shell.code} Class ${lvl} academic configuration.`,
              isActive: true,
              status: 'published',
            },
          });
        }

        const defaultStreams = getStreamsForClassAndBoard(shell.id, lvl);
        for (const st of defaultStreams) {
          if (!existingStreams.some((s) => s.id === st.id)) {
            await firestoreCommitDocument({
              collectionName: 'streams',
              docId: st.id,
              isCreate: true,
              includeCreatedAtServerTime: true,
              includeUpdatedAtServerTime: true,
              bearerToken: token,
              data: {
                id: st.id,
                boardId: st.boardId,
                classLevel: st.classLevel,
                name: st.name,
                slug: st.slug,
                description: st.description,
                status: 'published',
              },
            });
            createdStreams += 1;
          }
        }
      }
    }

    await logAdminActivity({
      req,
      action: 'INIT_DEFAULT_BOARDS',
      resourceType: 'boards',
      resourceId: 'defaults',
      summary: `Initialized ${createdBoards} default boards and ${createdStreams} streams.`,
    });

    res.json({ ok: true, createdBoards, createdStreams });
  })
);

adminRouter.post(
  '/boards',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const existing = await firestoreListCollection<EducationBoard>('boards', token);
    const result = validateBoardInput(req.body ?? {}, existing);
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }

    const id = createSafeId('board', result.value.code);
    await firestoreCommitDocument({
      collectionName: 'boards',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value },
    });

    // Ensure Class 10 & Class 12 config docs for selected availableClasses
    for (const lvl of result.value.availableClasses) {
      const classId = `${id}-class-${lvl}`;
      await firestoreCommitDocument({
        collectionName: 'classes',
        docId: classId,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken: token,
        data: {
          id: classId,
          boardId: id,
          classLevel: lvl,
          label: lvl === 10 ? 'Class 10' : 'Class 12',
          description: `${result.value.code} Class ${lvl} configuration.`,
          isActive: result.value.isActive,
          status: result.value.status,
        },
      });
    }

    await logAdminActivity({
      req,
      action: 'CREATE_BOARD',
      resourceType: 'boards',
      resourceId: id,
      summary: `Created board ${result.value.code} (${result.value.name}).`,
    });

    const nowIso = new Date().toISOString();
    res.status(201).json({
      board: {
        id,
        ...result.value,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    });
  })
);

adminRouter.put(
  '/boards/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid board ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const existing = await firestoreListCollection<EducationBoard>('boards', token);
    const current = existing.find((b) => b.id === id);
    if (!current) {
      res.status(404).json({ error: 'Board not found.' });
      return;
    }

    const result = validateBoardInput(req.body ?? {}, existing, id);
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }

    await firestoreCommitDocument({
      collectionName: 'boards',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: {
        id,
        ...result.value,
        createdAt: current.createdAt,
      },
    });

    await logAdminActivity({
      req,
      action: 'UPDATE_BOARD',
      resourceType: 'boards',
      resourceId: id,
      summary: `Updated board ${result.value.code} (status: ${result.value.status}, active: ${result.value.isActive}).`,
    });

    res.json({
      board: {
        id,
        ...result.value,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

adminRouter.delete(
  '/boards/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid board ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const [streams, subjects, classes] = await Promise.all([
      firestoreListCollection<AcademicStream>('streams', token),
      firestoreListCollection<Subject>('subjects', token),
      firestoreListCollection<{ id: string; boardId: string }>('classes', token),
    ]);

    const safety = checkSafeDeletion({
      resourceLabel: `board ${id}`,
      dependentCounts: [
        { label: 'streams', count: streams.filter((s) => s.boardId === id).length },
        { label: 'subjects', count: subjects.filter((s) => s.boardId === id).length },
      ],
    });
    if (!safety.safe) {
      res.status(409).json({ error: safety.reason });
      return;
    }

    for (const c of classes.filter((cl) => cl.boardId === id)) {
      await firestoreDeleteDocument('classes', c.id, token);
    }
    await firestoreDeleteDocument('boards', id, token);

    await logAdminActivity({
      req,
      action: 'DELETE_BOARD',
      resourceType: 'boards',
      resourceId: id,
      summary: `Safely deleted board ${id}.`,
    });

    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 3. Class Management (Strictly Class 10 & Class 12)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/classes',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const classes = await cachedAdminListCollection<{
      id: string;
      boardId: string;
      classLevel: number;
      label: string;
      description: string;
      isActive: boolean;
      status: PublishStatus;
      createdAt: string;
      updatedAt: string;
    }>('classes', token, { forceRefresh });
    res.json({
      allowedClasses: [10, 12],
      classes: classes.filter((c) => isAllowedClassLevel(c.classLevel)),
    });
  })
);

adminRouter.post(
  '/classes',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const lvl = Number(req.body?.classLevel);
    if (!isAllowedClassLevel(lvl)) {
      res.status(400).json({
        error: 'Only Class 10 and Class 12 are permitted on this platform.',
      });
      return;
    }
    const boardId = typeof req.body?.boardId === 'string' ? req.body.boardId.trim() : '';
    if (!isValidEntityId(boardId)) {
      res.status(400).json({ error: 'Valid boardId is required.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const classId = `${boardId}-class-${lvl}`;
    const existing = await firestoreGetDocument('classes', classId, token);
    if (existing) {
      res.status(409).json({ error: `Class ${lvl} is already configured for this board.` });
      return;
    }

    const classPayload = {
      id: classId,
      boardId,
      classLevel: lvl,
      label: lvl === 10 ? 'Class 10' : 'Class 12',
      description:
        typeof req.body?.description === 'string'
          ? req.body.description.trim().slice(0, 600)
          : `Class ${lvl} configuration`,
      isActive: req.body?.isActive !== false,
      status: isPublishStatus(req.body?.status) ? req.body.status : 'published',
    };

    await firestoreCommitDocument({
      collectionName: 'classes',
      docId: classId,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: classPayload,
    });

    await logAdminActivity({
      req,
      action: 'CREATE_CLASS_CONFIG',
      resourceType: 'classes',
      resourceId: classId,
      summary: `Configured Class ${lvl} for board ${boardId}.`,
    });

    const nowIso = new Date().toISOString();
    res.status(201).json({ classConfig: { ...classPayload, createdAt: nowIso, updatedAt: nowIso } });
  })
);

adminRouter.put(
  '/classes/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid class config ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<{
      id: string;
      boardId: string;
      classLevel: number;
      label: string;
      description: string;
      isActive: boolean;
      status: PublishStatus;
      createdAt: string;
    }>('classes', id, token);
    if (!current) {
      res.status(404).json({ error: 'Class configuration not found.' });
      return;
    }
    if (req.body?.classLevel !== undefined && !isAllowedClassLevel(Number(req.body.classLevel))) {
      res.status(400).json({ error: 'Only Class 10 and Class 12 are supported.' });
      return;
    }

    const nextActive = typeof req.body?.isActive === 'boolean' ? req.body.isActive : current.isActive;
    const nextStatus = isPublishStatus(req.body?.status) ? req.body.status : current.status;
    const nextDesc =
      typeof req.body?.description === 'string'
        ? req.body.description.trim().slice(0, 600)
        : current.description;

    const updatedClassPayload = {
      id: current.id,
      boardId: current.boardId,
      classLevel: current.classLevel,
      label: current.label,
      description: nextDesc,
      isActive: nextActive,
      status: nextStatus,
      createdAt: current.createdAt,
    };

    await firestoreCommitDocument({
      collectionName: 'classes',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: updatedClassPayload,
    });

    await logAdminActivity({
      req,
      action: 'UPDATE_CLASS_CONFIG',
      resourceType: 'classes',
      resourceId: id,
      summary: `Updated ${current.label} (${current.boardId}) status to ${nextStatus}.`,
    });

    res.json({ classConfig: { ...updatedClassPayload, updatedAt: new Date().toISOString() } });
  })
);

// ---------------------------------------------------------------------------
// 4. Stream Management
// ---------------------------------------------------------------------------

adminRouter.get(
  '/streams',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const streams = await cachedAdminListCollection<AcademicStream>('streams', token, {
      forceRefresh,
    });
    res.json({ streams });
  })
);

adminRouter.post(
  '/streams',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const existing = await cachedAdminListCollection<AcademicStream>('streams', token);
    const result = validateStreamInput(req.body ?? {}, existing);
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }

    const id = createSafeId('stream', `${result.value.classLevel}-${result.value.slug}`);
    await firestoreCommitDocument({
      collectionName: 'streams',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value },
    });

    await logAdminActivity({
      req,
      action: 'CREATE_STREAM',
      resourceType: 'streams',
      resourceId: id,
      summary: `Created stream ${result.value.name} for Class ${result.value.classLevel}.`,
    });

    const nowIso = new Date().toISOString();
    res.status(201).json({ stream: { id, ...result.value, createdAt: nowIso, updatedAt: nowIso } });
  })
);

adminRouter.put(
  '/streams/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid stream ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const existing = await firestoreListCollection<AcademicStream>('streams', token);
    const current = existing.find((s) => s.id === id);
    if (!current) {
      res.status(404).json({ error: 'Stream not found.' });
      return;
    }

    const result = validateStreamInput(req.body ?? {}, existing, id);
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }

    await firestoreCommitDocument({
      collectionName: 'streams',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value, createdAt: current.createdAt },
    });

    await logAdminActivity({
      req,
      action: 'UPDATE_STREAM',
      resourceType: 'streams',
      resourceId: id,
      summary: `Updated stream ${result.value.name}.`,
    });

    res.json({
      stream: {
        id,
        ...result.value,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

adminRouter.delete(
  '/streams/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid stream ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const subjects = await firestoreListCollection<Subject>('subjects', token);
    const safety = checkSafeDeletion({
      resourceLabel: `stream ${id}`,
      dependentCounts: [
        { label: 'subjects', count: subjects.filter((s) => s.streamId === id).length },
      ],
    });
    if (!safety.safe) {
      res.status(409).json({ error: safety.reason });
      return;
    }
    await firestoreDeleteDocument('streams', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_STREAM',
      resourceType: 'streams',
      resourceId: id,
      summary: `Deleted stream ${id}.`,
    });
    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 5. Subject Management
// ---------------------------------------------------------------------------

adminRouter.get(
  '/subjects',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const [subjects, chapters] = await Promise.all([
      cachedAdminListCollection<Subject>('subjects', token, { forceRefresh }),
      cachedAdminListCollection<Chapter>('chapters', token, { forceRefresh }),
    ]);
    const enriched = subjects.map((s) => ({
      ...s,
      chapterCount: chapters.filter((c) => c.subjectId === s.id).length,
    }));
    res.json({ subjects: enriched });
  })
);

adminRouter.post(
  '/subjects',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const existing = await cachedAdminListCollection<Subject>('subjects', token);
    const result = validateSubjectInput(req.body ?? {}, existing);
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    const id = createSafeId('sub', result.value.code);
    await firestoreCommitDocument({
      collectionName: 'subjects',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value },
    });
    if (result.value.status === 'published' && result.value.iconAssetId) {
      await syncLinkedAssetStatus(result.value.iconAssetId, 'published', token);
    }
    await logAdminActivity({
      req,
      action: 'CREATE_SUBJECT',
      resourceType: 'subjects',
      resourceId: id,
      summary: `Created subject ${result.value.code} — ${result.value.name} (Class ${result.value.classLevel}).`,
    });
    const nowIso = new Date().toISOString();
    res.status(201).json({ subject: { id, ...result.value, createdAt: nowIso, updatedAt: nowIso } });
  })
);

adminRouter.put(
  '/subjects/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid subject ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const existing = await cachedAdminListCollection<Subject>('subjects', token);
    const current = existing.find((s) => s.id === id);
    if (!current) {
      res.status(404).json({ error: 'Subject not found.' });
      return;
    }
    const result = validateSubjectInput(req.body ?? {}, existing, id);
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    await firestoreCommitDocument({
      collectionName: 'subjects',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value, createdAt: current.createdAt },
    });
    if (result.value.status === 'published' && result.value.iconAssetId) {
      await syncLinkedAssetStatus(result.value.iconAssetId, 'published', token);
    }
    await logAdminActivity({
      req,
      action: 'UPDATE_SUBJECT',
      resourceType: 'subjects',
      resourceId: id,
      summary: `Updated subject ${result.value.name}.`,
    });
    res.json({
      subject: {
        id,
        ...result.value,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

adminRouter.delete(
  '/subjects/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid subject ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const [chapters, papers] = await Promise.all([
      firestoreListCollection<Chapter>('chapters', token),
      firestoreListCollection<QuestionPaper>('question_papers', token),
    ]);
    const safety = checkSafeDeletion({
      resourceLabel: `subject ${id}`,
      dependentCounts: [
        { label: 'chapters', count: chapters.filter((c) => c.subjectId === id).length },
        { label: 'question papers', count: papers.filter((p) => p.subjectId === id).length },
      ],
    });
    if (!safety.safe) {
      res.status(409).json({ error: safety.reason });
      return;
    }
    await firestoreDeleteDocument('subjects', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_SUBJECT',
      resourceType: 'subjects',
      resourceId: id,
      summary: `Deleted subject ${id}.`,
    });
    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 6. Chapter Management (with ordering & rearrangement)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/chapters',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const chapters = await cachedAdminListCollection<Chapter>('chapters', token, { forceRefresh });
    const sorted = [...chapters].sort((a, b) => a.chapterNumber - b.chapterNumber);
    res.json({ chapters: sorted });
  })
);

adminRouter.post(
  '/chapters',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const existing = await cachedAdminListCollection<Chapter>('chapters', token);
    const result = validateChapterInput(req.body ?? {}, existing);
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    const id = createSafeId('ch', `${result.value.chapterNumber}-${result.value.title}`);
    await firestoreCommitDocument({
      collectionName: 'chapters',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value },
    });
    await logAdminActivity({
      req,
      action: 'CREATE_CHAPTER',
      resourceType: 'chapters',
      resourceId: id,
      summary: `Added Chapter ${result.value.chapterNumber}: ${result.value.title}.`,
    });
    const nowIso = new Date().toISOString();
    res.status(201).json({ chapter: { id, ...result.value, createdAt: nowIso, updatedAt: nowIso } });
  })
);

adminRouter.put(
  '/chapters/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid chapter ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const existing = await cachedAdminListCollection<Chapter>('chapters', token);
    const current = existing.find((c) => c.id === id);
    if (!current) {
      res.status(404).json({ error: 'Chapter not found.' });
      return;
    }
    const result = validateChapterInput(req.body ?? {}, existing, id);
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    await firestoreCommitDocument({
      collectionName: 'chapters',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value, createdAt: current.createdAt },
    });
    await logAdminActivity({
      req,
      action: 'UPDATE_CHAPTER',
      resourceType: 'chapters',
      resourceId: id,
      summary: `Updated Chapter ${result.value.chapterNumber}: ${result.value.title}.`,
    });
    res.json({
      chapter: {
        id,
        ...result.value,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

adminRouter.post(
  '/chapters/reorder',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const orderedIds = Array.isArray(req.body?.orderedIds)
      ? (req.body.orderedIds as unknown[]).filter((x): x is string => isValidEntityId(x))
      : [];
    if (orderedIds.length === 0) {
      res.status(400).json({ error: 'orderedIds array is required.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const existing = await firestoreListCollection<Chapter>('chapters', token);
    let idx = 1;
    for (const chId of orderedIds) {
      const ch = existing.find((c) => c.id === chId);
      if (!ch) continue;
      await firestoreCommitDocument({
        collectionName: 'chapters',
        docId: ch.id,
        isCreate: false,
        includeUpdatedAtServerTime: true,
        bearerToken: token,
        data: {
          id: ch.id,
          boardId: ch.boardId ?? 'board-cbse',
          classLevel: ch.classLevel ?? 12,
          streamId: ch.streamId ?? 'stream',
          subjectId: ch.subjectId,
          chapterNumber: idx,
          title: ch.title,
          description: ch.description ?? ch.summary ?? '',
          learningObjectives: ch.learningObjectives ?? [],
          status: ch.status,
          createdAt: ch.createdAt,
        },
      });
      idx += 1;
    }
    await logAdminActivity({
      req,
      action: 'REORDER_CHAPTERS',
      resourceType: 'chapters',
      resourceId: orderedIds[0],
      summary: `Reordered ${orderedIds.length} chapters.`,
    });
    res.json({ ok: true });
  })
);

adminRouter.delete(
  '/chapters/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid chapter ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const [topics, notes, pyqs, audio] = await Promise.all([
      firestoreListCollection<Topic>('topics', token),
      firestoreListCollection<StudyNote>('notes', token),
      firestoreListCollection<PyqQuestion>('pyqs', token),
      firestoreListCollection<AudioContentItem>('audio_content', token),
    ]);
    const safety = checkSafeDeletion({
      resourceLabel: `chapter ${id}`,
      dependentCounts: [
        { label: 'topics', count: topics.filter((t) => t.chapterId === id).length },
        { label: 'notes', count: notes.filter((n) => n.chapterId === id).length },
        { label: 'PYQs', count: pyqs.filter((q) => q.chapterId === id).length },
        { label: 'audio lessons', count: audio.filter((a) => a.chapterId === id).length },
      ],
    });
    if (!safety.safe) {
      res.status(409).json({ error: safety.reason });
      return;
    }
    await firestoreDeleteDocument('chapters', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_CHAPTER',
      resourceType: 'chapters',
      resourceId: id,
      summary: `Deleted chapter ${id}.`,
    });
    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 7. Topic Management (with Notes / PYQ / Audio associations)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/topics',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const [topics, notes, pyqs, audio] = await Promise.all([
      cachedAdminListCollection<Topic>('topics', token, { forceRefresh }),
      cachedAdminListCollection<StudyNote>('notes', token, { forceRefresh }),
      cachedAdminListCollection<PyqQuestion>('pyqs', token, { forceRefresh }),
      cachedAdminListCollection<AudioContentItem>('audio_content', token, { forceRefresh }),
    ]);
    const enriched = [...topics]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((t) => ({
        ...t,
        notesCount: notes.filter((n) => n.topicId === t.id).length,
        pyqCount: pyqs.filter((q) => q.topicId === t.id).length,
        audioCount: audio.filter((a) => a.topicId === t.id).length,
      }));
    res.json({ topics: enriched });
  })
);

adminRouter.post(
  '/topics',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const existing = await cachedAdminListCollection<Topic>('topics', token);
    const result = validateTopicInput(req.body ?? {}, existing);
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    const id = createSafeId('top', `${result.value.orderIndex}-${result.value.title}`);
    await firestoreCommitDocument({
      collectionName: 'topics',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value },
    });
    await logAdminActivity({
      req,
      action: 'CREATE_TOPIC',
      resourceType: 'topics',
      resourceId: id,
      summary: `Created topic #${result.value.orderIndex}: ${result.value.title}.`,
    });
    const nowIso = new Date().toISOString();
    res.status(201).json({ topic: { id, ...result.value, createdAt: nowIso, updatedAt: nowIso } });
  })
);

adminRouter.put(
  '/topics/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid topic ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const existing = await cachedAdminListCollection<Topic>('topics', token);
    const current = existing.find((t) => t.id === id);
    if (!current) {
      res.status(404).json({ error: 'Topic not found.' });
      return;
    }
    const result = validateTopicInput(req.body ?? {}, existing, id);
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    await firestoreCommitDocument({
      collectionName: 'topics',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value, createdAt: current.createdAt },
    });
    await logAdminActivity({
      req,
      action: 'UPDATE_TOPIC',
      resourceType: 'topics',
      resourceId: id,
      summary: `Updated topic ${result.value.title}.`,
    });
    res.json({
      topic: {
        id,
        ...result.value,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

adminRouter.delete(
  '/topics/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid topic ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const [notes, pyqs, audio] = await Promise.all([
      firestoreListCollection<StudyNote>('notes', token),
      firestoreListCollection<PyqQuestion>('pyqs', token),
      firestoreListCollection<AudioContentItem>('audio_content', token),
    ]);
    const safety = checkSafeDeletion({
      resourceLabel: `topic ${id}`,
      dependentCounts: [
        { label: 'notes', count: notes.filter((n) => n.topicId === id).length },
        { label: 'PYQs', count: pyqs.filter((q) => q.topicId === id).length },
        { label: 'audio lessons', count: audio.filter((a) => a.topicId === id).length },
      ],
    });
    if (!safety.safe) {
      res.status(409).json({ error: safety.reason });
      return;
    }
    await firestoreDeleteDocument('topics', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_TOPIC',
      resourceType: 'topics',
      resourceId: id,
      summary: `Deleted topic ${id}.`,
    });
    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 8. Notes Management (Manual, PDF, DOCX, Text Lessons)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/notes',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const notes = await cachedAdminListCollection<StudyNote>('notes', token, { forceRefresh });
    res.json({ notes });
  })
);

adminRouter.post(
  '/notes',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const result = validateNoteInput(req.body ?? {});
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    const id = createSafeId('note', result.value.title);
    await firestoreCommitDocument({
      collectionName: 'notes',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value },
    });
    if (result.value.status === 'published') {
      if (result.value.documentAssetId) {
        await syncLinkedAssetStatus(result.value.documentAssetId, 'published', token);
      }
      emitCurriculumPublicationNotification({
        resourceType: 'notes',
        resourceId: id,
        title: result.value.title,
        boardId: result.value.boardId,
        classLevel: result.value.classLevel,
        streamId: result.value.streamId,
        subjectId: result.value.subjectId,
        chapterId: result.value.chapterId,
        publishedByUid: req.adminContext!.uid,
      });
    }
    await logAdminActivity({
      req,
      action: 'CREATE_NOTE',
      resourceType: 'notes',
      resourceId: id,
      summary: `Created ${result.value.contentType} note "${result.value.title}" (${result.value.status}).`,
    });
    const nowIso = new Date().toISOString();
    res.status(201).json({ note: { id, ...result.value, createdAt: nowIso, updatedAt: nowIso } });
  })
);

adminRouter.put(
  '/notes/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid note ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<StudyNote>('notes', id, token);
    if (!current) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    const result = validateNoteInput(req.body ?? {});
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    await firestoreCommitDocument({
      collectionName: 'notes',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value, createdAt: current.createdAt },
    });
    if (result.value.documentAssetId) {
      await syncLinkedAssetStatus(result.value.documentAssetId, result.value.status, token);
    }
    if (result.value.status === 'published' && current.status !== 'published') {
      emitCurriculumPublicationNotification({
        resourceType: 'notes',
        resourceId: id,
        title: result.value.title,
        boardId: result.value.boardId,
        classLevel: result.value.classLevel,
        streamId: result.value.streamId,
        subjectId: result.value.subjectId,
        chapterId: result.value.chapterId,
        publishedByUid: req.adminContext!.uid,
      });
    }
    await logAdminActivity({
      req,
      action: 'UPDATE_NOTE',
      resourceType: 'notes',
      resourceId: id,
      summary: `Updated note "${result.value.title}" (${result.value.status}).`,
    });
    res.json({
      note: {
        id,
        ...result.value,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

adminRouter.delete(
  '/notes/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid note ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    await firestoreDeleteDocument('notes', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_NOTE',
      resourceType: 'notes',
      resourceId: id,
      summary: `Deleted note ${id}.`,
    });
    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 8.1 PDF Study Documents & Gemini OCR Routes
// ---------------------------------------------------------------------------

adminRouter.post(
  '/ocr',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const { imageBase64, mimeType, pageNumber, languageHint } = req.body ?? {};
    if (!imageBase64 || !mimeType) {
      res.status(400).json({ error: 'imageBase64 and mimeType are required for OCR.' });
      return;
    }
    try {
      const result = await extractTextWithGeminiOcr({
        base64Data: imageBase64,
        mimeType,
        pageNumber: Number(pageNumber) || 1,
        languageHint: String(languageHint || ''),
      });
      res.json({
        readable: result.readable,
        detectedLanguage: result.detectedLanguage,
        extractedMarkdown: result.text,
        unreadableReason: result.note,
        model: result.model,
      });
    } catch (err: unknown) {
      const formatted = formatOcrError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  })
);

adminRouter.get(
  '/pdf-documents',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const pdfs = await cachedAdminListCollection<PdfDocument>('pdf_documents', token, {
      forceRefresh,
    });
    res.json({ pdfDocuments: pdfs });
  })
);

adminRouter.post(
  '/pdf-documents',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const result = validatePdfDocumentInput(req.body ?? {});
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    const id = createSafeId('pdfdoc', result.value.title);
    const pdfDocPayload = {
      id,
      ...result.value,
      pageCount: Number(req.body.pageCount) || 1,
      extractedText: typeof req.body.extractedText === 'string' ? req.body.extractedText : '',
      ocrPages: Array.isArray(req.body.ocrPages) ? req.body.ocrPages : [],
    };
    await firestoreCommitDocument({
      collectionName: 'pdf_documents',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: pdfDocPayload,
    });
    if (result.value.status === 'published') {
      if (result.value.pdfAssetId) {
        await syncLinkedAssetStatus(result.value.pdfAssetId, 'published', token);
      }
      emitCurriculumPublicationNotification({
        resourceType: 'pdf_documents',
        resourceId: id,
        title: result.value.title,
        boardId: result.value.boardId,
        classLevel: result.value.classLevel,
        streamId: result.value.streamId,
        subjectId: result.value.subjectId,
        chapterId: result.value.chapterId,
        publishedByUid: req.adminContext!.uid,
      });
    }
    await logAdminActivity({
      req,
      action: 'CREATE_PDF_DOCUMENT',
      resourceType: 'pdf_documents',
      resourceId: id,
      summary: `Created PDF study document "${result.value.title}" (${result.value.status}).`,
    });
    const nowIso = new Date().toISOString();
    res.status(201).json({ pdfDocument: { ...pdfDocPayload, createdAt: nowIso, updatedAt: nowIso } });
  })
);

adminRouter.put(
  '/pdf-documents/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid PDF document ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<PdfDocument>('pdf_documents', id, token);
    if (!current) {
      res.status(404).json({ error: 'PDF study document not found.' });
      return;
    }
    const result = validatePdfDocumentInput(req.body ?? {});
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    const pdfUpdatedPayload = {
      id,
      ...result.value,
      pageCount: Number(req.body.pageCount) || current.pageCount || 1,
      extractedText:
        typeof req.body.extractedText === 'string'
          ? req.body.extractedText
          : current.extractedText || '',
      ocrPages: Array.isArray(req.body.ocrPages) ? req.body.ocrPages : current.ocrPages || [],
      createdAt: current.createdAt,
    };
    await firestoreCommitDocument({
      collectionName: 'pdf_documents',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: pdfUpdatedPayload,
    });
    if (result.value.pdfAssetId) {
      await syncLinkedAssetStatus(result.value.pdfAssetId, result.value.status, token);
    }
    if (result.value.status === 'published' && current.status !== 'published') {
      emitCurriculumPublicationNotification({
        resourceType: 'pdf_documents',
        resourceId: id,
        title: result.value.title,
        boardId: result.value.boardId,
        classLevel: result.value.classLevel,
        streamId: result.value.streamId,
        subjectId: result.value.subjectId,
        chapterId: result.value.chapterId,
        publishedByUid: req.adminContext!.uid,
      });
    }
    await logAdminActivity({
      req,
      action: 'UPDATE_PDF_DOCUMENT',
      resourceType: 'pdf_documents',
      resourceId: id,
      summary: `Updated PDF study document "${result.value.title}" (${result.value.status}).`,
    });
    res.json({ pdfDocument: { ...pdfUpdatedPayload, updatedAt: new Date().toISOString() } });
  })
);

adminRouter.delete(
  '/pdf-documents/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid PDF document ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    await firestoreDeleteDocument('pdf_documents', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_PDF_DOCUMENT',
      resourceType: 'pdf_documents',
      resourceId: id,
      summary: `Deleted PDF study document ${id}.`,
    });
    res.json({ deleted: true, id });
  })
);


// ---------------------------------------------------------------------------
// 9. PYQ Management & Verification-Gated Import
// ---------------------------------------------------------------------------

adminRouter.get(
  '/pyqs',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const pyqs = await cachedAdminListCollection<PyqQuestion>('pyqs', token, { forceRefresh });
    res.json({ pyqs });
  })
);

adminRouter.get(
  '/pyqs/analytics',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const [boards, subjects, chapters, pyqs, papers, clusters] = await Promise.all([
      cachedAdminListCollection<EducationBoard>('boards', token, { forceRefresh }),
      cachedAdminListCollection<Subject>('subjects', token, { forceRefresh }),
      cachedAdminListCollection<Chapter>('chapters', token, { forceRefresh }),
      cachedAdminListCollection<PyqQuestion>('pyqs', token, { forceRefresh }),
      cachedAdminListCollection<QuestionPaper>('question_papers', token, { forceRefresh }),
      cachedAdminListCollection<RepeatedQuestionCluster>('repeated_questions', token, { forceRefresh }),
    ]);

    const boardIdFilter =
      typeof req.query.boardId === 'string' && isValidEntityId(req.query.boardId)
        ? req.query.boardId
        : '';

    const scopedPyqs = boardIdFilter ? pyqs.filter((q) => q.boardId === boardIdFilter) : pyqs;
    const scopedPapers = boardIdFilter ? papers.filter((p) => p.boardId === boardIdFilter) : papers;
    const scopedSubjectIds = new Set(subjects.filter((s) => !boardIdFilter || s.boardId === boardIdFilter).map((s) => s.id));
    const scopedClusters = clusters.filter((c) => scopedSubjectIds.has(c.subjectId));

    const summary = computeBoardPyqAnalytics({
      pyqs: scopedPyqs,
      papers: scopedPapers,
      clusters: scopedClusters,
      chapters,
      subjects,
    });

    const boardWindows = boards.map((b) => ({
      boardCode: b.code,
      boardName: b.name,
      ...computeBoardLatestFiveYears({
        boardId: b.id,
        papers: papers.filter((p) => p.verificationStatus === 'verified'),
        pyqs: pyqs.filter((q) => q.verificationStatus === 'verified'),
      }),
    }));

    res.json({ summary, boardWindows });
  })
);

adminRouter.post(
  '/pyqs',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const result = validatePyqInput(req.body ?? {});
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }

    if (req.body?.allowDuplicate !== true) {
      const existingPyqs = await firestoreListCollection<PyqQuestion>('pyqs', token);
      const duplicates = findDuplicatePyqMatches({
        candidateText: result.value.questionText,
        boardId: result.value.boardId,
        classLevel: result.value.classLevel,
        subjectId: result.value.subjectId,
        examYear: result.value.examYear,
        existingPyqs,
      });
      if (duplicates.length > 0) {
        res.status(409).json({
          error: `Potential ${duplicates[0].matchType.replace('_', ' ')} detected (${Math.round(duplicates[0].similarityScore * 100)}% match with ${duplicates[0].examYear} PYQ). Review existing questions or enable duplicate override if distinct.`,
          duplicates,
        });
        return;
      }
    }

    const id = createSafeId('pyq', `${result.value.examYear}`);
    await firestoreCommitDocument({
      collectionName: 'pyqs',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value },
    });
    if (result.value.status === 'published') {
      if (result.value.questionImageAssetId) {
        await syncLinkedAssetStatus(result.value.questionImageAssetId, 'published', token);
      }
      emitCurriculumPublicationNotification({
        resourceType: 'pyqs',
        resourceId: id,
        title: `${result.value.examYear} PYQ: ${result.value.questionText.slice(0, 90)}`,
        boardId: result.value.boardId,
        classLevel: result.value.classLevel,
        streamId: result.value.streamId,
        subjectId: result.value.subjectId,
        chapterId: result.value.chapterId,
        publishedByUid: req.adminContext!.uid,
      });
    }
    await logAdminActivity({
      req,
      action: 'CREATE_PYQ',
      resourceType: 'pyqs',
      resourceId: id,
      summary: `Added ${result.value.examYear} PYQ (${result.value.verificationStatus}).`,
    });
    const nowIso = new Date().toISOString();
    res.status(201).json({ pyq: { id, ...result.value, createdAt: nowIso, updatedAt: nowIso } });
  })
);

adminRouter.post(
  '/pyqs/import',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const boardId = typeof req.body?.boardId === 'string' ? req.body.boardId.trim() : '';
    const classLevel = Number(req.body?.classLevel);
    const streamId = typeof req.body?.streamId === 'string' ? req.body.streamId.trim() : '';
    const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
    const chapterId = typeof req.body?.chapterId === 'string' ? req.body.chapterId.trim() : '';
    const examYear = Number(req.body?.examYear);
    const examName = typeof req.body?.examName === 'string' ? req.body.examName.trim().slice(0, 120) : '';
    const language = typeof req.body?.language === 'string' ? req.body.language.trim().slice(0, 32) : 'English';
    const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText : '';
    const allowDuplicate = req.body?.allowDuplicate === true;

    if (
      !isValidEntityId(boardId) ||
      !isValidEntityId(streamId) ||
      !isValidEntityId(subjectId) ||
      !isValidEntityId(chapterId) ||
      !isAllowedClassLevel(classLevel) ||
      !Number.isInteger(examYear)
    ) {
      res.status(400).json({ error: 'Valid board, Class (10/12), stream, subject, chapter, and exam year are required.' });
      return;
    }

    const candidates = parsePyqImportCandidates(rawText);
    if (candidates.length === 0) {
      res.status(400).json({ error: 'No valid questions found in import content.' });
      return;
    }

    const existingPyqs = await firestoreListCollection<PyqQuestion>('pyqs', token);
    const createdIds: string[] = [];
    let skippedDuplicateCount = 0;

    for (const item of candidates) {
      if (!allowDuplicate) {
        const dup = findDuplicatePyqMatches({
          candidateText: item.questionText,
          boardId,
          classLevel,
          subjectId,
          examYear,
          existingPyqs,
        });
        if (dup.length > 0) {
          skippedDuplicateCount += 1;
          continue;
        }
      }

      const id = createSafeId('pyq', `${examYear}`);
      await firestoreCommitDocument({
        collectionName: 'pyqs',
        docId: id,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken: token,
        data: {
          id,
          boardId,
          classLevel,
          streamId,
          subjectId,
          chapterId,
          topicId: '',
          examYear,
          examName,
          paperSetCode: 'IMPORT',
          language: language || 'English',
          questionText: item.questionText,
          questionFormat: 'short_answer',
          marks: item.marks,
          answerText: item.answerText,
          explanationText: item.explanationText,
          difficulty: 'medium',
          sourceType: 'document_import',
          verificationStatus: 'pending_review',
          status: 'draft',
        },
      });
      createdIds.push(id);
      existingPyqs.push({
        id,
        boardId,
        classLevel: classLevel as 10 | 12,
        streamId,
        subjectId,
        chapterId,
        topicId: '',
        examYear,
        paperSetCode: 'IMPORT',
        questionText: item.questionText,
        questionFormat: 'short_answer',
        marks: item.marks,
        answerText: item.answerText,
        explanationText: item.explanationText,
        difficulty: 'medium',
        verificationStatus: 'pending_review',
        audioContentId: null,
        isImportant: false,
      });
    }

    if (createdIds.length > 0) {
      await logAdminActivity({
        req,
        action: 'IMPORT_PYQS',
        resourceType: 'pyqs',
        resourceId: createdIds[0],
        summary: `Imported ${createdIds.length} unverified PYQ drafts (${skippedDuplicateCount} duplicates skipped).`,
      });
    }

    res.status(201).json({
      importedCount: createdIds.length,
      skippedDuplicateCount,
      createdIds,
    });
  })
);

adminRouter.post(
  '/pyqs/extract-from-paper',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const paperId = typeof req.body?.paperId === 'string' ? req.body.paperId.trim() : '';
    const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText : '';
    const defaultChapterId =
      typeof req.body?.defaultChapterId === 'string' ? req.body.defaultChapterId.trim() : '';
    const allowDuplicate = req.body?.allowDuplicate === true;

    if (!isValidEntityId(paperId)) {
      res.status(400).json({ error: 'Valid question paper ID is required.' });
      return;
    }

    const paper = await firestoreGetDocument<QuestionPaper>('question_papers', paperId, token);
    if (!paper) {
      res.status(404).json({ error: 'Question paper not found.' });
      return;
    }

    const [boards, subjects, chapters, existingPyqs] = await Promise.all([
      firestoreListCollection<EducationBoard>('boards', token),
      firestoreListCollection<Subject>('subjects', token),
      firestoreListCollection<Chapter>('chapters', token),
      firestoreListCollection<PyqQuestion>('pyqs', token),
    ]);

    const subjectChapters = chapters
      .filter((c) => c.subjectId === paper.subjectId)
      .sort((a, b) => a.chapterNumber - b.chapterNumber);

    const fallbackChapter =
      (defaultChapterId && subjectChapters.find((c) => c.id === defaultChapterId)) ||
      subjectChapters[0];

    if (!fallbackChapter) {
      res.status(400).json({
        error: 'Create at least one chapter under this paper’s subject before extracting PYQ drafts.',
      });
      return;
    }

    const board = boards.find((b) => b.id === paper.boardId);
    const subject = subjects.find((s) => s.id === paper.subjectId);

    let extraction;
    try {
      extraction = await extractPyqsFromPaperTextWithGemini({
        paperText: rawText,
        boardName: board?.name || paper.boardId,
        classLevel: paper.classLevel,
        subjectName: subject?.name || paper.subjectId,
        examYear: paper.examYear,
        languageHint: paper.language,
      });
    } catch (err: unknown) {
      const formatted = formatOcrError(err);
      res.status(formatted.status).json({ error: formatted.message });
      return;
    }

    const createdIds: string[] = [];
    let skippedDuplicateCount = 0;

    for (const candidate of extraction.candidates) {
      if (!allowDuplicate) {
        const dup = findDuplicatePyqMatches({
          candidateText: candidate.questionText,
          boardId: paper.boardId,
          classLevel: paper.classLevel,
          subjectId: paper.subjectId,
          examYear: paper.examYear,
          existingPyqs,
        });
        if (dup.length > 0) {
          skippedDuplicateCount += 1;
          continue;
        }
      }

      const hintLower = candidate.chapterHint.toLowerCase();
      const matchedChapter =
        (hintLower &&
          subjectChapters.find((ch) => ch.title.toLowerCase().includes(hintLower))) ||
        fallbackChapter;

      const id = createSafeId('pyq', `${paper.examYear}-ocr`);
      await firestoreCommitDocument({
        collectionName: 'pyqs',
        docId: id,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken: token,
        data: {
          id,
          boardId: paper.boardId,
          classLevel: paper.classLevel,
          streamId: paper.streamId,
          subjectId: paper.subjectId,
          chapterId: matchedChapter.id,
          topicId: '',
          examYear: paper.examYear,
          examName: paper.examName || paper.title.slice(0, 120),
          paperSetCode: paper.examName ? paper.examName.slice(0, 64) : 'PAPER-EXTRACT',
          language: candidate.language || paper.language || 'English',
          questionText: candidate.questionText,
          questionFormat: candidate.questionFormat,
          options: candidate.options,
          correctOptionIndex:
            candidate.correctOptionIndex !== null ? candidate.correctOptionIndex : -1,
          marks: candidate.marks,
          answerText: candidate.answerText,
          explanationText: candidate.explanationText,
          difficulty: candidate.difficulty,
          sourcePaperId: paper.id,
          sourceType: 'ocr_extracted',
          verificationStatus: 'pending_review',
          status: 'draft',
        },
      });
      createdIds.push(id);
      existingPyqs.push({
        id,
        boardId: paper.boardId,
        classLevel: paper.classLevel,
        streamId: paper.streamId,
        subjectId: paper.subjectId,
        chapterId: matchedChapter.id,
        topicId: '',
        examYear: paper.examYear,
        paperSetCode: 'PAPER-EXTRACT',
        questionText: candidate.questionText,
        questionFormat: candidate.questionFormat,
        marks: candidate.marks,
        answerText: candidate.answerText,
        explanationText: candidate.explanationText,
        difficulty: candidate.difficulty,
        verificationStatus: 'pending_review',
        audioContentId: null,
        isImportant: false,
      });
    }

    await firestoreCommitDocument({
      collectionName: 'question_papers',
      docId: paper.id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: {
        ...paper,
        extractedDraftCount: (paper.extractedDraftCount ?? 0) + createdIds.length,
      },
    });

    await logAdminActivity({
      req,
      action: 'EXTRACT_PYQS_FROM_PAPER',
      resourceType: 'question_papers',
      resourceId: paper.id,
      summary: `Extracted ${createdIds.length} unverified PYQ drafts from "${paper.title}" (${skippedDuplicateCount} duplicates skipped).`,
    });

    res.status(201).json({
      extractedCount: createdIds.length,
      skippedDuplicateCount,
      createdIds,
      model: extraction.model,
    });
  })
);

adminRouter.put(
  '/pyqs/:id',
  requireAdminPermission(
    (r) => canWriteCurriculumAndContent(r) || canVerifyContent(r),
    'You do not have permission to edit or verify PYQs.'
  ),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid PYQ ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<PyqQuestion>('pyqs', id, token);
    if (!current) {
      res.status(404).json({ error: 'PYQ not found.' });
      return;
    }
    const result = validatePyqInput(req.body ?? {});
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    await firestoreCommitDocument({
      collectionName: 'pyqs',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value, createdAt: current.createdAt },
    });
    if (result.value.status === 'published' && result.value.questionImageAssetId) {
      await syncLinkedAssetStatus(result.value.questionImageAssetId, 'published', token);
    }
    await logAdminActivity({
      req,
      action: 'UPDATE_PYQ',
      resourceType: 'pyqs',
      resourceId: id,
      summary: `Updated PYQ (${result.value.verificationStatus} / ${result.value.status}).`,
    });
    res.json({
      pyq: {
        id,
        ...result.value,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

adminRouter.delete(
  '/pyqs/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid PYQ ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    await firestoreDeleteDocument('pyqs', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_PYQ',
      resourceType: 'pyqs',
      resourceId: id,
      summary: `Deleted PYQ ${id}.`,
    });
    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 10. Question Paper Management (PDF Upload + Preview + Verification Gate)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/question-papers',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const papers = await cachedAdminListCollection<QuestionPaper>('question_papers', token, {
      forceRefresh,
    });
    res.json({ papers });
  })
);

adminRouter.post(
  '/question-papers',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const result = validateQuestionPaperInput(req.body ?? {});
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    const id = createSafeId('paper', `${result.value.examYear}-${result.value.title}`);
    await firestoreCommitDocument({
      collectionName: 'question_papers',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value },
    });
    if (result.value.status === 'published') {
      await syncLinkedAssetStatus(result.value.pdfAssetId, 'published', token);
      emitCurriculumPublicationNotification({
        resourceType: 'question_papers',
        resourceId: id,
        title: `${result.value.title} (${result.value.examYear})`,
        boardId: result.value.boardId,
        classLevel: result.value.classLevel,
        streamId: result.value.streamId,
        subjectId: result.value.subjectId,
        publishedByUid: req.adminContext!.uid,
      });
    }
    await logAdminActivity({
      req,
      action: 'CREATE_QUESTION_PAPER',
      resourceType: 'question_papers',
      resourceId: id,
      summary: `Uploaded question paper "${result.value.title}" (${result.value.examYear}).`,
    });
    const nowIso = new Date().toISOString();
    res.status(201).json({ paper: { id, ...result.value, createdAt: nowIso, updatedAt: nowIso } });
  })
);

adminRouter.put(
  '/question-papers/:id',
  requireAdminPermission(
    (r) => canWriteCurriculumAndContent(r) || canVerifyContent(r),
    'You do not have permission to edit or verify question papers.'
  ),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid paper ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<QuestionPaper>('question_papers', id, token);
    if (!current) {
      res.status(404).json({ error: 'Question paper not found.' });
      return;
    }
    const result = validateQuestionPaperInput(req.body ?? {});
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }
    await firestoreCommitDocument({
      collectionName: 'question_papers',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value, createdAt: current.createdAt },
    });
    await syncLinkedAssetStatus(result.value.pdfAssetId, result.value.status, token);
    if (result.value.status === 'published' && current.status !== 'published') {
      emitCurriculumPublicationNotification({
        resourceType: 'question_papers',
        resourceId: id,
        title: `${result.value.title} (${result.value.examYear})`,
        boardId: result.value.boardId,
        classLevel: result.value.classLevel,
        streamId: result.value.streamId,
        subjectId: result.value.subjectId,
        publishedByUid: req.adminContext!.uid,
      });
    }
    await logAdminActivity({
      req,
      action: 'UPDATE_QUESTION_PAPER',
      resourceType: 'question_papers',
      resourceId: id,
      summary: `Updated paper "${result.value.title}" (${result.value.verificationStatus} / ${result.value.status}).`,
    });
    res.json({
      paper: {
        id,
        ...result.value,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

adminRouter.delete(
  '/question-papers/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid paper ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    await firestoreDeleteDocument('question_papers', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_QUESTION_PAPER',
      resourceType: 'question_papers',
      resourceId: id,
      summary: `Deleted question paper ${id}.`,
    });
    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 11. Repeated Question Management (Zero Fabricated Repeat Counts)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/repeated-questions',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const clusters = await cachedAdminListCollection<RepeatedQuestionCluster>(
      'repeated_questions',
      token,
      { forceRefresh }
    );
    res.json({ clusters });
  })
);

adminRouter.post(
  '/repeated-questions/analyze',
  requireAdminPermission(
    (r) => canWriteCurriculumAndContent(r) || canVerifyContent(r),
    'You do not have permission to analyze repeated questions.'
  ),
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
    if (!isValidEntityId(subjectId)) {
      res.status(400).json({ error: 'Valid subjectId is required.' });
      return;
    }

    const [subjects, allPyqs] = await Promise.all([
      firestoreListCollection<Subject>('subjects', token),
      firestoreListCollection<PyqQuestion>('pyqs', token),
    ]);

    const subject = subjects.find((s) => s.id === subjectId);
    const verifiedSubjectPyqs = allPyqs.filter(
      (q) => q.subjectId === subjectId && q.verificationStatus === 'verified'
    );

    if (verifiedSubjectPyqs.length < 2) {
      res.status(400).json({
        error: 'At least 2 verified PYQs in this subject are required before clustering.',
      });
      return;
    }

    try {
      const result = await suggestRepeatedQuestionGroupsWithGemini({
        subjectName: subject ? `${subject.name} (Class ${subject.classLevel})` : subjectId,
        pyqs: verifiedSubjectPyqs.map((q) => ({
          id: q.id,
          examYear: q.examYear,
          marks: q.marks,
          chapterId: q.chapterId,
          questionText: q.questionText,
        })),
      });
      res.json({
        subjectId,
        suggestions: result.suggestions,
        model: result.model,
      });
    } catch (err: unknown) {
      const formatted = formatOcrError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  })
);

adminRouter.post(
  '/repeated-questions',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
    const chapterId = typeof req.body?.chapterId === 'string' ? req.body.chapterId.trim() : '';
    const category: PyqRepetitionCategory =
      req.body?.category === 'similar_wording' || req.body?.category === 'repeated_concept'
        ? req.body.category
        : 'exact_repeat';
    const canonicalConceptTitle =
      typeof req.body?.canonicalConceptTitle === 'string' ? req.body.canonicalConceptTitle : '';
    const linkedPyqIds = Array.isArray(req.body?.linkedPyqIds)
      ? (req.body.linkedPyqIds as unknown[]).filter((x): x is string => isValidEntityId(x))
      : [];
    const verificationStatus = isVerificationStatus(req.body?.verificationStatus)
      ? req.body.verificationStatus
      : 'pending_review';
    const reviewerNotes = typeof req.body?.reviewerNotes === 'string' ? req.body.reviewerNotes : '';
    const status = isPublishStatus(req.body?.status) ? req.body.status : 'draft';
    const aiSuggested = req.body?.aiSuggested === true;

    const allPyqs = await firestoreListCollection<PyqQuestion>('pyqs', token);
    const linkedPyqs = allPyqs.filter((q) => linkedPyqIds.includes(q.id));

    const result = computeClusterFromLinkedPyqs({
      subjectId,
      chapterId,
      category,
      canonicalConceptTitle,
      linkedPyqs,
      verificationStatus,
      reviewerNotes,
      status,
    });
    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }

    const id = createSafeId('rep', result.value.canonicalConceptTitle);
    await firestoreCommitDocument({
      collectionName: 'repeated_questions',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: { id, ...result.value, aiSuggested },
    });

    await logAdminActivity({
      req,
      action: 'CREATE_REPEATED_CLUSTER',
      resourceType: 'repeated_questions',
      resourceId: id,
      summary: `Created ${result.value.category} cluster (${result.value.appearanceCount} verified appearances).`,
    });

    const nowIso = new Date().toISOString();
    res.status(201).json({
      cluster: { id, ...result.value, aiSuggested, createdAt: nowIso, updatedAt: nowIso },
    });
  })
);

adminRouter.put(
  '/repeated-questions/:id',
  requireAdminPermission(
    (r) => canWriteCurriculumAndContent(r) || canVerifyContent(r),
    'You do not have permission to edit or verify repeated question clusters.'
  ),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid cluster ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<RepeatedQuestionCluster>(
      'repeated_questions',
      id,
      token
    );
    if (!current) {
      res.status(404).json({ error: 'Repeated cluster not found.' });
      return;
    }

    const linkedPyqIds = Array.isArray(req.body?.linkedPyqIds)
      ? (req.body.linkedPyqIds as unknown[]).filter((x): x is string => isValidEntityId(x))
      : current.linkedPyqIds;
    const allPyqs = await firestoreListCollection<PyqQuestion>('pyqs', token);
    const linkedPyqs = allPyqs.filter((q) => linkedPyqIds.includes(q.id));

    const category: PyqRepetitionCategory =
      req.body?.category === 'similar_wording' ||
      req.body?.category === 'repeated_concept' ||
      req.body?.category === 'exact_repeat'
        ? req.body.category
        : current.category;

    const result = computeClusterFromLinkedPyqs({
      subjectId: typeof req.body?.subjectId === 'string' ? req.body.subjectId : current.subjectId,
      chapterId: typeof req.body?.chapterId === 'string' ? req.body.chapterId : current.chapterId ?? '',
      category,
      canonicalConceptTitle:
        typeof req.body?.canonicalConceptTitle === 'string'
          ? req.body.canonicalConceptTitle
          : current.canonicalConceptTitle,
      linkedPyqs,
      verificationStatus: isVerificationStatus(req.body?.verificationStatus)
        ? req.body.verificationStatus
        : current.verificationStatus ?? 'pending_review',
      reviewerNotes:
        typeof req.body?.reviewerNotes === 'string' ? req.body.reviewerNotes : current.reviewerNotes,
      status: isPublishStatus(req.body?.status) ? req.body.status : current.status ?? 'draft',
    });

    if (!result.ok || !result.value) {
      res.status(400).json({ error: result.errors.join(' ') });
      return;
    }

    await firestoreCommitDocument({
      collectionName: 'repeated_questions',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: {
        id,
        ...result.value,
        aiSuggested:
          typeof req.body?.aiSuggested === 'boolean'
            ? req.body.aiSuggested
            : Boolean(current.aiSuggested),
        createdAt: current.createdAt,
      },
    });

    await logAdminActivity({
      req,
      action: 'UPDATE_REPEATED_CLUSTER',
      resourceType: 'repeated_questions',
      resourceId: id,
      summary: `Updated cluster "${result.value.canonicalConceptTitle}" (${result.value.verificationStatus}).`,
    });

    res.json({
      cluster: {
        id,
        ...result.value,
        aiSuggested:
          typeof req.body?.aiSuggested === 'boolean'
            ? req.body.aiSuggested
            : Boolean(current.aiSuggested),
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

adminRouter.delete(
  '/repeated-questions/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid cluster ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    await firestoreDeleteDocument('repeated_questions', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_REPEATED_CLUSTER',
      resourceType: 'repeated_questions',
      resourceId: id,
      summary: `Deleted repeated cluster ${id}.`,
    });
    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 12. Audio Content Management (Shared Playback System Compatible)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/audio',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const audioLessons = await cachedAdminListCollection<AudioContentItem>('audio_content', token, {
      forceRefresh,
    });
    res.json({ audioLessons });
  })
);

adminRouter.post(
  '/audio',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const boardId = typeof req.body?.boardId === 'string' ? req.body.boardId.trim() : '';
    const classLevel = Number(req.body?.classLevel);
    const streamId = typeof req.body?.streamId === 'string' ? req.body.streamId.trim() : '';
    const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
    const chapterId = typeof req.body?.chapterId === 'string' ? req.body.chapterId.trim() : '';
    const topicId = typeof req.body?.topicId === 'string' ? req.body.topicId.trim() : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const languageCode = typeof req.body?.languageCode === 'string' ? req.body.languageCode.trim() : 'en-IN';
    const audioAssetId = typeof req.body?.audioAssetId === 'string' ? req.body.audioAssetId.trim() : '';
    const durationSeconds = Math.max(0, Math.min(36000, Math.round(Number(req.body?.durationSeconds) || 0)));
    const transcriptText = typeof req.body?.transcriptText === 'string' ? req.body.transcriptText.trim() : '';
    const status = isPublishStatus(req.body?.status) ? req.body.status : 'draft';

    if (
      !isValidEntityId(boardId) ||
      !isAllowedClassLevel(classLevel) ||
      !isValidEntityId(streamId) ||
      !isValidEntityId(subjectId) ||
      !isValidEntityId(chapterId) ||
      title.length < 2
    ) {
      res.status(400).json({ error: 'Board, Class (10/12), stream, subject, chapter, and title are required.' });
      return;
    }

    if (!audioAssetId && !transcriptText) {
      res.status(400).json({ error: 'Upload an audio file or provide an accessible transcript.' });
      return;
    }

    const id = createSafeId('aud', title);
    const audioPayload = {
      id,
      boardId,
      classLevel,
      streamId,
      subjectId,
      chapterId,
      topicId: topicId.slice(0, 128),
      title: title.slice(0, 240),
      description: description.slice(0, 1200),
      languageCode: languageCode.slice(0, 32),
      audioAssetId: audioAssetId.slice(0, 128),
      durationSeconds,
      transcriptText: transcriptText.slice(0, 40000),
      status,
    };
    await firestoreCommitDocument({
      collectionName: 'audio_content',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: audioPayload,
    });
    if (status === 'published') {
      if (audioAssetId) {
        await syncLinkedAssetStatus(audioAssetId, 'published', token);
      }
      emitCurriculumPublicationNotification({
        resourceType: 'audio_content',
        resourceId: id,
        title,
        boardId,
        classLevel,
        streamId,
        subjectId,
        chapterId,
        publishedByUid: req.adminContext!.uid,
      });
    }

    await logAdminActivity({
      req,
      action: 'CREATE_AUDIO',
      resourceType: 'audio_content',
      resourceId: id,
      summary: `Created audio lesson "${title}" (${languageCode}).`,
    });

    const nowIso = new Date().toISOString();
    res.status(201).json({ audio: { ...audioPayload, createdAt: nowIso, updatedAt: nowIso } });
  })
);

adminRouter.put(
  '/audio/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid audio ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<AudioContentItem & { createdAt?: string }>(
      'audio_content',
      id,
      token
    );
    if (!current) {
      res.status(404).json({ error: 'Audio lesson not found.' });
      return;
    }

    const nextStatus = isPublishStatus(req.body?.status) ? req.body.status : current.status;
    const nextAudioAssetId =
      typeof req.body?.audioAssetId === 'string' ? req.body.audioAssetId.trim() : current.audioAssetId ?? '';

    const updatedAudioPayload = {
      id,
      boardId: typeof req.body?.boardId === 'string' ? req.body.boardId : current.boardId ?? '',
      classLevel: isAllowedClassLevel(Number(req.body?.classLevel))
        ? Number(req.body.classLevel)
        : current.classLevel ?? 12,
      streamId: typeof req.body?.streamId === 'string' ? req.body.streamId : current.streamId ?? '',
      subjectId: typeof req.body?.subjectId === 'string' ? req.body.subjectId : current.subjectId ?? '',
      chapterId: typeof req.body?.chapterId === 'string' ? req.body.chapterId : current.chapterId ?? '',
      topicId: typeof req.body?.topicId === 'string' ? req.body.topicId : current.topicId ?? '',
      title: typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 240) : current.title,
      description:
        typeof req.body?.description === 'string'
          ? req.body.description.trim().slice(0, 1200)
          : current.description ?? '',
      languageCode:
        typeof req.body?.languageCode === 'string' ? req.body.languageCode : current.languageCode,
      audioAssetId: nextAudioAssetId,
      durationSeconds: Math.max(
        0,
        Math.min(36000, Math.round(Number(req.body?.durationSeconds ?? current.durationSeconds) || 0))
      ),
      transcriptText:
        typeof req.body?.transcriptText === 'string'
          ? req.body.transcriptText.slice(0, 40000)
          : current.transcriptText,
      status: nextStatus,
      createdAt: current.createdAt,
    };

    await firestoreCommitDocument({
      collectionName: 'audio_content',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: updatedAudioPayload,
    });
    if (nextAudioAssetId) {
      await syncLinkedAssetStatus(nextAudioAssetId, nextStatus, token);
    }

    await logAdminActivity({
      req,
      action: 'UPDATE_AUDIO',
      resourceType: 'audio_content',
      resourceId: id,
      summary: `Updated audio lesson ${id} (${nextStatus}).`,
    });

    res.json({ audio: { ...updatedAudioPayload, updatedAt: new Date().toISOString() } });
  })
);

adminRouter.delete(
  '/audio/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid audio ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    await firestoreDeleteDocument('audio_content', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_AUDIO',
      resourceType: 'audio_content',
      resourceId: id,
      summary: `Deleted audio lesson ${id}.`,
    });
    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 13. Unified Study Material Publishing Workflow
// ---------------------------------------------------------------------------

adminRouter.post(
  '/publishing/:resourceType/:id',
  asyncHandler(async (req, res) => {
    const role = req.adminContext!.role;
    const { resourceType, id } = req.params;
    if (!PUBLISHABLE_COLLECTIONS.has(resourceType) || !isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid publishable resource type or ID.' });
      return;
    }

    const nextStatus = req.body?.status;
    if (!isPublishStatus(nextStatus)) {
      res.status(400).json({
        error: `Status must be one of: ${ALLOWED_PUBLISH_STATUSES.join(', ')}.`,
      });
      return;
    }

    if ((nextStatus === 'published' || nextStatus === 'archived') && !canPublishContent(role)) {
      res.status(403).json({
        error: 'Reviewers can verify content, while Content Managers or Admins publish to students.',
      });
      return;
    }

    if (!canWriteCurriculumAndContent(role)) {
      if (!canVerifyContent(role) || !REVIEWER_VERIFIABLE_COLLECTIONS.has(resourceType)) {
        res.status(403).json({
          error: 'Your reviewer role can only verify notes, PDFs, PYQs, papers, and repeated clusters.',
        });
        return;
      }
    }

    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<Record<string, unknown>>(resourceType, id, token);
    if (!current) {
      res.status(404).json({ error: 'Record not found.' });
      return;
    }

    const nextVerification = isVerificationStatus(req.body?.verificationStatus)
      ? req.body.verificationStatus
      : isVerificationStatus(current.verificationStatus)
      ? current.verificationStatus
      : undefined;

    if (VERIFICATION_GATED_COLLECTIONS.has(resourceType) && nextVerification) {
      const check = canPublishVerificationGatedItem({
        targetStatus: nextStatus,
        verificationStatus: nextVerification,
      });
      if (!check.allowed) {
        res.status(400).json({ error: check.reason });
        return;
      }
    }

    const updatedData: Record<string, unknown> = {
      ...current,
      status: nextStatus,
    };
    if (nextVerification) {
      updatedData.verificationStatus = nextVerification;
    }

    await firestoreCommitDocument({
      collectionName: resourceType,
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: updatedData,
    });

    // Propagate published state to attached asset IDs
    for (const assetField of ['iconAssetId', 'documentAssetId', 'pdfAssetId', 'audioAssetId']) {
      const val = updatedData[assetField];
      if (typeof val === 'string' && val) {
        await syncLinkedAssetStatus(val, nextStatus, token);
      }
    }

    if (
      nextStatus === 'published' &&
      current.status !== 'published' &&
      (resourceType === 'notes' ||
        resourceType === 'pdf_documents' ||
        resourceType === 'question_papers' ||
        resourceType === 'pyqs' ||
        resourceType === 'audio_content' ||
        resourceType === 'tests')
    ) {
      const titleText =
        typeof updatedData.title === 'string'
          ? updatedData.title
          : typeof updatedData.questionText === 'string'
          ? updatedData.questionText.slice(0, 90)
          : `${resourceType} item`;
      emitCurriculumPublicationNotification({
        resourceType,
        resourceId: id,
        title: titleText,
        boardId: typeof updatedData.boardId === 'string' ? updatedData.boardId : undefined,
        classLevel: typeof updatedData.classLevel === 'number' ? updatedData.classLevel : undefined,
        streamId: typeof updatedData.streamId === 'string' ? updatedData.streamId : undefined,
        subjectId: typeof updatedData.subjectId === 'string' ? updatedData.subjectId : undefined,
        chapterId: typeof updatedData.chapterId === 'string' ? updatedData.chapterId : undefined,
        publishedByUid: req.adminContext!.uid,
      });
    }

    await logAdminActivity({
      req,
      action: 'TRANSITION_STATUS',
      resourceType,
      resourceId: id,
      summary: `Set ${resourceType}/${id} status to ${nextStatus}${
        nextVerification ? ` (verification: ${nextVerification})` : ''
      }.`,
    });

    res.json({ record: { ...updatedData, updatedAt: new Date().toISOString() } });
  })
);

// ---------------------------------------------------------------------------
// 14. Student Management (Never exposes credentials/passwords)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/students',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const [students, progress] = await Promise.all([
      cachedAdminListCollection<StudentAccountRecord>('students', token, { forceRefresh }),
      cachedAdminListCollection<StudentProgressRecord>('student_progress', token, { forceRefresh }),
    ]);

    const enriched = students.map((st) => {
      const records = progress.filter((p) => p.studentId === st.uid);
      return {
        uid: st.uid,
        fullName: st.fullName,
        email: st.email,
        preferredMode: st.preferredMode,
        boardId: st.boardId,
        classLevel: st.classLevel,
        streamId: st.streamId,
        accountStatus: st.accountStatus,
        createdAt: st.createdAt,
        updatedAt: st.updatedAt,
        progressSummary: {
          chaptersTracked: records.length,
          completedNotesCount: records.reduce((sum, r) => sum + (r.completedNotesCount || 0), 0),
          completedPyqCount: records.reduce((sum, r) => sum + (r.completedPyqCount || 0), 0),
        },
      };
    });

    res.json({ students: enriched });
  })
);

adminRouter.get(
  '/students/aggregate-progress',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const [students, progress, attempts] = await Promise.all([
      cachedAdminListCollection<StudentAccountRecord>('students', token, { forceRefresh }).catch(
        () => [] as StudentAccountRecord[]
      ),
      cachedAdminListCollection<StudentProgressRecord>('student_progress', token, {
        forceRefresh,
      }).catch(() => [] as StudentProgressRecord[]),
      cachedAdminListCollection<TestAttempt>('test_attempts', token, { forceRefresh }).catch(
        () => [] as TestAttempt[]
      ),
    ]);

    const historyEvents = await listAllExtendedHistoryEventsForAdminAsync(token);
    const report = computeAdminAggregateStudentReport({
      students,
      progressRecords: progress,
      attempts,
      historyEvents,
    });

    res.json({ report });
  })
);

adminRouter.patch(
  '/students/:uid/status',
  requireStudentControl,
  asyncHandler(async (req, res) => {
    const uid = req.params.uid;
    const accountStatus = req.body?.accountStatus;
    if (!isValidEntityId(uid) || (accountStatus !== 'active' && accountStatus !== 'suspended')) {
      res.status(400).json({ error: 'Valid student uid and accountStatus (active|suspended) are required.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<StudentAccountRecord>('students', uid, token);
    if (!current) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }

    await firestoreCommitDocument({
      collectionName: 'students',
      docId: uid,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: {
        ...current,
        accountStatus,
      },
    });

    await logAdminActivity({
      req,
      action: accountStatus === 'suspended' ? 'SUSPEND_STUDENT' : 'REACTIVATE_STUDENT',
      resourceType: 'students',
      resourceId: uid,
      summary: `Set student ${current.email} status to ${accountStatus}.`,
    });

    res.json({
      student: {
        ...current,
        accountStatus,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

// ---------------------------------------------------------------------------
// 15. Secure File Upload & Storage Management (PDF, DOCX, Audio, Icon, Image)
// ---------------------------------------------------------------------------

import {
  buildCloudinaryDeliveryCandidates,
  createSignedCloudinaryUploadPayload,
  deleteFromCloudinary,
  getCloudinaryStatus,
  isCloudinaryConfigured,
  pingCloudinaryConnection,
  probeCloudinaryDelivery,
  uploadBufferToCloudinary,
} from '../services/cloudinaryService.ts';
import {
  getGroqStatus,
  testGroqConnection,
} from '../services/groqAiService.ts';
import {
  getPrimaryAiProvider,
  isAnyAiConfigured,
} from '../services/aiTeacherService.ts';

function normalizeAssetSyllabusMetadata(body: Record<string, unknown>) {
  const rawClass = Number(body.classLevel);
  const classLevel = rawClass === 10 || rawClass === 12 ? (rawClass as 10 | 12) : undefined;
  const accessLevel: 'public' | 'authenticated' =
    body.accessLevel === 'authenticated' ? 'authenticated' : 'public';
  return {
    title: typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 160) : undefined,
    accessLevel,
    boardId: typeof body.boardId === 'string' && body.boardId.trim() ? body.boardId.trim().slice(0, 100) : undefined,
    classLevel,
    streamId: typeof body.streamId === 'string' && body.streamId.trim() ? body.streamId.trim().slice(0, 100) : undefined,
    subjectId: typeof body.subjectId === 'string' && body.subjectId.trim() ? body.subjectId.trim().slice(0, 100) : undefined,
    chapterId: typeof body.chapterId === 'string' && body.chapterId.trim() ? body.chapterId.trim().slice(0, 100) : undefined,
    topicId: typeof body.topicId === 'string' && body.topicId.trim() ? body.topicId.trim().slice(0, 100) : undefined,
    studyCategory:
      typeof body.studyCategory === 'string' && body.studyCategory.trim()
        ? body.studyCategory.trim().slice(0, 60)
        : undefined,
  };
}

const ALLOWED_ASSET_KINDS: readonly UploadAssetKind[] = [
  'pdf',
  'docx',
  'audio',
  'video',
  'icon',
  'image',
];

adminRouter.get(
  '/assets',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const assets = await cachedAdminListCollection<UploadedAssetRecord>('uploaded_assets', token, {
      forceRefresh,
    });
    const sorted = [...assets].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    res.json({ assets: sorted });
  })
);

adminRouter.post(
  '/cloudinary/signature',
  requireMediaAssetUpload,
  asyncHandler(async (req, res) => {
    if (!isCloudinaryConfigured()) {
      res.status(503).json({
        error: 'Cloudinary is not configured on the server. Using local/Firestore fallback upload instead.',
      });
      return;
    }

    const kind = req.body?.kind as UploadAssetKind;
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
    const byteSize = Number(req.body?.byteSize ?? 0);
    const accessLevel: 'public' | 'authenticated' =
      req.body?.accessLevel === 'authenticated' ? 'authenticated' : 'public';

    if (!ALLOWED_ASSET_KINDS.includes(kind)) {
      res.status(400).json({ error: 'Unsupported upload kind.' });
      return;
    }

    const maxUploadMb = await resolveAdminMaxUploadMegabytes(req.adminContext!.bearerToken);
    const metaCheck = validateUploadMetadata({
      kind,
      fileName,
      mimeType,
      byteSize,
      maxBytesOverride: getMaxAllowedBytesForKind(kind, true, maxUploadMb),
    });
    if (!metaCheck.valid) {
      res.status(400).json({ error: metaCheck.reason });
      return;
    }

    const assetId = createSafeId('ast', kind);
    const storagePath = buildSecureStoragePath(kind, assetId, metaCheck.sanitizedFileName!);
    const signed = createSignedCloudinaryUploadPayload({
      kind,
      assetId,
      accessLevel,
    });

    res.json({
      assetId,
      sanitizedFileName: metaCheck.sanitizedFileName,
      storagePath,
      ...signed,
    });
  })
);

adminRouter.post(
  '/cloudinary/register',
  requireMediaAssetUpload,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const assetId = typeof req.body?.assetId === 'string' ? req.body.assetId : '';
    const kind = req.body?.kind as UploadAssetKind;
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'application/octet-stream';
    const byteSize = Number(req.body?.byteSize ?? 0);
    const cloudinaryPublicId =
      typeof req.body?.cloudinaryPublicId === 'string' ? req.body.cloudinaryPublicId.trim() : '';
    const cloudinaryResourceType =
      req.body?.cloudinaryResourceType === 'image' ||
      req.body?.cloudinaryResourceType === 'video' ||
      req.body?.cloudinaryResourceType === 'raw'
        ? req.body.cloudinaryResourceType
        : 'raw';
    const cloudinaryFormat =
      typeof req.body?.cloudinaryFormat === 'string' ? req.body.cloudinaryFormat.trim() : '';
    const cloudinarySecureUrl =
      typeof req.body?.cloudinarySecureUrl === 'string' ? req.body.cloudinarySecureUrl.trim() : '';
    const canPublishKind =
      canPublishContent(ctx.role) ||
      ((kind === 'video' || kind === 'image') && canPublishVideos(ctx.role));
    const status = req.body?.status === 'published' && canPublishKind ? 'published' : 'draft';

    if (!isValidEntityId(assetId) || !ALLOWED_ASSET_KINDS.includes(kind) || !cloudinaryPublicId) {
      res.status(400).json({ error: 'Valid assetId, kind, and Cloudinary public ID are required.' });
      return;
    }
    if (req.body?.status === 'published' && !canPublishKind) {
      res.status(403).json({ error: 'Insufficient role permissions to publish assets immediately.' });
      return;
    }

    const meta = normalizeAssetSyllabusMetadata((req.body ?? {}) as Record<string, unknown>);
    if (kind === 'pdf' || kind === 'docx') {
      const candidates = buildCloudinaryDeliveryCandidates({
        publicId: cloudinaryPublicId,
        resourceType: cloudinaryResourceType,
        format: cloudinaryFormat,
        deliveryType: meta.accessLevel === 'authenticated' ? 'authenticated' : 'upload',
        secureUrl: cloudinarySecureUrl,
      });
      const probe = await probeCloudinaryDelivery(candidates);
      if (!probe.deliverable && probe.blockedByAccountSecurity) {
        await deleteFromCloudinary({
          publicId: cloudinaryPublicId,
          resourceType: cloudinaryResourceType,
          deliveryType: meta.accessLevel === 'authenticated' ? 'authenticated' : 'upload',
        }).catch(() => {});
        res.status(422).json({
          code: 'CLOUDINARY_PDF_DELIVERY_BLOCKED',
          error:
            'Cloudinary blocked PDF delivery on this account. Switching automatically to backup storage.',
        });
        return;
      }
    }
    const storagePath = buildSecureStoragePath(kind, assetId, fileName || assetId);

    const recordData: Record<string, unknown> = {
      id: assetId,
      kind,
      fileName: fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 200),
      mimeType,
      byteSize: Math.max(1, Math.round(byteSize)),
      chunkCount: 0,
      storageProvider: 'cloudinary',
      storagePath,
      cloudinaryPublicId,
      cloudinaryResourceType,
      cloudinaryFormat,
      cloudinarySecureUrl,
      accessLevel: meta.accessLevel,
      uploadedByUid: ctx.uid,
      status,
    };
    if (meta.title) recordData.title = meta.title;
    if (meta.boardId) recordData.boardId = meta.boardId;
    if (meta.classLevel) recordData.classLevel = meta.classLevel;
    if (meta.streamId) recordData.streamId = meta.streamId;
    if (meta.subjectId) recordData.subjectId = meta.subjectId;
    if (meta.chapterId) recordData.chapterId = meta.chapterId;
    if (meta.topicId) recordData.topicId = meta.topicId;
    if (meta.studyCategory) recordData.studyCategory = meta.studyCategory;

    await firestoreCommitDocument({
      collectionName: 'uploaded_assets',
      docId: assetId,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
      data: recordData,
    });

    await logAdminActivity({
      req,
      action: 'UPLOAD_ASSET_CLOUDINARY',
      resourceType: 'uploaded_assets',
      resourceId: assetId,
      summary: `Uploaded ${kind.toUpperCase()} "${recordData.fileName}" to Cloudinary (${cloudinaryPublicId}).`,
    });

    const botAction =
      kind === 'pdf'
        ? await autoClassifySingleUploadedPdf({ assetId, token: ctx.bearerToken }).catch(() => null)
        : null;

    res.status(201).json({
      assetId,
      fileName: recordData.fileName,
      mimeType,
      byteSize: recordData.byteSize,
      storageProvider: 'cloudinary',
      storagePath,
      cloudinaryPublicId,
      cloudinarySecureUrl,
      extractedText: '',
      botAction,
    });
  })
);

adminRouter.post(
  '/uploads/chunked/init',
  requireMediaAssetUpload,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const kind = req.body?.kind as UploadAssetKind;
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
    const byteSize = Number(req.body?.byteSize ?? 0);
    const totalChunks = Math.round(Number(req.body?.totalChunks ?? 0));
    const headerBase64 = typeof req.body?.headerBase64 === 'string' ? req.body.headerBase64 : '';

    if (!ALLOWED_ASSET_KINDS.includes(kind)) {
      res.status(400).json({ error: 'Unsupported upload kind. Use pdf, docx, audio, video, icon, or image.' });
      return;
    }

    if (!Number.isInteger(totalChunks) || totalChunks < 1 || totalChunks > MAX_FIRESTORE_CHUNKS) {
      res.status(400).json({
        error: `Chunk count must be between 1 and ${MAX_FIRESTORE_CHUNKS}.`,
      });
      return;
    }

    const useCloudinary = isCloudinaryConfigured();
    const maxUploadMb = await resolveAdminMaxUploadMegabytes(ctx.bearerToken);
    const maxAllowedBytes = getMaxAllowedBytesForKind(kind, useCloudinary, maxUploadMb);
    const metaCheck = validateUploadMetadata({
      kind,
      fileName,
      mimeType,
      byteSize,
      maxBytesOverride: maxAllowedBytes,
    });
    if (!metaCheck.valid) {
      res.status(400).json({ error: metaCheck.reason });
      return;
    }

    if (!headerBase64) {
      res.status(400).json({ error: 'File signature header is required to validate upload.' });
      return;
    }
    const headerBytes = new Uint8Array(Buffer.from(headerBase64, 'base64'));
    if (!hasMagicHeader(kind, headerBytes)) {
      res.status(400).json({
        error: `File signature does not match a valid ${kind.toUpperCase()} file.`,
      });
      return;
    }

    const meta = normalizeAssetSyllabusMetadata((req.body ?? {}) as Record<string, unknown>);
    const assetId = createSafeId('ast', kind);
    const storagePath = buildSecureStoragePath(kind, assetId, metaCheck.sanitizedFileName!);

    const recordData: Record<string, unknown> = {
      id: assetId,
      kind,
      fileName: metaCheck.sanitizedFileName!,
      mimeType: mimeType || 'application/octet-stream',
      byteSize: Math.round(byteSize),
      chunkCount: totalChunks,
      storageProvider: 'firestore_chunked',
      storagePath,
      accessLevel: meta.accessLevel,
      uploadedByUid: ctx.uid,
      status: 'draft',
    };
    if (meta.title) recordData.title = meta.title;
    if (meta.boardId) recordData.boardId = meta.boardId;
    if (meta.classLevel) recordData.classLevel = meta.classLevel;
    if (meta.streamId) recordData.streamId = meta.streamId;
    if (meta.subjectId) recordData.subjectId = meta.subjectId;
    if (meta.chapterId) recordData.chapterId = meta.chapterId;
    if (meta.topicId) recordData.topicId = meta.topicId;
    if (meta.studyCategory) recordData.studyCategory = meta.studyCategory;

    await firestoreCommitDocument({
      collectionName: 'uploaded_assets',
      docId: assetId,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
      data: recordData,
    });

    res.status(201).json({
      assetId,
      sanitizedFileName: metaCheck.sanitizedFileName,
      storagePath,
      totalChunks,
    });
  })
);

adminRouter.post(
  '/uploads/chunked/:assetId/chunk',
  requireMediaAssetUpload,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const assetId = req.params.assetId;
    if (!isValidEntityId(assetId)) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }

    const chunkIndex = Number(req.body?.chunkIndex);
    const dataBase64 = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64 : '';
    const requestedStatus =
      req.body?.status === 'published' && (canPublishContent(ctx.role) || canPublishVideos(ctx.role))
        ? 'published'
        : 'draft';

    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= MAX_FIRESTORE_CHUNKS) {
      res.status(400).json({ error: 'Invalid chunk index.' });
      return;
    }
    if (!dataBase64 || dataBase64.length > 650_000) {
      res.status(400).json({ error: 'Chunk payload size is invalid.' });
      return;
    }

    const chunkId = `${assetId}_c${chunkIndex}`;
    const payload = {
      id: chunkId,
      assetId,
      chunkIndex,
      dataBase64,
      status: requestedStatus,
    };

    try {
      await firestoreCommitDocument({
        collectionName: 'uploaded_assets_chunks',
        docId: chunkId,
        isCreate: true,
        bearerToken: ctx.bearerToken,
        data: payload,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('ALREADY_EXISTS') || msg.includes('(409)')) {
        await firestoreCommitDocument({
          collectionName: 'uploaded_assets_chunks',
          docId: chunkId,
          isCreate: false,
          bearerToken: ctx.bearerToken,
          data: payload,
        });
      } else {
        throw err;
      }
    }

    res.json({ ok: true, assetId, chunkIndex });
  })
);

adminRouter.post(
  '/uploads/chunked/:assetId/complete',
  requireMediaAssetUpload,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const assetId = req.params.assetId;
    if (!isValidEntityId(assetId)) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }

    const current = await firestoreGetDocument<UploadedAssetRecord>(
      'uploaded_assets',
      assetId,
      ctx.bearerToken
    );
    if (!current) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }
    if (
      !canWriteCurriculumAndContent(ctx.role) &&
      current.kind !== 'video' &&
      current.kind !== 'image'
    ) {
      res.status(403).json({ error: 'Your role can only finalize video or image media assets.' });
      return;
    }

    const canPublishKind =
      canPublishContent(ctx.role) ||
      ((current.kind === 'video' || current.kind === 'image') && canPublishVideos(ctx.role));
    const requestedStatus =
      req.body?.status === 'published' && canPublishKind ? 'published' : 'draft';

    let extractedText = '';
    if (current.kind === 'docx' && current.byteSize <= 25 * 1024 * 1024 && current.chunkCount > 0) {
      try {
        const chunks: string[] = [];
        for (let start = 0; start < current.chunkCount; start += 16) {
          const end = Math.min(current.chunkCount, start + 16);
          const batch = await Promise.all(
            Array.from({ length: end - start }, (_, idx) =>
              firestoreGetDocument<{ dataBase64: string }>(
                'uploaded_assets_chunks',
                `${assetId}_c${start + idx}`,
                ctx.bearerToken
              )
            )
          );
          for (const doc of batch) {
            if (doc?.dataBase64) chunks.push(doc.dataBase64);
          }
        }
        if (chunks.length === current.chunkCount) {
          const bytes = new Uint8Array(Buffer.from(chunks.join(''), 'base64'));
          extractedText = await safelyExtractDocxPlainText(bytes);
        }
      } catch {
        extractedText = '';
      }
    }

    await firestoreCommitDocument({
      collectionName: 'uploaded_assets',
      docId: assetId,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
      data: {
        ...current,
        status: requestedStatus,
        createdAt: current.createdAt,
      },
    });

    await logAdminActivity({
      req,
      action: 'UPLOAD_ASSET',
      resourceType: 'uploaded_assets',
      resourceId: assetId,
      summary: `Uploaded chunked ${current.kind.toUpperCase()} asset "${current.fileName}" (${current.byteSize} bytes, ${current.chunkCount} chunks).`,
    });

    const botAction =
      current.kind === 'pdf'
        ? await autoClassifySingleUploadedPdf({ assetId, token: ctx.bearerToken }).catch(() => null)
        : null;

    res.status(201).json({
      assetId,
      fileName: current.fileName,
      mimeType: current.mimeType,
      byteSize: current.byteSize,
      storageProvider: current.storageProvider ?? 'firestore_chunked',
      storagePath: current.storagePath,
      extractedText,
      botAction,
    });
  })
);

adminRouter.post(
  '/uploads',
  requireMediaAssetUpload,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const kind = req.body?.kind as UploadAssetKind;
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : '';
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : '';
    const contentBase64 = typeof req.body?.contentBase64 === 'string' ? req.body.contentBase64 : '';

    if (!ALLOWED_ASSET_KINDS.includes(kind)) {
      res.status(400).json({ error: 'Unsupported upload kind. Use pdf, docx, audio, video, icon, or image.' });
      return;
    }

    if (!contentBase64) {
      res.status(400).json({ error: 'Uploaded file payload is empty.' });
      return;
    }

    const strippedBase64 = contentBase64.includes(',') ? contentBase64.split(',').pop()! : contentBase64;
    const buffer = Buffer.from(strippedBase64, 'base64');
    const bytes = new Uint8Array(buffer);
    const useCloudinary = isCloudinaryConfigured();
    const maxUploadMb = await resolveAdminMaxUploadMegabytes(ctx.bearerToken);

    const validation = validateUploadBuffer({
      kind,
      fileName,
      mimeType,
      bytes,
      maxBytesOverride: getMaxAllowedBytesForKind(kind, useCloudinary, maxUploadMb),
    });
    if (!validation.valid) {
      res.status(400).json({ error: validation.reason });
      return;
    }

    let extractedText = '';
    if (kind === 'docx') {
      try {
        extractedText = await safelyExtractDocxPlainText(bytes);
      } catch (err: unknown) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Unable to parse DOCX file safely.',
        });
        return;
      }
    }

    const meta = normalizeAssetSyllabusMetadata((req.body ?? {}) as Record<string, unknown>);
    const canPublishKind =
      canPublishContent(ctx.role) ||
      ((kind === 'video' || kind === 'image') && canPublishVideos(ctx.role));
    const requestedStatus = req.body?.status === 'published' && canPublishKind ? 'published' : 'draft';
    const assetId = createSafeId('ast', kind);
    const storagePath = buildSecureStoragePath(kind, assetId, validation.sanitizedFileName!);

    let storageProvider: 'cloudinary' | 'firebase_storage' | 'firestore_chunked' = 'firestore_chunked';
    let cloudinaryMeta: {
      cloudinaryPublicId?: string;
      cloudinaryResourceType?: 'image' | 'video' | 'raw';
      cloudinaryFormat?: string;
      cloudinarySecureUrl?: string;
    } = {};

    const preferFallbackStorage = req.body?.preferFallbackStorage === true;
    let chunks: string[] = [];
    if (useCloudinary && !preferFallbackStorage) {
      try {
        const uploaded = await uploadBufferToCloudinary({
          kind,
          assetId,
          fileName: validation.sanitizedFileName!,
          mimeType: mimeType || 'application/octet-stream',
          buffer,
          accessLevel: meta.accessLevel,
        });
        let allowCloudinaryRecord = true;
        if (kind === 'pdf' || kind === 'docx') {
          const probe = await probeCloudinaryDelivery(
            buildCloudinaryDeliveryCandidates({
              publicId: uploaded.publicId,
              resourceType: uploaded.resourceType,
              format: uploaded.format,
              deliveryType: uploaded.deliveryType,
              secureUrl: uploaded.secureUrl,
            })
          );
          if (!probe.deliverable && probe.blockedByAccountSecurity) {
            allowCloudinaryRecord = false;
            await deleteFromCloudinary({
              publicId: uploaded.publicId,
              resourceType: uploaded.resourceType,
              deliveryType: uploaded.deliveryType,
            }).catch(() => {});
          }
        }
        if (allowCloudinaryRecord) {
          storageProvider = 'cloudinary';
          cloudinaryMeta = {
            cloudinaryPublicId: uploaded.publicId,
            cloudinaryResourceType: uploaded.resourceType,
            cloudinaryFormat: uploaded.format,
            cloudinarySecureUrl: uploaded.secureUrl,
          };
        }
      } catch {
        storageProvider = 'firestore_chunked';
      }
    }

    if (storageProvider !== 'cloudinary') {
      chunks = splitBase64IntoChunks(strippedBase64, CHUNK_CHAR_LIMIT);
      if (chunks.length > MAX_FIRESTORE_CHUNKS) {
        res.status(400).json({ error: 'File exceeds maximum chunked storage capacity.' });
        return;
      }

      const storedInGcs = await tryUploadToFirebaseStorage({
        storagePath,
        mimeType: mimeType || 'application/octet-stream',
        buffer,
        bearerToken: ctx.bearerToken,
      });
      storageProvider = storedInGcs ? 'firebase_storage' : 'firestore_chunked';
    }

    const recordData: Record<string, unknown> = {
      id: assetId,
      kind,
      fileName: validation.sanitizedFileName!,
      mimeType: mimeType || 'application/octet-stream',
      byteSize: bytes.byteLength,
      chunkCount: storageProvider === 'firestore_chunked' ? chunks.length : 0,
      storageProvider,
      storagePath,
      accessLevel: meta.accessLevel,
      uploadedByUid: ctx.uid,
      status: requestedStatus,
      ...cloudinaryMeta,
    };
    if (meta.title) recordData.title = meta.title;
    if (meta.boardId) recordData.boardId = meta.boardId;
    if (meta.classLevel) recordData.classLevel = meta.classLevel;
    if (meta.streamId) recordData.streamId = meta.streamId;
    if (meta.subjectId) recordData.subjectId = meta.subjectId;
    if (meta.chapterId) recordData.chapterId = meta.chapterId;
    if (meta.topicId) recordData.topicId = meta.topicId;
    if (meta.studyCategory) recordData.studyCategory = meta.studyCategory;

    await firestoreCommitDocument({
      collectionName: 'uploaded_assets',
      docId: assetId,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
      data: recordData,
    });

    if (storageProvider === 'firestore_chunked') {
      await commitAssetChunksInBatches({
        assetId,
        chunks,
        status: requestedStatus,
        bearerToken: ctx.bearerToken,
      });
    }

    await logAdminActivity({
      req,
      action: 'UPLOAD_ASSET',
      resourceType: 'uploaded_assets',
      resourceId: assetId,
      summary: `Uploaded safe ${kind.toUpperCase()} asset "${validation.sanitizedFileName}" (${bytes.byteLength} bytes, ${storageProvider}).`,
    });

    const botAction =
      kind === 'pdf'
        ? await autoClassifySingleUploadedPdf({ assetId, token: ctx.bearerToken }).catch(() => null)
        : null;

    res.status(201).json({
      assetId,
      fileName: validation.sanitizedFileName,
      mimeType: mimeType || 'application/octet-stream',
      byteSize: bytes.byteLength,
      storageProvider,
      storagePath,
      cloudinaryPublicId: cloudinaryMeta.cloudinaryPublicId,
      cloudinarySecureUrl: cloudinaryMeta.cloudinarySecureUrl,
      extractedText,
      botAction,
    });
  })
);

adminRouter.patch(
  '/assets/:assetId',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const assetId = req.params.assetId;
    if (!isValidEntityId(assetId)) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }
    const ctx = req.adminContext!;
    const current = await firestoreGetDocument<UploadedAssetRecord>(
      'uploaded_assets',
      assetId,
      ctx.bearerToken
    );
    if (!current) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }

    const nextStatus = isPublishStatus(req.body?.status) ? req.body.status : current.status;
    if (nextStatus === 'published' && !canPublishContent(ctx.role)) {
      res.status(403).json({ error: 'Only Content Manager, Admin, or Super Admin can publish assets.' });
      return;
    }

    const meta = normalizeAssetSyllabusMetadata((req.body ?? {}) as Record<string, unknown>);
    const nextDoc: Record<string, unknown> = {
      ...current,
      status: nextStatus,
      accessLevel: req.body?.accessLevel ? meta.accessLevel : current.accessLevel ?? 'public',
      title: meta.title ?? current.title,
      boardId: meta.boardId ?? current.boardId,
      classLevel: meta.classLevel ?? current.classLevel,
      streamId: meta.streamId ?? current.streamId,
      subjectId: meta.subjectId ?? current.subjectId,
      chapterId: meta.chapterId ?? current.chapterId,
      topicId: meta.topicId ?? current.topicId,
      studyCategory: meta.studyCategory ?? current.studyCategory,
      createdAt: current.createdAt,
    };

    await firestoreCommitDocument({
      collectionName: 'uploaded_assets',
      docId: assetId,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
      data: nextDoc,
    });

    await logAdminActivity({
      req,
      action: 'UPDATE_ASSET_METADATA',
      resourceType: 'uploaded_assets',
      resourceId: assetId,
      summary: `Updated asset "${current.fileName}" (${nextStatus}).`,
    });

    res.json({ asset: { ...nextDoc, updatedAt: new Date().toISOString() } });
  })
);

adminRouter.put(
  '/assets/:assetId',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const assetId = req.params.assetId;
    if (!isValidEntityId(assetId)) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }
    const ctx = req.adminContext!;
    const current = await firestoreGetDocument<UploadedAssetRecord>(
      'uploaded_assets',
      assetId,
      ctx.bearerToken
    );
    if (!current) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }

    const kind = (req.body?.kind as UploadAssetKind) || current.kind;
    const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName : current.fileName;
    const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType : current.mimeType;
    const contentBase64 = typeof req.body?.contentBase64 === 'string' ? req.body.contentBase64 : '';

    if (!contentBase64) {
      res.status(400).json({ error: 'Replacement file payload is required.' });
      return;
    }

    const strippedBase64 = contentBase64.includes(',') ? contentBase64.split(',').pop()! : contentBase64;
    const buffer = Buffer.from(strippedBase64, 'base64');
    const bytes = new Uint8Array(buffer);
    const useCloudinary = isCloudinaryConfigured();
    const maxUploadMb = await resolveAdminMaxUploadMegabytes(ctx.bearerToken);

    const validation = validateUploadBuffer({
      kind,
      fileName,
      mimeType,
      bytes,
      maxBytesOverride: getMaxAllowedBytesForKind(kind, useCloudinary, maxUploadMb),
    });
    if (!validation.valid) {
      res.status(400).json({ error: validation.reason });
      return;
    }

    await deleteAssetChunks(assetId, ctx.bearerToken);

    const storagePath = buildSecureStoragePath(kind, assetId, validation.sanitizedFileName!);
    let storageProvider: 'cloudinary' | 'firebase_storage' | 'firestore_chunked' = 'firestore_chunked';
    let cloudinaryMeta: {
      cloudinaryPublicId?: string;
      cloudinaryResourceType?: 'image' | 'video' | 'raw';
      cloudinaryFormat?: string;
      cloudinarySecureUrl?: string;
    } = {};
    let chunks: string[] = [];

    if (useCloudinary) {
      if (current.cloudinaryPublicId) {
        await deleteFromCloudinary({
          publicId: current.cloudinaryPublicId,
          resourceType: current.cloudinaryResourceType ?? 'raw',
          deliveryType: current.accessLevel === 'authenticated' ? 'authenticated' : 'upload',
        }).catch(() => {});
      }
      try {
        const uploaded = await uploadBufferToCloudinary({
          kind,
          assetId,
          fileName: validation.sanitizedFileName!,
          mimeType: mimeType || 'application/octet-stream',
          buffer,
          accessLevel: current.accessLevel ?? 'public',
        });
        storageProvider = 'cloudinary';
        cloudinaryMeta = {
          cloudinaryPublicId: uploaded.publicId,
          cloudinaryResourceType: uploaded.resourceType,
          cloudinaryFormat: uploaded.format,
          cloudinarySecureUrl: uploaded.secureUrl,
        };
      } catch {
        storageProvider = 'firestore_chunked';
      }
    }

    if (storageProvider !== 'cloudinary') {
      chunks = splitBase64IntoChunks(strippedBase64, CHUNK_CHAR_LIMIT);
      if (chunks.length > MAX_FIRESTORE_CHUNKS) {
        res.status(400).json({ error: 'Replacement file exceeds chunk capacity.' });
        return;
      }

      const storedInGcs = await tryUploadToFirebaseStorage({
        storagePath,
        mimeType: mimeType || 'application/octet-stream',
        buffer,
        bearerToken: ctx.bearerToken,
      });
      storageProvider = storedInGcs ? 'firebase_storage' : 'firestore_chunked';
    }

    const replacementPayload = {
      ...current,
      kind,
      fileName: validation.sanitizedFileName!,
      mimeType: mimeType || 'application/octet-stream',
      byteSize: bytes.byteLength,
      chunkCount: storageProvider === 'firestore_chunked' ? chunks.length : 0,
      storageProvider,
      storagePath,
      ...cloudinaryMeta,
      createdAt: current.createdAt,
    };

    await firestoreCommitDocument({
      collectionName: 'uploaded_assets',
      docId: assetId,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
      data: replacementPayload,
    });

    if (storageProvider === 'firestore_chunked') {
      await commitAssetChunksInBatches({
        assetId,
        chunks,
        status: current.status,
        bearerToken: ctx.bearerToken,
      });
    }

    await logAdminActivity({
      req,
      action: 'REPLACE_ASSET',
      resourceType: 'uploaded_assets',
      resourceId: assetId,
      summary: `Replaced asset ${assetId} with "${validation.sanitizedFileName}" (${storageProvider}).`,
    });

    res.json({ asset: { ...replacementPayload, updatedAt: new Date().toISOString() } });
  })
);

adminRouter.delete(
  '/assets/:assetId',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const assetId = req.params.assetId;
    if (!isValidEntityId(assetId)) {
      res.status(400).json({ error: 'Invalid asset ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<UploadedAssetRecord>('uploaded_assets', assetId, token);
    if (!current) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }

    if (current.storageProvider === 'cloudinary' && current.cloudinaryPublicId) {
      await deleteFromCloudinary({
        publicId: current.cloudinaryPublicId,
        resourceType: current.cloudinaryResourceType ?? 'raw',
        deliveryType: current.accessLevel === 'authenticated' ? 'authenticated' : 'upload',
      }).catch(() => {});
    }

    await deleteAssetChunks(assetId, token);
    await firestoreDeleteDocument('uploaded_assets', assetId, token);

    await logAdminActivity({
      req,
      action: 'DELETE_ASSET',
      resourceType: 'uploaded_assets',
      resourceId: assetId,
      summary: `Deleted uploaded asset "${current.fileName}" (${assetId}).`,
    });

    res.json({ deleted: true, id: assetId });
  })
);

adminRouter.post(
  '/assets/sync-published-links',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const [notes, pdfDocs, papers] = await Promise.all([
      firestoreListCollection<StudyNote>('notes', token, {
        selectFields: ['id', 'status', 'documentAssetId'],
      }).catch(() => []),
      firestoreListCollection<PdfDocument>('pdf_documents', token, {
        selectFields: ['id', 'status', 'pdfAssetId'],
      }).catch(() => []),
      firestoreListCollection<QuestionPaper>('question_papers', token, {
        selectFields: ['id', 'status', 'pdfAssetId'],
      }).catch(() => []),
    ]);

    const linkedIds = new Set<string>();
    for (const n of notes) {
      if (n.status === 'published' && n.documentAssetId) linkedIds.add(n.documentAssetId);
    }
    for (const d of pdfDocs) {
      if (d.status === 'published' && d.pdfAssetId) linkedIds.add(d.pdfAssetId);
    }
    for (const p of papers) {
      if (p.status === 'published' && p.pdfAssetId) linkedIds.add(p.pdfAssetId);
    }

    let updatedCount = 0;
    for (const assetId of linkedIds) {
      try {
        await syncLinkedAssetStatus(assetId, 'published', token);
        resolveAlertsForAsset(assetId, req.adminContext!.uid, 'Synced via Publish All Linked PDFs');
        updatedCount += 1;
      } catch {
        // Continue syncing remaining linked assets cleanly
      }
    }

    await logAdminActivity({
      req,
      action: 'SYNC_LINKED_ASSETS',
      resourceType: 'uploaded_assets',
      resourceId: 'bulk-sync',
      summary: `Synced ${updatedCount} published PDF assets to public published status.`,
    });

    res.json({ ok: true, checkedCount: linkedIds.size, syncedCount: updatedCount });
  })
);

// ---------------------------------------------------------------------------
// 16. Admin Activity Logs
// ---------------------------------------------------------------------------

adminRouter.get(
  '/logs',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const logs = await cachedAdminListCollection<AdminActivityLog>('admin_activity_logs', token, {
      forceRefresh,
    });
    const sorted = [...logs].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    res.json({ logs: sorted.slice(0, 100) });
  })
);

// ---------------------------------------------------------------------------
// 17. Practice Tests & Test Questions CRUD
// ---------------------------------------------------------------------------

async function recalculateTestTotalMarks(testId: string, token: string): Promise<void> {
  const [test, questions] = await Promise.all([
    firestoreGetDocument<PracticeTest>('tests', testId, token),
    firestoreListCollection<TestQuestion>('test_questions', token),
  ]);
  if (!test) return;
  const sum = questions
    .filter((q) => q.testId === testId)
    .reduce((acc, q) => acc + Math.max(1, Number(q.marks) || 1), 0);
  await firestoreCommitDocument({
    collectionName: 'tests',
    docId: testId,
    isCreate: false,
    includeUpdatedAtServerTime: true,
    bearerToken: token,
    data: {
      ...test,
      totalMarks: Math.min(500, sum),
      createdAt: test.createdAt,
    },
  });
}

adminRouter.get(
  '/tests',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const [tests, questions] = await Promise.all([
      cachedAdminListCollection<PracticeTest>('tests', token, { forceRefresh }),
      cachedAdminListCollection<TestQuestion>('test_questions', token, { forceRefresh }),
    ]);
    const nowMs = Date.now();
    const enriched = tests.map((t) =>
      enrichTestRecord(t, questions.filter((q) => q.testId === t.id).length, nowMs)
    );
    res.json({ tests: enriched });
  })
);

adminRouter.post(
  '/tests',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const boardId = typeof req.body?.boardId === 'string' ? req.body.boardId.trim() : '';
    const classLevel = Number(req.body?.classLevel);
    const streamId = typeof req.body?.streamId === 'string' ? req.body.streamId.trim() : '';
    const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : '';
    const chapterId = typeof req.body?.chapterId === 'string' ? req.body.chapterId.trim() : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const rawInstructions =
      typeof req.body?.instructionsText === 'string'
        ? req.body.instructionsText
        : typeof req.body?.description === 'string'
        ? req.body.description
        : '';
    const encodedDescription = req.body?.testMeta
      ? encodeTestDescriptionWithMeta(rawInstructions, req.body.testMeta)
      : rawInstructions.trim().slice(0, 1000);
    const durationMinutes = Math.max(1, Math.min(300, Math.round(Number(req.body?.durationMinutes) || 20)));
    const status = isPublishStatus(req.body?.status) ? req.body.status : 'draft';

    if (
      !isValidEntityId(boardId) ||
      !isAllowedClassLevel(classLevel) ||
      !isValidEntityId(streamId) ||
      !isValidEntityId(subjectId) ||
      title.length < 2
    ) {
      res.status(400).json({ error: 'Board, Class (10/12), stream, subject, and title are required.' });
      return;
    }

    const id = createSafeId('tst', title);
    await firestoreCommitDocument({
      collectionName: 'tests',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: {
        id,
        boardId,
        classLevel,
        streamId,
        subjectId,
        chapterId: chapterId.slice(0, 128),
        title: title.slice(0, 240),
        description: encodedDescription,
        durationMinutes,
        totalMarks: 0,
        status,
      },
    });

    if (status === 'published') {
      emitCurriculumPublicationNotification({
        resourceType: 'tests',
        resourceId: id,
        title: `${title} (${durationMinutes} min)`,
        boardId,
        classLevel,
        streamId,
        subjectId,
        chapterId: chapterId || undefined,
        publishedByUid: req.adminContext!.uid,
      });
    }

    await logAdminActivity({
      req,
      action: 'CREATE_PRACTICE_TEST',
      resourceType: 'tests',
      resourceId: id,
      summary: `Created test "${title}" (${durationMinutes} min).`,
    });

    const nowIso = new Date().toISOString();
    const createdTest: PracticeTest = {
      id,
      boardId,
      classLevel: classLevel as 10 | 12,
      streamId,
      subjectId,
      chapterId: chapterId.slice(0, 128),
      title: title.slice(0, 240),
      description: encodedDescription,
      durationMinutes,
      totalMarks: 0,
      status,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    res.status(201).json({ test: enrichTestRecord(createdTest, 0) });
  })
);

adminRouter.put(
  '/tests/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid test ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<PracticeTest>('tests', id, token);
    if (!current) {
      res.status(404).json({ error: 'Practice test not found.' });
      return;
    }

    const nextStatus = isPublishStatus(req.body?.status) ? req.body.status : current.status;
    let nextDescription = current.description;
    if (req.body?.testMeta) {
      const rawInst =
        typeof req.body?.instructionsText === 'string'
          ? req.body.instructionsText
          : typeof req.body?.description === 'string'
          ? req.body.description
          : current.description;
      nextDescription = encodeTestDescriptionWithMeta(rawInst, req.body.testMeta);
    } else if (typeof req.body?.description === 'string') {
      nextDescription = req.body.description.trim().slice(0, 1000);
    }

    const updatedTestPayload = {
      id,
      boardId: typeof req.body?.boardId === 'string' ? req.body.boardId.trim() : current.boardId,
      classLevel: isAllowedClassLevel(Number(req.body?.classLevel))
        ? Number(req.body.classLevel)
        : current.classLevel,
      streamId: typeof req.body?.streamId === 'string' ? req.body.streamId.trim() : current.streamId,
      subjectId: typeof req.body?.subjectId === 'string' ? req.body.subjectId.trim() : current.subjectId,
      chapterId: typeof req.body?.chapterId === 'string' ? req.body.chapterId.trim().slice(0, 128) : current.chapterId,
      title: typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 240) : current.title,
      description: nextDescription,
      durationMinutes: Math.max(
        1,
        Math.min(300, Math.round(Number(req.body?.durationMinutes ?? current.durationMinutes) || 20))
      ),
      totalMarks: current.totalMarks ?? 0,
      status: nextStatus,
      createdAt: current.createdAt,
    };

    await firestoreCommitDocument({
      collectionName: 'tests',
      docId: id,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: updatedTestPayload,
    });

    await logAdminActivity({
      req,
      action: 'UPDATE_PRACTICE_TEST',
      resourceType: 'tests',
      resourceId: id,
      summary: `Updated test "${id}" (${nextStatus}).`,
    });

    const updatedTest: PracticeTest = {
      ...(updatedTestPayload as PracticeTest),
      updatedAt: new Date().toISOString(),
    };
    res.json({ test: enrichTestRecord(updatedTest) });
  })
);

adminRouter.delete(
  '/tests/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid test ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const questions = await firestoreListCollection<TestQuestion>('test_questions', token);
    for (const q of questions.filter((item) => item.testId === id)) {
      await firestoreDeleteDocument('test_questions', q.id, token);
    }
    await firestoreDeleteDocument('tests', id, token);
    await logAdminActivity({
      req,
      action: 'DELETE_PRACTICE_TEST',
      resourceType: 'tests',
      resourceId: id,
      summary: `Deleted practice test ${id} (historical student test_attempts preserved).`,
    });
    res.json({ deleted: true, id });
  })
);

function enrichAdminQuestion(q: TestQuestion): TestQuestion & { displayExplanation?: string } {
  const { displayQuestionText, publicMeta } = parseQuestionTextAndPublicMeta(q.questionText);
  const { displayExplanation, answerKey } = parseExplanationAndAnswerKey(q.explanation);
  return {
    ...q,
    displayQuestionText,
    publicMeta,
    answerKey,
    displayExplanation,
  };
}

function buildValidatedQuestionPayload(body: Record<string, unknown>, fallbackStatus: PublishStatus) {
  const qType = normalizeQuestionType(body?.questionType ?? (body?.publicMeta as Record<string, unknown> | undefined)?.questionType);
  const rawPrompt = typeof body?.questionText === 'string' ? body.questionText.trim() : '';
  const publicMetaInput =
    typeof body?.publicMeta === 'object' && body.publicMeta !== null
      ? (body.publicMeta as Record<string, unknown>)
      : {};
  const answerKeyInput =
    typeof body?.answerKey === 'object' && body.answerKey !== null
      ? (body.answerKey as Record<string, unknown>)
      : {};

  let options = Array.isArray(body?.options)
    ? (body.options as unknown[]).map((o) => String(o).trim()).filter(Boolean).slice(0, 6)
    : [];

  if (qType === 'true_false') {
    options = ['True', 'False'];
  } else if (!isObjectiveQuestionType(qType) || qType === 'numerical') {
    if (options.length < 2) {
      options = ['Written / Numerical Response', 'Submitted for Review'];
    }
  }

  let correctOptionIndex = Number(body?.correctOptionIndex);
  if (!isObjectiveQuestionType(qType) || qType === 'numerical') {
    correctOptionIndex = 0;
  } else if (qType === 'multiple_select') {
    const indices = Array.isArray(answerKeyInput.correctOptionIndices)
      ? (answerKeyInput.correctOptionIndices as unknown[])
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 0 && n < options.length)
      : Number.isInteger(correctOptionIndex) && correctOptionIndex >= 0 && correctOptionIndex < options.length
      ? [correctOptionIndex]
      : [0];
    correctOptionIndex = indices[0] ?? 0;
    answerKeyInput.correctOptionIndices = indices;
  }

  if (rawPrompt.length < 3 || options.length < 2) {
    return { error: 'Question prompt (min 3 chars) and at least 2 options (for MCQ/MSQ) are required.' as const };
  }
  if (!Number.isInteger(correctOptionIndex) || correctOptionIndex < 0 || correctOptionIndex >= options.length) {
    return { error: 'Valid correctOptionIndex matching options is required.' as const };
  }

  const encodedQuestionText = encodeQuestionTextWithPublicMeta(rawPrompt, {
    questionType: qType,
    difficulty: publicMetaInput.difficulty ? normalizeDifficulty(publicMetaInput.difficulty) : undefined,
    topicId: typeof publicMetaInput.topicId === 'string' ? publicMetaInput.topicId : undefined,
    topicName: typeof publicMetaInput.topicName === 'string' ? publicMetaInput.topicName : undefined,
    sectionName: typeof publicMetaInput.sectionName === 'string' ? publicMetaInput.sectionName : undefined,
    diagramAssetId: typeof publicMetaInput.diagramAssetId === 'string' ? publicMetaInput.diagramAssetId : undefined,
    diagramCaption: typeof publicMetaInput.diagramCaption === 'string' ? publicMetaInput.diagramCaption : undefined,
  });

  const rawExp = typeof body?.explanation === 'string' ? body.explanation.trim() : '';
  const encodedExplanation = encodeExplanationWithAnswerKey(rawExp, {
    correctOptionIndices: Array.isArray(answerKeyInput.correctOptionIndices)
      ? (answerKeyInput.correctOptionIndices as number[])
      : undefined,
    expectedNumerical:
      typeof answerKeyInput.expectedNumerical === 'number' && Number.isFinite(answerKeyInput.expectedNumerical)
        ? answerKeyInput.expectedNumerical
        : undefined,
    numericalTolerance:
      typeof answerKeyInput.numericalTolerance === 'number' && Number.isFinite(answerKeyInput.numericalTolerance)
        ? answerKeyInput.numericalTolerance
        : undefined,
    modelAnswer: typeof answerKeyInput.modelAnswer === 'string' ? answerKeyInput.modelAnswer : undefined,
    negativeMarksOverride:
      typeof answerKeyInput.negativeMarksOverride === 'number'
        ? answerKeyInput.negativeMarksOverride
        : undefined,
  });

  const marks = Math.max(1, Math.min(100, Math.round(Number(body?.marks) || 1)));
  const orderIndex = Math.max(1, Math.min(200, Math.round(Number(body?.orderIndex) || 1)));
  const status = isPublishStatus(body?.status) ? body.status : fallbackStatus;

  return {
    data: {
      orderIndex,
      questionText: encodedQuestionText,
      options,
      correctOptionIndex,
      explanation: encodedExplanation,
      marks,
      status,
    },
  };
}

adminRouter.get(
  '/tests/:testId/questions',
  asyncHandler(async (req, res) => {
    const testId = req.params.testId;
    if (!isValidEntityId(testId)) {
      res.status(400).json({ error: 'Invalid test ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const questions = await cachedAdminListCollection<TestQuestion>('test_questions', token, {
      forceRefresh,
    });
    const filtered = questions
      .filter((q) => q.testId === testId)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map(enrichAdminQuestion);
    res.json({ questions: filtered });
  })
);

adminRouter.post(
  '/tests/:testId/questions',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const testId = req.params.testId;
    if (!isValidEntityId(testId)) {
      res.status(400).json({ error: 'Invalid test ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const parentTest = await firestoreGetDocument<PracticeTest>('tests', testId, token);
    if (!parentTest) {
      res.status(404).json({ error: 'Parent practice test not found.' });
      return;
    }

    const built = buildValidatedQuestionPayload(req.body ?? {}, parentTest.status);
    if ('error' in built) {
      res.status(400).json({ error: built.error });
      return;
    }

    const id = createSafeId('tq', `${built.data.orderIndex}`);
    await firestoreCommitDocument({
      collectionName: 'test_questions',
      docId: id,
      isCreate: true,
      includeCreatedAtServerTime: true,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: {
        id,
        testId,
        ...built.data,
      },
    });
    await recalculateTestTotalMarks(testId, token);

    await logAdminActivity({
      req,
      action: 'CREATE_TEST_QUESTION',
      resourceType: 'test_questions',
      resourceId: id,
      summary: `Added question #${built.data.orderIndex} to test ${testId}.`,
    });

    const nowIso = new Date().toISOString();
    const created: TestQuestion = {
      id,
      testId,
      ...built.data,
      createdAt: nowIso,
      updatedAt: nowIso,
    } as TestQuestion;
    res.status(201).json({ question: enrichAdminQuestion(created) });
  })
);

adminRouter.put(
  '/tests/:testId/questions/:questionId',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const { testId, questionId } = req.params;
    if (!isValidEntityId(testId) || !isValidEntityId(questionId)) {
      res.status(400).json({ error: 'Invalid test or question ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<TestQuestion>('test_questions', questionId, token);
    if (!current || current.testId !== testId) {
      res.status(404).json({ error: 'Test question not found.' });
      return;
    }

    const built = buildValidatedQuestionPayload(req.body ?? {}, current.status);
    if ('error' in built) {
      res.status(400).json({ error: built.error });
      return;
    }

    await firestoreCommitDocument({
      collectionName: 'test_questions',
      docId: questionId,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: {
        id: questionId,
        testId,
        ...built.data,
        createdAt: current.createdAt,
      },
    });
    await recalculateTestTotalMarks(testId, token);

    await logAdminActivity({
      req,
      action: 'UPDATE_TEST_QUESTION',
      resourceType: 'test_questions',
      resourceId: questionId,
      summary: `Updated question ${questionId} in test ${testId}.`,
    });

    const updated: TestQuestion = {
      id: questionId,
      testId,
      ...built.data,
      createdAt: current.createdAt,
      updatedAt: new Date().toISOString(),
    } as TestQuestion;
    res.json({ question: enrichAdminQuestion(updated) });
  })
);

adminRouter.post(
  '/tests/:testId/questions/import',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const testId = req.params.testId;
    if (!isValidEntityId(testId)) {
      res.status(400).json({ error: 'Invalid test ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const parentTest = await firestoreGetDocument<PracticeTest>('tests', testId, token);
    if (!parentTest) {
      res.status(404).json({ error: 'Parent practice test not found.' });
      return;
    }

    const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText : '';
    const parsed = parseBulkTestQuestionsText(rawText);
    if (parsed.questions.length === 0) {
      res.status(400).json({
        error: parsed.errors[0] || 'No valid questions found in import payload.',
        errors: parsed.errors,
      });
      return;
    }

    const existing = await firestoreListCollection<TestQuestion>('test_questions', token);
    let nextOrder =
      existing.filter((q) => q.testId === testId).reduce((m, q) => Math.max(m, q.orderIndex), 0) + 1;

    const createdIds: string[] = [];
    for (const draft of parsed.questions.slice(0, 50)) {
      const built = buildValidatedQuestionPayload(
        {
          questionText: draft.questionText,
          questionType: draft.questionType,
          options: draft.options,
          correctOptionIndex: draft.correctOptionIndex,
          explanation: draft.explanation,
          marks: draft.marks,
          orderIndex: nextOrder,
          status: parentTest.status,
          publicMeta: {
            questionType: draft.questionType,
            topicName: draft.topicName,
            sectionName: draft.sectionName,
            difficulty: draft.difficulty,
          },
          answerKey: {
            correctOptionIndices: draft.correctOptionIndices,
            expectedNumerical: draft.expectedNumerical,
            numericalTolerance: draft.numericalTolerance,
            modelAnswer: draft.modelAnswer,
          },
        },
        parentTest.status
      );
      if ('error' in built) {
        parsed.errors.push(built.error ?? 'Invalid question payload.');
        continue;
      }
      const qId = createSafeId('tq', `${nextOrder}`);
      await firestoreCommitDocument({
        collectionName: 'test_questions',
        docId: qId,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken: token,
        data: {
          id: qId,
          testId,
          ...built.data,
        },
      });
      createdIds.push(qId);
      nextOrder += 1;
    }

    await recalculateTestTotalMarks(testId, token);
    await logAdminActivity({
      req,
      action: 'BULK_IMPORT_TEST_QUESTIONS',
      resourceType: 'test_questions',
      resourceId: testId,
      summary: `Imported ${createdIds.length} question(s) into test ${testId}.`,
    });

    res.status(201).json({
      importedCount: createdIds.length,
      createdIds,
      errors: parsed.errors,
    });
  })
);

adminRouter.post(
  '/tests/:testId/generate-mcqs',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const testId = req.params.testId;
    if (!isValidEntityId(testId)) {
      res.status(400).json({ error: 'Invalid test ID.' });
      return;
    }

    const token = req.adminContext!.bearerToken;
    const parentTest = await firestoreGetDocument<PracticeTest>('tests', testId, token);
    if (!parentTest) {
      res.status(404).json({ error: 'Parent practice test not found.' });
      return;
    }

    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
    if (topic.length < 3) {
      res.status(400).json({ error: 'Please enter a topic or search query (min 3 characters).' });
      return;
    }

    const [boardDoc, subjectDoc, chapterDoc] = await Promise.all([
      parentTest.boardId
        ? firestoreGetDocument<EducationBoard>('boards', parentTest.boardId, token).catch(() => null)
        : Promise.resolve(null),
      parentTest.subjectId
        ? firestoreGetDocument<Subject>('subjects', parentTest.subjectId, token).catch(() => null)
        : Promise.resolve(null),
      parentTest.chapterId
        ? firestoreGetDocument<Chapter>('chapters', parentTest.chapterId, token).catch(() => null)
        : Promise.resolve(null),
    ]);

    const aiCfg = getAiFeatureConfig();
    const useWebSearch =
      aiCfg.webSearchEnabled !== false && req.body?.useWebSearch !== false;

    try {
      const generated = await generateAdminMcqsWithSearch({
        topic,
        boardName: boardDoc?.name || boardDoc?.code,
        classLevel: parentTest.classLevel,
        subjectName: subjectDoc?.name,
        chapterTitle: chapterDoc?.title,
        count: typeof req.body?.count === 'number' ? req.body.count : Number(req.body?.count ?? 5),
        difficulty: normalizeDifficulty(req.body?.difficulty),
        language: req.body?.language === 'hi' ? 'hi' : 'en',
        useWebSearch,
        selectedModel: aiCfg.selectedModel,
      });

      await logAdminActivity({
        req,
        action: 'GENERATE_TEST_MCQS',
        resourceType: 'test_questions',
        resourceId: testId,
        summary: `Generated ${generated.mcqs.length} MCQ draft(s) for "${parentTest.title}" (${
          generated.webSearchUsed ? `DuckDuckGo: ${generated.searchEngine}` : 'AI-only'
        }).`,
      });

      res.json(generated);
    } catch (err: unknown) {
      if (err instanceof AiConfigurationMissingError || err instanceof AiProviderRequestError) {
        res.status(err.statusCode).json({ code: err.code, error: err.message });
        return;
      }
      throw err;
    }
  })
);

adminRouter.delete(
  '/tests/:testId/questions/:questionId',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const { testId, questionId } = req.params;
    if (!isValidEntityId(testId) || !isValidEntityId(questionId)) {
      res.status(400).json({ error: 'Invalid test or question ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    await firestoreDeleteDocument('test_questions', questionId, token);
    await recalculateTestTotalMarks(testId, token);
    await logAdminActivity({
      req,
      action: 'DELETE_TEST_QUESTION',
      resourceType: 'test_questions',
      resourceId: questionId,
      summary: `Deleted question ${questionId} from test ${testId}.`,
    });
    res.json({ deleted: true, id: questionId });
  })
);

adminRouter.get(
  '/tests/:testId/attempts',
  asyncHandler(async (req, res) => {
    const testId = req.params.testId;
    if (!isValidEntityId(testId)) {
      res.status(400).json({ error: 'Invalid test ID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const [allAttempts, students, richList] = await Promise.all([
      cachedAdminListCollection<TestAttempt>('test_attempts', token, { forceRefresh }),
      cachedAdminListCollection<StudentAccountRecord>('students', token, { forceRefresh }).catch(
        () => [] as StudentAccountRecord[]
      ),
      listRichAttemptsForTestAsync(testId, token),
    ]);
    const studentMap = new Map(students.map((s) => [s.uid, s]));
    const richMap = new Map(richList.map((r) => [r.attemptId, r]));

    const filtered = allAttempts
      .filter((a) => a.testId === testId)
      .map((a) => {
        const stu = studentMap.get(a.studentId);
        const rich = richMap.get(a.id) ?? undefined;
        return {
          ...a,
          studentName: rich?.studentName ?? stu?.fullName ?? a.studentId,
          studentEmail: rich?.studentEmail ?? stu?.email ?? '',
          richAttempt: rich,
        };
      })
      .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));

    res.json({ attempts: filtered });
  })
);

adminRouter.patch(
  '/test-attempts/:attemptId/evaluate',
  requireAdminPermission(
    canVerifyContent,
    'Only Reviewer, Content Manager/Admin, or Super Admin can evaluate attempts.'
  ),
  asyncHandler(async (req, res) => {
    const attemptId = req.params.attemptId;
    if (!isValidEntityId(attemptId)) {
      res.status(400).json({ error: 'Invalid attempt ID.' });
      return;
    }

    const ctx = req.adminContext!;
    const [existingRich, firestoreAttempt] = await Promise.all([
      getRichAttemptByIdAsync(attemptId, ctx.bearerToken),
      firestoreGetDocument<TestAttempt>('test_attempts', attemptId, ctx.bearerToken),
    ]);

    if (!firestoreAttempt && !existingRich) {
      res.status(404).json({ error: 'Test attempt not found.' });
      return;
    }

    const evaluations = Array.isArray(req.body?.evaluations)
      ? (req.body.evaluations as Array<{
          questionId: string;
          marksAwarded: number;
          reviewerComment?: string;
        }>)
      : [];
    const evalMap = new Map(evaluations.map((e) => [e.questionId, e]));
    const reviewerSummaryNote =
      typeof req.body?.reviewerSummaryNote === 'string'
        ? req.body.reviewerSummaryNote.trim().slice(0, 500)
        : undefined;

    let updatedRich: RichTestAttemptRecord | null = existingRich;
    let nextScoreInt = firestoreAttempt?.score ?? 0;
    let nextTotalMarks = firestoreAttempt?.totalMarks ?? 0;
    let nextPercentage = firestoreAttempt?.percentage ?? 0;

    if (existingRich) {
      let exactSum = 0;
      const updatedResults = existingRich.results.map((r) => {
        const manual = evalMap.get(r.questionId);
        if (manual && r.requiresManualReview) {
          const clampedMarks = Math.max(0, Math.min(r.maxMarks, Number(manual.marksAwarded) || 0));
          exactSum += clampedMarks;
          return {
            ...r,
            marksAwarded: clampedMarks,
            status: 'evaluated' as const,
            isCorrect: clampedMarks >= r.maxMarks * 0.5,
            reviewerComment: manual.reviewerComment?.trim().slice(0, 400) || r.reviewerComment,
          };
        }
        exactSum += r.marksAwarded;
        return r;
      });

      const clampedExact = Math.max(0, Math.round(exactSum * 100) / 100);
      nextScoreInt = Math.max(0, Math.min(500, Math.round(clampedExact)));
      nextTotalMarks = existingRich.totalMarks;
      nextPercentage =
        nextTotalMarks > 0
          ? Math.max(0, Math.min(100, Math.round((clampedExact / nextTotalMarks) * 100)))
          : 0;
      const stillPending = updatedResults.filter(
        (r) => r.requiresManualReview && r.status === 'pending_evaluation'
      ).length;

      updatedRich = {
        ...existingRich,
        score: nextScoreInt,
        obtainedMarksExact: clampedExact,
        percentage: nextPercentage,
        pendingEvaluationCount: stillPending,
        evaluationStatus: stillPending === 0 ? 'evaluated' : 'pending_evaluation',
        evaluatedByUid: ctx.uid,
        evaluatedByEmail: ctx.email,
        evaluatedAt: new Date().toISOString(),
        reviewerSummaryNote,
        results: updatedResults,
      };
      await saveRichAttemptEvaluationAsync(updatedRich, ctx.bearerToken);
    }

    let firestoreSynced = false;
    // Note: firestore.rules limits test_attempts updates strictly to isPlatformAdmin() (admin / super_admin).
    if (firestoreAttempt && canManageStudents(ctx.role)) {
      await firestoreCommitDocument({
        collectionName: 'test_attempts',
        docId: attemptId,
        isCreate: false,
        bearerToken: ctx.bearerToken,
        data: {
          ...firestoreAttempt,
          score: nextScoreInt,
          percentage: nextPercentage,
        },
      });
      firestoreSynced = true;
    }

    await logAdminActivity({
      req,
      action: 'EVALUATE_TEST_ATTEMPT',
      resourceType: 'test_attempts',
      resourceId: attemptId,
      summary: `Evaluated descriptive attempt ${attemptId} (new score: ${nextScoreInt}/${nextTotalMarks}).`,
    });

    res.json({
      attempt: firestoreAttempt
        ? {
            ...firestoreAttempt,
            score: nextScoreInt,
            percentage: nextPercentage,
            richAttempt: updatedRich ?? undefined,
          }
        : null,
      richAttempt: updatedRich,
      firestoreSynced,
    });
  })
);

// ---------------------------------------------------------------------------
// 18. Admin Roles & Team Authorization (Super Admin Only — No Public Signup)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/team',
  requireSuperAdminOnly,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const admins = await cachedAdminListCollection<AdminUserProfile>('admins', token, {
      forceRefresh,
    });
    res.json({ admins });
  })
);

adminRouter.post(
  '/team',
  requireSuperAdminOnly,
  asyncHandler(async (req, res) => {
    const uid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const role = normalizeAdminRole(req.body?.role);

    if (!isValidEntityId(uid) || email.length < 3 || fullName.length < 1 || !role) {
      res.status(400).json({
        error: 'Valid Firebase UID, verified email, full name, and admin role are required.',
      });
      return;
    }

    const token = req.adminContext!.bearerToken;
    const existing = await firestoreGetDocument<AdminUserProfile>('admins', uid, token);
    const nowIso = new Date().toISOString();
    const savedProfile: AdminUserProfile = {
      uid,
      email: email.slice(0, 254),
      fullName: fullName.slice(0, 160),
      role,
      status: 'active',
      createdAt: existing?.createdAt ?? nowIso,
      updatedAt: nowIso,
    };
    await firestoreCommitDocument({
      collectionName: 'admins',
      docId: uid,
      isCreate: !existing,
      includeCreatedAtServerTime: !existing,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: {
        uid: savedProfile.uid,
        email: savedProfile.email,
        fullName: savedProfile.fullName,
        role: savedProfile.role,
        status: savedProfile.status,
        ...(existing?.createdAt ? { createdAt: existing.createdAt } : {}),
      },
    });
    setCachedAdminProfileRecord(uid, savedProfile);

    await logAdminActivity({
      req,
      action: 'AUTHORIZE_ADMIN_USER',
      resourceType: 'admins',
      resourceId: uid,
      summary: `Authorized ${email} as ${role}.`,
    });

    res.status(existing ? 200 : 201).json({
      admin: savedProfile,
    });
  })
);

adminRouter.patch(
  '/team/:uid',
  requireSuperAdminOnly,
  asyncHandler(async (req, res) => {
    const uid = req.params.uid;
    if (!isValidEntityId(uid)) {
      res.status(400).json({ error: 'Invalid admin UID.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    const current = await firestoreGetDocument<AdminUserProfile>('admins', uid, token);
    if (!current) {
      res.status(404).json({ error: 'Admin profile not found.' });
      return;
    }

    const nextRole: AdminRole = normalizeAdminRole(req.body?.role) ?? current.role;
    const nextStatus: 'active' | 'suspended' =
      req.body?.status === 'suspended' ? 'suspended' : req.body?.status === 'active' ? 'active' : (current.status === 'suspended' ? 'suspended' : 'active');
    const updatedProfile: AdminUserProfile = {
      uid: current.uid,
      email: current.email,
      fullName: current.fullName,
      role: nextRole,
      status: nextStatus,
      createdAt: current.createdAt,
      updatedAt: new Date().toISOString(),
    };

    await firestoreCommitDocument({
      collectionName: 'admins',
      docId: uid,
      isCreate: false,
      includeUpdatedAtServerTime: true,
      bearerToken: token,
      data: {
        uid: current.uid,
        email: current.email,
        fullName: current.fullName,
        role: nextRole,
        status: nextStatus,
        createdAt: current.createdAt,
      },
    });
    setCachedAdminProfileRecord(uid, updatedProfile);

    await logAdminActivity({
      req,
      action: 'UPDATE_ADMIN_ROLE',
      resourceType: 'admins',
      resourceId: uid,
      summary: `Updated admin ${current.email} -> role=${nextRole}, status=${nextStatus}.`,
    });

    res.json({ admin: updatedProfile });
  })
);

adminRouter.delete(
  '/team/:uid',
  requireSuperAdminOnly,
  asyncHandler(async (req, res) => {
    const uid = req.params.uid;
    if (!isValidEntityId(uid)) {
      res.status(400).json({ error: 'Invalid admin UID.' });
      return;
    }
    if (uid === req.adminContext!.uid) {
      res.status(400).json({ error: 'You cannot revoke your own Super Admin access.' });
      return;
    }
    const token = req.adminContext!.bearerToken;
    await firestoreDeleteDocument('admins', uid, token);
    invalidateAdminRoleCache(uid);
    await logAdminActivity({
      req,
      action: 'REVOKE_ADMIN_ACCESS',
      resourceType: 'admins',
      resourceId: uid,
      summary: `Revoked administrator access for UID ${uid}.`,
    });
    res.json({ deleted: true, uid });
  })
);

// ---------------------------------------------------------------------------
// 19. App Settings Management (Admin / Super Admin)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/settings',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const doc = await cachedAdminGetDoc<AppSettingsRecord>('app_settings', 'global', token);
    res.json({
      settings: doc ?? {
        ...DEFAULT_APP_SETTINGS,
        updatedByUid: req.adminContext!.uid,
        updatedAt: new Date().toISOString(),
      },
    });
  })
);

adminRouter.put(
  '/settings',
  requireSettingsManage,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const existing = await cachedAdminGetDoc<AppSettingsRecord>('app_settings', 'global', ctx.bearerToken);

    const platformBanner =
      typeof req.body?.platformBanner === 'string'
        ? req.body.platformBanner.trim().slice(0, 400)
        : existing?.platformBanner ?? DEFAULT_APP_SETTINGS.platformBanner;
    const pyqLookbackYears = Math.max(
      1,
      Math.min(25, Math.round(Number(req.body?.pyqLookbackYears ?? existing?.pyqLookbackYears ?? 5)))
    );
    const maxUploadMegabytes = Math.max(
      1,
      Math.min(
        MAX_CONFIGURABLE_UPLOAD_MEGABYTES,
        Math.round(
          Number(req.body?.maxUploadMegabytes ?? existing?.maxUploadMegabytes ?? DEFAULT_MAX_UPLOAD_MEGABYTES)
        )
      )
    );
    const allowStudentSelfRegistration =
      typeof req.body?.allowStudentSelfRegistration === 'boolean'
        ? req.body.allowStudentSelfRegistration
        : existing?.allowStudentSelfRegistration ?? true;

    const savedSettings: AppSettingsRecord = {
      id: 'global',
      platformBanner,
      pyqLookbackYears,
      maxUploadMegabytes,
      allowStudentSelfRegistration,
      updatedByUid: ctx.uid,
      updatedAt: new Date().toISOString(),
    };

    await firestoreCommitDocument({
      collectionName: 'app_settings',
      docId: 'global',
      isCreate: !existing,
      includeUpdatedAtServerTime: true,
      bearerToken: ctx.bearerToken,
      data: {
        id: savedSettings.id,
        platformBanner: savedSettings.platformBanner,
        pyqLookbackYears: savedSettings.pyqLookbackYears,
        maxUploadMegabytes: savedSettings.maxUploadMegabytes,
        allowStudentSelfRegistration: savedSettings.allowStudentSelfRegistration,
        updatedByUid: savedSettings.updatedByUid,
      },
    });

    await logAdminActivity({
      req,
      action: 'UPDATE_APP_SETTINGS',
      resourceType: 'app_settings',
      resourceId: 'global',
      summary: `Updated platform settings (PYQ lookback: ${pyqLookbackYears}y, self-reg: ${allowStudentSelfRegistration}).`,
    });

    res.json({ settings: savedSettings });
  })
);

// ---------------------------------------------------------------------------
// 20. Admin AI Governance, Content Review, Reports & Aggregated Usage
// ---------------------------------------------------------------------------

adminRouter.get(
  '/services/status',
  asyncHandler(async (_req, res) => {
    const aiCfg = getAiFeatureConfig();
    const cloudinary = getCloudinaryStatus();
    const groq = getGroqStatus(aiCfg.selectedModel);
    const duckduckgo = getDuckDuckGoStatus(aiCfg.webSearchEnabled !== false);
    const provider = getPrimaryAiProvider();
    res.json({
      cloudinary,
      groq,
      duckduckgo,
      aiProvider: provider,
      aiConfigured: isAnyAiConfigured(),
      geminiFallbackConfigured: isGeminiConfigured(),
    });
  })
);

adminRouter.post(
  '/services/test-cloudinary',
  requireSettingsManage,
  asyncHandler(async (_req, res) => {
    const result = await pingCloudinaryConnection();
    res.json(result);
  })
);

adminRouter.post(
  '/services/test-groq',
  requireSettingsManage,
  asyncHandler(async (_req, res) => {
    const aiCfg = getAiFeatureConfig();
    const result = await testGroqConnection(aiCfg.selectedModel);
    res.json(result);
  })
);

adminRouter.post(
  '/services/test-duckduckgo',
  requireSettingsManage,
  asyncHandler(async (_req, res) => {
    const result = await testDuckDuckGoConnection();
    res.json(result);
  })
);

adminRouter.get(
  '/ai/overview',
  asyncHandler(async (_req, res) => {
    const config = getAiFeatureConfig();
    const groqStatus = getGroqStatus(config.selectedModel);
    const duckduckgo = getDuckDuckGoStatus(config.webSearchEnabled !== false);
    const baseStats = getAggregatedAiUsageStats();
    const provider = getPrimaryAiProvider();
    res.json({
      configured: isAnyAiConfigured(),
      provider,
      groq: groqStatus,
      duckduckgo,
      config,
      stats: {
        ...baseStats,
        activeProvider: provider,
        activeModel:
          provider === 'groq'
            ? groqStatus.activeModel
            : provider === 'gemini'
            ? 'gemini-4-hydrogen'
            : undefined,
      },
      generatedContent: listGeneratedAiContentForAdmin(),
      reports: listAiReportsForAdmin(),
    });
  })
);

adminRouter.put(
  '/ai/config',
  requireSettingsManage,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const updated = updateAiFeatureConfig(
      {
        aiEnabled: typeof req.body?.aiEnabled === 'boolean' ? req.body.aiEnabled : undefined,
        allowImageDoubts:
          typeof req.body?.allowImageDoubts === 'boolean' ? req.body.allowImageDoubts : undefined,
        webSearchEnabled:
          typeof req.body?.webSearchEnabled === 'boolean' ? req.body.webSearchEnabled : undefined,
        dailyStudentLimit:
          typeof req.body?.dailyStudentLimit === 'number'
            ? req.body.dailyStudentLimit
            : undefined,
        maxPromptChars:
          typeof req.body?.maxPromptChars === 'number' ? req.body.maxPromptChars : undefined,
        selectedModel:
          typeof req.body?.selectedModel === 'string' ? req.body.selectedModel : '',
        enabledTools:
          req.body?.enabledTools && typeof req.body.enabledTools === 'object'
            ? req.body.enabledTools
            : undefined,
      },
      ctx.uid
    );

    await logAdminActivity({
      req,
      action: 'UPDATE_AI_CONFIG',
      resourceType: 'ai_config',
      resourceId: 'global',
      summary: `Updated AI Study Assistant config (enabled=${updated.aiEnabled}, dailyLimit=${updated.dailyStudentLimit}, model=${updated.selectedModel || 'env-default'}).`,
    });

    res.json({ config: updated });
  })
);

adminRouter.patch(
  '/ai/generated/:id/review',
  requireVerify,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const status = req.body?.reviewStatus as AiContentReviewStatus;
    const allowed: AiContentReviewStatus[] = [
      'ai_generated',
      'pending_review',
      'verified',
      'published',
      'rejected',
    ];
    if (!isValidEntityId(id) || !allowed.includes(status)) {
      res.status(400).json({ error: 'Valid generated item ID and review status are required.' });
      return;
    }

    const updated = updateGeneratedAiContentReview({
      id,
      reviewStatus: status,
      reviewerNotes:
        typeof req.body?.reviewerNotes === 'string' ? req.body.reviewerNotes : undefined,
      reviewedByUid: req.adminContext!.uid,
    });

    if (!updated) {
      res.status(404).json({ error: 'AI-generated review item not found.' });
      return;
    }

    await logAdminActivity({
      req,
      action: 'REVIEW_AI_CONTENT',
      resourceType: 'ai_generated',
      resourceId: id,
      summary: `Marked AI-generated item "${updated.title}" as ${status}.`,
    });

    res.json({ item: updated });
  })
);

adminRouter.patch(
  '/ai/reports/:id',
  requireVerify,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const status = req.body?.status as 'reviewed' | 'resolved' | 'dismissed';
    if (!isValidEntityId(id) || !['reviewed', 'resolved', 'dismissed'].includes(status)) {
      res.status(400).json({ error: 'Valid report ID and status are required.' });
      return;
    }

    const updated = updateAiReportReview({
      id,
      status,
      adminNote: typeof req.body?.adminNote === 'string' ? req.body.adminNote : undefined,
      reviewedByUid: req.adminContext!.uid,
    });

    if (!updated) {
      res.status(404).json({ error: 'AI response report not found.' });
      return;
    }

    await logAdminActivity({
      req,
      action: 'REVIEW_AI_REPORT',
      resourceType: 'ai_report',
      resourceId: id,
      summary: `Updated AI response report ${id} to ${status}.`,
    });

    res.json({ report: updated });
  })
);

// ---------------------------------------------------------------------------
// 21. Admin Smart Scanner Submitted OCR & Content Review
// ---------------------------------------------------------------------------

adminRouter.get(
  '/scanner/submissions',
  requireVerify,
  asyncHandler(async (_req, res) => {
    res.json({
      submissions: listSubmittedScansForAdmin(),
    });
  })
);

adminRouter.patch(
  '/scanner/submissions/:id',
  requireVerify,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const reviewStatus = req.body?.reviewStatus as
      | 'submitted_for_review'
      | 'verified'
      | 'rejected'
      | 'published';
    const allowed = ['submitted_for_review', 'verified', 'rejected', 'published'];
    if (!isValidEntityId(id) || !allowed.includes(reviewStatus)) {
      res.status(400).json({ error: 'Valid submission ID and review status are required.' });
      return;
    }

    if (reviewStatus === 'published' && !canPublishContent(req.adminContext!.role)) {
      res.status(403).json({
        error: 'Only Content Manager, Admin, or Super Admin can publish verified scan content.',
      });
      return;
    }

    const updated = reviewStudentScanAsAdmin({
      id,
      reviewStatus,
      correctedText:
        typeof req.body?.correctedText === 'string' ? req.body.correctedText : undefined,
      title: typeof req.body?.title === 'string' ? req.body.title : undefined,
      reviewerNotes:
        typeof req.body?.reviewerNotes === 'string' ? req.body.reviewerNotes : undefined,
      reviewedByUid: req.adminContext!.uid,
    });

    if (!updated) {
      res.status(404).json({ error: 'Submitted scan not found for review.' });
      return;
    }

    await logAdminActivity({
      req,
      action: 'REVIEW_SCAN_SUBMISSION',
      resourceType: 'scanner_submission',
      resourceId: id,
      summary: `Marked submitted scan "${updated.title}" as ${reviewStatus}.`,
    });

    res.json({ submission: updated });
  })
);

// ---------------------------------------------------------------------------
// 22. Admin Announcements, Exam Alerts & Important Dates CMS (Prompt 13)
// ---------------------------------------------------------------------------

adminRouter.get(
  '/announcements',
  asyncHandler(async (_req, res) => {
    res.json({
      announcements: listAllAnnouncementsForAdmin(),
    });
  })
);

adminRouter.post(
  '/announcements',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const validation = validateAnnouncementInput((req.body ?? {}) as Record<string, unknown>);
    if (!validation.ok || !validation.value) {
      res.status(400).json({ error: validation.errors.join(' ') });
      return;
    }

    if (
      (validation.value.status === 'published' || validation.value.status === 'scheduled') &&
      !canPublishContent(req.adminContext!.role)
    ) {
      res.status(403).json({
        error: 'Only Content Manager, Admin, or Super Admin can publish or schedule student alerts.',
      });
      return;
    }

    const record = createAnnouncementAsAdmin({
      input: validation.value,
      adminUid: req.adminContext!.uid,
      adminEmail: req.adminContext!.email,
    });

    await logAdminActivity({
      req,
      action: 'CREATE_ANNOUNCEMENT',
      resourceType: 'announcements',
      resourceId: record.id,
      summary: `Created ${record.isExamAlert ? 'exam alert' : 'announcement'} "${record.title}" (${record.status}).`,
    });

    res.status(201).json({ announcement: record });
  })
);

adminRouter.put(
  '/announcements/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid announcement ID.' });
      return;
    }

    const validation = validateAnnouncementInput((req.body ?? {}) as Record<string, unknown>);
    if (!validation.ok || !validation.value) {
      res.status(400).json({ error: validation.errors.join(' ') });
      return;
    }

    if (
      (validation.value.status === 'published' || validation.value.status === 'scheduled') &&
      !canPublishContent(req.adminContext!.role)
    ) {
      res.status(403).json({
        error: 'Only Content Manager, Admin, or Super Admin can publish or schedule student alerts.',
      });
      return;
    }

    const updated = updateAnnouncementAsAdmin({
      id,
      input: validation.value,
      adminUid: req.adminContext!.uid,
      adminEmail: req.adminContext!.email,
    });
    if (!updated) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }

    await logAdminActivity({
      req,
      action: 'UPDATE_ANNOUNCEMENT',
      resourceType: 'announcements',
      resourceId: id,
      summary: `Updated "${updated.title}" (${updated.status}${
        updated.examDate ? `, date: ${updated.examDate} [${updated.verificationStatus}]` : ''
      }).`,
    });

    res.json({ announcement: updated });
  })
);

adminRouter.patch(
  '/announcements/:id/status',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const status = req.body?.status;
    if (!isValidEntityId(id) || !['draft', 'scheduled', 'published', 'archived'].includes(status)) {
      res.status(400).json({ error: 'Valid announcement ID and lifecycle status are required.' });
      return;
    }

    if ((status === 'published' || status === 'archived') && !canPublishContent(req.adminContext!.role)) {
      res.status(403).json({
        error: 'Only Content Manager, Admin, or Super Admin can publish or archive announcements.',
      });
      return;
    }

    const updated = transitionAnnouncementStatusAsAdmin({
      id,
      status,
      adminUid: req.adminContext!.uid,
    });
    if (!updated) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }

    await logAdminActivity({
      req,
      action: 'TRANSITION_ANNOUNCEMENT_STATUS',
      resourceType: 'announcements',
      resourceId: id,
      summary: `Transitioned announcement "${updated.title}" to ${status}.`,
    });

    res.json({ announcement: updated });
  })
);

adminRouter.delete(
  '/announcements/:id',
  requireContentDelete,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: 'Invalid announcement ID.' });
      return;
    }
    const deleted = deleteAnnouncementAsAdmin(id);
    if (!deleted) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }

    await logAdminActivity({
      req,
      action: 'DELETE_ANNOUNCEMENT',
      resourceType: 'announcements',
      resourceId: id,
      summary: `Deleted announcement ${id}.`,
    });

    res.json({ deleted: true, id });
  })
);

// ---------------------------------------------------------------------------
// 20. PDF Error Alerts & One-Click Repair Center
// ---------------------------------------------------------------------------

adminRouter.get(
  '/pdf-errors',
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const statusParam =
      req.query.status === 'open' || req.query.status === 'resolved'
        ? req.query.status
        : 'all';
    const shouldScan = req.query.scan === '1' || req.query.scan === 'true';

    let scannedCount = 0;
    let issuesFound = 0;

    if (shouldScan) {
      const [assets, pdfDocs, papers, notes] = await Promise.all([
        cachedAdminListCollection<UploadedAssetRecord>('uploaded_assets', token, { forceRefresh: true }).catch(() => []),
        cachedAdminListCollection<PdfDocument>('pdf_documents', token, { forceRefresh: true }).catch(() => []),
        cachedAdminListCollection<QuestionPaper>('question_papers', token, { forceRefresh: true }).catch(() => []),
        cachedAdminListCollection<StudyNote>('notes', token, { forceRefresh: true }).catch(() => []),
      ]);

      const assetMap = new Map<string, UploadedAssetRecord>();
      for (const a of assets) {
        assetMap.set(a.id, a);
        if (a.kind === 'pdf') {
          enrichPdfErrorMetadata(a.id, {
            title: a.title || a.fileName,
            fileName: a.fileName,
            boardId: a.boardId,
            classLevel: a.classLevel,
            subjectId: a.subjectId,
            sourceType: 'uploaded_asset',
            recordId: a.id,
          });
        }
      }

      for (const p of papers) {
        if (!p.pdfAssetId) continue;
        scannedCount += 1;
        enrichPdfErrorMetadata(p.pdfAssetId, {
          sourceType: 'question_paper',
          recordId: p.id,
          title: p.title,
          fileName: p.fileName,
          boardId: p.boardId,
          classLevel: p.classLevel,
          subjectId: p.subjectId,
        });
        const asset = assetMap.get(p.pdfAssetId);
        if (!asset) {
          issuesFound += 1;
          recordPdfErrorAlert({
            assetId: p.pdfAssetId,
            code: 'ASSET_NOT_FOUND',
            message: 'Question Paper ki PDF file File Storage mein missing hai.',
            httpStatus: 404,
            sourceType: 'question_paper',
            recordId: p.id,
            title: p.title,
            fileName: p.fileName,
            boardId: p.boardId,
            classLevel: p.classLevel,
            subjectId: p.subjectId,
            reportedBy: 'health_scan',
          });
        } else if (
          p.status === 'published' &&
          (asset.status !== 'published' || asset.accessLevel === 'authenticated')
        ) {
          issuesFound += 1;
          recordPdfErrorAlert({
            assetId: p.pdfAssetId,
            code: 'DRAFT_OR_RESTRICTED',
            message: 'Question Paper published hai par linked PDF asset Draft/Restricted hai.',
            httpStatus: 403,
            sourceType: 'question_paper',
            recordId: p.id,
            title: p.title,
            fileName: p.fileName,
            boardId: p.boardId,
            classLevel: p.classLevel,
            subjectId: p.subjectId,
            reportedBy: 'health_scan',
          });
        } else if (
          asset.storageProvider === 'firestore_chunked' &&
          (!asset.chunkCount || asset.chunkCount <= 0)
        ) {
          issuesFound += 1;
          recordPdfErrorAlert({
            assetId: p.pdfAssetId,
            code: 'CHUNKS_MISSING',
            message: 'Linked PDF asset ke data chunks 0 hain (incomplete upload).',
            httpStatus: 404,
            sourceType: 'question_paper',
            recordId: p.id,
            title: p.title,
            fileName: p.fileName,
            boardId: p.boardId,
            classLevel: p.classLevel,
            subjectId: p.subjectId,
            reportedBy: 'health_scan',
          });
        }
      }

      for (const d of pdfDocs) {
        if (!d.pdfAssetId) continue;
        scannedCount += 1;
        enrichPdfErrorMetadata(d.pdfAssetId, {
          sourceType: 'pdf_document',
          recordId: d.id,
          title: d.title,
          fileName: d.fileName,
          boardId: d.boardId,
          classLevel: d.classLevel,
          subjectId: d.subjectId,
        });
        const asset = assetMap.get(d.pdfAssetId);
        if (!asset) {
          issuesFound += 1;
          recordPdfErrorAlert({
            assetId: d.pdfAssetId,
            code: 'ASSET_NOT_FOUND',
            message: 'Study PDF ki file File Storage mein missing hai.',
            httpStatus: 404,
            sourceType: 'pdf_document',
            recordId: d.id,
            title: d.title,
            fileName: d.fileName,
            boardId: d.boardId,
            classLevel: d.classLevel,
            subjectId: d.subjectId,
            reportedBy: 'health_scan',
          });
        } else if (
          d.status === 'published' &&
          (asset.status !== 'published' || asset.accessLevel === 'authenticated')
        ) {
          issuesFound += 1;
          recordPdfErrorAlert({
            assetId: d.pdfAssetId,
            code: 'DRAFT_OR_RESTRICTED',
            message: 'Study PDF published hai par linked file Draft/Restricted hai.',
            httpStatus: 403,
            sourceType: 'pdf_document',
            recordId: d.id,
            title: d.title,
            fileName: d.fileName,
            boardId: d.boardId,
            classLevel: d.classLevel,
            subjectId: d.subjectId,
            reportedBy: 'health_scan',
          });
        } else if (
          asset.storageProvider === 'firestore_chunked' &&
          (!asset.chunkCount || asset.chunkCount <= 0)
        ) {
          issuesFound += 1;
          recordPdfErrorAlert({
            assetId: d.pdfAssetId,
            code: 'CHUNKS_MISSING',
            message: 'Study PDF ke data chunks 0 hain (incomplete upload).',
            httpStatus: 404,
            sourceType: 'pdf_document',
            recordId: d.id,
            title: d.title,
            fileName: d.fileName,
            boardId: d.boardId,
            classLevel: d.classLevel,
            subjectId: d.subjectId,
            reportedBy: 'health_scan',
          });
        }
      }

      for (const n of notes) {
        if (!n.documentAssetId) continue;
        scannedCount += 1;
        enrichPdfErrorMetadata(n.documentAssetId, {
          sourceType: 'note',
          recordId: n.id,
          title: n.title,
          boardId: n.boardId,
          classLevel: n.classLevel,
          subjectId: n.subjectId,
        });
        const asset = assetMap.get(n.documentAssetId);
        if (!asset) {
          issuesFound += 1;
          recordPdfErrorAlert({
            assetId: n.documentAssetId,
            code: 'ASSET_NOT_FOUND',
            message: 'Study Note ki attached PDF/DOCX file File Storage mein missing hai.',
            httpStatus: 404,
            sourceType: 'note',
            recordId: n.id,
            title: n.title,
            boardId: n.boardId,
            classLevel: n.classLevel,
            subjectId: n.subjectId,
            reportedBy: 'health_scan',
          });
        } else if (
          n.status === 'published' &&
          (asset.status !== 'published' || asset.accessLevel === 'authenticated')
        ) {
          issuesFound += 1;
          recordPdfErrorAlert({
            assetId: n.documentAssetId,
            code: 'DRAFT_OR_RESTRICTED',
            message: 'Study Note published hai par attached file Draft/Restricted hai.',
            httpStatus: 403,
            sourceType: 'note',
            recordId: n.id,
            title: n.title,
            boardId: n.boardId,
            classLevel: n.classLevel,
            subjectId: n.subjectId,
            reportedBy: 'health_scan',
          });
        }
      }

      markPdfHealthScanCompleted();
    }

    const result = listPdfErrorAlerts(statusParam);
    res.json({
      ...result,
      scan: shouldScan ? { scannedCount, issuesFound } : undefined,
    });
  })
);

adminRouter.post(
  '/pdf-errors/:id/resolve',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : undefined;
    const updated = resolvePdfErrorAlert(id, req.adminContext!.uid, note || 'Marked resolved by admin');
    if (!updated) {
      res.status(404).json({ error: 'PDF error alert not found.' });
      return;
    }
    res.json({ alert: updated });
  })
);

adminRouter.delete(
  '/pdf-errors/:id',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const deleted = deletePdfErrorAlert(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'PDF error alert not found.' });
      return;
    }
    res.json({ deleted: true, id: req.params.id });
  })
);

adminRouter.post(
  '/pdf-errors/:id/fix',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const token = req.adminContext!.bearerToken;
    const id = req.params.id;
    const action = typeof req.body?.action === 'string' ? req.body.action : '';
    const alert = getPdfErrorAlertById(id);
    if (!alert) {
      res.status(404).json({ error: 'PDF error alert not found.' });
      return;
    }

    if (action === 'publish_sync') {
      let synced = false;
      if (isValidEntityId(alert.assetId)) {
        await syncLinkedAssetStatus(alert.assetId, 'published', token);
        synced = true;
      }
      if (alert.sourceType === 'question_paper' && alert.recordId && isValidEntityId(alert.recordId)) {
        const paper = await firestoreGetDocument<QuestionPaper>('question_papers', alert.recordId, token);
        if (paper) {
          await firestoreCommitDocument({
            collectionName: 'question_papers',
            docId: paper.id,
            isCreate: false,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: { ...paper, verificationStatus: 'verified', status: 'published' },
          });
          synced = true;
        }
      } else if (alert.sourceType === 'pdf_document' && alert.recordId && isValidEntityId(alert.recordId)) {
        const doc = await firestoreGetDocument<PdfDocument>('pdf_documents', alert.recordId, token);
        if (doc) {
          await firestoreCommitDocument({
            collectionName: 'pdf_documents',
            docId: doc.id,
            isCreate: false,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: { ...doc, verificationStatus: 'verified', status: 'published' },
          });
          synced = true;
        }
      }
      const resolved = resolvePdfErrorAlert(id, req.adminContext!.uid, 'Published & synced asset');
      await logAdminActivity({
        req,
        action: 'FIX_PDF_PUBLISH_SYNC',
        resourceType: alert.sourceType,
        resourceId: alert.recordId || alert.assetId,
        summary: `Fixed & published broken PDF "${alert.title || alert.assetId}".`,
      });
      res.json({ ok: synced, alert: resolved, message: 'PDF published & synced — ab students khol sakte hain.' });
      return;
    }

    if (action === 'replace_asset') {
      const newAssetId = typeof req.body?.newAssetId === 'string' ? req.body.newAssetId.trim() : '';
      const newFileName = typeof req.body?.newFileName === 'string' ? req.body.newFileName.trim() : '';
      if (!isValidEntityId(newAssetId)) {
        res.status(400).json({ error: 'Valid replacement PDF assetId is required.' });
        return;
      }

      await syncLinkedAssetStatus(newAssetId, 'published', token);

      let updatedCount = 0;
      // Update direct record if known
      if (alert.sourceType === 'question_paper' && alert.recordId && isValidEntityId(alert.recordId)) {
        const paper = await firestoreGetDocument<QuestionPaper>('question_papers', alert.recordId, token);
        if (paper) {
          await firestoreCommitDocument({
            collectionName: 'question_papers',
            docId: paper.id,
            isCreate: false,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: {
              ...paper,
              pdfAssetId: newAssetId,
              fileName: newFileName || paper.fileName,
              verificationStatus: 'verified',
              status: 'published',
            },
          });
          updatedCount += 1;
        }
      } else if (alert.sourceType === 'pdf_document' && alert.recordId && isValidEntityId(alert.recordId)) {
        const doc = await firestoreGetDocument<PdfDocument>('pdf_documents', alert.recordId, token);
        if (doc) {
          await firestoreCommitDocument({
            collectionName: 'pdf_documents',
            docId: doc.id,
            isCreate: false,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: {
              ...doc,
              pdfAssetId: newAssetId,
              fileName: newFileName || doc.fileName,
              verificationStatus: 'verified',
              status: 'published',
            },
          });
          updatedCount += 1;
        }
      } else if (alert.sourceType === 'note' && alert.recordId && isValidEntityId(alert.recordId)) {
        const note = await firestoreGetDocument<StudyNote>('notes', alert.recordId, token);
        if (note) {
          await firestoreCommitDocument({
            collectionName: 'notes',
            docId: note.id,
            isCreate: false,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: { ...note, documentAssetId: newAssetId, status: 'published' },
          });
          updatedCount += 1;
        }
      }

      // Also scan any other record still pointing to the broken old assetId
      if (updatedCount === 0 && isValidEntityId(alert.assetId)) {
        const [papers, docs, notes] = await Promise.all([
          firestoreListCollection<QuestionPaper>('question_papers', token).catch(() => []),
          firestoreListCollection<PdfDocument>('pdf_documents', token).catch(() => []),
          firestoreListCollection<StudyNote>('notes', token).catch(() => []),
        ]);
        for (const p of papers.filter((x) => x.pdfAssetId === alert.assetId)) {
          await firestoreCommitDocument({
            collectionName: 'question_papers',
            docId: p.id,
            isCreate: false,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: { ...p, pdfAssetId: newAssetId, fileName: newFileName || p.fileName, verificationStatus: 'verified', status: 'published' },
          });
          updatedCount += 1;
        }
        for (const d of docs.filter((x) => x.pdfAssetId === alert.assetId)) {
          await firestoreCommitDocument({
            collectionName: 'pdf_documents',
            docId: d.id,
            isCreate: false,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: { ...d, pdfAssetId: newAssetId, fileName: newFileName || d.fileName, verificationStatus: 'verified', status: 'published' },
          });
          updatedCount += 1;
        }
        for (const n of notes.filter((x) => x.documentAssetId === alert.assetId)) {
          await firestoreCommitDocument({
            collectionName: 'notes',
            docId: n.id,
            isCreate: false,
            includeUpdatedAtServerTime: true,
            bearerToken: token,
            data: { ...n, documentAssetId: newAssetId, status: 'published' },
          });
          updatedCount += 1;
        }
      }

      resolveAlertsForAsset(alert.assetId, req.adminContext!.uid, `Replaced with ${newAssetId}`);
      await logAdminActivity({
        req,
        action: 'FIX_PDF_REPLACE_ASSET',
        resourceType: alert.sourceType,
        resourceId: alert.recordId || alert.assetId,
        summary: `Replaced broken PDF "${alert.title || alert.assetId}" with new asset ${newAssetId}.`,
      });
      res.json({
        ok: true,
        updatedCount,
        message: `Nayi PDF successfully replace aur publish ho gayi (${updatedCount} record updated).`,
      });
      return;
    }

    if (action === 'delete_record') {
      if (!canDeleteRecords(req.adminContext!.role)) {
        res.status(403).json({ error: 'Only Admin or Super Admin can delete records.' });
        return;
      }

      let deletedCount = 0;
      const [papers, docs, notes] = await Promise.all([
        firestoreListCollection<QuestionPaper>('question_papers', token).catch(() => []),
        firestoreListCollection<PdfDocument>('pdf_documents', token).catch(() => []),
        firestoreListCollection<StudyNote>('notes', token).catch(() => []),
      ]);

      for (const p of papers.filter((x) => x.id === alert.recordId || x.pdfAssetId === alert.assetId)) {
        await firestoreDeleteDocument('question_papers', p.id, token).catch(() => {});
        deletedCount += 1;
      }
      for (const d of docs.filter((x) => x.id === alert.recordId || x.pdfAssetId === alert.assetId)) {
        await firestoreDeleteDocument('pdf_documents', d.id, token).catch(() => {});
        deletedCount += 1;
      }
      for (const n of notes.filter((x) => x.id === alert.recordId || x.documentAssetId === alert.assetId)) {
        await firestoreDeleteDocument('notes', n.id, token).catch(() => {});
        deletedCount += 1;
      }

      if (isValidEntityId(alert.assetId)) {
        const assetDoc = await firestoreGetDocument<UploadedAssetRecord>('uploaded_assets', alert.assetId, token).catch(() => null);
        if (assetDoc) {
          await deleteAssetChunks(alert.assetId, token).catch(() => {});
          await firestoreDeleteDocument('uploaded_assets', alert.assetId, token).catch(() => {});
          deletedCount += 1;
        }
      }

      deletePdfErrorAlert(id);
      await logAdminActivity({
        req,
        action: 'DELETE_BROKEN_PDF',
        resourceType: alert.sourceType,
        resourceId: alert.recordId || alert.assetId,
        summary: `Deleted broken PDF "${alert.title || alert.assetId}" (${deletedCount} Firestore record(s) removed).`,
      });
      res.json({
        ok: true,
        deletedCount,
        message: `Broken PDF aur uska record delete ho gaya (${deletedCount} removed).`,
      });
      return;
    }

    res.status(400).json({ error: 'Invalid repair action. Use publish_sync, replace_asset, or delete_record.' });
  })
);

// ---------------------------------------------------------------------------
// 21. PDF Auto-Doctor & Model Paper Classifier Bot
// ---------------------------------------------------------------------------

adminRouter.get(
  '/pdf-bot/status',
  asyncHandler(async (req, res) => {
    const state = getPdfDoctorBotState();
    res.json({
      settings: state.settings,
      lastRun: state.lastRun,
      canDelete: canDeleteRecords(req.adminContext!.role),
    });
  })
);

adminRouter.put(
  '/pdf-bot/settings',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const patch = {
      autoRunOnUpload:
        typeof req.body?.autoRunOnUpload === 'boolean' ? req.body.autoRunOnUpload : undefined,
      autoDeleteUnsolvable:
        typeof req.body?.autoDeleteUnsolvable === 'boolean'
          ? req.body.autoDeleteUnsolvable
          : undefined,
      autoClassifyModelPapers:
        typeof req.body?.autoClassifyModelPapers === 'boolean'
          ? req.body.autoClassifyModelPapers
          : undefined,
    };
    const updated = updatePdfDoctorBotSettings(patch);
    await logAdminActivity({
      req,
      action: 'UPDATE_PDF_BOT_SETTINGS',
      resourceType: 'pdf_bot',
      resourceId: 'settings',
      summary: `Updated PDF Doctor Bot settings (autoUpload=${updated.autoRunOnUpload}, autoDelete=${updated.autoDeleteUnsolvable}, autoClassify=${updated.autoClassifyModelPapers}).`,
    });
    res.json({
      settings: updated,
      canDelete: canDeleteRecords(req.adminContext!.role),
    });
  })
);

adminRouter.post(
  '/pdf-bot/run',
  requireContentWrite,
  asyncHandler(async (req, res) => {
    const ctx = req.adminContext!;
    const dryRun = req.body?.dryRun === true;
    const autoDeleteUnsolvable =
      typeof req.body?.autoDeleteUnsolvable === 'boolean'
        ? req.body.autoDeleteUnsolvable
        : undefined;
    const autoClassify =
      typeof req.body?.autoClassify === 'boolean' ? req.body.autoClassify : undefined;

    const report = await runPdfDoctorBot({
      token: ctx.bearerToken,
      adminUid: ctx.uid,
      canDelete: canDeleteRecords(ctx.role),
      dryRun,
      autoDeleteUnsolvable,
      autoClassify,
      triggeredBy: 'manual_admin',
    });

    if (!dryRun) {
      await logAdminActivity({
        req,
        action: 'RUN_PDF_DOCTOR_BOT',
        resourceType: 'pdf_bot',
        resourceId: report.runId,
        summary: `PDF Bot ran: ${report.summary.fixedCount} fixed, ${report.summary.deletedCount} deleted, ${report.summary.addedToYearSubjectCount} added to Year+Subject, ${report.summary.classifiedCount} classified.`,
      });
    }

    res.json({
      report,
      alertsSummary: listPdfErrorAlerts('open').summary,
    });
  })
);




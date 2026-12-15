/**
 * Authorized AI Admin Tools & Security Enforcement Layer
 *
 * Implements explicit validated tools with:
 * - Granular permission checks & pause/revoke gates
 * - 3 Execution Modes: AUTOMATIC, APPROVAL_REQUIRED, RESTRICTED
 * - Curriculum metadata detection, duplicate checking, and missing-field alerts
 * - Content revisions (1-click rollback) & immutable audit trail
 * - Notification drafting, previewing, IST scheduling, and approval gating
 */

import { createSafeId } from '../../shared/domain/adminValidation.ts';
import type {
  AcademicStream,
  Chapter,
  EducationBoard,
  PdfDocument,
  PracticeTest,
  PyqQuestion,
  QuestionPaper,
  StudyNote,
  Subject,
} from '../../shared/types/academic.ts';
import type {
  AiAdminBulkScheduleItemInput,
  AiAdminBulkSchedulePreviewItem,
  AiAdminConfig,
  AiAdminDashboardIntelligence,
  AiAdminExecutionMode,
  AiAdminNotificationDraftInput,
  AiAdminPendingApprovalPreview,
  AiAdminTask,
  AiAdminToolName,
  AiAdminWorkflowId,
  ContentRevisionRecord,
  ContentRevisionResourceType,
} from '../../shared/types/aiAdmin.ts';
import {
  AI_ADMIN_TOOL_POLICIES,
  computeRecurringIstSlots,
  formatIstTimestamp,
  getIstDateKey,
  getWorkflowDefinition,
  isWithinIstWorkingHours,
  parseIstDateTimeToUtcIso,
  resolveEffectiveToolExecutionMode,
} from './aiAdminKnowledgeBase.ts';
import {
  appendAiAdminAuditLog,
  createAiAdminTask,
  getAiAdminConfig,
  getAiAdminTask,
  getContentRevision,
  listAiAdminAuditLogs,
  listAiAdminTasks,
  listContentRevisions,
  saveContentRevision,
  updateAiAdminTask,
} from './aiAdminStore.ts';
import { searchDuckDuckGo } from './duckduckgoService.ts';
import {
  firestoreCommitDocument,
  firestoreGetDocument,
  firestoreListCollection,
  getFirebaseConfig,
} from './firestoreRest.ts';
import {
  INTEGRATION_CATALOG_BY_ID,
  VIDYA_MODULES_LIST,
  sanitizeForAuditLog,
} from '../../shared/domain/integrations.ts';
import type { IntegrationId, VidyaModuleId } from '../../shared/types/integrations.ts';
import {
  buildIntegrationCenterOverview,
  listIntegrationActivityLogs,
  updateIntegrationConfigRecord,
} from './integrationRegistryStore.ts';
import {
  createAnnouncementAsAdmin,
  emitCurriculumPublicationNotification,
  listAllAnnouncementsForAdmin,
  transitionAnnouncementStatusAsAdmin,
  validateAnnouncementInput,
} from './notificationsStore.ts';
import { getAdsterraSnapshotForAi } from './adsterraService.ts';
import { computeCtr } from '../../shared/domain/adsterra.ts';

export interface CurriculumSnapshot {
  boards: EducationBoard[];
  streams: AcademicStream[];
  subjects: Subject[];
  chapters: Chapter[];
  notes: StudyNote[];
  pdfDocuments: PdfDocument[];
  pyqs: PyqQuestion[];
  questionPapers: QuestionPaper[];
  tests: PracticeTest[];
}

export interface AiAdminExecutionContext {
  adminUid: string;
  adminEmail: string;
  bearerToken?: string;
  actorType?: 'vidya_ai_admin' | 'human_admin' | 'scheduler';
  bypassHumanApprovalCheck?: boolean; // Set ONLY after explicit admin approval action
  now?: Date;
  curriculumOverride?: Partial<CurriculumSnapshot>;
  fetchImpl?: typeof fetch;
}

export interface AiAdminToolExecutionOutcome<T = Record<string, unknown>> {
  ok: boolean;
  code?: string;
  message: string;
  toolName: AiAdminToolName;
  executionMode: AiAdminExecutionMode;
  requiresApproval?: boolean;
  approvalCard?: AiAdminPendingApprovalPreview;
  task?: AiAdminTask;
  missingFields?: string[];
  data?: T;
}

export function normalizeTextForSimilarity(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function computeTokenSimilarity(a: string, b: string): number {
  const tokensA = new Set(normalizeTextForSimilarity(a).split(' ').filter((w) => w.length > 2));
  const tokensB = new Set(normalizeTextForSimilarity(b).split(' ').filter((w) => w.length > 2));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export async function loadCurriculumSnapshot(
  ctx: AiAdminExecutionContext
): Promise<CurriculumSnapshot> {
  const ov = ctx.curriculumOverride;
  if (ov && (ov.notes || ov.pdfDocuments || ov.pyqs || ov.subjects || ov.chapters || ov.tests)) {
    return {
      boards: ov.boards ?? [],
      streams: ov.streams ?? [],
      subjects: ov.subjects ?? [],
      chapters: ov.chapters ?? [],
      notes: ov.notes ?? [],
      pdfDocuments: ov.pdfDocuments ?? [],
      pyqs: ov.pyqs ?? [],
      questionPapers: ov.questionPapers ?? [],
      tests: ov.tests ?? [],
    };
  }

  if (!ctx.bearerToken || !getFirebaseConfig()) {
    return {
      boards: ov?.boards ?? [],
      streams: ov?.streams ?? [],
      subjects: ov?.subjects ?? [],
      chapters: ov?.chapters ?? [],
      notes: ov?.notes ?? [],
      pdfDocuments: ov?.pdfDocuments ?? [],
      pyqs: ov?.pyqs ?? [],
      questionPapers: ov?.questionPapers ?? [],
      tests: ov?.tests ?? [],
    };
  }

  const [boards, streams, subjects, chapters, notes, pdfDocuments, pyqs, questionPapers, tests] =
    await Promise.all([
      firestoreListCollection<EducationBoard>('boards', ctx.bearerToken).catch(() => [] as EducationBoard[]),
      firestoreListCollection<AcademicStream>('streams', ctx.bearerToken).catch(() => [] as AcademicStream[]),
      firestoreListCollection<Subject>('subjects', ctx.bearerToken).catch(() => [] as Subject[]),
      firestoreListCollection<Chapter>('chapters', ctx.bearerToken).catch(() => [] as Chapter[]),
      firestoreListCollection<StudyNote>('notes', ctx.bearerToken).catch(() => [] as StudyNote[]),
      firestoreListCollection<PdfDocument>('pdf_documents', ctx.bearerToken).catch(() => [] as PdfDocument[]),
      firestoreListCollection<PyqQuestion>('pyqs', ctx.bearerToken).catch(() => [] as PyqQuestion[]),
      firestoreListCollection<QuestionPaper>('question_papers', ctx.bearerToken).catch(
        () => [] as QuestionPaper[]
      ),
      firestoreListCollection<PracticeTest>('tests', ctx.bearerToken).catch(() => [] as PracticeTest[]),
    ]);

  return { boards, streams, subjects, chapters, notes, pdfDocuments, pyqs, questionPapers, tests };
}

export async function authorizeToolInvocation(params: {
  toolName: AiAdminToolName;
  ctx: AiAdminExecutionContext;
  resourceType?: string;
  resourceId?: string;
  isMutating?: boolean;
}): Promise<{ allowed: boolean; mode: AiAdminExecutionMode; errorCode?: string; message?: string }> {
  const cfg: AiAdminConfig = getAiAdminConfig();
  const policy = AI_ADMIN_TOOL_POLICIES[params.toolName];
  const mode = resolveEffectiveToolExecutionMode(params.toolName, cfg);
  const actorType = params.ctx.actorType ?? 'vidya_ai_admin';

  // Mode 3: Strictly Restricted — never permitted for AI Admin
  if (!policy || mode === 'restricted') {
    await appendAiAdminAuditLog(
      {
        actorType,
        actorUid: params.ctx.adminUid,
        actorEmail: params.ctx.adminEmail,
        action: `blocked_${params.toolName}`,
        toolName: params.toolName,
        executionMode: 'restricted',
        resourceType: params.resourceType || policy?.targetModule || 'restricted',
        resourceId: params.resourceId || 'global',
        summary: `Blocked restricted administrative operation (${params.toolName}).`,
        reason: 'Strictly restricted operation (Mode 3) cannot be executed autonomously by Vidya AI.',
        approvalStatus: 'blocked',
        outcome: 'blocked',
      },
      params.ctx.bearerToken
    );
    return {
      allowed: false,
      mode: 'restricted',
      errorCode: 'AI_RESTRICTED_ACTION',
      message:
        policy?.description ||
        'This action is strictly restricted and must be performed manually by an authorized super admin.',
    };
  }

  if (cfg.revokedAt) {
    await appendAiAdminAuditLog(
      {
        actorType,
        actorUid: params.ctx.adminUid,
        actorEmail: params.ctx.adminEmail,
        action: `denied_${params.toolName}`,
        toolName: params.toolName,
        executionMode: mode,
        resourceType: params.resourceType || policy.targetModule,
        resourceId: params.resourceId || 'global',
        summary: `Denied ${params.toolName} because Personal AI Admin access is revoked.`,
        reason: `Revoked at ${cfg.revokedAt}`,
        approvalStatus: 'blocked',
        outcome: 'blocked',
      },
      params.ctx.bearerToken
    );
    return {
      allowed: false,
      mode,
      errorCode: 'AI_ACCESS_REVOKED',
      message: 'Vidya AI Admin access has been revoked by the owner. Restore access in Owner Controls first.',
    };
  }

  if (!cfg.enabled) {
    await appendAiAdminAuditLog(
      {
        actorType,
        actorUid: params.ctx.adminUid,
        actorEmail: params.ctx.adminEmail,
        action: `denied_${params.toolName}`,
        toolName: params.toolName,
        executionMode: mode,
        resourceType: params.resourceType || policy.targetModule,
        resourceId: params.resourceId || 'global',
        summary: `Denied ${params.toolName} because AI Admin Manager is disabled.`,
        reason: 'AI Admin Manager disabled in Owner Controls.',
        approvalStatus: 'blocked',
        outcome: 'blocked',
      },
      params.ctx.bearerToken
    );
    return {
      allowed: false,
      mode,
      errorCode: 'AI_ACCESS_DISABLED',
      message: 'Vidya AI Admin Manager is currently disabled in Owner Controls.',
    };
  }

  if (cfg.paused && params.isMutating !== false) {
    await appendAiAdminAuditLog(
      {
        actorType,
        actorUid: params.ctx.adminUid,
        actorEmail: params.ctx.adminEmail,
        action: `paused_${params.toolName}`,
        toolName: params.toolName,
        executionMode: mode,
        resourceType: params.resourceType || policy.targetModule,
        resourceId: params.resourceId || 'global',
        summary: `Blocked mutating action ${params.toolName} while AI automations are emergency-paused.`,
        reason: 'Emergency Pause active.',
        approvalStatus: 'blocked',
        outcome: 'blocked',
      },
      params.ctx.bearerToken
    );
    return {
      allowed: false,
      mode,
      errorCode: 'AI_AUTOMATIONS_PAUSED',
      message: 'All Vidya AI automations are paused. Resume automations in Owner Controls before running mutations.',
    };
  }

  if (policy.requiredPermission && !cfg.permissions[policy.requiredPermission]) {
    await appendAiAdminAuditLog(
      {
        actorType,
        actorUid: params.ctx.adminUid,
        actorEmail: params.ctx.adminEmail,
        action: `permission_denied_${params.toolName}`,
        toolName: params.toolName,
        executionMode: mode,
        resourceType: params.resourceType || policy.targetModule,
        resourceId: params.resourceId || 'global',
        summary: `Permission "${policy.requiredPermission}" is disabled for ${params.toolName}.`,
        reason: `Owner revoked permission: ${policy.requiredPermission}`,
        approvalStatus: 'blocked',
        outcome: 'blocked',
      },
      params.ctx.bearerToken
    );
    return {
      allowed: false,
      mode,
      errorCode: 'AI_PERMISSION_DENIED',
      message: `Permission "${policy.requiredPermission}" is currently turned off in Owner Controls.`,
    };
  }

  return { allowed: true, mode };
}

export async function toolGetAdminDashboard(
  ctx: AiAdminExecutionContext
): Promise<AiAdminToolExecutionOutcome<AiAdminDashboardIntelligence>> {
  const auth = await authorizeToolInvocation({
    toolName: 'get_admin_dashboard',
    ctx,
    isMutating: false,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'get_admin_dashboard',
      executionMode: auth.mode,
    };
  }

  const now = ctx.now ?? new Date();
  const cfg = getAiAdminConfig();
  const curriculum = await loadCurriculumSnapshot(ctx);
  const allTasks = listAiAdminTasks('all');
  const todayIst = getIstDateKey(now);
  const announcements = listAllAnnouncementsForAdmin(now);

  const scheduledTodayIst = allTasks.filter(
    (t) =>
      (t.status === 'scheduled' || t.status === 'publishing') &&
      t.scheduledFor &&
      getIstDateKey(t.scheduledFor) === todayIst
  ).length;

  const dashboard: AiAdminDashboardIntelligence = {
    generatedAtIst: formatIstTimestamp(now),
    aiStatus: {
      enabled: cfg.enabled,
      paused: cfg.paused,
      revoked: Boolean(cfg.revokedAt),
      withinWorkingHoursIst: cfg.workingHoursEnabled
        ? isWithinIstWorkingHours(cfg.workingHoursStartIst, cfg.workingHoursEndIst, now)
        : true,
    },
    taskMetrics: {
      totalTasks: allTasks.length,
      scheduledTodayIst,
      scheduledUpcoming: allTasks.filter((t) => t.status === 'scheduled').length,
      pendingApproval: allTasks.filter((t) => t.status === 'pending_approval').length,
      completedCount: allTasks.filter((t) => t.status === 'completed' || t.status === 'published').length,
      failedCount: allTasks.filter((t) => t.status === 'failed').length,
      runningCount: allTasks.filter((t) => t.status === 'processing' || t.status === 'publishing').length,
    },
    contentMetrics: {
      totalNotes: curriculum.notes.length,
      draftNotes: curriculum.notes.filter((n) => n.status !== 'published').length,
      totalPdfs: curriculum.pdfDocuments.length,
      draftPdfs: curriculum.pdfDocuments.filter((p) => p.status !== 'published').length,
      totalPyqs: curriculum.pyqs.length,
      pendingPyqs: curriculum.pyqs.filter((q) => q.verificationStatus !== 'verified').length,
      totalTests: curriculum.tests.length,
      totalAnnouncements: announcements.length,
      scheduledAnnouncements: announcements.filter((a) => a.status === 'scheduled').length,
    },
    recentFailures: allTasks.filter((t) => t.status === 'failed').slice(0, 6),
    pendingApprovals: allTasks.filter((t) => t.status === 'pending_approval').slice(0, 10),
    scheduledQueue: allTasks
      .filter((t) => t.status === 'scheduled')
      .sort((a, b) => new Date(a.scheduledFor).getTime() - new Date(b.scheduledFor).getTime())
      .slice(0, 12),
    recentActivity: listAiAdminAuditLogs(12),
  };

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'read_dashboard',
      toolName: 'get_admin_dashboard',
      executionMode: auth.mode,
      resourceType: 'overview',
      resourceId: 'global',
      summary: `Fetched admin dashboard metrics (${dashboard.contentMetrics.totalNotes} notes, ${dashboard.taskMetrics.pendingApproval} pending approvals).`,
      reason: 'Admin intelligence overview requested.',
      approvalStatus: 'not_required',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'get_admin_dashboard',
    executionMode: auth.mode,
    message: `Dashboard overview loaded as of ${dashboard.generatedAtIst}.`,
    data: dashboard,
  };
}

export async function toolSearchStudyMaterials(
  ctx: AiAdminExecutionContext,
  filters: {
    query?: string;
    classLevel?: number;
    subjectName?: string;
    status?: string;
    resourceType?: 'all' | 'note' | 'pdf_document' | 'pyq' | 'test';
  }
): Promise<AiAdminToolExecutionOutcome<{ items: Array<Record<string, unknown>> }>> {
  const auth = await authorizeToolInvocation({
    toolName: 'search_study_materials',
    ctx,
    isMutating: false,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'search_study_materials',
      executionMode: auth.mode,
    };
  }

  const snap = await loadCurriculumSnapshot(ctx);
  const subjectById = new Map(snap.subjects.map((s) => [s.id, s]));
  const chapterById = new Map(snap.chapters.map((c) => [c.id, c]));

  const q = normalizeTextForSimilarity(filters.query || '');
  const subjFilter = normalizeTextForSimilarity(filters.subjectName || '');
  const items: Array<Record<string, unknown>> = [];

  const matchesCommon = (item: {
    title?: string;
    classLevel?: number;
    subjectId?: string;
    status?: string;
    extraText?: string;
  }) => {
    if (filters.classLevel && (filters.classLevel === 10 || filters.classLevel === 12)) {
      if (item.classLevel !== filters.classLevel) return false;
    }
    if (filters.status && filters.status !== 'all' && item.status !== filters.status) {
      return false;
    }
    const subj = item.subjectId ? subjectById.get(item.subjectId) : undefined;
    if (subjFilter && (!subj || !normalizeTextForSimilarity(subj.name).includes(subjFilter))) {
      return false;
    }
    if (q) {
      const hay = normalizeTextForSimilarity(
        `${item.title || ''} ${subj?.name || ''} ${item.extraText || ''}`
      );
      if (!q.split(' ').every((tok) => hay.includes(tok))) return false;
    }
    return true;
  };

  if (!filters.resourceType || filters.resourceType === 'all' || filters.resourceType === 'note') {
    for (const n of snap.notes) {
      if (!matchesCommon({ title: n.title, classLevel: n.classLevel, subjectId: n.subjectId, status: n.status, extraText: n.contentMarkdown.slice(0, 300) })) {
        continue;
      }
      items.push({
        resourceType: 'note',
        id: n.id,
        title: n.title,
        classLevel: n.classLevel,
        subjectName: subjectById.get(n.subjectId)?.name || n.subjectId,
        chapterTitle: chapterById.get(n.chapterId)?.title || n.chapterId,
        status: n.status,
        language: n.language,
        updatedAt: n.updatedAt,
      });
    }
  }

  if (!filters.resourceType || filters.resourceType === 'all' || filters.resourceType === 'pdf_document') {
    for (const p of snap.pdfDocuments) {
      if (!matchesCommon({ title: p.title, classLevel: p.classLevel, subjectId: p.subjectId, status: p.status, extraText: p.fileName })) {
        continue;
      }
      items.push({
        resourceType: 'pdf_document',
        id: p.id,
        title: p.title,
        classLevel: p.classLevel,
        subjectName: subjectById.get(p.subjectId)?.name || p.subjectId,
        chapterTitle: (p.chapterId ? chapterById.get(p.chapterId)?.title : undefined) || p.chapterId || '',
        status: p.status,
        verificationStatus: p.verificationStatus,
        fileName: p.fileName,
        updatedAt: p.updatedAt,
      });
    }
  }

  if (!filters.resourceType || filters.resourceType === 'all' || filters.resourceType === 'pyq') {
    for (const qItem of snap.pyqs) {
      if (!matchesCommon({ title: qItem.questionText.slice(0, 140), classLevel: qItem.classLevel, subjectId: qItem.subjectId, status: qItem.status, extraText: qItem.examYear ? String(qItem.examYear) : '' })) {
        continue;
      }
      items.push({
        resourceType: 'pyq',
        id: qItem.id,
        title: qItem.questionText.slice(0, 120),
        classLevel: qItem.classLevel,
        subjectName: subjectById.get(qItem.subjectId)?.name || qItem.subjectId,
        chapterTitle: chapterById.get(qItem.chapterId)?.title || qItem.chapterId,
        status: qItem.status,
        verificationStatus: qItem.verificationStatus,
        examYear: qItem.examYear,
      });
    }
  }

  if (!filters.resourceType || filters.resourceType === 'all' || filters.resourceType === 'test') {
    for (const t of snap.tests) {
      if (!matchesCommon({ title: t.title, classLevel: t.classLevel, subjectId: t.subjectId, status: t.status, extraText: t.description })) {
        continue;
      }
      items.push({
        resourceType: 'test',
        id: t.id,
        title: t.title,
        classLevel: t.classLevel,
        subjectName: subjectById.get(t.subjectId)?.name || t.subjectId,
        status: t.status,
        totalMarks: t.totalMarks,
      });
    }
  }

  return {
    ok: true,
    toolName: 'search_study_materials',
    executionMode: auth.mode,
    message: `Found ${items.length} matching study material item(s).`,
    data: { items: items.slice(0, 40) },
  };
}

export async function toolCheckDuplicates(
  ctx: AiAdminExecutionContext,
  params: { title: string; contentSnippet?: string }
): Promise<
  AiAdminToolExecutionOutcome<{
    hasDuplicates: boolean;
    matches: Array<{ resourceType: string; id: string; title: string; similarity: number; status: string }>;
  }>
> {
  const auth = await authorizeToolInvocation({
    toolName: 'check_duplicates',
    ctx,
    isMutating: false,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'check_duplicates',
      executionMode: auth.mode,
    };
  }

  const snap = await loadCurriculumSnapshot(ctx);
  const queryCombined = `${params.title} ${params.contentSnippet || ''}`.trim();
  const matches: Array<{
    resourceType: string;
    id: string;
    title: string;
    similarity: number;
    status: string;
  }> = [];

  const checkItem = (resourceType: string, id: string, title: string, body: string, status: string) => {
    const exactTitle =
      normalizeTextForSimilarity(title) === normalizeTextForSimilarity(params.title) &&
      params.title.trim().length > 2;
    const simTitle = computeTokenSimilarity(params.title, title);
    const simBody = params.contentSnippet ? computeTokenSimilarity(queryCombined, `${title} ${body}`) : 0;
    const score = exactTitle ? 1 : Math.max(simTitle, simBody);
    if (score >= 0.45) {
      matches.push({
        resourceType,
        id,
        title,
        similarity: Number(score.toFixed(2)),
        status,
      });
    }
  };

  for (const n of snap.notes) checkItem('note', n.id, n.title, n.contentMarkdown.slice(0, 500), n.status);
  for (const p of snap.pdfDocuments) checkItem('pdf_document', p.id, p.title, p.extractedText?.slice(0, 500) || p.fileName, p.status);
  for (const t of snap.tests) checkItem('test', t.id, t.title, t.description, t.status);

  matches.sort((a, b) => b.similarity - a.similarity);

  return {
    ok: true,
    toolName: 'check_duplicates',
    executionMode: auth.mode,
    message:
      matches.length > 0
        ? `Detected ${matches.length} potential duplicate material(s).`
        : 'No duplicate materials found for this title.',
    data: {
      hasDuplicates: matches.length > 0,
      matches: matches.slice(0, 8),
    },
  };
}

/**
 * AI Study Material Manager — detects content type, infers syllabus metadata,
 * checks duplicates, flags missing critical fields (Class 10/12, subject, chapter),
 * and saves a real draft in Firestore (or queued draft task if chapter metadata is missing).
 */
export async function toolCreateMaterialDraft(
  ctx: AiAdminExecutionContext,
  input: {
    title?: string;
    contentText?: string;
    fileName?: string;
    contentType?: 'note' | 'pdf_note' | 'pyq' | 'practice_test';
    boardId?: string;
    classLevel?: number;
    subjectName?: string;
    chapterTitle?: string;
    language?: 'en' | 'hi';
    tags?: string[];
  }
): Promise<AiAdminToolExecutionOutcome> {
  const auth = await authorizeToolInvocation({
    toolName: 'create_material_draft',
    ctx,
    isMutating: true,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'create_material_draft',
      executionMode: auth.mode,
    };
  }

  const snap = await loadCurriculumSnapshot(ctx);
  const combinedHint = `${input.title || ''} ${input.fileName || ''} ${input.contentText?.slice(0, 400) || ''}`;
  const detectedClass: 10 | 12 | null =
    input.classLevel === 10 || /\bclass\s*10\b|\b10th\b/i.test(combinedHint)
      ? 10
      : input.classLevel === 12 || /\bclass\s*12\b|\b12th\b/i.test(combinedHint)
      ? 12
      : null;

  const detectedSubject = snap.subjects.find((s) => {
    const target = normalizeTextForSimilarity(input.subjectName || combinedHint);
    return (
      (!detectedClass || s.classLevel === detectedClass) &&
      target.includes(normalizeTextForSimilarity(s.name))
    );
  });

  const detectedChapter = snap.chapters.find((c) => {
    const target = normalizeTextForSimilarity(input.chapterTitle || combinedHint);
    const matchesSubj = !detectedSubject || c.subjectId === detectedSubject.id;
    return matchesSubj && target.includes(normalizeTextForSimilarity(c.title));
  });

  const missingFields: string[] = [];
  if (!detectedClass) missingFields.push('Class (strictly Class 10 or Class 12)');
  if (!detectedSubject && !input.subjectName?.trim()) missingFields.push('Subject');
  if (!detectedChapter && !input.chapterTitle?.trim()) missingFields.push('Chapter');

  const draftTitle =
    (input.title || '').trim() ||
    (input.fileName || '').replace(/\.(pdf|docx?|txt)$/i, '').replace(/[_-]+/g, ' ').trim() ||
    'Untitled Study Material Draft';

  const dupCheck = await toolCheckDuplicates(ctx, {
    title: draftTitle,
    contentSnippet: input.contentText?.slice(0, 300),
  });

  const inferredTags = Array.from(
    new Set(
      [
        ...(input.tags ?? []),
        detectedClass ? `Class ${detectedClass}` : '',
        detectedSubject?.name || input.subjectName || '',
        detectedChapter?.title || input.chapterTitle || '',
        input.contentType || 'note',
      ]
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );

  // If complete Firestore syllabus IDs exist, write a real 'draft' StudyNote to Firestore!
  let savedNoteId = '';
  if (
    missingFields.length === 0 &&
    detectedSubject &&
    detectedChapter &&
    ctx.bearerToken &&
    getFirebaseConfig()
  ) {
    const noteId = createSafeId('note', draftTitle);
    const nowIso = new Date().toISOString();
    const noteDoc: StudyNote = {
      id: noteId,
      boardId: input.boardId || detectedSubject.boardId,
      classLevel: detectedClass!,
      streamId: detectedSubject.streamId,
      subjectId: detectedSubject.id,
      chapterId: detectedChapter.id,
      topicId: '',
      title: draftTitle.slice(0, 240),
      language: input.language === 'hi' ? 'Hindi' : 'English',
      contentType: input.contentType === 'pdf_note' ? 'pdf_note' : 'text_lesson',
      contentMarkdown: (input.contentText || `# ${draftTitle}\n\nTags: ${inferredTags.join(', ')}`).slice(0, 60000),
      documentAssetId: '',
      audioContentId: '',
      status: 'draft',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    try {
      await firestoreCommitDocument({
        collectionName: 'notes',
        docId: noteId,
        data: noteDoc as unknown as Record<string, unknown>,
        isCreate: true,
        includeCreatedAtServerTime: true,
        includeUpdatedAtServerTime: true,
        bearerToken: ctx.bearerToken,
      });
      savedNoteId = noteId;
    } catch {
      // Fall back to draft task queue below
    }
  }

  const task = await createAiAdminTask(
    {
      taskType: 'organize_material',
      title: `Material Draft: ${draftTitle}`,
      description:
        missingFields.length > 0
          ? `Saved as draft; waiting for admin to clarify missing metadata: ${missingFields.join(', ')}.`
          : `Saved organized draft for Class ${detectedClass} ${detectedSubject?.name || input.subjectName}.`,
      executionMode: auth.mode,
      status: 'draft',
      approvalStatus: 'not_required',
      targetModule: 'notes',
      targetResourceType: 'note',
      targetResourceId: savedNoteId || createSafeId('draft', draftTitle),
      payloadJson: JSON.stringify({
        title: draftTitle,
        classLevel: detectedClass,
        subjectId: detectedSubject?.id,
        subjectName: detectedSubject?.name || input.subjectName || null,
        chapterId: detectedChapter?.id,
        chapterTitle: detectedChapter?.title || input.chapterTitle || null,
        tags: inferredTags,
        duplicateMatches: dupCheck.data?.matches ?? [],
      }),
      resultJson: JSON.stringify({ savedNoteId: savedNoteId || null, missingFields }),
      scheduledFor: '',
      scheduledIstLabel: '',
      idempotencyKey: `draft_${normalizeTextForSimilarity(draftTitle).replace(/\s+/g, '_')}_${getIstDateKey()}`,
      retryCount: 0,
      maxRetries: 3,
      lastError: '',
      workflowId: '',
      requestedByUid: ctx.adminUid,
      approvedByUid: '',
      approvedAt: '',
      executedAt: '',
    },
    ctx.bearerToken
  );

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'create_material_draft',
      toolName: 'create_material_draft',
      executionMode: auth.mode,
      resourceType: 'note',
      resourceId: task.targetResourceId,
      summary: `Prepared material draft "${draftTitle}" (missing: ${missingFields.join(', ') || 'none'}).`,
      reason: 'Study material classification & draft preparation.',
      approvalStatus: 'not_required',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'create_material_draft',
    executionMode: auth.mode,
    missingFields: missingFields.length > 0 ? missingFields : undefined,
    task,
    message:
      missingFields.length > 0
        ? `Draft "${draftTitle}" prepared, NOT published yet. Please confirm missing metadata: ${missingFields.join(', ')}.`
        : `Draft "${draftTitle}" organized and saved safely as draft (${savedNoteId || task.id}).`,
    data: {
      savedNoteId: savedNoteId || null,
      inferredTags,
      duplicateCount: dupCheck.data?.matches.length ?? 0,
      duplicates: dupCheck.data?.matches ?? [],
      missingFields,
    },
  };
}

/**
 * Bulk IST Publication Scheduler (e.g., 20 PDF notes -> 1 per day at 08:00 AM IST).
 */
export async function toolBulkScheduleNotes(
  ctx: AiAdminExecutionContext,
  params: {
    items: AiAdminBulkScheduleItemInput[];
    startDateIst?: string;
    timeIst?: string;
    intervalDays?: number;
    previewOnly?: boolean;
  }
): Promise<
  AiAdminToolExecutionOutcome<{
    schedulePreview: AiAdminBulkSchedulePreviewItem[];
    createdTasks: AiAdminTask[];
  }>
> {
  const auth = await authorizeToolInvocation({
    toolName: 'bulk_schedule_notes',
    ctx,
    isMutating: !params.previewOnly,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'bulk_schedule_notes',
      executionMode: auth.mode,
    };
  }

  if (!Array.isArray(params.items) || params.items.length === 0) {
    return {
      ok: false,
      code: 'NO_ITEMS',
      message: 'Please select at least 1 note or PDF to schedule.',
      toolName: 'bulk_schedule_notes',
      executionMode: auth.mode,
    };
  }

  const now = ctx.now ?? new Date();
  const startDateIst = params.startDateIst || getIstDateKey(now);
  const timeIst = params.timeIst || '08:00';
  const intervalDays = params.intervalDays ?? 1;

  const slots = computeRecurringIstSlots({
    count: params.items.length,
    startDateIst,
    timeIst,
    intervalDays,
  });

  const schedulePreview: AiAdminBulkSchedulePreviewItem[] = params.items.map((item, idx) => {
    const slot = slots[idx] || slots[slots.length - 1];
    return {
      index: idx + 1,
      resourceId: item.resourceId,
      resourceType: item.resourceType,
      title: item.title,
      scheduledForUtc: slot.scheduledForUtc,
      scheduledIstLabel: slot.scheduledIstLabel,
      idempotencyKey: `sched_${item.resourceType}_${item.resourceId}_${slot.dateIst}_${timeIst.replace(':', '')}`,
    };
  });

  if (params.previewOnly) {
    return {
      ok: true,
      toolName: 'bulk_schedule_notes',
      executionMode: auth.mode,
      message: `Generated ${schedulePreview.length}-item IST schedule preview starting ${startDateIst} at ${timeIst} IST.`,
      data: { schedulePreview, createdTasks: [] },
    };
  }

  const requiresHumanApproval =
    auth.mode === 'approval_required' && !ctx.bypassHumanApprovalCheck;

  const createdTasks: AiAdminTask[] = [];
  for (const slot of schedulePreview) {
    const sourceItem = params.items[slot.index - 1];
    const task = await createAiAdminTask(
      {
        taskType: 'schedule_note',
        title: `Schedule Publish: ${slot.title}`,
        description: `Publish ${sourceItem.resourceType} "${slot.title}"${sourceItem.subjectName ? ` (${sourceItem.subjectName})` : ''} at ${slot.scheduledIstLabel}.`,
        executionMode: auth.mode,
        status: requiresHumanApproval ? 'pending_approval' : 'scheduled',
        approvalStatus: requiresHumanApproval ? 'pending' : 'approved',
        targetModule: sourceItem.resourceType === 'test' ? 'tests' : sourceItem.resourceType === 'pdf_document' ? 'pdf_docs' : 'notes',
        targetResourceType: sourceItem.resourceType,
        targetResourceId: sourceItem.resourceId,
        payloadJson: JSON.stringify(sourceItem),
        resultJson: '',
        scheduledFor: slot.scheduledForUtc,
        scheduledIstLabel: slot.scheduledIstLabel,
        idempotencyKey: slot.idempotencyKey,
        retryCount: 0,
        maxRetries: 3,
        lastError: '',
        workflowId: 'new_notes_publication',
        requestedByUid: ctx.adminUid,
        approvedByUid: requiresHumanApproval ? '' : ctx.adminUid,
        approvedAt: requiresHumanApproval ? '' : now.toISOString(),
        executedAt: '',
      },
      ctx.bearerToken
    );
    createdTasks.push(task);
  }

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'bulk_schedule_notes',
      toolName: 'bulk_schedule_notes',
      executionMode: auth.mode,
      resourceType: 'publishing',
      resourceId: createdTasks[0]?.id || 'bulk_schedule',
      summary: `Scheduled ${createdTasks.length} study material(s) starting ${schedulePreview[0]?.scheduledIstLabel}.`,
      reason: 'Content publishing calendar requested.',
      approvalStatus: requiresHumanApproval ? 'pending' : 'approved',
      outcome: requiresHumanApproval ? 'queued' : 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'bulk_schedule_notes',
    executionMode: auth.mode,
    requiresApproval: requiresHumanApproval,
    task: createdTasks[0],
    approvalCard: requiresHumanApproval && createdTasks[0]
      ? {
          taskId: createdTasks[0].id,
          title: `Approve ${createdTasks.length} Scheduled Publication(s)`,
          summary: `Starting ${schedulePreview[0]?.scheduledIstLabel} · ${createdTasks.length} item(s) queued.`,
          targetModule: 'publishing',
          executionMode: 'approval_required',
          scheduledIstLabel: schedulePreview[0]?.scheduledIstLabel,
          previewData: { count: createdTasks.length, taskIds: createdTasks.map((t) => t.id) },
        }
      : undefined,
    message: requiresHumanApproval
      ? `Prepared ${createdTasks.length} scheduled task(s) awaiting admin approval.`
      : `Scheduled ${createdTasks.length} study material(s) in IST.`,
    data: { schedulePreview, createdTasks },
  };
}

/**
 * Notification Manager — drafts announcement with preview and enforces Mode 2 approval gate.
 */
export async function toolCreateNotificationDraft(
  ctx: AiAdminExecutionContext,
  input: AiAdminNotificationDraftInput
): Promise<AiAdminToolExecutionOutcome<{ announcementId: string; preview: Record<string, unknown> }>> {
  const auth = await authorizeToolInvocation({
    toolName: 'create_notification_draft',
    ctx,
    isMutating: true,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'create_notification_draft',
      executionMode: auth.mode,
    };
  }

  let scheduledForUtc: string | undefined;
  let scheduledIstLabel = '';
  if (input.scheduledForIst) {
    const parts = input.scheduledForIst.trim().split(/[\sT]+/);
    const datePart = parts[0];
    const timePart = (parts[1] || '08:00').slice(0, 5);
    const utc = parseIstDateTimeToUtcIso(datePart, timePart);
    if (!utc) {
      return {
        ok: false,
        code: 'INVALID_IST_TIME',
        message: 'Invalid IST date/time format. Expected YYYY-MM-DD HH:MM.',
        toolName: 'create_notification_draft',
        executionMode: auth.mode,
      };
    }
    scheduledForUtc = utc;
    scheduledIstLabel = formatIstTimestamp(utc);
  }

  const validation = validateAnnouncementInput({
    title: input.title,
    titleHi: input.titleHi,
    message: input.message,
    messageHi: input.messageHi,
    category: input.category || 'admin_announcement',
    priority: input.priority || 'important',
    status: 'draft', // Always start as safe draft until explicitly approved
    targetScope: input.targetScope ?? { allStudents: true },
    scheduledFor: scheduledForUtc,
  });

  if (!validation.ok || !validation.value) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: validation.errors.join(' '),
      toolName: 'create_notification_draft',
      executionMode: auth.mode,
    };
  }

  const draftAnnouncement = createAnnouncementAsAdmin({
    input: {
      ...validation.value,
      status: 'draft',
      scheduledFor: scheduledForUtc,
    },
    adminUid: ctx.adminUid,
    adminEmail: ctx.adminEmail,
    now: ctx.now,
  });

  const requiresApproval =
    auth.mode === 'approval_required' && !ctx.bypassHumanApprovalCheck;

  const task = await createAiAdminTask(
    {
      taskType: 'send_notification',
      title: `${scheduledForUtc ? 'Schedule' : 'Send'} Notification: ${draftAnnouncement.title}`,
      description: draftAnnouncement.message.slice(0, 300),
      executionMode: auth.mode,
      status: requiresApproval ? 'pending_approval' : scheduledForUtc ? 'scheduled' : 'completed',
      approvalStatus: requiresApproval ? 'pending' : 'approved',
      targetModule: 'announcements',
      targetResourceType: 'announcement',
      targetResourceId: draftAnnouncement.id,
      payloadJson: JSON.stringify({
        announcementId: draftAnnouncement.id,
        title: draftAnnouncement.title,
        titleHi: draftAnnouncement.titleHi,
        message: draftAnnouncement.message,
        messageHi: draftAnnouncement.messageHi,
        category: draftAnnouncement.category,
        priority: draftAnnouncement.priority,
        targetScope: draftAnnouncement.targetScope,
        scheduledForUtc: scheduledForUtc || '',
      }),
      resultJson: '',
      scheduledFor: scheduledForUtc || '',
      scheduledIstLabel,
      idempotencyKey: `notif_${draftAnnouncement.id}_${scheduledForUtc || 'immediate'}`,
      retryCount: 0,
      maxRetries: 3,
      lastError: '',
      workflowId: 'scheduled_notifications',
      requestedByUid: ctx.adminUid,
      approvedByUid: requiresApproval ? '' : ctx.adminUid,
      approvedAt: requiresApproval ? '' : (ctx.now ?? new Date()).toISOString(),
      executedAt: requiresApproval || scheduledForUtc ? '' : (ctx.now ?? new Date()).toISOString(),
    },
    ctx.bearerToken
  );

  // If approval NOT required and immediate, publish now
  if (!requiresApproval && !scheduledForUtc) {
    transitionAnnouncementStatusAsAdmin({
      id: draftAnnouncement.id,
      status: 'published',
      adminUid: ctx.adminUid,
      now: ctx.now,
    });
  } else if (!requiresApproval && scheduledForUtc) {
    transitionAnnouncementStatusAsAdmin({
      id: draftAnnouncement.id,
      status: 'scheduled',
      adminUid: ctx.adminUid,
      now: ctx.now,
    });
  }

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: requiresApproval ? 'queue_notification_approval' : 'create_notification',
      toolName: 'create_notification_draft',
      executionMode: auth.mode,
      resourceType: 'announcement',
      resourceId: draftAnnouncement.id,
      summary: `${requiresApproval ? 'Drafted notification awaiting admin approval' : 'Published/scheduled notification'}: "${draftAnnouncement.title}".`,
      reason: 'Notification management action.',
      approvalStatus: requiresApproval ? 'pending' : 'approved',
      outcome: requiresApproval ? 'queued' : 'success',
    },
    ctx.bearerToken
  );

  const preview = {
    announcementId: draftAnnouncement.id,
    title: draftAnnouncement.title,
    titleHi: draftAnnouncement.titleHi,
    message: draftAnnouncement.message,
    messageHi: draftAnnouncement.messageHi,
    category: draftAnnouncement.category,
    priority: draftAnnouncement.priority,
    targetScope: draftAnnouncement.targetScope,
    scheduledIstLabel: scheduledIstLabel || 'Immediate upon approval',
  };

  return {
    ok: true,
    toolName: 'create_notification_draft',
    executionMode: auth.mode,
    requiresApproval,
    task,
    approvalCard: requiresApproval
      ? {
          taskId: task.id,
          title: `Notification Approval: ${draftAnnouncement.title}`,
          summary: `${draftAnnouncement.message.slice(0, 140)} · Target: ${
            draftAnnouncement.targetScope.allStudents
              ? 'All Students'
              : `Class ${(draftAnnouncement.targetScope.classLevels || []).join(', ') || 'Scoped'}`
          }`,
          targetModule: 'announcements',
          executionMode: 'approval_required',
          scheduledIstLabel: scheduledIstLabel || 'Immediate upon approval',
          previewData: preview,
        }
      : undefined,
    message: requiresApproval
      ? `Notification draft "${draftAnnouncement.title}" created with preview and queued for your approval before sending.`
      : `Notification "${draftAnnouncement.title}" ${scheduledForUtc ? `scheduled for ${scheduledIstLabel}` : 'published'}.`,
    data: { announcementId: draftAnnouncement.id, preview },
  };
}

/**
 * Executes an already-approved notification or curriculum publication task.
 */
export async function executeApprovedTaskAction(params: {
  task: AiAdminTask;
  ctx: AiAdminExecutionContext;
}): Promise<{ ok: boolean; resultSummary: string; error?: string }> {
  const { task, ctx } = params;
  const now = ctx.now ?? new Date();
  let payload: Record<string, unknown> = {};
  try {
    payload = task.payloadJson ? (JSON.parse(task.payloadJson) as Record<string, unknown>) : {};
  } catch {
    payload = {};
  }

  if (task.taskType === 'send_notification') {
    const annId = String(payload.announcementId || task.targetResourceId);
    const hasSched = Boolean(task.scheduledFor && new Date(task.scheduledFor).getTime() > now.getTime());
    const nextStatus = hasSched ? 'scheduled' : 'published';
    const transitioned = transitionAnnouncementStatusAsAdmin({
      id: annId,
      status: nextStatus,
      adminUid: ctx.adminUid,
      now,
    });
    if (!transitioned) {
      return { ok: false, resultSummary: '', error: `Announcement ${annId} no longer exists.` };
    }
    return {
      ok: true,
      resultSummary:
        nextStatus === 'scheduled'
          ? `Notification "${transitioned.title}" scheduled for ${task.scheduledIstLabel || task.scheduledFor}.`
          : `Notification "${transitioned.title}" sent/published to targeted students.`,
    };
  }

  if (task.taskType === 'schedule_note' || task.taskType === 'publish_material') {
    const colMap: Record<string, string> = {
      note: 'notes',
      pdf_document: 'pdf_documents',
      test: 'tests',
      pyq: 'pyqs',
    };
    const resType = task.targetResourceType || 'note';
    const collectionName = colMap[resType] || 'notes';

    // Update real Firestore doc if admin token is available
    let docTitle = task.title.replace(/^Schedule Publish:\s*/i, '');
    let docClass: number | undefined = Number(payload.classLevel) || undefined;
    let docBoardId: string | undefined = typeof payload.boardId === 'string' ? payload.boardId : undefined;
    let docSubjectId: string | undefined = typeof payload.subjectId === 'string' ? payload.subjectId : undefined;
    let docChapterId: string | undefined = typeof payload.chapterId === 'string' ? payload.chapterId : undefined;

    if (ctx.bearerToken && getFirebaseConfig() && task.targetResourceId) {
      const existingDoc = await firestoreGetDocument<Record<string, unknown>>(
        collectionName,
        task.targetResourceId,
        ctx.bearerToken
      );
      if (existingDoc) {
        docTitle = typeof existingDoc.title === 'string' ? existingDoc.title : docTitle;
        docClass = typeof existingDoc.classLevel === 'number' ? existingDoc.classLevel : docClass;
        docBoardId = typeof existingDoc.boardId === 'string' ? existingDoc.boardId : docBoardId;
        docSubjectId = typeof existingDoc.subjectId === 'string' ? existingDoc.subjectId : docSubjectId;
        docChapterId = typeof existingDoc.chapterId === 'string' ? existingDoc.chapterId : docChapterId;

        const nextData: Record<string, unknown> = {
          ...existingDoc,
          status: 'published',
        };
        await firestoreCommitDocument({
          collectionName,
          docId: task.targetResourceId,
          data: nextData,
          isCreate: false,
          includeUpdatedAtServerTime: true,
          bearerToken: ctx.bearerToken,
        });
      }
    }

    const notifEvent = emitCurriculumPublicationNotification({
      resourceType:
        resType === 'pdf_document'
          ? 'pdf_documents'
          : resType === 'test'
          ? 'tests'
          : resType === 'pyq'
          ? 'pyqs'
          : 'notes',
      resourceId: task.targetResourceId || task.id,
      title: docTitle,
      boardId: docBoardId,
      classLevel: docClass,
      subjectId: docSubjectId,
      chapterId: docChapterId,
      publishedByUid: ctx.adminUid,
      now,
    });

    return {
      ok: true,
      resultSummary: `Published "${docTitle}" and emitted student notification (${notifEvent.id}).`,
    };
  }

  if (task.taskType === 'manage_integration_policy') {
    const intId = String(payload.integrationId || task.targetResourceId) as IntegrationId;
    const def = INTEGRATION_CATALOG_BY_ID[intId];
    if (!def) {
      return { ok: false, resultSummary: '', error: `Unknown integration ID "${intId}".` };
    }
    const patch: {
      enabled?: boolean;
      allowedModules?: Partial<Record<VidyaModuleId, boolean>>;
    } = {};
    if (typeof payload.enabled === 'boolean') {
      patch.enabled = payload.enabled;
    }
    if (typeof payload.moduleId === 'string' && typeof payload.moduleEnabled === 'boolean') {
      patch.allowedModules = {
        [payload.moduleId as VidyaModuleId]: payload.moduleEnabled,
      };
    }
    await updateIntegrationConfigRecord({
      id: intId,
      patch,
      adminUid: ctx.adminUid,
      bearerToken: ctx.bearerToken,
    });
    const moduleLabel = payload.moduleId ? ` for module "${String(payload.moduleId)}"` : '';
    const stateLabel =
      typeof payload.moduleEnabled === 'boolean'
        ? payload.moduleEnabled
          ? 'enabled'
          : 'disabled'
        : typeof payload.enabled === 'boolean'
        ? payload.enabled
          ? 'enabled'
          : 'disabled'
        : 'updated';
    return {
      ok: true,
      resultSummary: `Updated ${def.name} integration policy (${stateLabel}${moduleLabel}).`,
    };
  }

  return {
    ok: true,
    resultSummary: `Completed task "${task.title}".`,
  };
}

/**
 * AI Content Editor with Revision Snapshot & Rollback Support.
 */
export async function toolEditContentWithRevision(
  ctx: AiAdminExecutionContext,
  params: {
    resourceType: ContentRevisionResourceType;
    resourceId: string;
    newTitle?: string;
    newBodyMarkdown?: string;
    changeSummary: string;
  }
): Promise<AiAdminToolExecutionOutcome<{ revision: ContentRevisionRecord }>> {
  const auth = await authorizeToolInvocation({
    toolName: 'edit_content_with_revision',
    ctx,
    resourceType: params.resourceType,
    resourceId: params.resourceId,
    isMutating: true,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'edit_content_with_revision',
      executionMode: auth.mode,
    };
  }

  const colMap: Record<ContentRevisionResourceType, string> = {
    note: 'notes',
    pdf_document: 'pdf_documents',
    pyq: 'pyqs',
    test: 'tests',
    announcement: 'announcements',
  };

  let beforeSnapshot: Record<string, unknown> = {
    id: params.resourceId,
    title: params.newTitle || params.resourceId,
  };

  const snap = await loadCurriculumSnapshot(ctx);
  if (params.resourceType === 'note') {
    const found = snap.notes.find((n) => n.id === params.resourceId);
    if (found) beforeSnapshot = { ...found };
  } else if (params.resourceType === 'pdf_document') {
    const found = snap.pdfDocuments.find((p) => p.id === params.resourceId);
    if (found) beforeSnapshot = { ...found };
  } else if (params.resourceType === 'test') {
    const found = snap.tests.find((t) => t.id === params.resourceId);
    if (found) beforeSnapshot = { ...found };
  }

  const afterSnapshot: Record<string, unknown> = {
    ...beforeSnapshot,
    title: params.newTitle?.trim() || beforeSnapshot.title,
    ...(params.resourceType === 'note' && params.newBodyMarkdown !== undefined
      ? { contentMarkdown: params.newBodyMarkdown }
      : {}),
  };

  const revision = await saveContentRevision(
    {
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      title: String(afterSnapshot.title || params.resourceId),
      changeSummary: params.changeSummary,
      editedByActor: 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      beforeSnapshotJson: JSON.stringify(beforeSnapshot),
      afterSnapshotJson: JSON.stringify(afterSnapshot),
    },
    ctx.bearerToken
  );

  const requiresApproval =
    auth.mode === 'approval_required' && !ctx.bypassHumanApprovalCheck;

  if (!requiresApproval && ctx.bearerToken && getFirebaseConfig() && params.resourceType !== 'announcement') {
    const existing = await firestoreGetDocument<Record<string, unknown>>(
      colMap[params.resourceType],
      params.resourceId,
      ctx.bearerToken
    );
    if (existing) {
      await firestoreCommitDocument({
        collectionName: colMap[params.resourceType],
        docId: params.resourceId,
        data: { ...existing, ...afterSnapshot },
        isCreate: false,
        includeUpdatedAtServerTime: true,
        bearerToken: ctx.bearerToken,
      });
    }
  }

  if (requiresApproval) {
    const task = await createAiAdminTask(
      {
        taskType: 'edit_content',
        title: `Approve Edit: ${revision.title}`,
        description: params.changeSummary,
        executionMode: auth.mode,
        status: 'pending_approval',
        approvalStatus: 'pending',
        targetModule: colMap[params.resourceType],
        targetResourceType: params.resourceType,
        targetResourceId: params.resourceId,
        payloadJson: JSON.stringify({ revisionId: revision.id, afterSnapshot }),
        resultJson: '',
        scheduledFor: '',
        scheduledIstLabel: '',
        idempotencyKey: `edit_${params.resourceType}_${params.resourceId}_${revision.id}`,
        retryCount: 0,
        maxRetries: 3,
        lastError: '',
        workflowId: '',
        requestedByUid: ctx.adminUid,
        approvedByUid: '',
        approvedAt: '',
        executedAt: '',
      },
      ctx.bearerToken
    );

    return {
      ok: true,
      toolName: 'edit_content_with_revision',
      executionMode: auth.mode,
      requiresApproval: true,
      task,
      approvalCard: {
        taskId: task.id,
        title: `Content Edit Approval: ${revision.title}`,
        summary: params.changeSummary,
        targetModule: colMap[params.resourceType],
        executionMode: 'approval_required',
        previewData: { revisionId: revision.id },
      },
      message: `Saved revision snapshot (${revision.id}) and queued edit for admin approval.`,
      data: { revision },
    };
  }

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'edit_content_with_revision',
      toolName: 'edit_content_with_revision',
      executionMode: auth.mode,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      summary: `Edited "${revision.title}" (${params.changeSummary}) with rollback revision ${revision.id}.`,
      reason: params.changeSummary,
      approvalStatus: 'approved',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'edit_content_with_revision',
    executionMode: auth.mode,
    message: `Applied edit to "${revision.title}" with rollback snapshot ${revision.id}.`,
    data: { revision },
  };
}

export async function toolRestoreContentRevision(
  ctx: AiAdminExecutionContext,
  revisionId: string
): Promise<AiAdminToolExecutionOutcome<{ restoredRevisionId: string; resourceId: string }>> {
  const auth = await authorizeToolInvocation({
    toolName: 'restore_content_revision',
    ctx,
    resourceType: 'content_revision',
    resourceId: revisionId,
    isMutating: true,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'restore_content_revision',
      executionMode: auth.mode,
    };
  }

  const rev = getContentRevision(revisionId);
  if (!rev) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: `Revision ${revisionId} not found.`,
      toolName: 'restore_content_revision',
      executionMode: auth.mode,
    };
  }

  let beforeObj: Record<string, unknown> = {};
  try {
    beforeObj = JSON.parse(rev.beforeSnapshotJson) as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      code: 'CORRUPT_SNAPSHOT',
      message: 'Revision snapshot JSON could not be parsed.',
      toolName: 'restore_content_revision',
      executionMode: auth.mode,
    };
  }

  const colMap: Record<ContentRevisionResourceType, string> = {
    note: 'notes',
    pdf_document: 'pdf_documents',
    pyq: 'pyqs',
    test: 'tests',
    announcement: 'announcements',
  };

  if (ctx.bearerToken && getFirebaseConfig() && rev.resourceType !== 'announcement') {
    const existing = await firestoreGetDocument<Record<string, unknown>>(
      colMap[rev.resourceType],
      rev.resourceId,
      ctx.bearerToken
    );
    if (existing) {
      await firestoreCommitDocument({
        collectionName: colMap[rev.resourceType],
        docId: rev.resourceId,
        data: { ...existing, ...beforeObj },
        isCreate: false,
        includeUpdatedAtServerTime: true,
        bearerToken: ctx.bearerToken,
      });
    }
  }

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'human_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'restore_content_revision',
      toolName: 'restore_content_revision',
      executionMode: 'automatic',
      resourceType: rev.resourceType,
      resourceId: rev.resourceId,
      summary: `Restored ${rev.resourceType} "${rev.title}" back to snapshot ${rev.id}.`,
      reason: 'Admin revision rollback requested.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'restore_content_revision',
    executionMode: auth.mode,
    message: `Restored "${rev.title}" to pre-edit state from revision ${rev.id}.`,
    data: { restoredRevisionId: rev.id, resourceId: rev.resourceId },
  };
}

export async function toolRunWorkflow(
  ctx: AiAdminExecutionContext,
  workflowId: AiAdminWorkflowId
): Promise<AiAdminToolExecutionOutcome<Record<string, unknown>>> {
  const wf = getWorkflowDefinition(workflowId);
  if (!wf) {
    return {
      ok: false,
      code: 'UNKNOWN_WORKFLOW',
      message: `Unknown workflow "${workflowId}".`,
      toolName: 'run_workflow',
      executionMode: 'automatic',
    };
  }

  const auth = await authorizeToolInvocation({
    toolName: 'run_workflow',
    ctx,
    resourceType: 'workflow',
    resourceId: workflowId,
    isMutating: true,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'run_workflow',
      executionMode: auth.mode,
    };
  }

  const snap = await loadCurriculumSnapshot(ctx);
  const now = ctx.now ?? new Date();
  const tasks = listAiAdminTasks('all');
  const announcements = listAllAnnouncementsForAdmin(now);
  let summary = '';
  let findings: Record<string, unknown> = {};

  if (workflowId === 'daily_admin_report') {
    const todayIst = getIstDateKey(now);
    const dueToday = tasks.filter(
      (t) => t.status === 'scheduled' && t.scheduledFor && getIstDateKey(t.scheduledFor) === todayIst
    );
    const pendingApprovals = tasks.filter((t) => t.status === 'pending_approval');
    const failed = tasks.filter((t) => t.status === 'failed');
    summary = `Daily Report (${todayIst} IST): ${snap.notes.length} notes, ${snap.pdfDocuments.length} PDFs, ${snap.pyqs.length} PYQs, ${dueToday.length} scheduled today, ${pendingApprovals.length} pending approvals, ${failed.length} failed tasks.`;
    findings = {
      dateIst: todayIst,
      notesTotal: snap.notes.length,
      pdfsTotal: snap.pdfDocuments.length,
      pyqsTotal: snap.pyqs.length,
      testsTotal: snap.tests.length,
      scheduledTodayCount: dueToday.length,
      pendingApprovalsCount: pendingApprovals.length,
      failedTasksCount: failed.length,
    };
  } else if (workflowId === 'content_quality_check') {
    const shortNotes = snap.notes.filter((n) => n.contentMarkdown.trim().length < 40).map((n) => n.title);
    const pendingPdfs = snap.pdfDocuments
      .filter((p) => p.verificationStatus !== 'verified' || p.status !== 'published')
      .map((p) => p.title);
    const unverifiedPyqs = snap.pyqs.filter((q) => q.verificationStatus !== 'verified').length;
    summary = `Quality Audit: ${shortNotes.length} note(s) need fuller body text, ${pendingPdfs.length} PDF(s) pending review/publish, ${unverifiedPyqs} PYQ(s) awaiting verification.`;
    findings = { shortNotes, pendingPdfs, unverifiedPyqs };
  } else if (workflowId === 'scheduled_notifications') {
    const scheduled = announcements.filter((a) => a.status === 'scheduled');
    const published = announcements.filter((a) => a.status === 'published');
    const totalReads = published.reduce((acc, a) => acc + (a.deliveryStats?.readByUids?.length || 0), 0);
    const totalDismissed = published.reduce((acc, a) => acc + (a.deliveryStats?.dismissedByUids?.length || 0), 0);
    summary = `Notifications Audit: ${published.length} published, ${scheduled.length} scheduled IST, ${totalReads} total reads, ${totalDismissed} dismissed (aggregate non-PII).`;
    findings = { publishedCount: published.length, scheduledCount: scheduled.length, totalReads, totalDismissed };
  } else if (workflowId === 'new_notes_publication') {
    const draftNotes = snap.notes.filter((n) => n.status !== 'published');
    const draftPdfs = snap.pdfDocuments.filter((p) => p.status !== 'published');
    summary = `Notes Publication Prep: ${draftNotes.length} unpublished note(s) and ${draftPdfs.length} unpublished PDF(s) ready for scheduling or review.`;
    findings = {
      draftNotes: draftNotes.slice(0, 12).map((n) => ({ id: n.id, title: n.title, status: n.status })),
      draftPdfs: draftPdfs.slice(0, 12).map((p) => ({ id: p.id, title: p.title, status: p.status })),
    };
  } else {
    // weekly_content_plan
    const readyItems = [
      ...snap.notes.filter((n) => n.status !== 'published').map((n) => ({ id: n.id, title: n.title, type: 'note' })),
      ...snap.pdfDocuments.filter((p) => p.status !== 'published').map((p) => ({ id: p.id, title: p.title, type: 'pdf_document' })),
    ];
    const slots = computeRecurringIstSlots({
      count: Math.min(7, Math.max(1, readyItems.length || 7)),
      startDateIst: getIstDateKey(now),
      timeIst: '08:00',
      intervalDays: 1,
    });
    const plan = slots.map((s, idx) => ({
      day: idx + 1,
      scheduledIstLabel: s.scheduledIstLabel,
      item: readyItems[idx] ?? { id: 'gap', title: 'Suggested: Upload 1 new revision note/PYQ set', type: 'recommendation' },
    }));
    summary = `Weekly 7-Day Plan generated at 08:00 AM IST covering ${readyItems.length} draft item(s) and filling syllabus gaps.`;
    findings = { plan };
  }

  const wfTask = await createAiAdminTask(
    {
      taskType: 'workflow_run',
      title: `Workflow: ${wf.name}`,
      description: summary,
      executionMode: auth.mode,
      status: 'completed',
      approvalStatus: 'not_required',
      targetModule: 'personal_ai',
      targetResourceType: 'workflow',
      targetResourceId: workflowId,
      payloadJson: JSON.stringify({ workflowId }),
      resultJson: JSON.stringify(findings),
      scheduledFor: '',
      scheduledIstLabel: formatIstTimestamp(now),
      idempotencyKey: `wf_${workflowId}_${now.getTime()}`,
      retryCount: 0,
      maxRetries: 1,
      lastError: '',
      workflowId,
      requestedByUid: ctx.adminUid,
      approvedByUid: '',
      approvedAt: '',
      executedAt: now.toISOString(),
    },
    ctx.bearerToken
  );

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: `workflow_${workflowId}`,
      toolName: 'run_workflow',
      executionMode: auth.mode,
      resourceType: 'workflow',
      resourceId: workflowId,
      summary,
      reason: `Executed autonomous workflow ${wf.name}.`,
      approvalStatus: 'not_required',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'run_workflow',
    executionMode: auth.mode,
    task: wfTask,
    message: summary,
    data: { workflowId, workflowName: wf.name, summary, findings },
  };
}

export async function toolSearchWebContent(
  ctx: AiAdminExecutionContext,
  query: string
): Promise<AiAdminToolExecutionOutcome> {
  const auth = await authorizeToolInvocation({
    toolName: 'search_web_content',
    ctx,
    isMutating: false,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'search_web_content',
      executionMode: auth.mode,
    };
  }

  const searchRes = await searchDuckDuckGo({
    query,
    maxResults: 5,
    fetchPageContent: true,
    fetchImpl: ctx.fetchImpl,
  });

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'search_web_content',
      toolName: 'search_web_content',
      executionMode: auth.mode,
      resourceType: 'web_research',
      resourceId: 'duckduckgo',
      summary: `Searched DuckDuckGo for "${query}" (${searchRes.results.length} results, ${searchRes.extractedCount ?? 0} full page contents extracted).`,
      reason: 'Admin AI research query.',
      approvalStatus: 'not_required',
      outcome: searchRes.ok ? 'success' : 'failed',
    },
    ctx.bearerToken
  );

  return {
    ok: searchRes.ok,
    toolName: 'search_web_content',
    executionMode: auth.mode,
    message: searchRes.message,
    data: {
      query: searchRes.query,
      effectiveQuery: searchRes.effectiveQuery,
      sourceEngine: searchRes.sourceEngine,
      extractedCount: searchRes.extractedCount ?? 0,
      results: searchRes.results,
    },
  };
}

export async function toolRetryTask(
  ctx: AiAdminExecutionContext,
  taskId: string
): Promise<AiAdminToolExecutionOutcome<{ task: AiAdminTask }>> {
  const auth = await authorizeToolInvocation({
    toolName: 'retry_task',
    ctx,
    resourceType: 'ai_admin_task',
    resourceId: taskId,
    isMutating: true,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'retry_task',
      executionMode: auth.mode,
    };
  }

  const existing = getAiAdminTask(taskId);
  if (!existing) {
    return {
      ok: false,
      code: 'NOT_FOUND',
      message: `Task ${taskId} not found.`,
      toolName: 'retry_task',
      executionMode: auth.mode,
    };
  }

  const next = await updateAiAdminTask(
    taskId,
    {
      status: existing.approvalStatus === 'pending' ? 'pending_approval' : 'scheduled',
      scheduledFor: existing.scheduledFor || new Date().toISOString(),
      lastError: '',
    },
    ctx.bearerToken
  );

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'human_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'retry_task',
      toolName: 'retry_task',
      executionMode: auth.mode,
      resourceType: 'ai_admin_task',
      resourceId: taskId,
      summary: `Re-queued task "${existing.title}" for retry execution.`,
      reason: 'Manual retry requested.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'retry_task',
    executionMode: auth.mode,
    task: next!,
    message: `Task "${existing.title}" has been re-queued.`,
    data: { task: next! },
  };
}

export async function toolQueryIntegrations(
  ctx: AiAdminExecutionContext,
  params: {
    integrationQuery?: string;
    dateFilter?: 'today' | '7d' | '30d' | 'all';
  } = {}
): Promise<AiAdminToolExecutionOutcome> {
  const auth = await authorizeToolInvocation({
    toolName: 'query_integrations',
    ctx,
    resourceType: 'integrations',
    resourceId: params.integrationQuery || 'all',
    isMutating: false,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'query_integrations',
      executionMode: auth.mode,
    };
  }

  const now = ctx.now ?? new Date();
  const overview = buildIntegrationCenterOverview({ adminUid: ctx.adminUid, now });
  const logs30d = listIntegrationActivityLogs({ dateFilter: '30d', limit: 300, now });
  const logs7d = listIntegrationActivityLogs({ dateFilter: '7d', limit: 300, now });
  const logsToday = listIntegrationActivityLogs({ dateFilter: 'today', limit: 300, now });

  const rawQuery = (params.integrationQuery || '').trim().toLowerCase();
  const q = normalizeTextForSimilarity(params.integrationQuery || '');
  let matched = q && q !== 'all'
    ? overview.integrations.filter(
        (vm) =>
          vm.definition.id === rawQuery ||
          normalizeTextForSimilarity(vm.definition.id) === q ||
          normalizeTextForSimilarity(vm.definition.name) === q ||
          normalizeTextForSimilarity(vm.definition.shortName) === q
      )
    : [];

  if (matched.length === 0 && q && q !== 'all') {
    const tokens = q.split(' ').filter((tok) => tok.length >= 2);
    matched = overview.integrations.filter((vm) => {
      const hay = normalizeTextForSimilarity(
        `${vm.definition.id} ${vm.definition.name} ${vm.definition.shortName} ${vm.definition.categoryLabel}`
      );
      return tokens.length > 0 && tokens.every((tok) => hay.includes(tok));
    });
  }

  const summarizeVm = (vm: (typeof overview.integrations)[number]) => {
    const allowedModuleLabels = VIDYA_MODULES_LIST.filter((m) => vm.config.allowedModules[m.id]).map(
      (m) => m.label
    );
    const count7d = logs7d.filter(
      (l) => l.integrationId === vm.definition.id && l.outcome === 'success'
    ).length;
    const count30d = logs30d.filter(
      (l) => l.integrationId === vm.definition.id && l.outcome === 'success'
    ).length;
    const countToday = logsToday.filter(
      (l) => l.integrationId === vm.definition.id && l.outcome === 'success'
    ).length;

    return {
      id: vm.definition.id,
      name: vm.definition.name,
      category: vm.definition.categoryLabel,
      enabled: vm.config.enabled,
      connectionStatus: vm.connectionStatus,
      healthStatus: vm.healthStatus,
      healthMessage: vm.healthMessage,
      authorizedScopesCount: vm.authorizedScopes.length,
      requiredScopesCount: vm.definition.requiredScopes.length,
      missingScopes: vm.missingScopes.map((s) => s.split('/').pop() || s),
      allowedModules: allowedModuleLabels,
      moduleUsages: vm.definition.moduleUsages.map((u) => `${u.moduleLabel}: ${u.purpose}`),
      usageCounts: { today: countToday, last7d: count7d, last30d: count30d },
    };
  };

  let message = '';
  if (matched.length > 0 && matched.length <= 3) {
    const details = matched.map(summarizeVm);
    message = details
      .map(
        (d) =>
          `${d.name}: status=${d.connectionStatus}, health=${d.healthStatus} (${d.healthMessage}). Scopes=${d.authorizedScopesCount}/${d.requiredScopesCount}. Modules=[${d.allowedModules.join(', ')}]. Usage: today=${d.usageCounts.today}, 7d=${d.usageCounts.last7d}, 30d=${d.usageCounts.last30d}.`
      )
      .join(' | ');
  } else {
    const targetList = matched.length > 0 ? matched : overview.integrations;
    const activeNames = targetList
      .filter((i) => i.connectionStatus === 'connected' || i.connectionStatus === 'actively_used' || i.connectionStatus === 'authorized')
      .map((i) => `${i.definition.shortName} (${i.connectionStatus})`);
    const s = overview.summary;
    message = `Integrations Overview (${s.totalIntegrations} total): ${s.connectedCount} connected (${s.activelyUsedCount} actively used), ${s.authorizedCount} authorized, ${s.configuredCount} configured, ${s.availableCount} available, ${s.disabledCount} disabled, ${s.requiresAuthCount} awaiting authorization. Active: ${activeNames.join(', ') || 'Firebase Firestore only (connect Workspace OAuth in Integration Center for Google Workspace)'}.`;
  }

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'query_integrations',
      toolName: 'query_integrations',
      executionMode: auth.mode,
      resourceType: 'integrations',
      resourceId: matched[0]?.definition.id || 'all',
      summary: `Queried centralized integration status (${matched.length || overview.integrations.length} integration(s)).`,
      reason: 'Read-only integration center query.',
      approvalStatus: 'not_required',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  const safeData = sanitizeForAuditLog({
    summary: overview.summary,
    workspaceConnected: overview.workspaceSession.connected,
    workspaceAccount: overview.workspaceSession.accountEmail || null,
    matchedIntegrations: (matched.length > 0 ? matched : overview.integrations).map(summarizeVm),
  });

  return {
    ok: true,
    toolName: 'query_integrations',
    executionMode: auth.mode,
    message,
    data: safeData as Record<string, unknown>,
  };
}

export async function toolManageIntegrationPolicy(
  ctx: AiAdminExecutionContext,
  params: {
    integrationId: IntegrationId;
    enabled?: boolean;
    moduleId?: VidyaModuleId;
    moduleEnabled?: boolean;
    reason?: string;
  }
): Promise<AiAdminToolExecutionOutcome> {
  const auth = await authorizeToolInvocation({
    toolName: 'manage_integration_policy',
    ctx,
    resourceType: 'integration_policy',
    resourceId: params.integrationId,
    isMutating: true,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'manage_integration_policy',
      executionMode: auth.mode,
    };
  }

  const def = INTEGRATION_CATALOG_BY_ID[params.integrationId];
  if (!def) {
    return {
      ok: false,
      code: 'UNKNOWN_INTEGRATION',
      message: `Unknown integration ID "${String(params.integrationId)}".`,
      toolName: 'manage_integration_policy',
      executionMode: auth.mode,
    };
  }

  if (params.moduleId && !VIDYA_MODULES_LIST.some((m) => m.id === params.moduleId)) {
    return {
      ok: false,
      code: 'UNKNOWN_MODULE',
      message: `Unknown Vidya module "${String(params.moduleId)}".`,
      toolName: 'manage_integration_policy',
      executionMode: auth.mode,
    };
  }

  const modLabel = params.moduleId
    ? VIDYA_MODULES_LIST.find((m) => m.id === params.moduleId)?.label || params.moduleId
    : '';
  const actionVerb =
    typeof params.moduleEnabled === 'boolean'
      ? `${params.moduleEnabled ? 'Enable' : 'Disable'} ${def.name} for ${modLabel}`
      : `${params.enabled === false ? 'Disable' : 'Enable'} ${def.name} globally`;

  const requiresHumanApproval = !ctx.bypassHumanApprovalCheck;
  const now = ctx.now ?? new Date();

  const task = await createAiAdminTask(
    {
      taskType: 'manage_integration_policy',
      title: `Integration Policy: ${actionVerb}`,
      description:
        params.reason ||
        `Requested integration access policy update (${actionVerb}) via Vidya AI Admin Manager.`,
      executionMode: 'approval_required',
      status: requiresHumanApproval ? 'pending_approval' : 'completed',
      approvalStatus: requiresHumanApproval ? 'pending' : 'approved',
      targetModule: 'integrations',
      targetResourceType: 'integration_policy',
      targetResourceId: params.integrationId,
      payloadJson: JSON.stringify({
        integrationId: params.integrationId,
        enabled: params.enabled,
        moduleId: params.moduleId,
        moduleEnabled: params.moduleEnabled,
      }),
      resultJson: '',
      scheduledFor: '',
      scheduledIstLabel: '',
      idempotencyKey: `intpolicy_${params.integrationId}_${params.moduleId || 'global'}_${params.moduleEnabled ?? params.enabled ?? 'upd'}_${getIstDateKey(now)}`,
      retryCount: 0,
      maxRetries: 2,
      lastError: '',
      workflowId: '',
      requestedByUid: ctx.adminUid,
      approvedByUid: requiresHumanApproval ? '' : ctx.adminUid,
      approvedAt: requiresHumanApproval ? '' : now.toISOString(),
      executedAt: requiresHumanApproval ? '' : now.toISOString(),
    },
    ctx.bearerToken
  );

  if (!requiresHumanApproval) {
    await executeApprovedTaskAction({ task, ctx });
  }

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: requiresHumanApproval ? 'queue_integration_policy' : 'apply_integration_policy',
      toolName: 'manage_integration_policy',
      executionMode: 'approval_required',
      resourceType: 'integration_policy',
      resourceId: params.integrationId,
      summary: `${requiresHumanApproval ? 'Queued approval request to' : 'Applied'} ${actionVerb}.`,
      reason: params.reason || 'Integration Control Center policy update.',
      approvalStatus: requiresHumanApproval ? 'pending' : 'approved',
      outcome: requiresHumanApproval ? 'queued' : 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'manage_integration_policy',
    executionMode: 'approval_required',
    requiresApproval: requiresHumanApproval,
    task,
    approvalCard: requiresHumanApproval
      ? {
          taskId: task.id,
          title: `Approve Integration Policy: ${actionVerb}`,
          summary: `${def.name} (${def.categoryLabel})${modLabel ? ` · Module: ${modLabel}` : ''}. No settings change until you approve.`,
          targetModule: 'integrations',
          executionMode: 'approval_required',
          previewData: {
            integrationId: params.integrationId,
            enabled: params.enabled,
            moduleId: params.moduleId,
            moduleEnabled: params.moduleEnabled,
          },
        }
      : undefined,
    message: requiresHumanApproval
      ? `Prepared integration policy change ("${actionVerb}"). Approve it below or in Integration Center to apply.`
      : `Applied integration policy update: ${actionVerb}.`,
    data: { taskId: task.id, integrationId: params.integrationId },
  };
}

export async function toolQueryAdsterraRevenue(
  ctx: AiAdminExecutionContext,
  params: {
    question?: string;
    queryType?: 'today' | 'yesterday' | 'last_30_days' | 'best_placement' | 'inactive_placements' | 'reward_center' | 'compare_months' | 'general';
  } = {}
): Promise<AiAdminToolExecutionOutcome> {
  const auth = await authorizeToolInvocation({
    toolName: 'query_adsterra_revenue',
    ctx,
    resourceType: 'adsterra_revenue',
    resourceId: 'adsterra_stats',
    isMutating: false,
  });
  if (!auth.allowed) {
    return {
      ok: false,
      code: auth.errorCode,
      message: auth.message!,
      toolName: 'query_adsterra_revenue',
      executionMode: auth.mode,
    };
  }

  const now = ctx.now ?? new Date();
  const snapshot = await getAdsterraSnapshotForAi(now);
  const q = (params.question || '').toLowerCase();

  let message = '';
  if (!snapshot.configured) {
    message =
      'Adsterra API Token is currently not configured in server environment (ADSTERRA_API_KEY). Please add ADSTERRA_API_KEY to your Vercel Environment Variables or configure it under Admin Panel -> Monetization -> API Settings to view real revenue analytics. (Zero dummy figures generated).';
  } else if (snapshot.status === 'error' && !snapshot.kpis.hasData) {
    message = `Adsterra API connection error: ${snapshot.lastError || 'Failed to authenticate or fetch statistics'}. Please check your token or network connection.`;
  } else if (!snapshot.kpis.hasData) {
    message = `Adsterra API is connected, but no performance data has been returned yet for the synchronized periods. Popunder is permanently removed and SmartLink is restricted to Reward Center user clicks. (Last synced: ${snapshot.lastSyncedAt || 'pending'}).`;
  } else if (params.queryType === 'today' || /\b(aaj|today|aaj ki)\b/i.test(q)) {
    message = `Aaj (Today) ki Adsterra earning $${snapshot.kpis.todayRevenue.toFixed(2)} USD hai (${snapshot.kpis.todayImpressions.toLocaleString()} impressions, ${snapshot.kpis.todayClicks.toLocaleString()} clicks). Kal (Yesterday) ki earning $${snapshot.kpis.yesterdayRevenue.toFixed(2)} USD thi.`;
  } else if (params.queryType === 'yesterday' || /\b(kal|yesterday|kal ke|kal kitne)\b/i.test(q)) {
    message = `Kal (Yesterday) total revenue $${snapshot.kpis.yesterdayRevenue.toFixed(2)} USD raha, jisme ${snapshot.kpis.yesterdayImpressions.toLocaleString()} impressions aur ${snapshot.kpis.yesterdayClicks.toLocaleString()} clicks record hue (CTR: ${computeCtr(snapshot.kpis.yesterdayClicks, snapshot.kpis.yesterdayImpressions)}%).`;
  } else if (params.queryType === 'best_placement' || /\b(sabse zyada|best placement|top placement|highest earning)\b/i.test(q)) {
    message = snapshot.bestPlacement
      ? `Sabse zyada revenue '${snapshot.bestPlacement.placementName}' (${snapshot.bestPlacement.adFormat}) se mila hai: $${snapshot.bestPlacement.revenue.toFixed(2)} USD (${snapshot.bestPlacement.impressions.toLocaleString()} impressions, ${snapshot.bestPlacement.clicks.toLocaleString()} clicks, CTR: ${snapshot.bestPlacement.ctr}%, CPM: $${snapshot.bestPlacement.cpm}).`
      : 'Abhi tak kisi placement ka non-zero revenue record sync nahi hua hai.';
  } else if (params.queryType === 'last_30_days' || /\b(last 30|30 days|30 din|pichle 30)\b/i.test(q)) {
    message = `Last 30 days ka total revenue $${snapshot.kpis.last30DaysRevenue.toFixed(2)} USD hai (${snapshot.kpis.totalImpressions.toLocaleString()} impressions, ${snapshot.kpis.totalClicks.toLocaleString()} clicks, Average CTR: ${snapshot.kpis.averageCtr}%, Average CPM: $${snapshot.kpis.averageCpm}).`;
  } else if (params.queryType === 'reward_center' || /\b(reward center|smartlink|smart link|reward)\b/i.test(q)) {
    const rc = snapshot.rewardCenterSummary;
    message = `Reward Center SmartLink Performance: Total Revenue $${rc.revenue.toFixed(2)} USD, Clicks: ${rc.clicks.toLocaleString()}, Impressions: ${rc.impressions.toLocaleString()}, CTR: ${rc.ctr}%, CPM: $${rc.cpm}. (Note: Popunder is permanently removed; SmartLink triggers strictly on designated student Reward Center user clicks).`;
  } else if (params.queryType === 'compare_months' || /\b(compare|is month|this month|last month|pichle mahine)\b/i.test(q)) {
    const change = snapshot.kpis.comparisons.thisMonthVsLastMonth.changePercent;
    message = `This Month ka revenue $${snapshot.kpis.thisMonthRevenue.toFixed(2)} USD hai aur Last Month ka revenue $${snapshot.kpis.lastMonthRevenue.toFixed(2)} USD tha.${change !== null ? ` Month-over-month change: ${change > 0 ? '+' : ''}${change}%.` : ''}`;
  } else if (params.queryType === 'inactive_placements' || /\b(inactive|historical|band|removed|popunder)\b/i.test(q)) {
    const names = snapshot.inactivePlacements.map((p) => `${p.placementName} [${p.adFormat}]`).join(', ');
    message = `Inactive / Historical placements: ${names || 'None'}. VidyaSetu policy ke mutabiq Popunder advertisements permanently removed aur disabled hain.`;
  } else {
    message = `Adsterra Publisher Analytics Overview: Today: $${snapshot.kpis.todayRevenue.toFixed(2)}, Yesterday: $${snapshot.kpis.yesterdayRevenue.toFixed(2)}, Last 7d: $${snapshot.kpis.last7DaysRevenue.toFixed(2)}, Last 30d: $${snapshot.kpis.last30DaysRevenue.toFixed(2)}, Total: $${snapshot.kpis.totalRevenue.toFixed(2)} USD. Reward Center SmartLink: $${snapshot.rewardCenterSummary.revenue.toFixed(2)} USD (${snapshot.rewardCenterSummary.clicks} clicks). Best Placement: ${snapshot.bestPlacement?.placementName || 'None'}. Status: ${snapshot.status} (Last synced: ${snapshot.lastSyncedAt || 'N/A'}).`;
  }

  await appendAiAdminAuditLog(
    {
      actorType: ctx.actorType ?? 'vidya_ai_admin',
      actorUid: ctx.adminUid,
      actorEmail: ctx.adminEmail,
      action: 'query_adsterra_revenue',
      toolName: 'query_adsterra_revenue',
      executionMode: auth.mode,
      resourceType: 'adsterra_revenue',
      resourceId: 'adsterra_stats',
      summary: `Queried Adsterra revenue analytics: "${message.slice(0, 100)}..."`,
      reason: 'Read-only Adsterra publisher analytics inquiry.',
      approvalStatus: 'not_required',
      outcome: 'success',
    },
    ctx.bearerToken
  );

  return {
    ok: true,
    toolName: 'query_adsterra_revenue',
    executionMode: auth.mode,
    message,
    data: sanitizeForAuditLog(snapshot as unknown as Record<string, unknown>) as Record<string, unknown>,
  };
}

export function listAllRevisionsAndLogsForOverview() {
  return {
    revisions: listContentRevisions(60),
    auditLogs: listAiAdminAuditLogs(100),
    tasks: listAiAdminTasks('all'),
  };
}

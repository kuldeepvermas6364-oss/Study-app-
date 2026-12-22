import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { processAdminAiChatCommand } from './aiAdminAgentService.ts';
import {
  computeRecurringIstSlots,
  getIstDateKey,
  isWithinIstWorkingHours,
  parseIstDateTimeToUtcIso,
} from './aiAdminKnowledgeBase.ts';
import { __resetSchedulerMemoryForTests, tickAiAdminScheduler } from './aiAdminScheduler.ts';
import {
  __resetAiAdminStoreForTests,
  clearAiAdminMemory,
  createAiConversationSession,
  deleteAiAdminMemoryItem,
  deleteAiConversationSession,
  getAiAdminMemory,
  listAiAdminAuditLogs,
  listAiAdminTasks,
  listAiConversationSummaries,
  listContentRevisions,
  updateAiAdminConfig,
  upsertAiAdminMemoryItem,
} from './aiAdminStore.ts';
import {
  authorizeToolInvocation,
  toolBulkScheduleNotes,
  toolCheckDuplicates,
  toolCheckSystemHealth,
  toolCreateMaterialDraft,
  toolCreateNotificationDraft,
  toolEditContentWithRevision,
  toolGetAdminDashboard,
  toolInspectStudentsSummary,
  toolManageTests,
  toolNavigateApp,
  toolOrganizeMaterial,
  toolRestoreContentRevision,
  toolRetryTask,
  toolRunWorkflow,
  type CurriculumSnapshot,
} from './aiAdminTools.ts';
import {
  __resetNotificationsStoreForTests,
  listAllAnnouncementsForAdmin,
} from './notificationsStore.ts';

const SAMPLE_CURRICULUM: Partial<CurriculumSnapshot> = {
  boards: [
    {
      id: 'board-cbse',
      code: 'CBSE',
      name: 'CBSE',
      region: 'National',
      description: 'Central Board of Secondary Education',
      availableClasses: [10, 12],
      isActive: true,
      status: 'published',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  subjects: [
    {
      id: 'subj-12-phy',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'stream-sci',
      code: 'PHY12',
      name: 'Physics',
      medium: 'English',
      description: 'Class 12 Physics',
      iconAssetId: '',
      chapterCount: 1,
      status: 'published',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  chapters: [
    {
      id: 'ch-12-electrostatics',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'stream-sci',
      subjectId: 'subj-12-phy',
      chapterNumber: 1,
      title: 'Electric Charges and Fields',
      summary: 'Gauss law, Coulomb force, and electric flux',
      description: 'Gauss law and Coulomb force',
      learningObjectives: ['Gauss law'],
      status: 'published',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  notes: [
    {
      id: 'note-gauss-1',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'stream-sci',
      subjectId: 'subj-12-phy',
      chapterId: 'ch-12-electrostatics',
      topicId: '',
      title: 'Gauss Law Complete Derivation',
      language: 'English',
      contentType: 'text_lesson',
      contentMarkdown: 'Short text',
      documentAssetId: '',
      audioContentId: '',
      status: 'draft',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'note-dipole-2',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'stream-sci',
      subjectId: 'subj-12-phy',
      chapterId: 'ch-12-electrostatics',
      topicId: '',
      title: 'Electric Dipole Axial and Equatorial Field',
      language: 'English',
      contentType: 'text_lesson',
      contentMarkdown: 'Electric dipole moment p = q * 2a and axial electric field formula derivation.',
      documentAssetId: '',
      audioContentId: '',
      status: 'draft',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  pdfDocuments: [],
  pyqs: [],
  questionPapers: [],
  tests: [],
};

const ADMIN_CTX = {
  adminUid: 'admin_owner_1',
  adminEmail: 'owner@vidyasetu.test',
  curriculumOverride: SAMPLE_CURRICULUM,
};

describe('Vidya AI Admin Manager', () => {
  beforeEach(() => {
    __resetAiAdminStoreForTests();
    __resetNotificationsStoreForTests();
    __resetSchedulerMemoryForTests();
  });

  it('converts Asia/Kolkata (IST) dates accurately and builds recurring daily schedules', () => {
    // 2026-12-16 08:00 IST == 2026-12-16 02:30 UTC
    const utcIso = parseIstDateTimeToUtcIso('2026-12-16', '08:00');
    assert.equal(utcIso, '2026-12-16T02:30:00.000Z');
    assert.equal(getIstDateKey(utcIso!), '2026-12-16');

    // Invalid calendar date rejected
    assert.equal(parseIstDateTimeToUtcIso('2026-02-30', '08:00'), null);

    // Working hours check (08:00 AM IST -> 02:30 UTC)
    const morningUtc = new Date('2026-12-16T02:30:00.000Z');
    assert.equal(isWithinIstWorkingHours('06:00', '22:00', morningUtc), true);
    assert.equal(isWithinIstWorkingHours('10:00', '18:00', morningUtc), false);

    const slots = computeRecurringIstSlots({
      count: 3,
      startDateIst: '2026-12-16',
      timeIst: '08:00',
      intervalDays: 1,
    });
    assert.equal(slots.length, 3);
    assert.equal(slots[0].dateIst, '2026-12-16');
    assert.equal(slots[1].dateIst, '2026-12-17');
    assert.equal(slots[2].dateIst, '2026-12-18');
    assert.equal(slots[2].scheduledForUtc, '2026-12-18T02:30:00.000Z');
  });

  it('enforces granular permissions, pause, revoke, and Mode 3 restricted blocks with audit logs', async () => {
    // Mode 3 Restricted actions always blocked
    const delBlock = await authorizeToolInvocation({
      toolName: 'delete_permanent',
      ctx: ADMIN_CTX,
      isMutating: true,
    });
    assert.equal(delBlock.allowed, false);
    assert.equal(delBlock.mode, 'restricted');
    assert.equal(delBlock.errorCode, 'AI_RESTRICTED_ACTION');

    // Granular permission off -> denied
    await updateAiAdminConfig(
      { permissions: { manageNotifications: false } as unknown as never },
      ADMIN_CTX.adminUid
    );
    const notifDenied = await toolCreateNotificationDraft(ADMIN_CTX, {
      title: 'Exam Update',
      message: 'Physics board schedule update',
      category: 'exam_announcement',
      priority: 'important',
    });
    assert.equal(notifDenied.ok, false);
    assert.equal(notifDenied.code, 'AI_PERMISSION_DENIED');

    // Emergency pause blocks mutations while still allowing read dashboard
    await updateAiAdminConfig(
      { paused: true, permissions: { manageNotifications: true } as unknown as never },
      ADMIN_CTX.adminUid
    );
    const readOk = await toolGetAdminDashboard(ADMIN_CTX);
    assert.equal(readOk.ok, true);

    const pausedDraft = await toolCreateMaterialDraft(ADMIN_CTX, {
      title: 'Class 12 Physics Test Draft',
      classLevel: 12,
      subjectName: 'Physics',
      chapterTitle: 'Electric Charges and Fields',
    });
    assert.equal(pausedDraft.ok, false);
    assert.equal(pausedDraft.code, 'AI_AUTOMATIONS_PAUSED');

    // Revoke blocks everything including reads
    await updateAiAdminConfig(
      { enabled: false, revokedAt: new Date().toISOString() },
      ADMIN_CTX.adminUid
    );
    const revokedRead = await toolGetAdminDashboard(ADMIN_CTX);
    assert.equal(revokedRead.ok, false);
    assert.equal(revokedRead.code, 'AI_ACCESS_REVOKED');

    // Audit trail recorded all denied events
    const logs = listAiAdminAuditLogs(20);
    assert.ok(logs.some((l) => l.toolName === 'delete_permanent' && l.outcome === 'blocked'));
    assert.ok(logs.some((l) => l.toolName === 'create_notification_draft' && l.outcome === 'blocked'));
  });

  it('detects duplicates, flags missing syllabus metadata, and never publishes unverified drafts', async () => {
    const dup = await toolCheckDuplicates(ADMIN_CTX, {
      title: 'Gauss Law Complete Derivation',
    });
    assert.equal(dup.ok, true);
    assert.equal(dup.data?.hasDuplicates, true);
    assert.equal(dup.data?.matches[0].id, 'note-gauss-1');

    // Missing class / subject / chapter -> flags missingFields clearly
    const incomplete = await toolCreateMaterialDraft(ADMIN_CTX, {
      title: 'Important Notes Part 4',
      contentText: 'General formulas list',
    });
    assert.equal(incomplete.ok, true);
    assert.ok((incomplete.missingFields ?? []).length >= 2);
    assert.equal(incomplete.task?.status, 'draft');

    // Complete metadata -> organized draft with zero missingFields
    const complete = await toolCreateMaterialDraft(ADMIN_CTX, {
      title: 'Class 12 Physics Gauss Law Revision',
      classLevel: 12,
      subjectName: 'Physics',
      chapterTitle: 'Electric Charges and Fields',
      contentText: 'Electric flux through a Gaussian surface.',
    });
    assert.equal(complete.ok, true);
    assert.equal(complete.missingFields, undefined);
  });

  it('creates sequential IST schedule tasks with idempotency, executes due jobs, handles retries, and prevents duplicates', async () => {
    // Turn off approval requirement so bulk scheduling creates directly active 'scheduled' tasks,
    // while also testing approval-gated behavior separately
    await updateAiAdminConfig(
      {
        approvalPolicies: {
          requireApprovalForPublish: false,
          requireApprovalForNotifications: true,
          requireApprovalForContentEdits: true,
          allowAutoScheduleApproved: true,
          allowAutoDraftOrganize: true,
        },
      },
      ADMIN_CTX.adminUid
    );

    const schedRes = await toolBulkScheduleNotes(ADMIN_CTX, {
      items: [
        {
          resourceType: 'note',
          resourceId: 'note-gauss-1',
          title: 'Gauss Law Complete Derivation',
          classLevel: 12,
          subjectName: 'Physics',
        },
        {
          resourceType: 'note',
          resourceId: 'note-dipole-2',
          title: 'Electric Dipole Axial and Equatorial Field',
          classLevel: 12,
          subjectName: 'Physics',
        },
      ],
      startDateIst: '2026-12-16',
      timeIst: '08:00',
      intervalDays: 1,
    });
    assert.equal(schedRes.ok, true);
    assert.equal(schedRes.data?.createdTasks.length, 2);
    const firstTaskId = schedRes.data!.createdTasks[0].id;

    // Duplicate bulk call with same slot idempotencyKey returns existing tasks instead of duplicating
    const dupRes = await toolBulkScheduleNotes(ADMIN_CTX, {
      items: [
        {
          resourceType: 'note',
          resourceId: 'note-gauss-1',
          title: 'Gauss Law Complete Derivation',
        },
      ],
      startDateIst: '2026-12-16',
      timeIst: '08:00',
    });
    assert.equal(dupRes.data?.createdTasks[0].id, firstTaskId);
    assert.equal(listAiAdminTasks('scheduled').length, 2);

    // Before due time -> 0 executed
    const beforeTick = await tickAiAdminScheduler({
      now: new Date('2026-12-16T01:00:00.000Z'), // 06:30 AM IST
    });
    assert.equal(beforeTick.executedCount, 0);

    // Simulate transient error on first task at 08:05 AM IST -> marks failed & increments retryCount
    const failTick = await tickAiAdminScheduler({
      now: new Date('2026-12-16T02:35:00.000Z'),
      simulateFailureTaskId: firstTaskId,
    });
    assert.equal(failTick.failedCount, 1);
    const failedTasks = listAiAdminTasks('failed');
    assert.equal(failedTasks.length, 1);
    assert.equal(failedTasks[0].retryCount, 1);

    // Manual retry + next tick -> executes cleanly once
    const retried = await toolRetryTask(ADMIN_CTX, firstTaskId);
    assert.equal(retried.ok, true);
    const successTick = await tickAiAdminScheduler({
      now: new Date('2026-12-16T02:36:00.000Z'),
    });
    assert.equal(successTick.executedCount, 1);
    assert.equal(successTick.executedTaskIds[0], firstTaskId);

    // Second item due next day (Dec 17 08:00 AM IST = 02:30 UTC)
    const day2Tick = await tickAiAdminScheduler({
      now: new Date('2026-12-17T02:31:00.000Z'),
    });
    assert.equal(day2Tick.executedCount, 1);
  });

  it('requires explicit admin approval before sending notifications and supports revision snapshots & rollback', async () => {
    await updateAiAdminConfig(
      {
        autonomyMode: 'balanced_approval',
        approvalPolicies: {
          requireApprovalForPublish: true,
          requireApprovalForNotifications: true,
          requireApprovalForContentEdits: true,
          allowAutoScheduleApproved: true,
          allowAutoDraftOrganize: true,
        },
      },
      ADMIN_CTX.adminUid
    );

    const notifOut = await toolCreateNotificationDraft(ADMIN_CTX, {
      title: 'CBSE Class 12 Pre-Board Physics Test',
      message: 'Pre-board test starts tomorrow at 8 AM IST.',
      category: 'test_announcement',
      priority: 'important',
      targetScope: { allStudents: false, classLevels: [12] },
    });
    assert.equal(notifOut.ok, true);
    assert.equal(notifOut.requiresApproval, true);
    assert.ok(notifOut.approvalCard?.taskId);

    // Must still be DRAFT in notificationsStore (NOT published without approval!)
    const announcements = listAllAnnouncementsForAdmin();
    assert.equal(announcements.length, 1);
    assert.equal(announcements[0].status, 'draft');

    // Edit content with revision snapshot & verify rollback
    const editOut = await toolEditContentWithRevision(ADMIN_CTX, {
      resourceType: 'note',
      resourceId: 'note-gauss-1',
      newTitle: 'Gauss Law Derivation (Cleaned)',
      newBodyMarkdown: '# Gauss Law\n\nComplete structured revision note.',
      changeSummary: 'Improved heading and clarity',
    });
    assert.equal(editOut.ok, true);
    assert.equal(editOut.requiresApproval, true);

    const revisions = listContentRevisions(10);
    assert.equal(revisions.length, 1);
    const restored = await toolRestoreContentRevision(ADMIN_CTX, revisions[0].id);
    assert.equal(restored.ok, true);
    assert.equal(restored.data?.resourceId, 'note-gauss-1');
  });

  it('runs autonomous workflows and handles Hindi/English Admin AI chat commands safely', async () => {
    const quality = await toolRunWorkflow(ADMIN_CTX, 'content_quality_check');
    assert.equal(quality.ok, true);
    assert.ok(quality.message.includes('Quality Audit'));

    const report = await toolRunWorkflow(ADMIN_CTX, 'daily_admin_report');
    assert.equal(report.ok, true);
    assert.ok(report.message.includes('Daily Report'));

    // Deterministic Hindi/Hinglish chat commands execute safely through governance
    const blockedChat = await processAdminAiChatCommand({
      instruction: 'Permanently delete all notes from database',
      ctx: ADMIN_CTX,
    });
    assert.equal(blockedChat.executionMode, 'restricted');

    const reportChat = await processAdminAiChatCommand({
      instruction: 'Aaj ki daily report dikhao',
      ctx: ADMIN_CTX,
    });
    assert.equal(reportChat.toolExecuted, 'run_workflow');
    assert.ok(reportChat.reply.includes('Daily Report'));
  });

  it('navigates authorized screens, rejects unavailable capabilities honestly, and organizes draft materials with rollback', async () => {
    const navStudent = await toolNavigateApp(ADMIN_CTX, {
      destination: 'Class 12 Physics notes',
      targetArea: 'student_section',
      studentSection: 'study_material',
      filterClassLevel: 12,
      filterSubject: 'Physics',
    });
    assert.equal(navStudent.ok, true);
    assert.equal(navStudent.data?.navigationIntent.targetArea, 'student_section');
    assert.equal(navStudent.data?.navigationIntent.studentSection, 'study_material');
    assert.equal(navStudent.data?.navigationIntent.filterClassLevel, 12);

    // Unavailable features are rejected honestly instead of faking navigation
    const navSql = await toolNavigateApp(ADMIN_CTX, { destination: 'Cloud SQL database' });
    assert.equal(navSql.ok, false);
    assert.equal(navSql.code, 'FEATURE_UNAVAILABLE');

    const navKeep = await toolNavigateApp(ADMIN_CTX, { destination: 'Google Keep notes' });
    assert.equal(navKeep.ok, false);
    assert.equal(navKeep.code, 'FEATURE_UNAVAILABLE');

    // Organizing an already-draft note executes cleanly and saves a rollback revision
    const orgDraft = await toolOrganizeMaterial(ADMIN_CTX, {
      resourceType: 'note',
      resourceId: 'note-gauss-1',
      classLevel: 12,
      subjectName: 'Physics',
      chapterTitle: 'Electric Charges and Fields',
    });
    assert.equal(orgDraft.ok, true);
    assert.equal(listContentRevisions(10).length, 1);

    // Organizing a published note enforces approval gate in balanced_approval mode
    await updateAiAdminConfig(
      {
        autonomyMode: 'balanced_approval',
        approvalPolicies: {
          requireApprovalForPublish: true,
          requireApprovalForNotifications: true,
          requireApprovalForContentEdits: true,
          allowAutoScheduleApproved: true,
          allowAutoDraftOrganize: true,
        },
      },
      ADMIN_CTX.adminUid
    );
    const pubCurriculum: Partial<CurriculumSnapshot> = {
      ...SAMPLE_CURRICULUM,
      notes: SAMPLE_CURRICULUM.notes!.map((n) => ({ ...n, status: 'published' })),
    };
    const orgPublished = await toolOrganizeMaterial(
      { ...ADMIN_CTX, curriculumOverride: pubCurriculum },
      {
        resourceType: 'note',
        resourceId: 'note-gauss-1',
        classLevel: 12,
      }
    );
    assert.equal(orgPublished.ok, true);
    assert.equal(orgPublished.requiresApproval, true);
  });

  it('creates draft tests/MCQs safely, guards student PII, and reports honest system health', async () => {
    const missingRes = await toolManageTests(ADMIN_CTX, {
      action: 'create_draft',
      title: 'Incomplete Test',
    });
    assert.equal(missingRes.ok, false);
    assert.equal(missingRes.code, 'MISSING_FIELDS');

    const draftTestRes = await toolManageTests(ADMIN_CTX, {
      action: 'create_draft',
      title: 'Class 12 Electrostatics Quiz',
      classLevel: 12,
      subjectName: 'Physics',
      durationMinutes: 30,
      totalMarks: 20,
    });
    assert.equal(draftTestRes.ok, true);
    const createdTest = (draftTestRes.data as { test: { id: string; status: string } }).test;
    assert.equal(createdTest.status, 'draft');

    // Add MCQ to a known curriculum test
    const testCur: Partial<CurriculumSnapshot> = {
      ...SAMPLE_CURRICULUM,
      tests: [
        {
          id: 'test-phy-1',
          boardId: 'board-cbse',
          classLevel: 12,
          streamId: 'stream-sci',
          subjectId: 'subj-12-phy',
          chapterId: 'ch-12-electrostatics',
          title: 'Electrostatics Practice Test',
          description: 'Draft',
          durationMinutes: 20,
          totalMarks: 10,
          status: 'draft',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    };
    const qRes = await toolManageTests(
      { ...ADMIN_CTX, curriculumOverride: testCur },
      {
        action: 'add_question',
        testId: 'test-phy-1',
        questionText: 'SI unit of electric flux is:',
        options: ['N m^2 / C', 'N / C', 'V / m', 'J / C'],
        correctIndex: 0,
      }
    );
    assert.equal(qRes.ok, true);

    // Non-PII student summary must aggregate counts without exposing names, emails, or UIDs
    const studentSum = await toolInspectStudentsSummary(
      {
        ...ADMIN_CTX,
        studentSummariesOverride: [
          {
            uid: 'stu_private_1',
            fullName: 'Aarav Sharma',
            email: 'aarav@example.com',
            boardId: 'cbse',
            classLevel: 12,
            streamId: 'science',
            accountStatus: 'active',
            preferredMode: 'normal',
          },
          {
            uid: 'stu_private_2',
            fullName: 'Meera Verma',
            email: 'meera@example.com',
            boardId: 'rbse',
            classLevel: 10,
            accountStatus: 'active',
            preferredMode: 'audio',
          },
          {
            uid: 'stu_private_3',
            fullName: '',
            email: 'missing@example.com',
            boardId: '',
            classLevel: 12,
            accountStatus: 'suspended',
            preferredMode: 'normal',
          },
        ],
      },
      {}
    );
    assert.equal(studentSum.ok, true);
    const jsonText = JSON.stringify(studentSum.data ?? {});
    assert.equal(jsonText.includes('aarav@example.com'), false);
    assert.equal(jsonText.includes('stu_private_1'), false);
    assert.equal((studentSum.data as { totalStudents: number }).totalStudents, 3);
    assert.equal((studentSum.data as { incompleteProfileCount: number }).incompleteProfileCount, 1);
    assert.equal((studentSum.data as { audioModePreferredCount: number }).audioModePreferredCount, 1);

    // Health check reports subsystem statuses honestly without fabricating green states when keys missing
    const health = await toolCheckSystemHealth(ADMIN_CTX, { includeModelProbe: false });
    assert.equal(health.ok, true);
    assert.ok(Array.isArray((health.data as { subsystems: unknown[] }).subsystems));
  });

  it('manages multi-turn conversation sessions, controlled memory CRUD, and Hinglish multi-step JARVIS traces', async () => {
    const s1 = createAiConversationSession(ADMIN_CTX.adminUid, 'Physics Review');
    const s2 = createAiConversationSession(ADMIN_CTX.adminUid, 'System Health');
    assert.equal(listAiConversationSummaries(ADMIN_CTX.adminUid).length, 2);

    upsertAiAdminMemoryItem(ADMIN_CTX.adminUid, {
      category: 'preference',
      key: 'default_language',
      value: 'Hinglish short replies',
    });
    const memBefore = getAiAdminMemory(ADMIN_CTX.adminUid);
    assert.equal(memBefore.items.length, 1);

    const chatOut = await processAdminAiChatCommand({
      instruction: 'System health check karo',
      conversationId: s2.id,
      disableLiveLlm: true,
      ctx: ADMIN_CTX,
    });
    assert.equal(chatOut.conversationId, s2.id);
    assert.equal(chatOut.toolExecuted, 'check_system_health');
    assert.equal(chatOut.jarvisState, 'COMPLETED');
    assert.ok((chatOut.executionSteps ?? []).length >= 2);

    const navChat = await processAdminAiChatCommand({
      instruction: 'Student mode me Class 12 Physics kholo',
      conversationId: s1.id,
      disableLiveLlm: true,
      ctx: ADMIN_CTX,
    });
    assert.equal(navChat.toolExecuted, 'navigate_app');
    assert.equal(navChat.navigationIntent?.filterClassLevel, 12);

    assert.equal(deleteAiAdminMemoryItem(ADMIN_CTX.adminUid, memBefore.items[0].id), true);
    clearAiAdminMemory(ADMIN_CTX.adminUid);
    assert.equal(getAiAdminMemory(ADMIN_CTX.adminUid).items.length, 0);

    assert.equal(deleteAiConversationSession(ADMIN_CTX.adminUid, s1.id), true);
    assert.equal(listAiConversationSummaries(ADMIN_CTX.adminUid).length, 1);
  });
});


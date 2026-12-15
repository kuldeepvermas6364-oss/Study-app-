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
  listAiAdminAuditLogs,
  listAiAdminTasks,
  listContentRevisions,
  updateAiAdminConfig,
} from './aiAdminStore.ts';
import {
  authorizeToolInvocation,
  toolBulkScheduleNotes,
  toolCheckDuplicates,
  toolCreateMaterialDraft,
  toolCreateNotificationDraft,
  toolEditContentWithRevision,
  toolGetAdminDashboard,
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
});

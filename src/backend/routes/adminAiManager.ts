/**
 * Authorized Express Router for Vidya AI Admin Manager
 * Mounted at `/api/admin/ai-manager`.
 */

import { Router } from 'express';
import { canManageAdmins, canManageAppSettings } from '../../shared/domain/rbac.ts';
import type { AiAdminTaskStatus, AiAdminWorkflowId, ContentRevisionResourceType } from '../../shared/types/aiAdmin.ts';
import { requireAdminAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { processAdminAiChatCommand, getAdminChatMessages } from '../services/aiAdminAgentService.ts';
import {
  ADMIN_PANEL_MODULES,
  AI_ADMIN_WORKFLOWS,
  formatIstTimestamp,
} from '../services/aiAdminKnowledgeBase.ts';
import { tickAiAdminScheduler } from '../services/aiAdminScheduler.ts';
import {
  appendAiAdminAuditLog,
  clearAiAdminChatHistory,
  getAiAdminConfig,
  getAiAdminTask,
  listAiAdminAuditLogs,
  listAiAdminTasks,
  listContentRevisions,
  syncAiAdminStateFromFirestore,
  updateAiAdminConfig,
  updateAiAdminTask,
} from '../services/aiAdminStore.ts';
import {
  executeApprovedTaskAction,
  toolBulkScheduleNotes,
  toolCreateMaterialDraft,
  toolCreateNotificationDraft,
  toolEditContentWithRevision,
  toolGetAdminDashboard,
  toolRestoreContentRevision,
  toolRetryTask,
  toolRunWorkflow,
  toolSearchStudyMaterials,
  toolSearchWebContent,
} from '../services/aiAdminTools.ts';
import { listAllAnnouncementsForAdmin } from '../services/notificationsStore.ts';

export const adminAiManagerRouter = Router();

function ensureOwnerControlPermission(req: AuthenticatedRequest): boolean {
  const role = req.adminContext?.role;
  return Boolean(role && (canManageAdmins(role) || canManageAppSettings(role)));
}

// Allow Vercel Cron or Authenticated Admin to tick the IST Scheduler safely
adminAiManagerRouter.post('/scheduler/tick', async (req, res, next) => {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.authorization || '';
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    try {
      const summary = await tickAiAdminScheduler();
      res.json({ ok: true, summary });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Scheduler tick error.' });
    }
    return;
  }
  next();
});

// Protect all interactive Admin AI Manager endpoints with Admin Auth
adminAiManagerRouter.use(requireAdminAuth);

adminAiManagerRouter.post('/scheduler/tick', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  await syncAiAdminStateFromFirestore(admin.bearerToken);
  const summary = await tickAiAdminScheduler({
    bearerToken: admin.bearerToken,
    adminUid: admin.uid,
    adminEmail: admin.email,
  });
  res.json({ ok: true, summary });
});

adminAiManagerRouter.get('/overview', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  await syncAiAdminStateFromFirestore(admin.bearerToken);
  await tickAiAdminScheduler({
    bearerToken: admin.bearerToken,
    adminUid: admin.uid,
    adminEmail: admin.email,
  });

  const config = getAiAdminConfig();
  const dashboardOut = await toolGetAdminDashboard({
    adminUid: admin.uid,
    adminEmail: admin.email,
    bearerToken: admin.bearerToken,
    actorType: 'human_admin',
  });

  const announcements = listAllAnnouncementsForAdmin().map((a) => ({
    id: a.id,
    title: a.title,
    status: a.status,
    category: a.category,
    priority: a.priority,
    scheduledFor: a.scheduledFor,
    publishedAt: a.publishedAt,
    readCount: a.deliveryStats?.readByUids?.length || 0,
    dismissedCount: a.deliveryStats?.dismissedByUids?.length || 0,
  }));

  res.json({
    config,
    dashboard: dashboardOut.data ?? null,
    tasks: listAiAdminTasks('all'),
    auditLogs: listAiAdminAuditLogs(100),
    revisions: listContentRevisions(60),
    chatMessages: getAdminChatMessages(admin.uid),
    workflows: AI_ADMIN_WORKFLOWS,
    knowledgeBaseModules: ADMIN_PANEL_MODULES,
    announcements,
    canConfigureOwnerControls: ensureOwnerControlPermission(req),
  });
});

adminAiManagerRouter.get('/knowledge-base', (_req, res) => {
  res.json({
    modules: ADMIN_PANEL_MODULES,
    workflows: AI_ADMIN_WORKFLOWS,
    timezone: 'Asia/Kolkata',
    nowIst: formatIstTimestamp(),
  });
});

adminAiManagerRouter.get('/config', (_req, res) => {
  res.json({ config: getAiAdminConfig() });
});

adminAiManagerRouter.put('/config', async (req: AuthenticatedRequest, res) => {
  if (!ensureOwnerControlPermission(req)) {
    res.status(403).json({ error: 'Only Owner/Admin can modify AI Admin Manager permissions.' });
    return;
  }
  const admin = req.adminContext!;
  const updated = await updateAiAdminConfig(
    req.body || {},
    admin.uid,
    admin.bearerToken
  );
  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'update_ai_admin_config',
      toolName: 'owner_controls',
      executionMode: 'automatic',
      resourceType: 'ai_admin_config',
      resourceId: 'global',
      summary: `Updated AI Admin Owner Controls (enabled=${updated.enabled}, paused=${updated.paused}, workingHours=${updated.workingHoursEnabled}).`,
      reason: 'Owner configuration change.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );
  res.json({ config: updated });
});

adminAiManagerRouter.post('/control/pause', async (req: AuthenticatedRequest, res) => {
  if (!ensureOwnerControlPermission(req)) {
    res.status(403).json({ error: 'Insufficient permissions to pause AI automations.' });
    return;
  }
  const admin = req.adminContext!;
  const config = await updateAiAdminConfig({ paused: true }, admin.uid, admin.bearerToken);
  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'emergency_pause',
      toolName: 'owner_controls',
      executionMode: 'automatic',
      resourceType: 'ai_admin_config',
      resourceId: 'global',
      summary: 'Owner activated emergency pause on all AI Admin automations.',
      reason: 'Manual emergency stop.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );
  res.json({ config });
});

adminAiManagerRouter.post('/control/resume', async (req: AuthenticatedRequest, res) => {
  if (!ensureOwnerControlPermission(req)) {
    res.status(403).json({ error: 'Insufficient permissions to resume AI automations.' });
    return;
  }
  const admin = req.adminContext!;
  const config = await updateAiAdminConfig({ paused: false }, admin.uid, admin.bearerToken);
  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'resume_automations',
      toolName: 'owner_controls',
      executionMode: 'automatic',
      resourceType: 'ai_admin_config',
      resourceId: 'global',
      summary: 'Owner resumed Vidya AI Admin automations.',
      reason: 'Manual resume.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );
  res.json({ config });
});

adminAiManagerRouter.post('/control/revoke', async (req: AuthenticatedRequest, res) => {
  if (!ensureOwnerControlPermission(req)) {
    res.status(403).json({ error: 'Only Owner/Admin can revoke Personal AI Admin access.' });
    return;
  }
  const admin = req.adminContext!;
  const revokedAt = new Date().toISOString();
  const config = await updateAiAdminConfig(
    { enabled: false, paused: true, revokedAt },
    admin.uid,
    admin.bearerToken
  );
  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'revoke_ai_access',
      toolName: 'owner_controls',
      executionMode: 'automatic',
      resourceType: 'ai_admin_config',
      resourceId: 'global',
      summary: 'Owner immediately revoked Personal AI Admin access.',
      reason: 'Access revoked via Owner Control Panel.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );
  res.json({ config });
});

adminAiManagerRouter.post('/control/restore', async (req: AuthenticatedRequest, res) => {
  if (!ensureOwnerControlPermission(req)) {
    res.status(403).json({ error: 'Only Owner/Admin can restore Personal AI Admin access.' });
    return;
  }
  const admin = req.adminContext!;
  const config = await updateAiAdminConfig(
    { enabled: true, paused: false, revokedAt: '' },
    admin.uid,
    admin.bearerToken
  );
  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'restore_ai_access',
      toolName: 'owner_controls',
      executionMode: 'automatic',
      resourceType: 'ai_admin_config',
      resourceId: 'global',
      summary: 'Owner restored Personal AI Admin access.',
      reason: 'Access restored.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );
  res.json({ config });
});

adminAiManagerRouter.post('/chat', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const instruction = typeof req.body?.instruction === 'string' ? req.body.instruction.trim() : '';
  if (!instruction) {
    res.status(400).json({ error: 'Please enter an administrative instruction.' });
    return;
  }
  const response = await processAdminAiChatCommand({
    instruction,
    ctx: {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
  });
  res.json(response);
});

adminAiManagerRouter.delete('/chat', (req: AuthenticatedRequest, res) => {
  clearAiAdminChatHistory(req.adminContext!.uid);
  res.json({ cleared: true });
});

adminAiManagerRouter.get('/tasks', (req, res) => {
  const status = (typeof req.query.status === 'string' ? req.query.status : 'all') as
    | AiAdminTaskStatus
    | 'all'
    | 'running';
  res.json({ tasks: listAiAdminTasks(status) });
});

adminAiManagerRouter.post('/tasks/:id/approve', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const taskId = req.params.id;
  const existing = getAiAdminTask(taskId);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }

  const now = new Date();
  const hasFutureSchedule =
    Boolean(existing.scheduledFor) && new Date(existing.scheduledFor).getTime() > now.getTime();

  const approvedTask = await updateAiAdminTask(
    taskId,
    {
      approvalStatus: 'approved',
      approvedByUid: admin.uid,
      approvedAt: now.toISOString(),
      status: hasFutureSchedule ? 'scheduled' : 'publishing',
    },
    admin.bearerToken
  );

  // If also approving bulk companion tasks passed in req.body.companionTaskIds
  const companionIds = Array.isArray(req.body?.companionTaskIds)
    ? req.body.companionTaskIds.filter((id: unknown): id is string => typeof id === 'string' && id !== taskId)
    : [];
  for (const cid of companionIds) {
    const cTask = getAiAdminTask(cid);
    if (!cTask || cTask.approvalStatus !== 'pending') continue;
    const cFuture =
      Boolean(cTask.scheduledFor) && new Date(cTask.scheduledFor).getTime() > now.getTime();
    await updateAiAdminTask(
      cid,
      {
        approvalStatus: 'approved',
        approvedByUid: admin.uid,
        approvedAt: now.toISOString(),
        status: cFuture ? 'scheduled' : 'scheduled',
      },
      admin.bearerToken
    );
  }

  let executionSummary = `Approved "${existing.title}"${hasFutureSchedule ? ` (scheduled for ${existing.scheduledIstLabel})` : ''}.`;

  if (!hasFutureSchedule && approvedTask) {
    const exec = await executeApprovedTaskAction({
      task: approvedTask,
      ctx: {
        adminUid: admin.uid,
        adminEmail: admin.email,
        bearerToken: admin.bearerToken,
        actorType: 'human_admin',
        bypassHumanApprovalCheck: true,
        now,
      },
    });
    if (exec.ok) {
      await updateAiAdminTask(
        taskId,
        {
          status:
            existing.taskType === 'schedule_note' || existing.taskType === 'publish_material'
              ? 'published'
              : 'completed',
          executedAt: now.toISOString(),
          resultJson: JSON.stringify({ summary: exec.resultSummary }),
        },
        admin.bearerToken
      );
      executionSummary = exec.resultSummary;
    } else {
      await updateAiAdminTask(
        taskId,
        {
          status: 'failed',
          retryCount: existing.retryCount + 1,
          lastError: exec.error || 'Execution error.',
        },
        admin.bearerToken
      );
      executionSummary = exec.error || 'Execution failed after approval.';
    }
  }

  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'approve_ai_task',
      toolName: existing.taskType,
      executionMode: existing.executionMode,
      resourceType: existing.targetResourceType || existing.targetModule,
      resourceId: existing.targetResourceId || taskId,
      summary: executionSummary,
      reason: 'Explicit admin approval granted.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );

  res.json({
    ok: true,
    task: getAiAdminTask(taskId),
    message: executionSummary,
  });
});

adminAiManagerRouter.post('/tasks/:id/reject', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const taskId = req.params.id;
  const existing = getAiAdminTask(taskId);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }

  const updated = await updateAiAdminTask(
    taskId,
    {
      approvalStatus: 'rejected',
      status: 'rejected',
      lastError: typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 300) : 'Rejected by admin',
    },
    admin.bearerToken
  );

  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'reject_ai_task',
      toolName: existing.taskType,
      executionMode: existing.executionMode,
      resourceType: existing.targetResourceType || existing.targetModule,
      resourceId: existing.targetResourceId || taskId,
      summary: `Rejected AI task "${existing.title}".`,
      reason: typeof req.body?.reason === 'string' ? req.body.reason : 'Admin rejected request.',
      approvalStatus: 'rejected',
      outcome: 'blocked',
    },
    admin.bearerToken
  );

  res.json({ ok: true, task: updated });
});

adminAiManagerRouter.post('/tasks/:id/retry', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolRetryTask(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'human_admin',
    },
    req.params.id
  );
  if (!out.ok) {
    res.status(out.code === 'NOT_FOUND' ? 404 : 403).json({ error: out.message, code: out.code });
    return;
  }
  res.json(out);
});

adminAiManagerRouter.post('/tasks/:id/cancel', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const existing = getAiAdminTask(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  const updated = await updateAiAdminTask(req.params.id, { status: 'cancelled' }, admin.bearerToken);
  res.json({ ok: true, task: updated });
});

adminAiManagerRouter.post('/materials/search', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolSearchStudyMaterials(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || {}
  );
  res.status(out.ok ? 200 : 403).json(out);
});

adminAiManagerRouter.post('/materials/draft', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolCreateMaterialDraft(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || {}
  );
  res.status(out.ok ? 200 : 403).json(out);
});

adminAiManagerRouter.post('/materials/edit', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolEditContentWithRevision(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    {
      resourceType: req.body?.resourceType as ContentRevisionResourceType,
      resourceId: String(req.body?.resourceId || ''),
      newTitle: typeof req.body?.newTitle === 'string' ? req.body.newTitle : undefined,
      newBodyMarkdown: typeof req.body?.newBodyMarkdown === 'string' ? req.body.newBodyMarkdown : undefined,
      changeSummary: String(req.body?.changeSummary || 'AI content formatting refinement'),
    }
  );
  res.status(out.ok ? 200 : 403).json(out);
});

adminAiManagerRouter.post('/scheduler/bulk-notes', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolBulkScheduleNotes(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || {}
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.post('/notifications/draft', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolCreateNotificationDraft(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || {}
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.post('/workflows/:workflowId/run', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolRunWorkflow(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.params.workflowId as AiAdminWorkflowId
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.get('/revisions', (_req, res) => {
  res.json({ revisions: listContentRevisions(80) });
});

adminAiManagerRouter.post('/revisions/:id/restore', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolRestoreContentRevision(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'human_admin',
    },
    req.params.id
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.get('/audit-logs', (_req, res) => {
  res.json({ logs: listAiAdminAuditLogs(150) });
});

adminAiManagerRouter.post('/web-search', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!query) {
    res.status(400).json({ error: 'Search query is required.' });
    return;
  }
  const out = await toolSearchWebContent(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    query
  );
  res.json(out);
});

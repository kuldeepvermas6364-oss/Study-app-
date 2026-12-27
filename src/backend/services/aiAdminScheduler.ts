/**
 * Reliable Backend Content & Notification Scheduler (IST / Asia/Kolkata)
 *
 * Runs persistently on the Express server (and on admin overview / Vercel Cron ticks):
 * - Evaluates due scheduled tasks (`status === 'scheduled'`) based on UTC instant
 * - Prevents duplicate execution via idempotencyKey + state transitions
 * - Handles approval gates, retries (`retryCount` / `maxRetries`), and error capture
 */

import type { AiAdminTask } from '../../shared/types/aiAdmin.ts';
import { isWithinIstWorkingHours } from './aiAdminKnowledgeBase.ts';
import {
  appendAiAdminAuditLog,
  getAiAdminConfig,
  getAiAdminTask,
  listAiAdminTasks,
  updateAiAdminTask,
} from './aiAdminStore.ts';
import { executeApprovedTaskAction } from './aiAdminTools.ts';
import { tickScheduledVideosAndPlaylists } from './videoStore.ts';

export interface SchedulerTickSummary {
  checkedAtIso: string;
  dueCount: number;
  executedCount: number;
  failedCount: number;
  skippedReason?: string;
  executedTaskIds: string[];
}

const executedIdempotencyMemory = new Set<string>();
let schedulerIntervalHandle: ReturnType<typeof setInterval> | null = null;

export function __resetSchedulerMemoryForTests() {
  executedIdempotencyMemory.clear();
}

export async function tickAiAdminScheduler(params?: {
  now?: Date;
  bearerToken?: string;
  adminUid?: string;
  adminEmail?: string;
  simulateFailureTaskId?: string;
}): Promise<SchedulerTickSummary> {
  const now = params?.now ?? new Date();
  tickScheduledVideosAndPlaylists(now);
  const cfg = getAiAdminConfig();

  if (!cfg.enabled || cfg.revokedAt) {
    return {
      checkedAtIso: now.toISOString(),
      dueCount: 0,
      executedCount: 0,
      failedCount: 0,
      skippedReason: cfg.revokedAt ? 'AI Admin access revoked' : 'AI Admin disabled',
      executedTaskIds: [],
    };
  }

  if (cfg.paused) {
    return {
      checkedAtIso: now.toISOString(),
      dueCount: 0,
      executedCount: 0,
      failedCount: 0,
      skippedReason: 'Emergency pause active',
      executedTaskIds: [],
    };
  }

  if (
    cfg.workingHoursEnabled &&
    !isWithinIstWorkingHours(cfg.workingHoursStartIst, cfg.workingHoursEndIst, now)
  ) {
    return {
      checkedAtIso: now.toISOString(),
      dueCount: 0,
      executedCount: 0,
      failedCount: 0,
      skippedReason: `Outside IST working hours (${cfg.workingHoursStartIst}–${cfg.workingHoursEndIst})`,
      executedTaskIds: [],
    };
  }

  const allScheduled = listAiAdminTasks('scheduled');
  const dueTasks = allScheduled.filter((t) => {
    if (t.approvalStatus === 'pending' || t.approvalStatus === 'rejected') return false;
    if (!t.scheduledFor) return false;
    const dueMs = new Date(t.scheduledFor).getTime();
    return !Number.isNaN(dueMs) && dueMs <= now.getTime();
  });

  const executedTaskIds: string[] = [];
  let failedCount = 0;

  for (const task of dueTasks) {
    // Idempotency protection: skip if identical idempotencyKey already completed/published
    const alreadyDone = listAiAdminTasks('completed').some(
      (done) => done.idempotencyKey === task.idempotencyKey
    );
    if (alreadyDone || executedIdempotencyMemory.has(task.idempotencyKey)) {
      await updateAiAdminTask(
        task.id,
        {
          status: 'cancelled',
          lastError: 'Skipped duplicate idempotencyKey execution.',
        },
        params?.bearerToken
      );
      continue;
    }

    await updateAiAdminTask(task.id, { status: 'publishing' }, params?.bearerToken);

    try {
      if (params?.simulateFailureTaskId && params.simulateFailureTaskId === task.id) {
        throw new Error('Simulated transient delivery error.');
      }

      const execResult = await executeApprovedTaskAction({
        task,
        ctx: {
          adminUid: params?.adminUid || task.approvedByUid || task.requestedByUid || 'scheduler',
          adminEmail: params?.adminEmail || 'scheduler@vidyasetu.internal',
          bearerToken: params?.bearerToken,
          actorType: 'scheduler',
          bypassHumanApprovalCheck: true,
          now,
        },
      });

      if (!execResult.ok) {
        throw new Error(execResult.error || 'Scheduled task execution returned failure.');
      }

      executedIdempotencyMemory.add(task.idempotencyKey);

      const finalStatus: AiAdminTask['status'] =
        task.taskType === 'schedule_note' || task.taskType === 'publish_material'
          ? 'published'
          : 'completed';

      await updateAiAdminTask(
        task.id,
        {
          status: finalStatus,
          executedAt: now.toISOString(),
          resultJson: JSON.stringify({ summary: execResult.resultSummary }),
          lastError: '',
        },
        params?.bearerToken
      );

      await appendAiAdminAuditLog(
        {
          actorType: 'scheduler',
          actorUid: params?.adminUid || task.requestedByUid || 'scheduler',
          actorEmail: params?.adminEmail || 'scheduler@vidyasetu.internal',
          action: 'scheduler_execute',
          toolName: task.taskType,
          executionMode: task.executionMode,
          resourceType: task.targetResourceType || task.targetModule,
          resourceId: task.targetResourceId || task.id,
          summary: execResult.resultSummary,
          reason: `Scheduled IST slot ${task.scheduledIstLabel || task.scheduledFor} reached.`,
          approvalStatus: task.approvalStatus,
          outcome: 'success',
        },
        params?.bearerToken
      );

      executedTaskIds.push(task.id);
    } catch (err: unknown) {
      failedCount += 1;
      const errMsg = err instanceof Error ? err.message : 'Unknown scheduler error.';
      const latest = getAiAdminTask(task.id) ?? task;
      const nextRetry = latest.retryCount + 1;

      await updateAiAdminTask(
        task.id,
        {
          status: 'failed',
          retryCount: nextRetry,
          lastError: errMsg,
        },
        params?.bearerToken
      );

      await appendAiAdminAuditLog(
        {
          actorType: 'scheduler',
          actorUid: params?.adminUid || task.requestedByUid || 'scheduler',
          actorEmail: params?.adminEmail || 'scheduler@vidyasetu.internal',
          action: 'scheduler_failure',
          toolName: task.taskType,
          executionMode: task.executionMode,
          resourceType: task.targetResourceType || task.targetModule,
          resourceId: task.targetResourceId || task.id,
          summary: `Task "${task.title}" failed on attempt ${nextRetry}: ${errMsg}`,
          reason: 'Scheduler execution error.',
          approvalStatus: task.approvalStatus,
          outcome: 'failed',
        },
        params?.bearerToken
      );
    }
  }

  return {
    checkedAtIso: now.toISOString(),
    dueCount: dueTasks.length,
    executedCount: executedTaskIds.length,
    failedCount,
    executedTaskIds,
  };
}

export function startAiAdminSchedulerLoop(intervalMs = 300_000): void {
  if (schedulerIntervalHandle) return;
  schedulerIntervalHandle = setInterval(() => {
    void tickAiAdminScheduler().catch(() => {
      // Never crash host server on background tick error
    });
  }, Math.max(60_000, intervalMs));
  // Unref timer so CLI scripts & test runners exit cleanly
  if (typeof schedulerIntervalHandle.unref === 'function') {
    schedulerIntervalHandle.unref();
  }
}

export function stopAiAdminSchedulerLoop(): void {
  if (schedulerIntervalHandle) {
    clearInterval(schedulerIntervalHandle);
    schedulerIntervalHandle = null;
  }
}

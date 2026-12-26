/**
 * Student & Public Notifications, Exam Alerts, Smart Reminders & Push Routes
 * Prompt 13 — VidyaSetu
 */

import { Router, type Request, type Response } from 'express';
import type { StudentAccountRecord } from '../../shared/types/academic.ts';
import type { NotificationCategory } from '../../shared/types/notifications.ts';
import { ALL_NOTIFICATION_CATEGORIES } from '../../shared/domain/notifications.ts';
import { requireStudentAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { firestoreGetDocument } from '../services/firestoreRest.ts';
import { syncStudentProfileExtensionFromFirestore } from '../services/studentProfileStore.ts';
import {
  clearStudentNotificationInbox,
  createStudentReminder,
  deleteStudentNotification,
  deleteStudentReminder,
  getStudentNotificationBundle,
  getStudentNotificationPreferences,
  getStudentPushStatus,
  listPublicPublishedExamAlerts,
  listStudentReminders,
  markAllStudentNotificationsRead,
  markStudentNotificationRead,
  removeStudentPushSubscription,
  saveStudentPushSubscription,
  updateStudentNotificationPreferences,
  updateStudentReminder,
} from '../services/notificationsStore.ts';

export const notificationsRouter = Router();

function isSafeId(val: unknown): val is string {
  return typeof val === 'string' && /^[a-zA-Z0-9_-]{3,160}$/.test(val);
}

notificationsRouter.get('/public-alerts', (_req: Request, res: Response) => {
  res.json({
    alerts: listPublicPublishedExamAlerts(),
  });
});

notificationsRouter.get('/push-config', (_req: Request, res: Response) => {
  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() || null;
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY?.trim() || null;
  res.json({
    webPushConfigured: Boolean(vapidPublicKey && vapidPrivateKey),
    vapidPublicKey,
  });
});

async function loadStudentScope(uid: string, bearerToken: string) {
  let profile: StudentAccountRecord | null = null;
  try {
    profile = await firestoreGetDocument<StudentAccountRecord>('students', uid, bearerToken);
  } catch {
    profile = null;
  }
  const ext = await syncStudentProfileExtensionFromFirestore(uid, bearerToken);
  return {
    boardId: profile?.boardId,
    classLevel: profile?.classLevel,
    streamId: profile?.streamId,
    enrolledSubjectIds: ext.selectedSubjectIds,
  };
}

notificationsRouter.get('/', requireStudentAuth, async (req: AuthenticatedRequest, res: Response) => {
  const id = req.verifiedIdentity!;
  const scope = await loadStudentScope(id.uid, id.bearerToken);
  const bundle = getStudentNotificationBundle({
    uid: id.uid,
    studentScope: scope,
  });

  const statusFilter =
    req.query.status === 'unread' || req.query.status === 'read' ? req.query.status : 'all';
  const categoryFilter = ALL_NOTIFICATION_CATEGORIES.includes(
    req.query.category as NotificationCategory
  )
    ? (req.query.category as NotificationCategory)
    : null;

  let filteredNotifications = bundle.notifications;
  if (statusFilter === 'unread') {
    filteredNotifications = filteredNotifications.filter((n) => !n.isRead);
  } else if (statusFilter === 'read') {
    filteredNotifications = filteredNotifications.filter((n) => n.isRead);
  }
  if (categoryFilter) {
    filteredNotifications = filteredNotifications.filter((n) => n.category === categoryFilter);
  }

  res.json({
    ...bundle,
    notifications: filteredNotifications,
    totalInInbox: bundle.notifications.length,
  });
});

notificationsRouter.patch(
  '/:id/read',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    const notificationId = req.params.id;
    if (!isSafeId(notificationId)) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }
    markStudentNotificationRead(id.uid, notificationId);
    res.json({ ok: true, id: notificationId, isRead: true });
  }
);

notificationsRouter.post(
  '/read-all',
  requireStudentAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    const scope = await loadStudentScope(id.uid, id.bearerToken);
    const bundle = getStudentNotificationBundle({
      uid: id.uid,
      studentScope: scope,
    });
    const markedCount = markAllStudentNotificationsRead(
      id.uid,
      bundle.notifications.map((n) => n.id)
    );
    res.json({ ok: true, markedCount });
  }
);

notificationsRouter.delete(
  '/:id',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    const notificationId = req.params.id;
    if (!isSafeId(notificationId)) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }
    deleteStudentNotification(id.uid, notificationId);
    res.json({ deleted: true, id: notificationId });
  }
);

notificationsRouter.delete(
  '/',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const confirmed = req.query.confirm === 'true' || req.body?.confirmed === true;
    if (!confirmed) {
      res.status(400).json({
        error: 'Inbox clear requires explicit confirmation (confirmed: true).',
      });
      return;
    }
    const id = req.verifiedIdentity!;
    clearStudentNotificationInbox(id.uid);
    res.json({ cleared: true });
  }
);

// Smart Study Reminders
notificationsRouter.get(
  '/reminders/list',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    res.json(listStudentReminders(id.uid));
  }
);

notificationsRouter.post(
  '/reminders',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    const result = createStudentReminder({
      uid: id.uid,
      raw: (req.body ?? {}) as Record<string, unknown>,
    });
    if (!result.ok) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    res.status(201).json({ reminder: result.reminder });
  }
);

notificationsRouter.patch(
  '/reminders/:id',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    const reminderId = req.params.id;
    if (!isSafeId(reminderId)) {
      res.status(400).json({ error: 'Invalid reminder ID.' });
      return;
    }
    const result = updateStudentReminder({
      uid: id.uid,
      reminderId,
      raw: (req.body ?? {}) as Record<string, unknown>,
    });
    if (!result.ok) {
      res.status(result.statusCode || 400).json({ error: result.error });
      return;
    }
    res.json({ reminder: result.reminder });
  }
);

notificationsRouter.delete(
  '/reminders/:id',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    const reminderId = req.params.id;
    if (!isSafeId(reminderId)) {
      res.status(400).json({ error: 'Invalid reminder ID.' });
      return;
    }
    const deleted = deleteStudentReminder(id.uid, reminderId);
    if (!deleted) {
      res.status(404).json({ error: 'Study reminder not found.' });
      return;
    }
    res.json({ deleted: true, id: reminderId });
  }
);

// Notification Settings & Quiet Hours
notificationsRouter.get(
  '/preferences',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    res.json({ preferences: getStudentNotificationPreferences(id.uid) });
  }
);

notificationsRouter.put(
  '/preferences',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    const updated = updateStudentNotificationPreferences(id.uid, req.body ?? {});
    res.json({ preferences: updated });
  }
);

// Web Push Subscriptions
notificationsRouter.get(
  '/push-subscription',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    res.json({ pushStatus: getStudentPushStatus(id.uid) });
  }
);

notificationsRouter.post(
  '/push-subscription',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    const result = saveStudentPushSubscription(id.uid, {
      endpoint: req.body?.endpoint,
      keys: req.body?.keys,
      userAgent: req.get('user-agent') || undefined,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json({ pushStatus: result.status });
  }
);

notificationsRouter.delete(
  '/push-subscription',
  requireStudentAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const id = req.verifiedIdentity!;
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : undefined;
    res.json({ pushStatus: removeStudentPushSubscription(id.uid, endpoint) });
  }
);

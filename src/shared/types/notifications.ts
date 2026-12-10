/**
 * Shared Notification, Exam Alert, Important Dates & Smart Study Reminder Types
 * Prompt 13 — VidyaSetu Accessible Education Platform
 */

import type { StudentSectionId, AudioDashboardTab } from './accessibility.ts';

export type NotificationCategory =
  | 'exam_announcement'
  | 'exam_date_change'
  | 'board_update'
  | 'new_study_material'
  | 'new_question_paper'
  | 'new_pyq_collection'
  | 'test_announcement'
  | 'study_reminder'
  | 'planner_reminder'
  | 'admin_announcement';

export type NotificationPriority = 'essential_account' | 'urgent' | 'important' | 'standard';

export type NotificationStatusFilter = 'all' | 'unread' | 'read';

export type NotificationActionType =
  | 'open_section'
  | 'open_note'
  | 'open_pdf'
  | 'open_pyq'
  | 'open_test'
  | 'open_planner'
  | 'open_exam_alert'
  | 'open_settings'
  | 'external_url';

export interface NotificationActionTarget {
  type: NotificationActionType;
  section?: StudentSectionId;
  audioTab?: AudioDashboardTab;
  resourceId?: string;
  boardId?: string;
  classLevel?: 10 | 12;
  subjectId?: string;
  chapterId?: string;
  label?: string;
  url?: string;
}

export type ExamAlertType =
  | 'board_exam'
  | 'practical_exam'
  | 'internal_assessment'
  | 'school_test'
  | 'mock_exam'
  | 'application_deadline'
  | 'admit_card_release'
  | 'result_declaration';

export type ExamVerificationStatus = 'verified' | 'tentative';

export interface ExamDateChangeEntry {
  id: string;
  previousDate: string;
  newDate: string;
  reason: string;
  changedBy: string;
  changedAt: string;
}

export interface TargetAudienceScope {
  allStudents?: boolean;
  boardIds?: string[];
  classLevels?: Array<10 | 12>;
  streamIds?: string[];
  subjectIds?: string[];
}

export type AnnouncementLifecycleStatus = 'draft' | 'scheduled' | 'published' | 'archived';

export interface AdminAnnouncementRecord {
  id: string;
  title: string;
  titleHi?: string;
  message: string;
  messageHi?: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  status: AnnouncementLifecycleStatus;
  targetScope: TargetAudienceScope;
  actionTarget?: NotificationActionTarget;
  scheduledFor?: string;
  publishedAt?: string;
  expiresAt?: string;
  createdBy: string;
  createdByEmail: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
  // Exam Alert & Important Date Fields
  isExamAlert: boolean;
  examType?: ExamAlertType;
  examDate?: string; // YYYY-MM-DD
  examTime?: string; // HH:MM optional
  verificationStatus?: ExamVerificationStatus;
  officialSourceName?: string;
  officialSourceUrl?: string;
  dateChangeHistory: ExamDateChangeEntry[];
  deliveryStats: {
    readByUids: string[];
    dismissedByUids: string[];
  };
}

export interface ExamAlertView extends AdminAnnouncementRecord {
  daysRemaining: number | null;
  isPastDue: boolean;
}

export interface StudentNotificationRecord {
  id: string;
  sourceId?: string;
  sourceKind: 'announcement' | 'curriculum_event' | 'reminder' | 'system_security';
  category: NotificationCategory;
  priority: NotificationPriority;
  title: string;
  titleHi?: string;
  message: string;
  messageHi?: string;
  createdAt: string;
  readAt?: string | null;
  isRead: boolean;
  isEssentialSecurity?: boolean;
  examDate?: string;
  verificationStatus?: ExamVerificationStatus;
  officialSourceName?: string;
  officialSourceUrl?: string;
  actionTarget?: NotificationActionTarget;
}

export type ReminderCategory =
  | 'daily_study'
  | 'chapter_completion'
  | 'pyq_practice'
  | 'revision'
  | 'mock_test'
  | 'important_topic'
  | 'pending_task'
  | 'exam_milestone';

export type ReminderFrequency = 'once' | 'daily' | 'weekly';

export interface SmartStudyReminder {
  id: string;
  uid: string;
  title: string;
  notes?: string;
  category: ReminderCategory;
  frequency: ReminderFrequency;
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // HH:MM (24h)
  timezone: string;
  enabled: boolean;
  completedCount: number;
  lastCompletedAt?: string | null;
  lastTriggeredDateKey?: string | null;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterName?: string;
  studyPlanId?: string;
  dedupeKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReminderExecutionHistoryItem {
  id: string;
  reminderId: string;
  title: string;
  category: ReminderCategory;
  triggeredAt: string;
  action: 'notified' | 'completed' | 'missed';
}

export type NotificationDeliveryFrequency = 'instant' | 'daily_digest' | 'important_only';

export interface QuietHoursConfig {
  enabled: boolean;
  startTime: string; // HH:MM 24h
  endTime: string; // HH:MM 24h
}

export interface StudentNotificationPreferences {
  examAlertsEnabled: boolean;
  studyRemindersEnabled: boolean;
  adminAnnouncementsEnabled: boolean;
  newStudyMaterialEnabled: boolean;
  testAnnouncementsEnabled: boolean;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  quietHours: QuietHoursConfig;
  frequency: NotificationDeliveryFrequency;
  timezone: string;
  // Essential security & account alerts cannot be disabled to protect account integrity
  essentialSecurityAlwaysEnabled: true;
  updatedAt: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
  userAgent?: string;
}

export interface PushSubscriptionSummary {
  id: string;
  endpointHost: string;
  createdAt: string;
  userAgent?: string;
}

export interface NotificationPushStatus {
  webPushConfigured: boolean;
  vapidPublicKey: string | null;
  subscribedCount: number;
  subscriptions: PushSubscriptionSummary[];
}

export interface StudentNotificationBundleResponse {
  notifications: StudentNotificationRecord[];
  unreadCount: number;
  examAlerts: ExamAlertView[];
  reminders: SmartStudyReminder[];
  reminderHistory: ReminderExecutionHistoryItem[];
  preferences: StudentNotificationPreferences;
  pushStatus: NotificationPushStatus;
}

/**
 * Shared Student Profile Extensions, Dashboard Analytics, Bookmarks,
 * Unified Learning History, Achievements & Privacy Contracts.
 */

import type {
  ClassLevel,
  LearningMode,
  StudentAccountRecord,
  StudentBookmark,
  TestAttempt,
} from './academic.ts';

export type StudentPrivacyVisibility = 'private' | 'admins_only';

export type PreferredStudyLanguage = 'en' | 'hi';

export interface StudentPrivacySettings {
  profileVisibility: StudentPrivacyVisibility;
  learningActivityVisibility: StudentPrivacyVisibility;
  achievementVisibility: StudentPrivacyVisibility;
}

export const DEFAULT_STUDENT_PRIVACY_SETTINGS: StudentPrivacySettings = {
  profileVisibility: 'private',
  learningActivityVisibility: 'admins_only',
  achievementVisibility: 'private',
};

import type { StudentNotificationPreferences } from './notifications.ts';

export interface ExtendedStudentProfile extends StudentAccountRecord {
  photoUrl?: string | null;
  username?: string | null;
  dateOfBirth?: string | null;
  academicSession?: string | null;
  mediumOfEducation?: 'hindi' | 'english' | null;
  targetExam?: string | null;
  phoneNumber?: string | null;
  selectedSubjectIds: string[];
  preferredLanguage: PreferredStudyLanguage;
  privacySettings: StudentPrivacySettings;
  notificationPreferences?: StudentNotificationPreferences;
}

export type BookmarkResourceType =
  | 'note'
  | 'pyq'
  | 'paper'
  | 'audio'
  | 'video'
  | 'pdf'
  | 'pdf_page'
  | 'chapter'
  | 'topic'
  | 'explanation'
  | 'ai_explanation';

export interface RichStudentBookmark extends Omit<StudentBookmark, 'resourceType'> {
  resourceType: BookmarkResourceType;
  topicId?: string;
  pageNumber?: number;
  snippet?: string;
  subjectName?: string;
  chapterTitle?: string;
  referenceUrl?: string;
  isExtendedStore?: boolean;
}

export type LearningActivityType =
  | 'note_opened'
  | 'pdf_viewed'
  | 'chapter_studied'
  | 'chapter_completed'
  | 'pyq_attempted'
  | 'test_completed'
  | 'audio_played'
  | 'audio_completed'
  | 'voice_reading';

export interface LearningActivityEvent {
  id: string;
  studentId: string;
  mode: LearningMode;
  activityType: LearningActivityType;
  resourceId: string;
  title: string;
  subjectId: string;
  subjectName?: string;
  chapterId: string;
  chapterTitle?: string;
  durationSeconds: number | null;
  progressPercent: number | null;
  audioPositionSeconds?: number;
  pageNumber?: number;
  completed: boolean;
  timestamp: string;
}

export interface SubjectProgressBreakdown {
  subjectId: string;
  subjectName: string;
  chaptersCompleted: number;
  chaptersInProgress: number;
  totalPublishedChapters: number;
  notesViewed: number;
  pyqsAttempted: number;
  audioLessonsCompleted: number;
  percentage: number | null;
  hasCurriculumData: boolean;
}

export interface StudentDashboardMetrics {
  chaptersCompleted: number;
  chaptersInProgress: number;
  notesAndPdfsViewed: number;
  pyqsAttempted: number;
  testsCompleted: number;
  mockExamsCompleted: number;
  correctAnswersCount: number | null;
  incorrectAnswersCount: number | null;
  answersUnavailableCount: number;
  totalStudyTimeSeconds: number | null;
  learningStreakDays: number | null;
  recentActivity: LearningActivityEvent[];
  unfinishedItems: LearningActivityEvent[];
  subjectProgress: SubjectProgressBreakdown[];
}

export type AchievementMilestoneId =
  | 'first_chapter'
  | 'first_pyq'
  | 'first_test'
  | 'five_chapters'
  | 'ten_chapters'
  | 'first_audio_lesson'
  | 'consistent_revision';

export interface StudentAchievement {
  id: AchievementMilestoneId;
  title: string;
  description: string;
  criteriaLabel: string;
  earned: boolean;
  earnedAt?: string;
  currentValue: number;
  targetValue: number;
}

export interface StudentDashboardPayload {
  profile: ExtendedStudentProfile;
  metrics: StudentDashboardMetrics;
  achievements: StudentAchievement[];
  history: LearningActivityEvent[];
  bookmarks: RichStudentBookmark[];
  attempts?: TestAttempt[];
}

export interface AdminAggregateStudentReport {
  totalRegisteredStudents: number;
  activeStudentsCount: number;
  suspendedStudentsCount: number;
  class10StudentsCount: number;
  class12StudentsCount: number;
  normalPreferredCount: number;
  audioPreferredCount: number;
  totalChaptersTracked: number;
  totalNotesCompleted: number;
  totalPyqsCompleted: number;
  totalTestAttempts: number;
  averageTestPercentage: number | null;
  totalLearningHistoryEvents: number;
  normalModeEventsCount: number;
  audioModeEventsCount: number;
  studentsByClassBoard: Array<{
    boardId: string;
    classLevel: ClassLevel;
    studentCount: number;
  }>;
}

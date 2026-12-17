/**
 * Shared Academic Domain Types
 * Reusable across Web Frontend, Node/Vercel Backend, and Future Android App.
 */

export type ClassLevel = 10 | 12;

export type LearningMode = 'normal' | 'audio';

export type PublishStatus = 'draft' | 'review' | 'verified' | 'published' | 'archived';

export type VerificationStatus = 'pending_review' | 'verified' | 'rejected';

export type QuestionFormat =
  | 'mcq'
  | 'very_short_answer'
  | 'short_answer'
  | 'long_answer'
  | 'diagram_based'
  | 'case_study'
  | 'numerical'
  | 'descriptive'
  | 'other';

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export type NoteContentType = 'text_lesson' | 'pdf_note' | 'docx_note' | 'mixed';

export type PyqSourceType = 'manual' | 'document_import' | 'ocr_extracted';

export type UploadAssetKind = 'pdf' | 'docx' | 'audio' | 'video' | 'icon' | 'image';

export type AdminRole =
  | 'super_admin'
  | 'admin'
  | 'content_manager'
  | 'content_admin'
  | 'video_manager'
  | 'editor'
  | 'reviewer'
  | 'viewer';

export type StudentAccountStatus = 'active' | 'suspended';

/**
 * Distinct PYQ repetition categories.
 * Exact repeats and similar wording must NEVER be merged into one record.
 */
export type PyqRepetitionCategory =
  | 'exact_repeat'
  | 'similar_wording'
  | 'repeated_concept';

export interface EducationBoard {
  id: string;
  code: string;
  name: string;
  region: string;
  description?: string;
  availableClasses?: ClassLevel[];
  isActive?: boolean;
  isDefaultConfigured?: boolean;
  status: PublishStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AcademicClass {
  id: string;
  level: ClassLevel;
  label: 'Class 10' | 'Class 12';
  boardId: string;
  description?: string;
  isActive?: boolean;
  status: PublishStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface AcademicStream {
  id: string;
  name: string;
  slug: string;
  classLevel: ClassLevel;
  boardId: string;
  description: string;
  status: PublishStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface Subject {
  id: string;
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  code: string;
  name: string;
  medium: string;
  description?: string;
  iconAssetId?: string;
  status: PublishStatus;
  chapterCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Chapter {
  id: string;
  boardId?: string;
  classLevel?: ClassLevel;
  streamId?: string;
  subjectId: string;
  chapterNumber: number;
  title: string;
  summary: string;
  description?: string;
  learningObjectives?: string[];
  status: PublishStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface Topic {
  id: string;
  subjectId?: string;
  chapterId: string;
  orderIndex: number;
  title: string;
  description?: string;
  status: PublishStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface StudyNote {
  id: string;
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterId: string;
  topicId: string;
  title: string;
  language?: string;
  contentType?: NoteContentType;
  contentMarkdown: string;
  documentAssetId?: string;
  audioContentId: string | null;
  status: PublishStatus;
  createdAt?: string;
  updatedAt: string;
}

export type OcrProcessingStatus = 'none' | 'pending' | 'completed' | 'partial' | 'failed' | 'skipped';

export interface OcrPageExtraction {
  pageNumber: number;
  text: string;
  language: string;
  readable: boolean;
  note?: string;
}

export interface RecentMaterialEntry {
  id: string;
  title: string;
  type: 'note' | 'pdf' | 'pyq' | 'audio';
  subjectId: string;
  chapterId: string;
  lastReadPage?: number;
  lastPositionSeconds?: number;
  timestamp: string;
}

export interface PdfDocument {
  id: string;
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterId: string | null;
  topicId?: string;
  title: string;
  language: string;
  pdfAssetId: string;
  fileName: string;
  pageCount: number;
  extractedText: string;
  ocrPages?: OcrPageExtraction[];
  ocrStatus: OcrProcessingStatus;
  allowDownload: boolean;
  verificationStatus: VerificationStatus;
  status: PublishStatus;
  reviewComments?: string;
  storageKey?: string;
  ocrExtractedTextAvailable?: boolean;
  audioRenditionId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}


export interface QuestionPaper {
  id: string;
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  examYear: number;
  examName?: string;
  title: string;
  language: string;
  totalMarks?: number;
  pdfAssetId: string;
  fileName: string;
  extractedDraftCount?: number;
  verificationStatus: VerificationStatus;
  status: PublishStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AudioContentItem {
  id: string;
  boardId?: string;
  classLevel?: ClassLevel;
  streamId?: string;
  subjectId?: string;
  chapterId?: string;
  topicId?: string;
  title: string;
  description?: string;
  languageCode: string;
  voiceProfile: string;
  durationSeconds: number | null;
  storageKey: string;
  audioAssetId?: string;
  transcriptText: string;
  status: PublishStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface PyqQuestion {
  id: string;
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterId: string;
  topicId: string | null;
  examYear: number;
  examName?: string;
  paperSetCode: string;
  language?: string;
  questionText: string;
  questionImageAssetId?: string;
  questionFormat: QuestionFormat;
  options?: string[];
  correctOptionIndex?: number | null;
  marks: number;
  answerText: string;
  explanationText: string;
  difficulty: DifficultyLevel;
  sourcePaperId?: string;
  sourceType?: PyqSourceType;
  verificationStatus: VerificationStatus;
  status?: PublishStatus;
  audioContentId: string | null;
  isImportant: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface RepeatedQuestionCluster {
  id: string;
  subjectId: string;
  chapterId?: string;
  category: PyqRepetitionCategory;
  canonicalConceptTitle: string;
  appearanceCount: number;
  examYears: number[];
  linkedPyqIds: string[];
  adminVerified: boolean;
  aiSuggested?: boolean;
  verificationStatus?: VerificationStatus;
  reviewerNotes: string;
  status?: PublishStatus;
  createdAt?: string;
  updatedAt?: string;
}

export type TestType = 'chapter' | 'subject' | 'practice' | 'pyq_test' | 'mock_exam';

export type ExtendedQuestionType =
  | 'mcq'
  | 'multiple_select'
  | 'true_false'
  | 'very_short'
  | 'short'
  | 'long'
  | 'numerical'
  | 'diagram';

export interface TestSectionConfig {
  name: string;
  questionCount?: number;
  marksPerQuestion?: number;
}

export interface TestConfigMeta {
  testType: TestType;
  difficulty: DifficultyLevel;
  topicId?: string;
  topicName?: string;
  negativeMarkingEnabled?: boolean;
  negativeMarksPerWrong?: number;
  randomizeQuestions?: boolean;
  randomizeOptions?: boolean;
  questionPoolSize?: number;
  allowMultipleAttempts?: boolean;
  availableLanguages?: string[];
  availableFrom?: string;
  availableUntil?: string;
  passingPercentage?: number;
  sections?: TestSectionConfig[];
  attemptRules?: string;
}

export interface TestQuestionPublicMeta {
  questionType: ExtendedQuestionType;
  difficulty?: DifficultyLevel;
  topicId?: string;
  topicName?: string;
  sectionName?: string;
  diagramAssetId?: string;
  diagramCaption?: string;
}

export interface TestQuestionAnswerKey {
  correctOptionIndices?: number[];
  expectedNumerical?: number;
  numericalTolerance?: number;
  modelAnswer?: string;
  negativeMarksOverride?: number;
}

export interface PracticeTest {
  id: string;
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  subjectId: string;
  chapterId: string;
  title: string;
  description: string;
  durationMinutes: number;
  totalMarks: number;
  status: PublishStatus;
  createdAt: string;
  updatedAt: string;
  // Computed / parsed fields (never altering raw Firestore schema)
  questionCount?: number;
  instructionsText?: string;
  testMeta?: TestConfigMeta;
  isCurrentlyAvailable?: boolean;
  availabilityMessage?: string;
}

export interface TestQuestion {
  id: string;
  testId: string;
  orderIndex: number;
  questionText: string;
  options: string[];
  correctOptionIndex?: number;
  explanation: string;
  marks: number;
  status: PublishStatus;
  createdAt?: string;
  updatedAt?: string;
  // Computed / parsed fields
  displayQuestionText?: string;
  publicMeta?: TestQuestionPublicMeta;
  answerKey?: TestQuestionAnswerKey;
  /** Present on randomized student attempt view to map shuffled option index back to canonical index */
  optionOrderMap?: number[];
}

export interface StudentQuestionResponse {
  questionId: string;
  selectedOptionIndex?: number;
  selectedOptionIndices?: number[];
  textAnswer?: string;
  numericalAnswer?: string;
  markedForReview?: boolean;
  savedAt?: string;
}

export type TestEvaluationStatus = 'auto_graded' | 'pending_evaluation' | 'evaluated';

export interface GradedRichQuestionResult {
  questionId: string;
  orderIndex: number;
  questionText: string;
  questionType: ExtendedQuestionType;
  topicName?: string;
  sectionName?: string;
  maxMarks: number;
  marksAwarded: number;
  negativeDeducted: number;
  status: 'correct' | 'incorrect' | 'unanswered' | 'pending_evaluation' | 'evaluated';
  isCorrect: boolean;
  requiresManualReview: boolean;
  selectedOptionIndex?: number;
  selectedOptionIndices?: number[];
  correctOptionIndex?: number;
  correctOptionIndices?: number[];
  textAnswer?: string;
  numericalAnswer?: string;
  expectedNumerical?: number;
  modelAnswer?: string;
  explanation?: string;
  reviewerComment?: string;
}

export interface RichTestAttemptRecord {
  attemptId: string;
  testId: string;
  testTitle: string;
  studentId: string;
  studentName?: string;
  studentEmail?: string;
  subjectId?: string;
  chapterId?: string;
  testType?: TestType;
  modeUsed: LearningMode;
  languageSelected?: string;
  startedAt?: string;
  submittedAt: string;
  timeTakenSeconds: number;
  score: number;
  obtainedMarksExact: number;
  totalMarks: number;
  percentage: number;
  accuracyPercentage: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  pendingEvaluationCount: number;
  negativeMarksDeducted: number;
  evaluationStatus: TestEvaluationStatus;
  evaluatedByUid?: string;
  evaluatedByEmail?: string;
  evaluatedAt?: string;
  reviewerSummaryNote?: string;
  responses: StudentQuestionResponse[];
  results: GradedRichQuestionResult[];
}

export interface ActiveTestSession {
  sessionId: string;
  testId: string;
  testTitle: string;
  studentId: string;
  modeUsed: LearningMode;
  languageSelected: string;
  startedAt: string;
  durationMinutes: number;
  expiresAt: string;
  questionIdsOrder: string[];
  optionOrdersByQuestionId: Record<string, number[]>;
  responsesByQuestionId: Record<string, StudentQuestionResponse>;
  currentQuestionIndex: number;
  status: 'in_progress' | 'submitted' | 'expired';
  updatedAt: string;
  submittedAttemptId?: string;
}

export interface SubjectPerformanceSummary {
  subjectId: string;
  subjectName: string;
  attemptsCount: number;
  averagePercentage: number;
  averageAccuracy: number;
  bestPercentage: number;
  latestPercentage: number;
}

export interface ChapterPerformanceSummary {
  chapterId: string;
  chapterTitle: string;
  subjectId: string;
  subjectName: string;
  attemptsCount: number;
  averagePercentage: number;
  accuracyPercentage: number;
}

export interface TopicPerformanceSummary {
  topicKey: string;
  topicLabel: string;
  subjectName: string;
  totalQuestions: number;
  correctQuestions: number;
  accuracyPercentage: number;
  status: 'strong' | 'moderate' | 'needs_revision';
}

export interface StudentPerformanceAnalytics {
  totalAttempts: number;
  completedTestsCount: number;
  pendingEvaluationCount: number;
  averageMarksObtained: number;
  averageTotalMarks: number;
  averagePercentage: number;
  overallAccuracyPercentage: number;
  subjectPerformance: SubjectPerformanceSummary[];
  chapterPerformance: ChapterPerformanceSummary[];
  topicPerformance: TopicPerformanceSummary[];
  strongTopics: TopicPerformanceSummary[];
  weakTopics: TopicPerformanceSummary[];
  recentAttempts: Array<{
    attemptId: string;
    testId: string;
    testTitle: string;
    subjectName: string;
    submittedAt: string;
    score: number;
    obtainedMarksExact: number;
    totalMarks: number;
    percentage: number;
    accuracyPercentage: number;
    evaluationStatus: TestEvaluationStatus;
  }>;
  revisionSuggestions: string[];
}

export interface TestAttempt {
  id: string;
  testId: string;
  testTitle: string;
  studentId: string;
  score: number;
  totalMarks: number;
  percentage: number;
  answers: number[];
  modeUsed: LearningMode;
  submittedAt: string;
  // Optional enriched fields merged from server attempt store
  richAttempt?: RichTestAttemptRecord;
}

export interface PyqAttemptRecord {
  id: string;
  studentId: string;
  pyqId: string;
  boardId: string;
  classLevel: ClassLevel;
  subjectId: string;
  chapterId: string;
  examYear: number;
  questionFormat: QuestionFormat;
  selectedOptionIndex: number;
  descriptiveResponse: string;
  isCorrect: boolean | null;
  markedForRevision: boolean;
  completed: boolean;
  modeUsed: LearningMode;
  submittedAt: string;
}

export interface StudentBookmark {
  id: string;
  studentId: string;
  resourceType: 'note' | 'pyq' | 'paper' | 'audio' | 'pdf';
  resourceId: string;
  title: string;
  subjectId: string;
  chapterId: string;
  revisionFlag?: boolean;
  createdAt: string;
}

export interface StudyPlanItem {
  id: string;
  studentId: string;
  title: string;
  subjectId: string;
  targetDate: string;
  preferredMode: LearningMode;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettingsRecord {
  id: string;
  platformBanner: string;
  pyqLookbackYears: number;
  maxUploadMegabytes: number;
  allowStudentSelfRegistration: boolean;
  updatedByUid: string;
  updatedAt: string;
}

export interface StudentAccountRecord {
  uid: string;
  fullName: string;
  email: string;
  preferredMode: LearningMode;
  boardId: string;
  classLevel: ClassLevel;
  streamId: string;
  accountStatus: StudentAccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface StudentProgressRecord {
  id?: string;
  studentId: string;
  subjectId: string;
  chapterId: string;
  topicId: string | null;
  lastModeUsed: LearningMode;
  audioPositionSeconds: number;
  completedNotesCount: number;
  completedPyqCount: number;
  updatedAt: string;
}

export interface AdminUserProfile {
  uid: string;
  email: string;
  fullName: string;
  role: AdminRole;
  status: 'active' | 'inactive' | 'suspended';
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminActivityLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
  createdAt: string;
}

export interface UploadedAssetRecord {
  id: string;
  kind: UploadAssetKind;
  title?: string;
  fileName: string;
  mimeType: string;
  byteSize: number;
  chunkCount: number;
  storageProvider?: 'cloudinary' | 'firebase_storage' | 'firestore_chunked';
  storagePath?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'image' | 'video' | 'raw';
  cloudinaryFormat?: string;
  cloudinarySecureUrl?: string;
  accessLevel?: 'public' | 'authenticated';
  boardId?: string;
  classLevel?: ClassLevel;
  streamId?: string;
  subjectId?: string;
  chapterId?: string;
  topicId?: string;
  studyCategory?: string;
  uploadedByUid: string;
  status: 'draft' | 'published' | 'archived';
  createdAt: string;
  updatedAt?: string;
}

export interface AdminDashboardStats {
  totalClasses: number;
  totalBoards: number;
  totalStreams: number;
  totalSubjects: number;
  totalChapters: number;
  totalPublishedNotes: number;
  totalPyqs: number;
  totalQuestionPapers: number;
  totalStudents: number;
  totalTests?: number;
  recentActivities: AdminActivityLog[];
}

export interface ContentCountsSnapshot {
  notes: number;
  pdfs: number;
  pyqs: number;
  audioLessons: number;
  mockTests: number;
}

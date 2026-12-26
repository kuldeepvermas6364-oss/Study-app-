/**
 * Shared AI Study Assistant & Personalized AI Teacher Contracts
 * Used across server Gemini service, Admin AI governance, Normal Mode, and Audio Mode.
 */

import type { ClassLevel, DifficultyLevel } from './academic.ts';

export type AiLanguage = 'en' | 'hinglish' | 'hi';

export type AiExplanationLevel = 'very_simple' | 'standard' | 'detailed';

export type AiToolMode =
  | 'chat'
  | 'concept_explainer'
  | 'notes_generator'
  | 'question_explainer'
  | 'doubt_solver'
  | 'practice_generator';

export type AiNotesFormat =
  | 'short_notes'
  | 'detailed_notes'
  | 'one_page_revision'
  | 'important_definitions'
  | 'formula_sheet'
  | 'key_points';

export type AiPracticeQuestionType =
  | 'mcq'
  | 'very_short'
  | 'short'
  | 'long'
  | 'numerical'
  | 'conceptual';

export type AiContentReviewStatus =
  | 'ai_generated'
  | 'pending_review'
  | 'verified'
  | 'published'
  | 'rejected';

export type AiSourceClassification =
  | 'verified_vidyasetu'
  | 'mixed_verified_and_general'
  | 'general_knowledge_out_of_syllabus';

export type AiFollowUpIntent =
  | 'explain_simpler'
  | 'another_example'
  | 'step_by_step'
  | 'summarize_topic'
  | 'give_practice_questions'
  | 'explain_my_mistake';

export interface AiAcademicContext {
  boardId: string;
  boardName?: string;
  classLevel: ClassLevel;
  streamId?: string;
  streamName?: string;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  topicId?: string;
  topicTitle?: string;
  language: AiLanguage;
  explanationLevel: AiExplanationLevel;
}

export interface AiVerifiedSourceRef {
  type: 'chapter' | 'topic' | 'note' | 'pdf' | 'pyq';
  id: string;
  title: string;
  snippet?: string;
}

export interface AiWebSourceRef {
  title: string;
  url: string;
  snippet: string;
  extractedContent?: string;
  contentFetched?: boolean;
  source: 'duckduckgo_web' | 'duckduckgo_instant' | 'wikipedia_fallback';
}

export interface AiGeneratedPracticeItem {
  id: string;
  questionType: AiPracticeQuestionType;
  difficulty: DifficultyLevel;
  questionText: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  concept: string;
  relatedChapterOrTopic: string;
  isSubjectiveModelFeedback: boolean;
  label: 'AI-Generated Practice Question (Not an Official PYQ)';
}

export interface AiStructuredSections {
  definition?: string;
  mainIdea?: string;
  stepByStepExplanation?: string[];
  examples?: string[];
  importantPoints?: string[];
  formulas?: string[];
  accessibleDiagramDescription?: string;
  shortSummary?: string;
  whyOtherOptionsIncorrect?: string[];
  studentMistakeAnalysis?: string;
}

export interface AiTeacherResponsePayload {
  requestId: string;
  toolMode: AiToolMode;
  language: AiLanguage;
  explanationLevel: AiExplanationLevel;
  answerMarkdown: string;
  spokenSummary: string;
  structured?: AiStructuredSections;
  generatedQuestions?: AiGeneratedPracticeItem[];
  sourceClassification: AiSourceClassification;
  verifiedSourcesUsed: AiVerifiedSourceRef[];
  webSearchUsed?: boolean;
  webSourcesUsed?: AiWebSourceRef[];
  isOutOfSyllabus: boolean;
  syllabusNotice?: string;
  imageReadable?: boolean;
  imageReadabilityNote?: string;
  reviewStatus: AiContentReviewStatus;
  contentLabel: string;
  providerUsed?: 'groq' | 'gemini';
  modelUsed?: string;
  tokenUsage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  generatedAt: string;
}

export interface AiImageAttachmentInput {
  imageBase64: string;
  imageMimeType: string;
}

export interface AiChatMessage {
  id: string;
  role: 'student' | 'assistant';
  text: string;
  toolMode: AiToolMode;
  createdAt: string;
  hasImageAttachment?: boolean;
  imageCount?: number;
  responseMeta?: Omit<AiTeacherResponsePayload, 'answerMarkdown'>;
}

export interface AiConversationRecord {
  id: string;
  studentId: string;
  title: string;
  context: AiAcademicContext;
  messages: AiChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface AiGeneratedContentReviewItem {
  id: string;
  studentId: string;
  studentEmail?: string;
  toolMode: 'notes_generator' | 'practice_generator';
  notesFormat?: AiNotesFormat;
  title: string;
  boardId: string;
  classLevel: ClassLevel;
  subjectName: string;
  chapterTitle: string;
  language: AiLanguage;
  contentMarkdown: string;
  practiceItems?: AiGeneratedPracticeItem[];
  reviewStatus: AiContentReviewStatus;
  reviewerNotes?: string;
  reviewedByUid?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface AiReportedResponseItem {
  id: string;
  conversationId: string;
  messageId: string;
  studentId: string;
  studentEmail?: string;
  reason: string;
  questionExcerpt: string;
  responseExcerpt: string;
  status: 'open' | 'reviewed' | 'resolved' | 'dismissed';
  adminNote?: string;
  reviewedByUid?: string;
  reviewedAt?: string;
  createdAt: string;
}

export interface AiFeatureConfig {
  aiEnabled: boolean;
  enabledTools: Record<AiToolMode, boolean>;
  allowImageDoubts: boolean;
  webSearchEnabled?: boolean;
  dailyStudentLimit: number;
  maxPromptChars: number;
  selectedModel?: string;
  updatedByUid: string;
  updatedAt: string;
}

export interface AiUsageStatistics {
  totalRequests: number;
  requestsToday: number;
  byTool: Record<AiToolMode, number>;
  byLanguage: Record<AiLanguage, number>;
  outOfSyllabusCount: number;
  openReportsCount: number;
  pendingReviewGeneratedCount: number;
  totalPromptTokens?: number;
  totalCompletionTokens?: number;
  totalTokens?: number;
  activeProvider?: 'groq' | 'gemini' | 'unconfigured';
  activeModel?: string;
}

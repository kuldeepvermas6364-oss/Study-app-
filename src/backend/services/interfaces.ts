/**
 * Backend Service Interfaces
 * Clean service-layer contracts allowing PostgreSQL/Firebase/Cloud Storage/Speech/OCR
 * implementations to be swapped without rewriting frontend or Android clients.
 */

import type {
  AcademicStream,
  AudioContentItem,
  Chapter,
  ClassLevel,
  EducationBoard,
  PdfDocument,
  PyqQuestion,
  RepeatedQuestionCluster,
  StudentProgressRecord,
  StudyNote,
  Subject,
  Topic,
} from '../../shared/types/academic.ts';
import type { AuthSession, PermissionAction, UserProfile } from '../../shared/types/auth.ts';

export type IntegrationReadiness = 'interface_defined' | 'configured_unverified' | 'connected';

export interface ServiceStatusDescriptor {
  key: string;
  name: string;
  readiness: IntegrationReadiness;
  connected: boolean;
  targetMilestone: string;
  notes: string;
}

export interface ContentRepository {
  listBoards(): Promise<EducationBoard[]>;
  listStreams(boardId: string, classLevel: ClassLevel): Promise<AcademicStream[]>;
  listSubjects(boardId: string, classLevel: ClassLevel, streamId: string): Promise<Subject[]>;
  listChapters(subjectId: string): Promise<Chapter[]>;
  listTopics(chapterId: string): Promise<Topic[]>;
  listNotes(topicId: string): Promise<StudyNote[]>;
  listPdfDocuments(subjectId: string, chapterId?: string): Promise<PdfDocument[]>;
  listAudioContent(subjectId: string): Promise<AudioContentItem[]>;
}

export interface PyqService {
  listVerifiedPyqs(filter: {
    boardId: string;
    classLevel: ClassLevel;
    streamId?: string;
    subjectId?: string;
    chapterId?: string;
    examYear?: number;
  }): Promise<PyqQuestion[]>;
  listRepeatedClusters(subjectId: string): Promise<RepeatedQuestionCluster[]>;
}

export interface AuthService {
  getSessionFromToken(bearerToken: string | undefined): Promise<AuthSession>;
  hasPermission(user: UserProfile | null, action: PermissionAction): boolean;
}

export interface MediaStorageService {
  validateUploadDescriptor(input: {
    fileName: string;
    mimeType: string;
    byteSize: number;
    kind: 'pdf' | 'audio';
  }): { valid: boolean; reason?: string };
}

export interface SpeechService {
  getCapabilities(): ServiceStatusDescriptor;
}

export interface OcrProcessingService {
  getCapabilities(): ServiceStatusDescriptor;
}

export interface ProgressSyncService {
  getProgress(studentId: string, chapterId: string): Promise<StudentProgressRecord | null>;
}

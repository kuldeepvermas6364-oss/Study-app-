/**
 * Shared Smart Camera Scanner, Multilingual OCR & Blind-Accessible Visual Learning Contracts
 */

import type { ClassLevel } from './academic.ts';
import type { AiLanguage } from './ai.ts';

export type ScanCaptureCategory =
  | 'textbook_page'
  | 'handwritten_notes'
  | 'printed_question'
  | 'diagram'
  | 'math_problem'
  | 'chemistry_equation'
  | 'question_paper';

export type ScanQualityIssueCode =
  | 'blurry'
  | 'poor_lighting'
  | 'cropped_edges'
  | 'rotated_page'
  | 'low_resolution'
  | 'possible_multiple_pages';

export type ScanQualitySeverity = 'warning' | 'blocking';

export interface ScanQualityIssue {
  code: ScanQualityIssueCode;
  severity: ScanQualitySeverity;
  message: string;
  guidance: string;
}

export interface ScanQualityMetrics {
  width: number;
  height: number;
  meanBrightness: number; // 0-255
  darkPixelRatio: number; // 0-1
  brightPixelRatio: number; // 0-1
  blurVariance: number; // Laplacian-like edge sharpness score
  edgeContentRatio: number; // 0-1 indicator of text/ink touching outer 2% border
  verticalInkBalance?: number; // 0-1 measure of middle gutter split suggesting 2 pages
}

export interface ScanQualityReport {
  overallStatus: 'good' | 'fair' | 'poor';
  recommendedProceed: boolean;
  issues: ScanQualityIssue[];
  summary: string;
}

export type ScanOcrStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'partial'
  | 'unreadable'
  | 'failed';

export type ScanContentKind =
  | 'printed_text'
  | 'handwritten_notes'
  | 'mathematics'
  | 'chemistry'
  | 'diagram'
  | 'question_paper'
  | 'mixed';

export interface ScannedPageOcrResult {
  pageNumber: number;
  status: ScanOcrStatus;
  readable: boolean;
  detectedLanguage: 'English' | 'Hindi' | 'Bilingual' | string;
  contentKind: ScanContentKind;
  confidenceScore: number; // 0-100
  originalExtractedText: string; // Preserved verbatim from OCR engine
  correctedText: string; // Editable student/admin correction; defaults to originalExtractedText
  accessibleImageDescription: string; // Full blind-friendly image/diagram description
  diagramComponents: string[];
  diagramRelationships: string[];
  formulasAndEquations: string[];
  stepByStepSolution: string[];
  finalAnswer?: string;
  examImportantPoints: string[];
  limitationsNote?: string; // Honest disclosure of illegible handwriting, cut-off text, or ambiguous symbols
  unreadableReason?: string;
  errorMessage?: string;
  spokenScript: string;
}

export interface ScanImageTransform {
  rotationDeg: 0 | 90 | 180 | 270;
  brightness: number; // 50-150 (100 default)
  contrast: number; // 50-150 (100 default)
  cropRect: {
    xPct: number; // 0-80
    yPct: number; // 0-80
    wPct: number; // 20-100
    hPct: number; // 20-100
  };
}

export interface ScannedPageItem {
  id: string;
  pageNumber: number;
  category: ScanCaptureCategory;
  originalDataUrl: string;
  processedDataUrl: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  width: number;
  height: number;
  transform: ScanImageTransform;
  qualityReport: ScanQualityReport;
  ocrResult?: ScannedPageOcrResult;
}

export type ScanReviewWorkflowStatus =
  | 'private'
  | 'submitted_for_review'
  | 'verified'
  | 'rejected'
  | 'published';

export interface SavedScanPageRecord {
  pageNumber: number;
  category: ScanCaptureCategory;
  imageDataUrl: string;
  mimeType: string;
  ocrStatus: ScanOcrStatus;
  detectedLanguage: string;
  contentKind: ScanContentKind;
  confidenceScore: number;
  originalExtractedText: string;
  correctedText: string;
  accessibleImageDescription: string;
  diagramComponents: string[];
  diagramRelationships: string[];
  formulasAndEquations: string[];
  stepByStepSolution: string[];
  finalAnswer?: string;
  examImportantPoints: string[];
  limitationsNote?: string;
  spokenScript: string;
}

export interface SavedScanDocument {
  id: string;
  studentId: string;
  studentEmail?: string;
  title: string;
  boardId: string;
  boardName?: string;
  classLevel: ClassLevel;
  streamId?: string;
  subjectId?: string;
  subjectName?: string;
  chapterId?: string;
  chapterTitle?: string;
  language: AiLanguage;
  combinedOriginalText: string;
  combinedCorrectedText: string;
  aiExplanationMarkdown?: string;
  aiSpokenSummary?: string;
  inferredSubject?: string;
  inferredChapter?: string;
  pages: SavedScanPageRecord[];
  reviewStatus: ScanReviewWorkflowStatus;
  reviewerNotes?: string;
  reviewedByUid?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ScanVisualSolveResponse {
  readable: boolean;
  unreadableReason?: string;
  inferredSubject: string;
  inferredChapter: string;
  questionType: 'mathematics' | 'physics' | 'chemistry' | 'diagram' | 'theory' | 'other';
  observedFromImage: string[];
  ambiguousSymbols: string[];
  stepByStepSolution: string[];
  finalAnswer: string;
  diagramSpatialDescription?: string;
  chemistryReactionBreakdown?: string;
  accessibleSpokenSummary: string;
  answerMarkdown: string;
  limitations?: string;
  contentLabel: 'AI Visual Study Explanation (Cross-check with Verified Board Textbook)';
  generatedAt: string;
}

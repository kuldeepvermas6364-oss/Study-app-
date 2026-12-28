/**
 * Shared types for PDF Error Alerts & Admin Repair Notifications.
 */

export type PdfErrorCode =
  | 'ASSET_NOT_FOUND'
  | 'CHUNKS_MISSING'
  | 'DRAFT_OR_RESTRICTED'
  | 'CLOUDINARY_PDF_BLOCKED'
  | 'UPSTREAM_STORAGE_ERROR'
  | 'RENDER_OR_CORRUPT_ERROR'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR';

export type PdfErrorSourceType =
  | 'question_paper'
  | 'pdf_document'
  | 'note'
  | 'uploaded_asset'
  | 'unknown';

export type PdfErrorAlertStatus = 'open' | 'resolved';

export interface PdfErrorAlert {
  id: string;
  assetId: string;
  code: PdfErrorCode;
  message: string;
  fixHint: string;
  status: PdfErrorAlertStatus;
  hitCount: number;
  sourceType: PdfErrorSourceType;
  recordId?: string;
  title?: string;
  fileName?: string;
  boardId?: string;
  classLevel?: number;
  subjectId?: string;
  httpStatus?: number;
  reportedBy?: 'server' | 'client' | 'health_scan';
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt?: string;
  resolvedByUid?: string;
  resolutionNote?: string;
}

export interface PdfErrorSummary {
  openCount: number;
  resolvedCount: number;
  totalHits: number;
  lastScanAt: string | null;
}

export function describePdfErrorFixHint(code: PdfErrorCode): string {
  switch (code) {
    case 'ASSET_NOT_FOUND':
      return 'Iski PDF file File Storage mein missing hai. "Replace PDF" se nayi file upload karein ya "Delete Broken PDF" se record hata dein.';
    case 'CHUNKS_MISSING':
      return 'Is PDF ke data chunks missing/incomplete hain. "Replace PDF" se dubara upload karein ya record delete karein.';
    case 'DRAFT_OR_RESTRICTED':
      return 'Ye PDF abhi Draft state mein lock hai. "Publish & Sync" dabayein taaki students ise seedha khol sakein.';
    case 'CLOUDINARY_PDF_BLOCKED':
      return 'Cloudinary ne PDF delivery block ki hai (401). Cloudinary Console → Settings → Security → "Allow delivery of PDF and ZIP files" ON karein, ya "Replace PDF" se dubara upload karein.';
    case 'UPSTREAM_STORAGE_ERROR':
      return 'Media storage server se file fetch nahi ho saki. File link check karein ya "Replace PDF" se dubara upload karein.';
    case 'RENDER_OR_CORRUPT_ERROR':
      return 'PDF file corrupted ya unsupported format ki lag rahi hai. Sahi PDF "Replace PDF" se upload karein.';
    case 'NETWORK_ERROR':
      return 'Student ke network error se PDF load nahi ho payi. Agar baar-baar aaye to file size/storage check karein.';
    default:
      return 'Is PDF ki details check karke Replace, Publish ya Delete karein.';
  }
}

export type PdfErrorDisposition = 'auto_fix' | 'auto_delete' | 'manual_protected';

export type PdfBotActionKind =
  | 'fixed_draft'
  | 'verified_published'
  | 'resolved_alert'
  | 'deleted_unsolvable'
  | 'classified_updated'
  | 'classified_added_paper'
  | 'protected_manual';

export interface PdfDoctorBotSettings {
  autoRunOnUpload: boolean;
  autoDeleteUnsolvable: boolean;
  autoClassifyModelPapers: boolean;
  updatedAt: string;
}

export interface PdfDoctorBotActionItem {
  id: string;
  action: PdfBotActionKind;
  targetType: 'question_paper' | 'pdf_document' | 'note' | 'uploaded_asset' | 'pdf_error_alert';
  recordId: string;
  assetId?: string;
  title: string;
  reason: string;
  detectedYear?: number;
  detectedSubjectId?: string;
  detectedSubjectName?: string;
  detectedClassLevel?: 10 | 12;
  detectedCategory?: 'model_paper' | 'pyq' | 'study_pdf';
  applied: boolean;
}

export interface PdfDoctorBotRunSummary {
  dryRun: boolean;
  scannedAssets: number;
  scannedPapers: number;
  scannedPdfDocs: number;
  scannedNotes: number;
  fixedCount: number;
  deletedCount: number;
  classifiedCount: number;
  addedToYearSubjectCount: number;
  protectedCount: number;
  resolvedAlertsCount: number;
}

export interface PdfDoctorBotRunReport {
  runId: string;
  ranAt: string;
  triggeredBy: 'manual_admin' | 'upload_hook' | 'scheduler';
  summary: PdfDoctorBotRunSummary;
  actions: PdfDoctorBotActionItem[];
}


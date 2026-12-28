/**
 * Protected Smart Camera Scanner, Multilingual OCR & Visual Study Routes
 * - `GET /api/scanner/status` is public non-secret capability metadata.
 * - All OCR, visual solver, and saved scan library endpoints require verified Firebase Auth (`requireStudentAuth`).
 * - Saved scans are strictly private per calling `uid`.
 */

import { Router } from 'express';
import { isValidEntityId } from '../../shared/domain/adminValidation.ts';
import { assembleVerifiedCurriculumGrounding, normalizeAiLanguage } from '../../shared/domain/aiTeacher.ts';
import { isAllowedClassLevel } from '../../shared/domain/curriculum.ts';
import { combineScannedPagesText } from '../../shared/domain/scanner.ts';
import { validateUploadBuffer } from '../../shared/domain/uploadSecurity.ts';
import type {
  Chapter,
  EducationBoard,
  PdfDocument,
  PyqQuestion,
  StudyNote,
  Subject,
  Topic,
} from '../../shared/types/academic.ts';
import type {
  SavedScanPageRecord,
  ScanCaptureCategory,
  ScannedPageOcrResult,
} from '../../shared/types/scanner.ts';
import { requireStudentAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  countStudentRequestsToday,
  deleteStudentScan,
  getAiFeatureConfig,
  getStudentSavedScan,
  listStudentSavedScans,
  recordAiUsageEvent,
  saveOrUpdateStudentScan,
} from '../services/aiStore.ts';
import {
  AiConfigurationMissingError,
  AiProviderRequestError,
  getPrimaryAiProvider,
  isAnyAiConfigured,
} from '../services/aiTeacherService.ts';
import { getGroqStatus } from '../services/groqAiService.ts';
import { getFirebaseConfig } from '../services/firestoreRest.ts';
import { getPublishedCollectionCached } from '../services/publishedContentCache.ts';
import {
  extractAndDescribeScanPage,
  solveScanQuestionWithGemini,
} from '../services/scannerAiService.ts';

export const scannerRouter = Router();

const ALLOWED_CATEGORIES: readonly ScanCaptureCategory[] = [
  'textbook_page',
  'handwritten_notes',
  'printed_question',
  'diagram',
  'math_problem',
  'chemistry_equation',
  'question_paper',
];

function normalizeCategory(raw: unknown): ScanCaptureCategory {
  return ALLOWED_CATEGORIES.includes(raw as ScanCaptureCategory)
    ? (raw as ScanCaptureCategory)
    : 'textbook_page';
}

function validateBase64Image(rawBase64: unknown, rawMimeType: unknown): {
  ok: true;
  base64Data: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
} | { ok: false; error: string } {
  const base64Clean = String(rawBase64 ?? '')
    .replace(/^data:[^;]+;base64,/, '')
    .trim();
  if (!base64Clean) {
    return { ok: false, error: 'Image data is required.' };
  }
  const mimeRaw =
    typeof rawMimeType === 'string' && rawMimeType.trim()
      ? rawMimeType.trim().toLowerCase()
      : 'image/jpeg';
  const mimeType: 'image/jpeg' | 'image/png' | 'image/webp' =
    mimeRaw === 'image/png'
      ? 'image/png'
      : mimeRaw === 'image/webp'
      ? 'image/webp'
      : 'image/jpeg';
  const ext = mimeType === 'image/png' ? '.png' : mimeType === 'image/webp' ? '.webp' : '.jpg';

  try {
    const buf = Buffer.from(base64Clean, 'base64');
    const checked = validateUploadBuffer({
      kind: 'image',
      fileName: `scan-page${ext}`,
      mimeType,
      bytes: new Uint8Array(buf),
    });
    if (!checked.valid) {
      return { ok: false, error: checked.reason || 'Unsupported image format or size (max 2 MB).' };
    }
    return { ok: true, base64Data: base64Clean, mimeType };
  } catch {
    return { ok: false, error: 'Malformed base64 image payload.' };
  }
}

scannerRouter.get('/status', (_req, res) => {
  const config = getAiFeatureConfig();
  const groq = getGroqStatus(config.selectedModel);
  res.json({
    scannerAiEnabled: config.aiEnabled && config.allowImageDoubts,
    configured: isAnyAiConfigured(),
    provider: getPrimaryAiProvider(),
    visionModel: groq.configured ? groq.visionModel : null,
    maxImageBytes: 2 * 1024 * 1024,
  });
});

scannerRouter.use(requireStudentAuth);

scannerRouter.post('/ocr', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const config = getAiFeatureConfig();

  if (!config.aiEnabled || !config.allowImageDoubts) {
    res.status(503).json({
      code: 'AI_DISABLED_BY_ADMIN',
      error: 'Smart Camera Scanner OCR is currently disabled by your administrator.',
    });
    return;
  }

  if (!isAnyAiConfigured()) {
    res.status(503).json({
      code: 'AI_CONFIG_MISSING',
      error: 'Live scanner OCR requires GROQ_API_KEY configured on the server.',
    });
    return;
  }

  const usedToday = countStudentRequestsToday(id.uid);
  if (usedToday >= config.dailyStudentLimit) {
    res.status(429).json({
      code: 'AI_DAILY_LIMIT_REACHED',
      error: `Daily AI request limit (${config.dailyStudentLimit}) reached for today.`,
    });
    return;
  }

  const imageCheck = validateBase64Image(req.body?.imageBase64, req.body?.mimeType);
  if (!imageCheck.ok) {
    res.status(400).json({ error: imageCheck.error });
    return;
  }

  const pageNumber = Math.max(1, Math.min(30, Math.round(Number(req.body?.pageNumber ?? 1))));
  const category = normalizeCategory(req.body?.category);
  const language = normalizeAiLanguage(req.body?.language);
  const rawClassLevel = req.body?.classLevel ? Number(req.body.classLevel) : 12;
  const classLevel = isAllowedClassLevel(rawClassLevel) ? rawClassLevel : 12;

  try {
    const result = await extractAndDescribeScanPage({
      base64Data: imageCheck.base64Data,
      mimeType: imageCheck.mimeType,
      pageNumber,
      category,
      language,
      boardName: typeof req.body?.boardName === 'string' ? req.body.boardName.slice(0, 120) : undefined,
      classLevel,
      subjectName:
        typeof req.body?.subjectName === 'string' ? req.body.subjectName.slice(0, 120) : undefined,
      chapterTitle:
        typeof req.body?.chapterTitle === 'string' ? req.body.chapterTitle.slice(0, 200) : undefined,
    });

    recordAiUsageEvent({
      studentId: id.uid,
      toolMode: 'doubt_solver',
      language,
      isOutOfSyllabus: false,
    });

    res.json({
      pageResult: result,
      remainingQuotaToday: Math.max(0, config.dailyStudentLimit - (usedToday + 1)),
    });
  } catch (err: unknown) {
    if (err instanceof AiConfigurationMissingError || err instanceof AiProviderRequestError) {
      res.status(err.statusCode).json({ code: err.code, error: err.message });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to perform OCR on this page.',
    });
  }
});

scannerRouter.post('/solve', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const config = getAiFeatureConfig();

  if (!config.aiEnabled || !config.allowImageDoubts) {
    res.status(503).json({
      code: 'AI_DISABLED_BY_ADMIN',
      error: 'AI visual question explanation is currently disabled by your administrator.',
    });
    return;
  }

  if (!isAnyAiConfigured()) {
    res.status(503).json({
      code: 'AI_CONFIG_MISSING',
      error: 'Visual solver requires GROQ_API_KEY configured on the server.',
    });
    return;
  }

  const usedToday = countStudentRequestsToday(id.uid);
  if (usedToday >= config.dailyStudentLimit) {
    res.status(429).json({
      code: 'AI_DAILY_LIMIT_REACHED',
      error: `Daily AI request limit (${config.dailyStudentLimit}) reached for today.`,
    });
    return;
  }

  const rawImages = Array.isArray(req.body?.images) ? req.body.images : [];
  const validatedImages: Array<{ base64Data: string; mimeType: string; pageNumber: number }> = [];
  for (let i = 0; i < Math.min(4, rawImages.length); i += 1) {
    const item = rawImages[i] as Record<string, unknown>;
    const checked = validateBase64Image(item?.imageBase64, item?.mimeType);
    if (!checked.ok) {
      res.status(400).json({ error: `Page ${i + 1}: ${checked.error}` });
      return;
    }
    validatedImages.push({
      base64Data: checked.base64Data,
      mimeType: checked.mimeType,
      pageNumber: Math.max(1, Math.round(Number(item?.pageNumber ?? i + 1))),
    });
  }

  const correctedOcrText =
    typeof req.body?.correctedOcrText === 'string' ? req.body.correctedOcrText.slice(0, 12000) : '';
  const studentQuestion =
    typeof req.body?.studentQuestion === 'string' ? req.body.studentQuestion.slice(0, 2000) : '';

  if (validatedImages.length === 0 && !correctedOcrText.trim()) {
    res.status(400).json({ error: 'Provide at least one scanned page image or extracted text.' });
    return;
  }

  const classLevelNum = Number(req.body?.classLevel ?? 12);
  if (!isAllowedClassLevel(classLevelNum)) {
    res.status(400).json({ error: 'Only Class 10 and Class 12 are supported.' });
    return;
  }
  const language = normalizeAiLanguage(req.body?.language);
  const boardId = typeof req.body?.boardId === 'string' ? req.body.boardId : 'board-cbse';
  const subjectId = typeof req.body?.subjectId === 'string' ? req.body.subjectId : undefined;
  const chapterId = typeof req.body?.chapterId === 'string' ? req.body.chapterId : undefined;

  let groundingTextBlock = '';
  if (getFirebaseConfig()) {
    const [boards, subjects, chapters, topics, notes, pdfDocuments, pyqs] = await Promise.all([
      getPublishedCollectionCached<EducationBoard>('boards').catch(() => [] as EducationBoard[]),
      getPublishedCollectionCached<Subject>('subjects').catch(() => [] as Subject[]),
      getPublishedCollectionCached<Chapter>('chapters').catch(() => [] as Chapter[]),
      getPublishedCollectionCached<Topic>('topics').catch(() => [] as Topic[]),
      getPublishedCollectionCached<StudyNote>('notes').catch(() => [] as StudyNote[]),
      getPublishedCollectionCached<PdfDocument>('pdf_documents').catch(() => [] as PdfDocument[]),
      getPublishedCollectionCached<PyqQuestion>('pyqs', { requireVerified: true }).catch(
        () => [] as PyqQuestion[]
      ),
    ]);
    const assembled = assembleVerifiedCurriculumGrounding({
      context: {
        boardId,
        boardName: typeof req.body?.boardName === 'string' ? req.body.boardName : undefined,
        classLevel: classLevelNum,
        subjectId,
        subjectName: typeof req.body?.subjectName === 'string' ? req.body.subjectName : undefined,
        chapterId,
        chapterTitle: typeof req.body?.chapterTitle === 'string' ? req.body.chapterTitle : undefined,
        language,
        explanationLevel: 'standard',
      },
      boards,
      subjects,
      chapters,
      topics,
      notes,
      pdfDocuments,
      pyqs,
      selectedMaterialText: correctedOcrText,
    });
    groundingTextBlock = assembled.groundingTextBlock;
  }

  try {
    const solution = await solveScanQuestionWithGemini({
      images: validatedImages,
      correctedOcrText,
      studentQuestion,
      language,
      boardName: typeof req.body?.boardName === 'string' ? req.body.boardName.slice(0, 120) : undefined,
      classLevel: classLevelNum,
      subjectName:
        typeof req.body?.subjectName === 'string' ? req.body.subjectName.slice(0, 120) : undefined,
      chapterTitle:
        typeof req.body?.chapterTitle === 'string' ? req.body.chapterTitle.slice(0, 200) : undefined,
      groundingTextBlock,
    });

    recordAiUsageEvent({
      studentId: id.uid,
      toolMode: 'question_explainer',
      language,
      isOutOfSyllabus: false,
    });

    res.json({
      solution,
      remainingQuotaToday: Math.max(0, config.dailyStudentLimit - (usedToday + 1)),
    });
  } catch (err: unknown) {
    if (err instanceof AiConfigurationMissingError || err instanceof AiProviderRequestError) {
      res.status(err.statusCode).json({ code: err.code, error: err.message });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to generate visual explanation.',
    });
  }
});

scannerRouter.get('/scans', (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  res.json({ scans: listStudentSavedScans(id.uid) });
});

scannerRouter.post('/scans', (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const classLevelNum = Number(req.body?.classLevel ?? 12);
  if (!isAllowedClassLevel(classLevelNum)) {
    res.status(400).json({ error: 'Only Class 10 and Class 12 scans are supported.' });
    return;
  }

  const rawPages = Array.isArray(req.body?.pages) ? (req.body.pages as unknown[]) : [];
  if (rawPages.length === 0) {
    res.status(400).json({ error: 'At least one scanned page is required to save a scan.' });
    return;
  }

  const pages: SavedScanPageRecord[] = [];
  for (let i = 0; i < Math.min(20, rawPages.length); i += 1) {
    const p = (rawPages[i] ?? {}) as Record<string, unknown>;
    const imgDataUrl = typeof p.imageDataUrl === 'string' ? p.imageDataUrl : '';
    const check = validateBase64Image(imgDataUrl, p.mimeType);
    if (!check.ok) {
      res.status(400).json({ error: `Page ${i + 1} image invalid: ${check.error}` });
      return;
    }
    pages.push({
      pageNumber: i + 1,
      category: normalizeCategory(p.category),
      imageDataUrl: `data:${check.mimeType};base64,${check.base64Data}`,
      mimeType: check.mimeType,
      ocrStatus:
        p.ocrStatus === 'completed' ||
        p.ocrStatus === 'partial' ||
        p.ocrStatus === 'unreadable' ||
        p.ocrStatus === 'failed'
          ? p.ocrStatus
          : 'completed',
      detectedLanguage:
        typeof p.detectedLanguage === 'string' ? p.detectedLanguage.slice(0, 40) : 'English',
      contentKind:
        p.contentKind === 'printed_text' ||
        p.contentKind === 'handwritten_notes' ||
        p.contentKind === 'mathematics' ||
        p.contentKind === 'chemistry' ||
        p.contentKind === 'diagram' ||
        p.contentKind === 'question_paper'
          ? p.contentKind
          : 'mixed',
      confidenceScore: Math.max(0, Math.min(100, Math.round(Number(p.confidenceScore ?? 80)))),
      originalExtractedText:
        typeof p.originalExtractedText === 'string' ? p.originalExtractedText.slice(0, 15000) : '',
      correctedText: typeof p.correctedText === 'string' ? p.correctedText.slice(0, 15000) : '',
      accessibleImageDescription:
        typeof p.accessibleImageDescription === 'string'
          ? p.accessibleImageDescription.slice(0, 6000)
          : '',
      diagramComponents: Array.isArray(p.diagramComponents)
        ? p.diagramComponents.filter((s): s is string => typeof s === 'string').slice(0, 40)
        : [],
      diagramRelationships: Array.isArray(p.diagramRelationships)
        ? p.diagramRelationships.filter((s): s is string => typeof s === 'string').slice(0, 40)
        : [],
      formulasAndEquations: Array.isArray(p.formulasAndEquations)
        ? p.formulasAndEquations.filter((s): s is string => typeof s === 'string').slice(0, 40)
        : [],
      stepByStepSolution: Array.isArray(p.stepByStepSolution)
        ? p.stepByStepSolution.filter((s): s is string => typeof s === 'string').slice(0, 30)
        : [],
      finalAnswer: typeof p.finalAnswer === 'string' ? p.finalAnswer.slice(0, 2000) : undefined,
      examImportantPoints: Array.isArray(p.examImportantPoints)
        ? p.examImportantPoints.filter((s): s is string => typeof s === 'string').slice(0, 20)
        : [],
      limitationsNote:
        typeof p.limitationsNote === 'string' ? p.limitationsNote.slice(0, 1000) : undefined,
      spokenScript: typeof p.spokenScript === 'string' ? p.spokenScript.slice(0, 18000) : '',
    });
  }

  const ocrPageLikes: ScannedPageOcrResult[] = pages.map((pg) => ({
    pageNumber: pg.pageNumber,
    status: pg.ocrStatus,
    readable: pg.ocrStatus !== 'unreadable' && pg.ocrStatus !== 'failed',
    detectedLanguage: pg.detectedLanguage,
    contentKind: pg.contentKind,
    confidenceScore: pg.confidenceScore,
    originalExtractedText: pg.originalExtractedText,
    correctedText: pg.correctedText,
    accessibleImageDescription: pg.accessibleImageDescription,
    diagramComponents: pg.diagramComponents,
    diagramRelationships: pg.diagramRelationships,
    formulasAndEquations: pg.formulasAndEquations,
    stepByStepSolution: pg.stepByStepSolution,
    finalAnswer: pg.finalAnswer,
    examImportantPoints: pg.examImportantPoints,
    limitationsNote: pg.limitationsNote,
    spokenScript: pg.spokenScript,
  }));

  const combined = combineScannedPagesText(ocrPageLikes);
  const submitForReview = req.body?.submitForReview === true;

  const scan = saveOrUpdateStudentScan({
    id:
      typeof req.body?.id === 'string' && isValidEntityId(req.body.id) ? req.body.id : undefined,
    studentId: id.uid,
    studentEmail: id.email,
    title:
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim()
        : `Scanned Study Notes (${pages.length} ${pages.length === 1 ? 'page' : 'pages'})`,
    boardId: typeof req.body?.boardId === 'string' ? req.body.boardId : 'board-cbse',
    boardName: typeof req.body?.boardName === 'string' ? req.body.boardName : undefined,
    classLevel: classLevelNum,
    streamId: typeof req.body?.streamId === 'string' ? req.body.streamId : undefined,
    subjectId: typeof req.body?.subjectId === 'string' ? req.body.subjectId : undefined,
    subjectName: typeof req.body?.subjectName === 'string' ? req.body.subjectName : undefined,
    chapterId: typeof req.body?.chapterId === 'string' ? req.body.chapterId : undefined,
    chapterTitle: typeof req.body?.chapterTitle === 'string' ? req.body.chapterTitle : undefined,
    language: normalizeAiLanguage(req.body?.language),
    combinedOriginalText:
      typeof req.body?.combinedOriginalText === 'string' && req.body.combinedOriginalText.trim()
        ? req.body.combinedOriginalText
        : combined.combinedOriginalText,
    combinedCorrectedText:
      typeof req.body?.combinedCorrectedText === 'string' && req.body.combinedCorrectedText.trim()
        ? req.body.combinedCorrectedText
        : combined.combinedCorrectedText,
    aiExplanationMarkdown:
      typeof req.body?.aiExplanationMarkdown === 'string'
        ? req.body.aiExplanationMarkdown
        : undefined,
    aiSpokenSummary:
      typeof req.body?.aiSpokenSummary === 'string' ? req.body.aiSpokenSummary : undefined,
    inferredSubject:
      typeof req.body?.inferredSubject === 'string' ? req.body.inferredSubject : undefined,
    inferredChapter:
      typeof req.body?.inferredChapter === 'string' ? req.body.inferredChapter : undefined,
    pages,
    reviewStatus: submitForReview ? 'submitted_for_review' : 'private',
  });

  res.status(201).json({ scan });
});

scannerRouter.patch('/scans/:id', (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const scanId = req.params.id;
  if (!isValidEntityId(scanId)) {
    res.status(400).json({ error: 'Invalid scan ID.' });
    return;
  }
  const existing = getStudentSavedScan(id.uid, scanId);
  if (!existing) {
    res.status(404).json({ error: 'Saved scan not found for your account.' });
    return;
  }

  const nextStatus =
    req.body?.reviewStatus === 'submitted_for_review'
      ? ('submitted_for_review' as const)
      : req.body?.reviewStatus === 'private'
      ? ('private' as const)
      : existing.reviewStatus;

  const updated = saveOrUpdateStudentScan({
    ...existing,
    id: existing.id,
    studentId: id.uid,
    title: typeof req.body?.title === 'string' ? req.body.title : existing.title,
    subjectId: typeof req.body?.subjectId === 'string' ? req.body.subjectId : existing.subjectId,
    subjectName:
      typeof req.body?.subjectName === 'string' ? req.body.subjectName : existing.subjectName,
    chapterId: typeof req.body?.chapterId === 'string' ? req.body.chapterId : existing.chapterId,
    chapterTitle:
      typeof req.body?.chapterTitle === 'string' ? req.body.chapterTitle : existing.chapterTitle,
    combinedCorrectedText:
      typeof req.body?.combinedCorrectedText === 'string'
        ? req.body.combinedCorrectedText
        : existing.combinedCorrectedText,
    aiExplanationMarkdown:
      typeof req.body?.aiExplanationMarkdown === 'string'
        ? req.body.aiExplanationMarkdown
        : existing.aiExplanationMarkdown,
    aiSpokenSummary:
      typeof req.body?.aiSpokenSummary === 'string'
        ? req.body.aiSpokenSummary
        : existing.aiSpokenSummary,
    reviewStatus: nextStatus,
  });

  res.json({ scan: updated });
});

scannerRouter.delete('/scans/:id', (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const scanId = req.params.id;
  if (!isValidEntityId(scanId)) {
    res.status(400).json({ error: 'Invalid scan ID.' });
    return;
  }
  const deleted = deleteStudentScan(id.uid, scanId);
  if (!deleted) {
    res.status(404).json({ error: 'Saved scan not found for your account.' });
    return;
  }
  res.json({ deleted: true, id: scanId });
});

/**
 * Student AI Study Assistant & Personalized AI Teacher Routes
 * Protected by Firebase Auth ID token verification (requireStudentAuth)
 * except public non-secret status metadata.
 */

import { Router } from 'express';
import { createSafeId, isValidEntityId } from '../../shared/domain/adminValidation.ts';
import {
  assembleVerifiedCurriculumGrounding,
  detectStudentLanguageIntent,
  normalizeAiLanguage,
  sanitizePromptInput,
} from '../../shared/domain/aiTeacher.ts';
import { isAllowedClassLevel } from '../../shared/domain/curriculum.ts';
import { validateUploadBuffer } from '../../shared/domain/uploadSecurity.ts';
import type {
  Chapter,
  DifficultyLevel,
  EducationBoard,
  PdfDocument,
  PyqQuestion,
  StudentBookmark,
  StudentProgressRecord,
  StudyNote,
  Subject,
  Topic,
} from '../../shared/types/academic.ts';
import type {
  AiAcademicContext,
  AiExplanationLevel,
  AiNotesFormat,
  AiPracticeQuestionType,
  AiToolMode,
} from '../../shared/types/ai.ts';
import { requireStudentAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  clearStudentConversations,
  countStudentRequestsToday,
  createOrAppendConversation,
  deleteStudentConversation,
  getAiFeatureConfig,
  getStudentConversation,
  listStudentConversations,
  recordAiUsageEvent,
  renameStudentConversation,
  saveGeneratedAiContentForReview,
  submitAiResponseReport,
} from '../services/aiStore.ts';
import {
  AiConfigurationMissingError,
  AiProviderRequestError,
  generateAiTeacherResponse,
  getPrimaryAiProvider,
  isAnyAiConfigured,
} from '../services/aiTeacherService.ts';
import {
  formatDuckDuckGoGroundingBlock,
  searchDuckDuckGo,
  shouldTriggerAutoWebSearch,
  type DuckDuckGoSearchResult,
} from '../services/duckduckgoService.ts';
import { getGroqStatus, isGroqConfigured } from '../services/groqAiService.ts';
import {
  FREE_TIER_GEMINI_MCQ_MODELS,
  isDedicatedPersonalMcqKeyConfigured,
  isMcqGeminiConfigured,
  shouldUsePersonalGeminiForTeacher,
} from '../services/personalMcqGeminiService.ts';
import {
  firestoreListCollection,
  firestoreQueryPublished,
  getFirebaseConfig,
} from '../services/firestoreRest.ts';
import { syncStudentProfileExtensionFromFirestore } from '../services/studentProfileStore.ts';

export const aiRouter = Router();

const ALLOWED_TOOL_MODES: readonly AiToolMode[] = [
  'chat',
  'concept_explainer',
  'notes_generator',
  'question_explainer',
  'doubt_solver',
  'practice_generator',
];

function normalizeExplanationLevel(val: unknown): AiExplanationLevel {
  if (val === 'very_simple' || val === 'detailed') return val;
  return 'standard';
}

function normalizeNotesFormat(val: unknown): AiNotesFormat {
  const allowed: AiNotesFormat[] = [
    'short_notes',
    'detailed_notes',
    'one_page_revision',
    'important_definitions',
    'formula_sheet',
    'key_points',
  ];
  return allowed.includes(val as AiNotesFormat) ? (val as AiNotesFormat) : 'short_notes';
}

function normalizePracticeType(val: unknown): AiPracticeQuestionType {
  const allowed: AiPracticeQuestionType[] = [
    'mcq',
    'very_short',
    'short',
    'long',
    'numerical',
    'conceptual',
  ];
  return allowed.includes(val as AiPracticeQuestionType)
    ? (val as AiPracticeQuestionType)
    : 'mcq';
}

function normalizeDifficulty(val: unknown): DifficultyLevel {
  if (val === 'easy' || val === 'hard') return val;
  return 'medium';
}

// Public non-secret AI capability & feature status
aiRouter.get('/status', (_req, res) => {
  const config = getAiFeatureConfig();
  const groq = getGroqStatus(config.selectedModel);
  const provider = getPrimaryAiProvider();
  const personalMcqAiConfigured = isDedicatedPersonalMcqKeyConfigured();
  const mcqGeminiReady = isMcqGeminiConfigured();
  res.json({
    aiEnabled: config.aiEnabled,
    configured: isAnyAiConfigured() || mcqGeminiReady,
    personalMcqAiConfigured,
    mcqProvider: mcqGeminiReady ? 'gemini' : isGroqConfigured() ? 'groq' : 'unconfigured',
    mcqModels: FREE_TIER_GEMINI_MCQ_MODELS,
    provider,
    activeModel: provider === 'groq' ? groq.activeModel : provider === 'gemini' ? 'gemini-4-hydrogen' : null,
    visionModel: provider === 'groq' ? groq.visionModel : provider === 'gemini' ? 'gemini-4-hydrogen' : null,
    supportsMultipleImages: true,
    maxImagesPerMessage: provider === 'groq' ? 3 : 4,
    enabledTools: config.enabledTools,
    allowImageDoubts: config.allowImageDoubts,
    webSearchEnabled: config.webSearchEnabled !== false,
    dailyStudentLimit: config.dailyStudentLimit,
    maxPromptChars: config.maxPromptChars,
  });
});

// All student AI endpoints below require authenticated Firebase user token
aiRouter.use(requireStudentAuth);

aiRouter.get('/conversations', (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const conversations = listStudentConversations(id.uid);
  res.json({ conversations });
});

aiRouter.post('/conversations', (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const ctx = (req.body?.context ?? {}) as Partial<AiAcademicContext>;
  const classLevel = Number(ctx.classLevel ?? 12);
  if (!isAllowedClassLevel(classLevel)) {
    res.status(400).json({ error: 'Only Class 10 and Class 12 are supported.' });
    return;
  }

  const normalizedContext: AiAcademicContext = {
    boardId: typeof ctx.boardId === 'string' && ctx.boardId ? ctx.boardId.slice(0, 128) : 'board-cbse',
    boardName: typeof ctx.boardName === 'string' ? ctx.boardName.slice(0, 120) : undefined,
    classLevel,
    streamId: typeof ctx.streamId === 'string' ? ctx.streamId.slice(0, 128) : undefined,
    streamName: typeof ctx.streamName === 'string' ? ctx.streamName.slice(0, 120) : undefined,
    subjectId: typeof ctx.subjectId === 'string' ? ctx.subjectId.slice(0, 128) : undefined,
    subjectName: typeof ctx.subjectName === 'string' ? ctx.subjectName.slice(0, 120) : undefined,
    chapterId: typeof ctx.chapterId === 'string' ? ctx.chapterId.slice(0, 128) : undefined,
    chapterTitle: typeof ctx.chapterTitle === 'string' ? ctx.chapterTitle.slice(0, 200) : undefined,
    topicId: typeof ctx.topicId === 'string' ? ctx.topicId.slice(0, 128) : undefined,
    topicTitle: typeof ctx.topicTitle === 'string' ? ctx.topicTitle.slice(0, 200) : undefined,
    language: normalizeAiLanguage(ctx.language),
    explanationLevel: normalizeExplanationLevel(ctx.explanationLevel),
  };

  const conv = createOrAppendConversation({
    studentId: id.uid,
    title: typeof req.body?.title === 'string' ? req.body.title : undefined,
    context: normalizedContext,
  });

  res.status(201).json({ conversation: conv });
});

aiRouter.patch('/conversations/:id', (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const convId = req.params.id;
  if (!isValidEntityId(convId)) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (!title) {
    res.status(400).json({ error: 'Conversation title cannot be empty.' });
    return;
  }
  const updated = renameStudentConversation(id.uid, convId, title);
  if (!updated) {
    res.status(404).json({ error: 'Conversation not found for this account.' });
    return;
  }
  res.json({ conversation: updated });
});

aiRouter.delete('/conversations/:id', (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const convId = req.params.id;
  if (!isValidEntityId(convId)) {
    res.status(400).json({ error: 'Invalid conversation ID.' });
    return;
  }
  const deleted = deleteStudentConversation(id.uid, convId);
  if (!deleted) {
    res.status(404).json({ error: 'Conversation not found for this account.' });
    return;
  }
  res.json({ deleted: true, id: convId });
});

aiRouter.delete('/conversations', (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const clearedCount = clearStudentConversations(id.uid);
  res.json({ cleared: true, clearedCount });
});

aiRouter.post('/report', (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const conversationId =
    typeof req.body?.conversationId === 'string' ? req.body.conversationId.trim() : '';
  const messageId = typeof req.body?.messageId === 'string' ? req.body.messageId.trim() : '';
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  const questionExcerpt =
    typeof req.body?.questionExcerpt === 'string' ? req.body.questionExcerpt.trim() : '';
  const responseExcerpt =
    typeof req.body?.responseExcerpt === 'string' ? req.body.responseExcerpt.trim() : '';

  if (reason.length < 4 || !messageId) {
    res.status(400).json({ error: 'Please explain why this response needs review (min 4 chars).' });
    return;
  }

  const report = submitAiResponseReport({
    conversationId: conversationId.slice(0, 128),
    messageId: messageId.slice(0, 128),
    studentId: id.uid,
    studentEmail: id.email,
    reason: reason.slice(0, 600),
    questionExcerpt: questionExcerpt.slice(0, 400),
    responseExcerpt: responseExcerpt.slice(0, 600),
  });

  res.status(201).json({ report });
});

aiRouter.post('/assist', async (req: AuthenticatedRequest, res) => {
  const id = req.verifiedIdentity!;
  const config = getAiFeatureConfig();

  if (!config.aiEnabled) {
    res.status(503).json({
      code: 'AI_DISABLED_BY_ADMIN',
      error: 'The AI Study Assistant is currently disabled by your administrator.',
    });
    return;
  }

  const toolMode = req.body?.toolMode as AiToolMode;
  if (!ALLOWED_TOOL_MODES.includes(toolMode)) {
    res.status(400).json({ error: 'Unsupported AI tool mode.' });
    return;
  }

  const practiceTypeRequested = normalizePracticeType(req.body?.practiceType);
  const hasMcqOptions = Boolean(
    Array.isArray(req.body?.selectedQuestion?.options) &&
      req.body.selectedQuestion.options.length >= 2
  );
  const sourceContext =
    req.body?.sourceContext === 'pdf_study_sheet' ? 'pdf_study_sheet' : 'study_assistant';
  const hasIncomingImage = Boolean(
    req.body?.imageBase64 || (Array.isArray(req.body?.images) && req.body.images.length > 0)
  );
  const isPersonalGeminiEligible = shouldUsePersonalGeminiForTeacher({
    toolMode,
    practiceType: practiceTypeRequested,
    prompt: typeof req.body?.prompt === 'string' ? req.body.prompt : undefined,
    hasMcqOptions,
    hasImage: hasIncomingImage,
    sourceContext,
  });

  if (!isAnyAiConfigured() && !isMcqGeminiConfigured()) {
    res.status(503).json({
      code: 'AI_CONFIG_MISSING',
      error:
        'Live AI Study Assistant requires MY_PERSONAL_AI, GROQ_API_KEY, or GEMINI_API_KEY configured on the server.',
    });
    return;
  }

  if (!config.enabledTools[toolMode]) {
    res.status(403).json({
      code: 'AI_TOOL_DISABLED',
      error: `The "${toolMode}" AI tool has been disabled by your administrator.`,
    });
    return;
  }

  const usedToday = countStudentRequestsToday(id.uid);
  if (usedToday >= config.dailyStudentLimit) {
    res.status(429).json({
      code: 'AI_DAILY_LIMIT_REACHED',
      error: `Daily AI Teacher request limit (${config.dailyStudentLimit} requests) reached for today.`,
    });
    return;
  }

  const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt : '';
  const prompt = sanitizePromptInput(rawPrompt, config.maxPromptChars);
  const rawContext = (req.body?.context ?? {}) as Partial<AiAcademicContext>;
  const classLevel = Number(rawContext.classLevel ?? 12);

  if (!isAllowedClassLevel(classLevel)) {
    res.status(400).json({ error: 'Only Class 10 and Class 12 contexts are supported.' });
    return;
  }

  const context: AiAcademicContext = {
    boardId:
      typeof rawContext.boardId === 'string' && rawContext.boardId.trim()
        ? rawContext.boardId.trim().slice(0, 128)
        : 'board-cbse',
    boardName:
      typeof rawContext.boardName === 'string' ? rawContext.boardName.trim().slice(0, 120) : undefined,
    classLevel,
    streamId:
      typeof rawContext.streamId === 'string' ? rawContext.streamId.trim().slice(0, 128) : undefined,
    streamName:
      typeof rawContext.streamName === 'string'
        ? rawContext.streamName.trim().slice(0, 120)
        : undefined,
    subjectId:
      typeof rawContext.subjectId === 'string' ? rawContext.subjectId.trim().slice(0, 128) : undefined,
    subjectName:
      typeof rawContext.subjectName === 'string'
        ? rawContext.subjectName.trim().slice(0, 120)
        : undefined,
    chapterId:
      typeof rawContext.chapterId === 'string' ? rawContext.chapterId.trim().slice(0, 128) : undefined,
    chapterTitle:
      typeof rawContext.chapterTitle === 'string'
        ? rawContext.chapterTitle.trim().slice(0, 200)
        : undefined,
    topicId:
      typeof rawContext.topicId === 'string' ? rawContext.topicId.trim().slice(0, 128) : undefined,
    topicTitle:
      typeof rawContext.topicTitle === 'string'
        ? rawContext.topicTitle.trim().slice(0, 200)
        : undefined,
    language: normalizeAiLanguage(rawContext.language),
    explanationLevel: normalizeExplanationLevel(rawContext.explanationLevel),
  };

  // Validate optional doubt image attachments (single legacy or multi-image up to 4)
  const rawImageInputs: Array<{ imageBase64: unknown; imageMimeType?: unknown }> = Array.isArray(
    req.body?.images
  )
    ? req.body.images.slice(0, 4)
    : req.body?.imageBase64
    ? [{ imageBase64: req.body.imageBase64, imageMimeType: req.body.imageMimeType }]
    : [];

  const imageAttachments: Array<{ base64Data: string; mimeType: string }> = [];
  if (rawImageInputs.length > 0) {
    if (!config.allowImageDoubts) {
      res.status(403).json({
        error: 'Image-based doubt uploads are currently disabled by an administrator.',
      });
      return;
    }

    for (let idx = 0; idx < rawImageInputs.length; idx += 1) {
      const item = rawImageInputs[idx];
      if (!item || !item.imageBase64) continue;
      const base64Clean = String(item.imageBase64)
        .replace(/^data:[^;]+;base64,/, '')
        .trim();
      const mimeType =
        typeof item.imageMimeType === 'string' && item.imageMimeType.trim()
          ? item.imageMimeType.trim().toLowerCase()
          : 'image/jpeg';
      const ext =
        mimeType === 'image/png' ? '.png' : mimeType === 'image/webp' ? '.webp' : '.jpg';
      try {
        const buf = Buffer.from(base64Clean, 'base64');
        const checked = validateUploadBuffer({
          kind: 'image',
          fileName: `doubt-image-${idx + 1}${ext}`,
          mimeType,
          bytes: new Uint8Array(buf),
        });
        if (!checked.valid) {
          res.status(400).json({ error: checked.reason || 'Unsupported doubt image file.' });
          return;
        }
        imageAttachments.push({ base64Data: base64Clean, mimeType });
      } catch {
        res.status(400).json({ error: 'Invalid base64 image attachment.' });
        return;
      }
    }
  }

  if (!prompt && imageAttachments.length === 0 && !req.body?.selectedQuestion) {
    res.status(400).json({ error: 'Please enter a question, select study material, or upload an image.' });
    return;
  }

  const effectivePrompt =
    prompt ||
    (imageAttachments.length > 0
      ? imageAttachments.length > 1
        ? `Please examine these ${imageAttachments.length} uploaded educational images and explain the question/solution clearly.`
        : 'Please examine this uploaded educational image and explain the question/solution clearly.'
      : 'Please explain the selected question clearly.');

  context.language = detectStudentLanguageIntent(effectivePrompt, context.language);

  // Load real published VidyaSetu grounding data & calling student's own authorized progress
  let boards: EducationBoard[] = [];
  let subjects: Subject[] = [];
  let chapters: Chapter[] = [];
  let topics: Topic[] = [];
  let notes: StudyNote[] = [];
  let pdfDocuments: PdfDocument[] = [];
  let pyqs: PyqQuestion[] = [];
  let progressRecords: StudentProgressRecord[] = [];
  let bookmarks: StudentBookmark[] = [];

  if (getFirebaseConfig()) {
    const [bRes, sRes, cRes, tRes, nRes, pRes, qRes, progRes, bmkRes] = await Promise.all([
      firestoreQueryPublished<EducationBoard>('boards').catch(() => [] as EducationBoard[]),
      firestoreQueryPublished<Subject>('subjects').catch(() => [] as Subject[]),
      firestoreQueryPublished<Chapter>('chapters').catch(() => [] as Chapter[]),
      firestoreQueryPublished<Topic>('topics').catch(() => [] as Topic[]),
      firestoreQueryPublished<StudyNote>('notes').catch(() => [] as StudyNote[]),
      firestoreQueryPublished<PdfDocument>('pdf_documents').catch(() => [] as PdfDocument[]),
      firestoreQueryPublished<PyqQuestion>('pyqs', { requireVerified: true }).catch(
        () => [] as PyqQuestion[]
      ),
      firestoreListCollection<StudentProgressRecord>('student_progress', id.bearerToken, {
        where: { fieldPath: 'studentId', value: id.uid },
      }).catch(() => [] as StudentProgressRecord[]),
      firestoreListCollection<StudentBookmark>('bookmarks', id.bearerToken, {
        where: { fieldPath: 'studentId', value: id.uid },
      }).catch(() => [] as StudentBookmark[]),
    ]);
    boards = bRes;
    subjects = sRes;
    chapters = cRes;
    topics = tRes;
    notes = nRes;
    pdfDocuments = pRes;
    pyqs = qRes;
    // Strictly isolate to the calling student's UID
    progressRecords = progRes.filter((p) => p.studentId === id.uid);
    bookmarks = bmkRes.filter((b) => b.studentId === id.uid);
  }

  const myCompletedCount = progressRecords.reduce((acc, p) => acc + (p.completedNotesCount || 0), 0);
  const myBookmarkTitles = bookmarks
    .slice(0, 5)
    .map((b) => b.title)
    .join(', ');

  const studentExt = await syncStudentProfileExtensionFromFirestore(id.uid, id.bearerToken);
  const selectedSubjNames = studentExt.selectedSubjectIds
    .map((sid) => subjects.find((s) => s.id === sid)?.name || sid)
    .filter(Boolean)
    .join(', ');

  const studentProgressSummary = [
    `Student: ${id.fullName || 'Enrolled Student'}`,
    `Class & Board: Class ${context.classLevel} (${context.boardName || context.boardId})${context.streamName ? ` - ${context.streamName}` : ''}`,
    selectedSubjNames ? `Selected Subjects: ${selectedSubjNames}` : '',
    studentExt.academicSession ? `Academic Session: ${studentExt.academicSession}` : '',
    studentExt.mediumOfEducation ? `Medium: ${studentExt.mediumOfEducation} medium` : '',
    studentExt.targetExam ? `Target Exam: ${studentExt.targetExam}` : '',
    studentExt.username ? `Username: @${studentExt.username}` : '',
    myCompletedCount > 0 ? `Completed Notes: ${myCompletedCount}` : '',
    myBookmarkTitles ? `Bookmarked Topics: ${myBookmarkTitles}` : '',
    'Note for AI: The student can edit their subjects, board, stream, medium, target exam, and profile photo directly in their Student Profile section (Profile -> Edit Profile or Camera/Upload photo button). Answer any questions about their profile, current class, or subjects directly using this context.',
  ]
    .filter(Boolean)
    .join(' | ');

  const grounding = assembleVerifiedCurriculumGrounding({
    context,
    boards,
    subjects,
    chapters,
    topics,
    notes,
    pdfDocuments,
    pyqs,
    selectedQuestion: req.body?.selectedQuestion,
    selectedMaterialText:
      typeof req.body?.selectedMaterialText === 'string'
        ? req.body.selectedMaterialText
        : undefined,
  });

  const conversationId =
    typeof req.body?.conversationId === 'string' && isValidEntityId(req.body.conversationId)
      ? req.body.conversationId
      : undefined;
  const existingConv = conversationId ? getStudentConversation(id.uid, conversationId) : null;

  const notesFormat = normalizeNotesFormat(req.body?.notesFormat);
  const practiceType = normalizePracticeType(req.body?.practiceType);
  const difficulty = normalizeDifficulty(req.body?.difficulty);

  let combinedGroundingTextBlock = grounding.groundingTextBlock;
  let webSourcesUsed: DuckDuckGoSearchResult[] = [];

  const explicitUseWebSearch =
    typeof req.body?.useWebSearch === 'boolean' ? req.body.useWebSearch : undefined;

  if (
    shouldTriggerAutoWebSearch({
      prompt: effectivePrompt,
      verifiedSourcesCount: grounding.sources.length,
      explicitUseWebSearch,
      configEnabled: config.webSearchEnabled !== false,
    })
  ) {
    const webQuery = [
      effectivePrompt.slice(0, 140),
      context.subjectName,
      context.chapterTitle,
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    try {
      const ddg = await searchDuckDuckGo({ query: webQuery, maxResults: 5 });
      if (ddg.ok && ddg.results.length > 0) {
        webSourcesUsed = ddg.results;
        const ddgBlock = formatDuckDuckGoGroundingBlock(ddg.effectiveQuery, ddg.results);
        if (ddgBlock) {
          combinedGroundingTextBlock = [combinedGroundingTextBlock, ddgBlock]
            .filter(Boolean)
            .join('\n\n');
        }
      }
    } catch {
      // Web search is strictly additive; continue gracefully if unreachable
    }
  }

  try {
    const aiResponse = await generateAiTeacherResponse({
      context,
      toolMode,
      prompt: effectivePrompt,
      groundingTextBlock: combinedGroundingTextBlock,
      verifiedSourcesUsed: grounding.sources,
      webSourcesUsed: webSourcesUsed.length > 0 ? webSourcesUsed : undefined,
      notesFormat,
      practiceType,
      difficulty,
      studentProgressSummary,
      recentMessages: existingConv?.messages,
      selectedModel: config.selectedModel,
      studentUidForDedup: id.uid,
      hasMcqOptions,
      sourceContext,
      imageAttachment: imageAttachments[0],
      imageAttachments: imageAttachments.length > 0 ? imageAttachments : undefined,
    });

    recordAiUsageEvent({
      studentId: id.uid,
      toolMode,
      language: context.language,
      isOutOfSyllabus: aiResponse.isOutOfSyllabus,
      promptTokens: aiResponse.tokenUsage?.promptTokens,
      completionTokens: aiResponse.tokenUsage?.completionTokens,
      totalTokens: aiResponse.tokenUsage?.totalTokens,
    });

    if (toolMode === 'notes_generator' || toolMode === 'practice_generator') {
      saveGeneratedAiContentForReview({
        studentId: id.uid,
        studentEmail: id.email,
        toolMode,
        notesFormat: toolMode === 'notes_generator' ? notesFormat : undefined,
        title: `${context.chapterTitle || context.subjectName || 'Study'} · ${
          toolMode === 'notes_generator' ? notesFormat.replace(/_/g, ' ') : `${practiceType.toUpperCase()} Practice`
        }`.slice(0, 140),
        boardId: context.boardId,
        classLevel: context.classLevel,
        subjectName: context.subjectName || 'Subject',
        chapterTitle: context.chapterTitle || 'General',
        language: context.language,
        contentMarkdown: aiResponse.answerMarkdown,
        practiceItems: aiResponse.generatedQuestions,
      });
    }

    const { answerMarkdown, ...metaOnly } = aiResponse;
    const nowIso = new Date().toISOString();
    const userMessageId = createSafeId('aimsg', 'u');
    const assistantMessageId = createSafeId('aimsg', 'a');

    const updatedConv = createOrAppendConversation({
      studentId: id.uid,
      conversationId: existingConv?.id,
      title: effectivePrompt.slice(0, 72),
      context,
      messagesToAdd: [
        {
          id: userMessageId,
          role: 'student',
          text: effectivePrompt,
          toolMode,
          createdAt: nowIso,
          hasImageAttachment: imageAttachments.length > 0,
          imageCount: imageAttachments.length > 0 ? imageAttachments.length : undefined,
        },
        {
          id: assistantMessageId,
          role: 'assistant',
          text: answerMarkdown,
          toolMode,
          createdAt: new Date().toISOString(),
          responseMeta: metaOnly,
        },
      ],
    });

    res.json({
      response: aiResponse,
      conversation: updatedConv,
      remainingQuotaToday: Math.max(0, config.dailyStudentLimit - (usedToday + 1)),
    });
  } catch (err: unknown) {
    if (err instanceof AiConfigurationMissingError) {
      res.status(err.statusCode).json({ code: err.code, error: err.message });
      return;
    }
    if (err instanceof AiProviderRequestError) {
      res.status(err.statusCode).json({ code: err.code, error: err.message });
      return;
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Unable to generate AI Teacher response.',
    });
  }
});

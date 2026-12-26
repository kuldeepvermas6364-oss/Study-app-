/**
 * Pure Domain Helpers for VidyaSetu AI Study Assistant
 * Handles safe context assembly, source grounding checks, prompt construction,
 * and accuracy/safety labeling without calling external SDKs directly.
 */

import type {
  Chapter,
  EducationBoard,
  PdfDocument,
  PyqQuestion,
  StudyNote,
  Subject,
  TestQuestion,
  Topic,
} from '../types/academic.ts';
import type {
  AiAcademicContext,
  AiFeatureConfig,
  AiFollowUpIntent,
  AiLanguage,
  AiNotesFormat,
  AiPracticeQuestionType,
  AiToolMode,
  AiVerifiedSourceRef,
} from '../types/ai.ts';
import { hasRomanizedHinglishCues } from './jarvisVoiceProfiles.ts';

export const DEFAULT_AI_FEATURE_CONFIG: AiFeatureConfig = {
  aiEnabled: true,
  enabledTools: {
    chat: true,
    concept_explainer: true,
    notes_generator: true,
    question_explainer: true,
    doubt_solver: true,
    practice_generator: true,
  },
  allowImageDoubts: true,
  webSearchEnabled: true,
  dailyStudentLimit: 60,
  maxPromptChars: 3500,
  updatedByUid: 'system',
  updatedAt: new Date(0).toISOString(),
};

export function normalizeAiLanguage(val: unknown): AiLanguage {
  if (val === 'hinglish' || val === 'hi-en' || val === 'en-hi') return 'hinglish';
  return val === 'hi' || val === 'hi-IN' ? 'hi' : 'en';
}

/**
 * Auto-detects when a student writes in Hindi or Romanized Hinglish even if
 * the language toggle was left on English, so replies stay naturally matched.
 */
export function detectStudentLanguageIntent(
  prompt: string,
  explicitLanguage: AiLanguage
): AiLanguage {
  if (explicitLanguage === 'hinglish' || explicitLanguage === 'hi') {
    return explicitLanguage;
  }
  const text = (prompt || '').trim();
  if (!text) return explicitLanguage;
  if (/[\u0900-\u097F]/.test(text) || hasRomanizedHinglishCues(text)) {
    return 'hinglish';
  }
  return explicitLanguage;
}

export function sanitizePromptInput(raw: string, maxChars = 3500): string {
  return raw.normalize('NFC').trim().slice(0, Math.max(100, Math.min(8000, maxChars)));
}

export function getFollowUpInstruction(intent: AiFollowUpIntent, language: AiLanguage): string {
  const hiMap: Record<AiFollowUpIntent, string> = {
    explain_simpler: 'कृपया इस अवधारणा को और भी सरल भाषा में उदाहरण सहित समझाएँ।',
    another_example: 'कृपया इस विषय का एक नया और व्यावहारिक उदाहरण दें।',
    step_by_step: 'कृपया इसे छोटे-छोटे चरणों (step by step) में स्पष्ट करें।',
    summarize_topic: 'कृपया इस विषय का संक्षिप्त और याद रखने योग्य सारांश दें।',
    give_practice_questions: 'कृपया इस विषय पर अभ्यास के लिए 3 प्रश्न और उनके उत्तर दें (AI-generated practice)।',
    explain_my_mistake: 'कृपया मेरे उत्तर में हुई गलती को पहचानें और सही तरीका समझाएँ।',
  };
  const hinglishMap: Record<AiFollowUpIntent, string> = {
    explain_simpler: 'Isko aur bhi aasan Hinglish mein ek daily-life example ke saath samjhao.',
    another_example: 'Is topic ka ek naya solved example do easy Hinglish mein.',
    step_by_step: 'Isko chhote-chhote step-by-step points mein clearly samjhao.',
    summarize_topic: 'Is topic ka short aur yaad rakhne layak revision summary do Hinglish mein.',
    give_practice_questions:
      'Is topic par 3 practice questions aur unke explanations do (AI-generated practice).',
    explain_my_mistake: 'Mere answer mein kya galti hui hai wo batao aur sahi tarika samjhao.',
  };
  const enMap: Record<AiFollowUpIntent, string> = {
    explain_simpler: 'Please explain this concept in much simpler language with an everyday example.',
    another_example: 'Please give a fresh worked example for this topic.',
    step_by_step: 'Please break this explanation down step by step.',
    summarize_topic: 'Please provide a concise revision summary of this topic.',
    give_practice_questions:
      'Please generate 3 practice questions on this topic with explanations (labeled AI-generated practice).',
    explain_my_mistake: 'Please analyze my mistake and show the correct reasoning step by step.',
  };
  if (language === 'hi') return hiMap[intent];
  if (language === 'hinglish') return hinglishMap[intent];
  return enMap[intent];
}

export interface GroundingBundleInput {
  context: AiAcademicContext;
  boards: EducationBoard[];
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  notes: StudyNote[];
  pdfDocuments: PdfDocument[];
  pyqs: PyqQuestion[];
  selectedQuestion?: {
    source: 'pyq' | 'test_question';
    id: string;
    questionText: string;
    options?: string[];
    answerText?: string;
    explanation?: string;
    marks?: number;
    examYear?: number;
  };
  selectedMaterialText?: string;
}

export interface AssembledGroundingResult {
  sources: AiVerifiedSourceRef[];
  groundingTextBlock: string;
  hasChapterMaterial: boolean;
}

/**
 * Collects published VidyaSetu curriculum records matching the student's active selection
 * so AI responses ground themselves in verified board/class/chapter facts rather than guessing.
 */
export function assembleVerifiedCurriculumGrounding(
  input: GroundingBundleInput
): AssembledGroundingResult {
  const { context } = input;
  const sources: AiVerifiedSourceRef[] = [];
  const blocks: string[] = [];

  const board = input.boards.find((b) => b.id === context.boardId);
  const subject = input.subjects.find((s) => s.id === context.subjectId);
  const chapter = input.chapters.find((c) => c.id === context.chapterId);
  const topic = input.topics.find((t) => t.id === context.topicId);

  blocks.push(
    `Selected Academic Profile:\n- Board: ${board?.name || context.boardName || context.boardId}\n- Class: Class ${context.classLevel}\n- Stream: ${context.streamName || context.streamId || 'General'}\n- Subject: ${subject?.name || context.subjectName || 'Not specified'}\n- Chapter: ${chapter ? `Ch ${chapter.chapterNumber}: ${chapter.title}` : context.chapterTitle || 'Not specified'}\n- Topic: ${topic?.title || context.topicTitle || 'Not specified'}`
  );

  if (chapter) {
    const chSnippet = [
      chapter.description ? `Description: ${chapter.description}` : '',
      chapter.learningObjectives?.length
        ? `Objectives: ${chapter.learningObjectives.join('; ')}`
        : '',
    ]
      .filter(Boolean)
      .join(' | ');
    sources.push({
      type: 'chapter',
      id: chapter.id,
      title: `Chapter ${chapter.chapterNumber}: ${chapter.title}`,
      snippet: chSnippet.slice(0, 400),
    });
    if (chSnippet) {
      blocks.push(`Verified Chapter Info (${chapter.title}): ${chSnippet}`);
    }
  }

  if (topic) {
    sources.push({
      type: 'topic',
      id: topic.id,
      title: topic.title,
      snippet: (topic.description ?? '').slice(0, 300),
    });
    if (topic.description) {
      blocks.push(`Verified Topic Info (${topic.title}): ${topic.description}`);
    }
  }

  const chapterNotes = input.notes
    .filter((n) => {
      if (context.topicId && n.topicId === context.topicId) return true;
      if (context.chapterId && n.chapterId === context.chapterId) return true;
      if (!context.chapterId && context.subjectId && n.subjectId === context.subjectId) return true;
      return false;
    })
    .slice(0, 4);

  for (const note of chapterNotes) {
    const excerpt = (note.contentMarkdown || '').trim().slice(0, 1800);
    if (!excerpt) continue;
    sources.push({
      type: 'note',
      id: note.id,
      title: note.title,
      snippet: excerpt.slice(0, 260),
    });
    blocks.push(`Verified VidyaSetu Study Note [id=${note.id}] "${note.title}":\n${excerpt}`);
  }

  const chapterPdfs = input.pdfDocuments
    .filter((p) => {
      if (context.chapterId && p.chapterId === context.chapterId) return true;
      if (!context.chapterId && context.subjectId && p.subjectId === context.subjectId) return true;
      return false;
    })
    .slice(0, 2);

  for (const pdf of chapterPdfs) {
    const pdfText =
      (pdf.ocrPages?.filter((pg) => pg.readable && pg.text).map((pg) => `Page ${pg.pageNumber}: ${pg.text}`).join('\n') ||
        pdf.extractedText ||
        '').trim().slice(0, 1800);
    if (!pdfText) continue;
    sources.push({
      type: 'pdf',
      id: pdf.id,
      title: pdf.title,
      snippet: pdfText.slice(0, 260),
    });
    blocks.push(`Verified VidyaSetu PDF/OCR Document [id=${pdf.id}] "${pdf.title}":\n${pdfText}`);
  }

  const verifiedPyqs = input.pyqs
    .filter((q) => {
      if (context.chapterId && q.chapterId === context.chapterId) return true;
      if (!context.chapterId && context.subjectId && q.subjectId === context.subjectId) return true;
      return false;
    })
    .slice(0, 4);

  for (const pyq of verifiedPyqs) {
    const snippet = `Q (${pyq.examYear}, ${pyq.marks}m): ${pyq.questionText}\nVerified Answer: ${pyq.answerText || 'Not stored'}\nExplanation: ${pyq.explanationText || 'Not stored'}`.slice(0, 900);
    sources.push({
      type: 'pyq',
      id: pyq.id,
      title: `PYQ ${pyq.examYear} (${pyq.paperSetCode || 'Paper'})`,
      snippet: pyq.questionText.slice(0, 200),
    });
    blocks.push(`Verified PYQ Record [id=${pyq.id}]:\n${snippet}`);
  }

  if (input.selectedQuestion) {
    const q = input.selectedQuestion;
    blocks.push(
      `Student Selected Question (${q.source === 'pyq' ? `Verified PYQ ${q.examYear ?? ''}` : 'Published Practice Question'}):\nQuestion: ${q.questionText}\n${q.options?.length ? `Options: ${q.options.map((o, i) => `${String.fromCharCode(65 + i)}) ${o}`).join(' | ')}\n` : ''}${q.answerText ? `Stored Answer: ${q.answerText}\n` : ''}${q.explanation ? `Stored Explanation: ${q.explanation}` : 'Note: No official answer key was stored for this question.'}`
    );
  }

  if (input.selectedMaterialText?.trim()) {
    blocks.push(
      `Student-Selected Study Material Excerpt:\n${input.selectedMaterialText.trim().slice(0, 2400)}`
    );
  }

  return {
    sources,
    groundingTextBlock: blocks.join('\n\n'),
    hasChapterMaterial: sources.length > 0,
  };
}

export function buildTeacherSystemInstruction(params: {
  context: AiAcademicContext;
  toolMode: AiToolMode;
  notesFormat?: AiNotesFormat;
  practiceType?: AiPracticeQuestionType;
  difficulty?: string;
  studentProgressSummary?: string;
}): string {
  const { context, toolMode, notesFormat, practiceType, difficulty, studentProgressSummary } = params;
  const langLabel =
    context.language === 'hinglish'
      ? 'Natural conversational Hinglish (warm Romanized Hindi using Latin letters mixed naturally with exact English scientific/math/exam terms, like a friendly Indian tutor saying "Bilkul aasaan hai! Dekho is formula ka matlab hai..."). Do NOT write stiff textbook Hindi or pure formal English. Write spokenSummary in natural spoken Hinglish without Markdown symbols so a Hindi TTS voice can read it smoothly.'
      : context.language === 'hi'
      ? 'Hindi (Devanagari script, keeping standard scientific/English technical terms clearly paired when helpful)'
      : 'clear, student-friendly Indian academic English';

  const levelInstruction =
    context.explanationLevel === 'very_simple'
      ? 'Use VERY SIMPLE language suitable for quick understanding with short sentences and intuitive everyday analogies.'
      : context.explanationLevel === 'detailed'
      ? 'Provide a DETAILED academic teacher explanation with derivations, edge cases, key formulas, and exam-ready clarity.'
      : 'Use STANDARD school teacher clarity: balanced, structured, and easy to follow.';

  const toolRules: Record<AiToolMode, string> = {
    chat: 'Act as a patient, encouraging school teacher. Answer directly using structured steps, formulas, and concise summaries.',
    concept_explainer:
      'Fill the structured concept breakdown: definition, mainIdea, stepByStepExplanation, examples, formulas (if applicable), accessibleDiagramDescription (if visual helps blind learners), and shortSummary.',
    notes_generator: `Generate ${notesFormat || 'short_notes'} strictly grounded in the verified chapter material when available. Label notes as AI-generated study notes, never as official board textbooks.`,
    question_explainer:
      'Explain the selected question thoroughly: state what is asked, show step-by-step calculations or reasoning, explain the correct answer, explain why each incorrect option fails (if MCQ), and add a simpler example. Never invent official board answer keys if none are stored.',
    doubt_solver:
      'Solve the student doubt clearly. If an image is attached and is blurry, cropped, or unreadable, set imageReadable=false and explain honestly that a clearer photo or typed text is needed—never guess unseen text.',
    practice_generator: `Generate up to 4 ${practiceType || 'mcq'} practice questions at "${difficulty || 'medium'}" difficulty grounded in the selected chapter/topic. Clearly mark all questions as AI-generated practice questions (never claim they are real past board PYQs). For subjective questions, provide model answer guidance.`,
  };

  return [
    `You are VidyaSetu AI Teacher assisting a Class ${context.classLevel} student under ${context.boardName || context.boardId}.`,
    `Primary Response Language: ${langLabel}.`,
    `Explanation Depth: ${levelInstruction}`,
    `Task Mode (${toolMode}): ${toolRules[toolMode]}`,
    studentProgressSummary ? `Authorized Student Learning Context: ${studentProgressSummary}` : '',
    'STRICT ACCURACY & SAFETY RULES:',
    '1. Never invent textbook page numbers, syllabus chapters, board exam blueprints, or fake PYQ years.',
    '2. Prefer the Verified VidyaSetu Sources provided in the prompt. When Live DuckDuckGo Web Search Context is attached, use those verified web facts to keep explanations accurate and up-to-date while clearly distinguishing general web knowledge from official VidyaSetu board material.',
    '3. If the student asks a question outside their selected board/class/subject/chapter syllabus, set isOutOfSyllabus=true, explain gently in syllabusNotice that it falls outside the selected syllabus, and label the explanation as additional general knowledge.',
    '4. For blind/low-vision accessibility, describe any helpful diagram in plain spatial words inside accessibleDiagramDescription and also provide a concise spokenSummary suitable for Text-to-Speech without Markdown symbols.',
    '5. Keep responses concise, structured, and focused (roughly 250–650 words unless detailed notes are requested).',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildSelectedQuestionPayload(
  source: 'pyq' | 'test_question',
  item: PyqQuestion | TestQuestion
) {
  if (source === 'pyq') {
    const p = item as PyqQuestion;
    return {
      source: 'pyq' as const,
      id: p.id,
      questionText: p.questionText,
      answerText: p.answerText,
      explanation: p.explanationText,
      marks: p.marks,
      examYear: p.examYear,
    };
  }
  const tq = item as TestQuestion;
  return {
    source: 'test_question' as const,
    id: tq.id,
    questionText: tq.displayQuestionText || tq.questionText,
    options: tq.options,
    explanation: tq.explanation,
    marks: tq.marks,
  };
}

/**
 * Pure Domain Logic for Study Materials, PDF Reading Progress, OCR Formatting & Multilingual Search
 * Shared cleanly across Web Frontend, Node Backend, and Unit Tests.
 */

import type {
  Chapter,
  OcrPageExtraction,
  PdfDocument,
  QuestionPaper,
  RecentMaterialEntry,
  StudyNote,
  Subject,
  Topic,
} from '../types/academic.ts';
import { extractErrorMessageFromBody } from './jsonResponse.ts';

export type SearchResourceKind = 'subject' | 'chapter' | 'topic' | 'note' | 'pdf' | 'ocr' | 'paper';

export interface StudyMaterialSearchHit {
  id: string;
  kind: SearchResourceKind;
  title: string;
  snippet: string;
  language: string;
  boardId?: string;
  classLevel?: 10 | 12;
  streamId?: string;
  subjectId?: string;
  chapterId?: string;
  topicId?: string;
  assetId?: string;
  allowDownload?: boolean;
  score: number;
}

export interface SearchFilterOptions {
  query: string;
  boardId?: string;
  classLevel?: 10 | 12;
  streamId?: string;
  language?: string;
  resourceKind?: 'all' | SearchResourceKind;
}

/**
 * Normalizes both English ASCII and Hindi Devanagari Unicode strings cleanly (NFC)
 * so decomposed diacritics / matras and spacing variations match accurately.
 */
export function normalizeMultilingualQuery(input: string): string {
  return input
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function buildSnippet(text: string, normalizedQuery: string, maxLength = 180): string {
  const clean = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (!normalizedQuery) return clean.slice(0, maxLength);

  const lower = clean.toLowerCase();
  const idx = lower.indexOf(normalizedQuery);
  if (idx === -1) return clean.slice(0, maxLength);

  const start = Math.max(0, idx - 48);
  const end = Math.min(clean.length, idx + normalizedQuery.length + 110);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < clean.length ? '...' : '';
  return `${prefix}${clean.slice(start, end)}${suffix}`;
}

function scoreMatch(fields: Array<{ text: string; weight: number }>, normalizedQuery: string): number {
  if (!normalizedQuery) return 1;
  const tokens = normalizedQuery.split(' ').filter(Boolean);
  let totalScore = 0;

  for (const field of fields) {
    const normField = normalizeMultilingualQuery(field.text);
    if (!normField) continue;
    if (normField === normalizedQuery) {
      totalScore += field.weight * 4;
    } else if (normField.includes(normalizedQuery)) {
      totalScore += field.weight * 2.5;
    } else if (tokens.length > 1 && tokens.every((t) => normField.includes(t))) {
      totalScore += field.weight * 1.5;
    }
  }
  return totalScore;
}

export function searchStudyMaterials(params: {
  subjects: Subject[];
  chapters: Chapter[];
  topics: Topic[];
  notes: StudyNote[];
  pdfDocuments: PdfDocument[];
  questionPapers?: QuestionPaper[];
  filters: SearchFilterOptions;
}): StudyMaterialSearchHit[] {
  const q = normalizeMultilingualQuery(params.filters.query);
  const langFilter = normalizeMultilingualQuery(params.filters.language ?? '');
  const kindFilter = params.filters.resourceKind ?? 'all';

  const subjectById = new Map(params.subjects.map((s) => [s.id, s]));
  const chapterById = new Map(params.chapters.map((c) => [c.id, c]));

  const matchesScope = (item: {
    boardId?: string;
    classLevel?: number;
    streamId?: string;
    language?: string;
  }): boolean => {
    if (params.filters.boardId && item.boardId && item.boardId !== params.filters.boardId) {
      return false;
    }
    if (
      params.filters.classLevel &&
      item.classLevel &&
      Number(item.classLevel) !== params.filters.classLevel
    ) {
      return false;
    }
    if (params.filters.streamId && item.streamId && item.streamId !== params.filters.streamId) {
      return false;
    }
    if (langFilter && langFilter !== 'all') {
      const itemLang = normalizeMultilingualQuery(item.language ?? 'English');
      if (!itemLang.includes(langFilter)) {
        return false;
      }
    }
    return true;
  };

  const hits: StudyMaterialSearchHit[] = [];

  if (kindFilter === 'all' || kindFilter === 'subject') {
    for (const sub of params.subjects) {
      if (!matchesScope({ ...sub, language: sub.medium })) continue;
      const score = scoreMatch(
        [
          { text: sub.name, weight: 5 },
          { text: sub.code, weight: 4 },
          { text: sub.description ?? '', weight: 2 },
        ],
        q
      );
      if (score > 0) {
        hits.push({
          id: sub.id,
          kind: 'subject',
          title: `${sub.code}: ${sub.name}`,
          snippet: buildSnippet(sub.description || `Class ${sub.classLevel} · ${sub.medium}`, q),
          language: sub.medium || 'English',
          boardId: sub.boardId,
          classLevel: sub.classLevel,
          streamId: sub.streamId,
          subjectId: sub.id,
          score,
        });
      }
    }
  }

  if (kindFilter === 'all' || kindFilter === 'chapter') {
    for (const ch of params.chapters) {
      const parentSub = subjectById.get(ch.subjectId);
      const scope = {
        boardId: ch.boardId ?? parentSub?.boardId,
        classLevel: ch.classLevel ?? parentSub?.classLevel,
        streamId: ch.streamId ?? parentSub?.streamId,
        language: parentSub?.medium ?? 'English',
      };
      if (!matchesScope(scope)) continue;
      const score = scoreMatch(
        [
          { text: ch.title, weight: 5 },
          { text: ch.description ?? ch.summary ?? '', weight: 2.5 },
          { text: (ch.learningObjectives ?? []).join(' '), weight: 2 },
        ],
        q
      );
      if (score > 0) {
        hits.push({
          id: ch.id,
          kind: 'chapter',
          title: `Chapter ${ch.chapterNumber}: ${ch.title}`,
          snippet: buildSnippet(ch.description || ch.summary || parentSub?.name || '', q),
          language: scope.language,
          boardId: scope.boardId,
          classLevel: scope.classLevel as 10 | 12 | undefined,
          streamId: scope.streamId,
          subjectId: ch.subjectId,
          chapterId: ch.id,
          score,
        });
      }
    }
  }

  if (kindFilter === 'all' || kindFilter === 'topic') {
    for (const tp of params.topics) {
      const ch = chapterById.get(tp.chapterId);
      const sub = subjectById.get(tp.subjectId ?? ch?.subjectId ?? '');
      const scope = {
        boardId: ch?.boardId ?? sub?.boardId,
        classLevel: ch?.classLevel ?? sub?.classLevel,
        streamId: ch?.streamId ?? sub?.streamId,
        language: sub?.medium ?? 'English',
      };
      if (!matchesScope(scope)) continue;
      const score = scoreMatch(
        [
          { text: tp.title, weight: 5 },
          { text: tp.description ?? '', weight: 2.5 },
        ],
        q
      );
      if (score > 0) {
        hits.push({
          id: tp.id,
          kind: 'topic',
          title: `Topic ${tp.orderIndex}: ${tp.title}`,
          snippet: buildSnippet(tp.description || ch?.title || '', q),
          language: scope.language,
          boardId: scope.boardId,
          classLevel: scope.classLevel as 10 | 12 | undefined,
          streamId: scope.streamId,
          subjectId: sub?.id,
          chapterId: tp.chapterId,
          topicId: tp.id,
          score,
        });
      }
    }
  }

  if (kindFilter === 'all' || kindFilter === 'note' || kindFilter === 'ocr') {
    for (const note of params.notes) {
      if (!matchesScope(note)) continue;
      const titleAndMetaScore = scoreMatch([{ text: note.title, weight: 5 }], q);
      const bodyScore = scoreMatch([{ text: note.contentMarkdown, weight: 3 }], q);
      const total = titleAndMetaScore + bodyScore;
      if (total > 0) {
        const isOcrMatch = kindFilter === 'ocr' || (note.contentType === 'pdf_note' && bodyScore > titleAndMetaScore);
        hits.push({
          id: note.id,
          kind: isOcrMatch && kindFilter === 'ocr' ? 'ocr' : 'note',
          title: note.title,
          snippet: buildSnippet(note.contentMarkdown || 'Attached study document', q),
          language: note.language || 'English',
          boardId: note.boardId,
          classLevel: note.classLevel,
          streamId: note.streamId,
          subjectId: note.subjectId,
          chapterId: note.chapterId,
          topicId: note.topicId || undefined,
          assetId: note.documentAssetId || undefined,
          allowDownload: true,
          score: total,
        });
      }
    }
  }

  if (kindFilter === 'all' || kindFilter === 'pdf' || kindFilter === 'ocr') {
    for (const doc of params.pdfDocuments) {
      if (!matchesScope(doc)) continue;
      const titleScore = scoreMatch(
        [
          { text: doc.title, weight: 5 },
          { text: doc.fileName, weight: 2 },
        ],
        q
      );
      const ocrScore = scoreMatch([{ text: doc.extractedText, weight: 3.5 }], q);
      const total = titleScore + ocrScore;
      if (total > 0) {
        const matchedKind: SearchResourceKind =
          kindFilter === 'ocr' || (q && ocrScore > titleScore && doc.extractedText.trim())
            ? 'ocr'
            : 'pdf';
        hits.push({
          id: doc.id,
          kind: matchedKind,
          title: doc.title,
          snippet: buildSnippet(
            doc.extractedText || `${doc.fileName} (${doc.pageCount} pages)`,
            q
          ),
          language: doc.language || 'English',
          boardId: doc.boardId,
          classLevel: doc.classLevel,
          streamId: doc.streamId,
          subjectId: doc.subjectId,
          chapterId: doc.chapterId || undefined,
          topicId: doc.topicId || undefined,
          assetId: doc.pdfAssetId,
          allowDownload: doc.allowDownload,
          score: total,
        });
      }
    }
  }

  if ((kindFilter === 'all' || kindFilter === 'paper') && params.questionPapers) {
    for (const paper of params.questionPapers) {
      if (!matchesScope(paper)) continue;
      const score = scoreMatch(
        [
          { text: paper.title, weight: 5 },
          { text: String(paper.examYear), weight: 3 },
          { text: paper.fileName, weight: 2 },
        ],
        q
      );
      if (score > 0) {
        hits.push({
          id: paper.id,
          kind: 'paper',
          title: `${paper.examYear} Question Paper: ${paper.title}`,
          snippet: buildSnippet(`${paper.fileName} · ${paper.language}`, q),
          language: paper.language || 'English',
          boardId: paper.boardId,
          classLevel: paper.classLevel,
          streamId: paper.streamId,
          subjectId: paper.subjectId,
          assetId: paper.pdfAssetId,
          allowDownload: true,
          score,
        });
      }
    }
  }

  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
}

export function clampPdfPage(requestedPage: number, totalPages: number): number {
  if (!Number.isFinite(totalPages) || totalPages < 1) return 1;
  const parsed = Math.round(Number(requestedPage) || 1);
  return Math.max(1, Math.min(Math.floor(totalPages), parsed));
}

export function computeReadingProgressPercent(currentPage: number, totalPages: number): number {
  if (!Number.isFinite(totalPages) || totalPages < 1) return 0;
  const safePage = clampPdfPage(currentPage, totalPages);
  return Math.min(100, Math.round((safePage / totalPages) * 100));
}

export function mergeRecentMaterial(
  existing: RecentMaterialEntry[] | undefined,
  entry: RecentMaterialEntry,
  maxItems = 12
): RecentMaterialEntry[] {
  const cleanList = Array.isArray(existing) ? existing : [];
  const deduped = cleanList.filter((item) => item.id !== entry.id);
  return [entry, ...deduped].slice(0, maxItems);
}

export function normalizeOcrPageText(rawText: string): string {
  return rawText
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function combineOcrPagesToMarkdown(pages: OcrPageExtraction[]): string {
  const sorted = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  return sorted
    .map((p) => {
      if (!p.readable) {
        return `## Page ${p.pageNumber}\n[Unreadable or blank page: ${p.note || 'OCR could not extract clear text.'}]`;
      }
      const clean = normalizeOcrPageText(p.text);
      return `## Page ${p.pageNumber}\n${clean || '[No readable text detected on this page.]'}`;
    })
    .join('\n\n')
    .trim();
}

export function formatPdfLoadErrorMessage(
  status: number,
  body: unknown,
  isHtml = false
): string {
  if (isHtml) {
    return `Unable to open PDF (${status}). The file delivery API returned an unexpected HTML page instead of PDF data.`;
  }

  const extracted = extractErrorMessageFromBody(body, '');
  if (extracted) {
    return extracted;
  }

  if (status === 401) {
    return 'Sign in is required to open this restricted PDF, or ask the administrator to set Access Policy to Public.';
  }
  if (status === 403) {
    return 'This PDF is still in draft or restricted. Ask an administrator to publish it before opening.';
  }
  if (status === 404) {
    return 'PDF file was not found in storage. It may need to be re-uploaded.';
  }
  return `Unable to open PDF (${status}). Verify publication or permissions.`;
}

/**
 * Builds the URL to open a PDF in Google Drive or external browser tab.
 * If the resource is already a Google Drive link, uses it directly;
 * otherwise points to the secure /api/files/:assetId endpoint.
 */
export function buildPdfExternalViewUrl(assetId?: string, deliveryUrl?: string): string {
  if (
    deliveryUrl &&
    (deliveryUrl.includes('drive.google.com') || deliveryUrl.includes('docs.google.com'))
  ) {
    return deliveryUrl;
  }
  if (assetId) {
    return `/api/files/${encodeURIComponent(assetId)}`;
  }
  return deliveryUrl || '#';
}


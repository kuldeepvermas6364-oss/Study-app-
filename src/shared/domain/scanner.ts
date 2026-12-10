/**
 * Pure Domain Logic for Smart Camera Scanner, Pre-OCR Quality Inspection,
 * Multi-Page Text Assembly, Blind-Accessible Speech Formatting & Saved Scan Search.
 */

import type { AiLanguage } from '../types/ai.ts';
import type {
  SavedScanDocument,
  ScanCaptureCategory,
  ScannedPageOcrResult,
  ScanQualityIssue,
  ScanQualityMetrics,
  ScanQualityReport,
} from '../types/scanner.ts';

export const DEFAULT_IMAGE_TRANSFORM = {
  rotationDeg: 0 as const,
  brightness: 100,
  contrast: 100,
  cropRect: {
    xPct: 0,
    yPct: 0,
    wPct: 100,
    hPct: 100,
  },
};

export const SCAN_CATEGORY_LABELS: Record<ScanCaptureCategory, string> = {
  textbook_page: 'Textbook Page',
  handwritten_notes: 'Handwritten Notes',
  printed_question: 'Printed Question',
  diagram: 'Diagram / Figure',
  math_problem: 'Mathematics Problem',
  chemistry_equation: 'Chemistry Structure / Equation',
  question_paper: 'Question Paper Page',
};

/**
 * Evaluates raw canvas metrics BEFORE sending images to OCR.
 * Honest threshold-based inspection — never pretends an unreadable image is sharp or well-lit.
 */
export function analyzeImageQualityMetrics(metrics: ScanQualityMetrics): ScanQualityReport {
  const issues: ScanQualityIssue[] = [];
  const width = Math.max(1, metrics.width);
  const height = Math.max(1, metrics.height);
  const minEdge = Math.min(width, height);
  const maxEdge = Math.max(width, height);

  if (minEdge < 420 || maxEdge < 640) {
    issues.push({
      code: 'low_resolution',
      severity: minEdge < 280 ? 'blocking' : 'warning',
      message: `Image resolution is low (${width}x${height}px).`,
      guidance: 'Move closer or use a higher-resolution photo so small letters, subscripts, and signs remain clear.',
    });
  }

  if (metrics.meanBrightness < 55 || metrics.darkPixelRatio > 0.72) {
    issues.push({
      code: 'poor_lighting',
      severity: metrics.meanBrightness < 35 ? 'blocking' : 'warning',
      message: 'Page appears too dark or under-lit.',
      guidance: 'Turn on room lighting or increase Brightness before running OCR.',
    });
  } else if (metrics.meanBrightness > 232 || metrics.brightPixelRatio > 0.78) {
    issues.push({
      code: 'poor_lighting',
      severity: metrics.meanBrightness > 246 ? 'blocking' : 'warning',
      message: 'Strong glare or overexposure may wash out ink.',
      guidance: 'Avoid direct flash reflection on glossy paper or lower Brightness slightly.',
    });
  }

  if (metrics.blurVariance < 22) {
    issues.push({
      code: 'blurry',
      severity: metrics.blurVariance < 10 ? 'blocking' : 'warning',
      message: 'Image looks blurry or out of focus.',
      guidance: 'Hold the device steady until text edges sharpen and retake if words look smudged.',
    });
  }

  if (metrics.edgeContentRatio > 0.34) {
    issues.push({
      code: 'cropped_edges',
      severity: 'warning',
      message: 'Text or lines appear to touch the outer edges of the frame.',
      guidance: 'Step back slightly so all margins and question numbers stay inside the crop box.',
    });
  }

  if (width > height * 1.45) {
    issues.push({
      code: 'rotated_page',
      severity: 'warning',
      message: 'Image is wider than tall; a vertical page may be sideways.',
      guidance: 'Use Rotate (-90° / +90°) if the page text reads sideways.',
    });
  }

  if (typeof metrics.verticalInkBalance === 'number' && metrics.verticalInkBalance > 0.72 && width >= height * 1.1) {
    issues.push({
      code: 'possible_multiple_pages',
      severity: 'warning',
      message: 'Possible two-page spread detected in a single frame.',
      guidance: 'Crop one page at a time or capture pages separately for cleaner reading order.',
    });
  }

  const hasBlocking = issues.some((i) => i.severity === 'blocking');
  const overallStatus: ScanQualityReport['overallStatus'] = hasBlocking
    ? 'poor'
    : issues.length > 0
    ? 'fair'
    : 'good';

  const summary =
    issues.length === 0
      ? `Clear lighting and sharpness (${width}x${height}px). Ready for OCR.`
      : `${issues.length} quality check ${issues.length === 1 ? 'note' : 'notes'}: ${issues
          .map((i) => i.message)
          .join(' ')}`;

  return {
    overallStatus,
    recommendedProceed: !hasBlocking,
    issues,
    summary,
  };
}

/**
 * Combines multi-page OCR outputs strictly in pageNumber order while keeping
 * original OCR text and student-corrected text cleanly separated.
 * Preserves earlier successful pages even if one page is unreadable or fails.
 */
export function combineScannedPagesText(pages: ScannedPageOcrResult[]): {
  combinedOriginalText: string;
  combinedCorrectedText: string;
  completedPages: number;
  failedOrUnreadablePages: number[];
} {
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const originalBlocks: string[] = [];
  const correctedBlocks: string[] = [];
  const failedOrUnreadablePages: number[] = [];
  let completedPages = 0;

  for (const page of ordered) {
    if (page.status === 'failed' || page.status === 'unreadable' || !page.readable) {
      failedOrUnreadablePages.push(page.pageNumber);
      const notice =
        page.unreadableReason ||
        page.errorMessage ||
        'This page could not be read reliably. Please retake or edit text manually.';
      originalBlocks.push(`--- Page ${page.pageNumber} (${page.status.toUpperCase()}) ---\n[Unreadable / Incomplete: ${notice}]`);
      if (page.correctedText.trim()) {
        correctedBlocks.push(`--- Page ${page.pageNumber} ---\n${page.correctedText.trim()}`);
      } else {
        correctedBlocks.push(`--- Page ${page.pageNumber} (${page.status.toUpperCase()}) ---\n[Pending manual check or retake: ${notice}]`);
      }
      continue;
    }

    completedPages += 1;
    const orig = page.originalExtractedText.trim();
    const corr = (page.correctedText || page.originalExtractedText).trim();
    if (orig) {
      originalBlocks.push(`--- Page ${page.pageNumber} ---\n${orig}`);
    }
    if (corr) {
      correctedBlocks.push(`--- Page ${page.pageNumber} ---\n${corr}`);
    }
  }

  return {
    combinedOriginalText: originalBlocks.join('\n\n'),
    combinedCorrectedText: correctedBlocks.join('\n\n'),
    completedPages,
    failedOrUnreadablePages,
  };
}

/**
 * Builds structured, blind/low-vision friendly spoken reading scripts (English & Hindi)
 * covering content kind, heading, labels, diagram structure, relationships, math/chemistry formulas,
 * and honest limitations.
 */
export function buildAccessibleScanSpeechScript(
  page: Pick<
    ScannedPageOcrResult,
    | 'pageNumber'
    | 'readable'
    | 'contentKind'
    | 'correctedText'
    | 'originalExtractedText'
    | 'accessibleImageDescription'
    | 'diagramComponents'
    | 'diagramRelationships'
    | 'formulasAndEquations'
    | 'stepByStepSolution'
    | 'finalAnswer'
    | 'examImportantPoints'
    | 'limitationsNote'
    | 'unreadableReason'
  >,
  language: AiLanguage = 'en'
): string {
  const isHi = language === 'hi';
  if (!page.readable) {
    return isHi
      ? `पृष्ठ ${page.pageNumber} स्पष्ट रूप से पढ़ने योग्य नहीं है। कारण: ${
          page.unreadableReason || 'चित्र धुंधला या अपूर्ण है।'
        } कृपया बेहतर रोशनी में दोबारा फोटो लें।`
      : `Page ${page.pageNumber} could not be read clearly. Reason: ${
          page.unreadableReason || 'The image appears blurry, cropped, or illegible.'
        } Please retake with steadier focus and clearer lighting.`;
  }

  const sections: string[] = [];
  sections.push(
    isHi
      ? `पृष्ठ ${page.pageNumber} विवरण। सामग्री प्रकार: ${page.contentKind.replace(/_/g, ' ')}।`
      : `Page ${page.pageNumber} visual summary. Content type: ${page.contentKind.replace(/_/g, ' ')}.`
  );

  if (page.accessibleImageDescription.trim()) {
    sections.push(
      isHi
        ? `चित्र का सुलभ वर्णन: ${page.accessibleImageDescription.trim()}`
        : `Accessible image description: ${page.accessibleImageDescription.trim()}`
    );
  }

  const textBody = (page.correctedText || page.originalExtractedText).trim();
  if (textBody) {
    sections.push(isHi ? `पढ़ा गया पाठ: ${textBody}` : `Extracted text: ${textBody}`);
  }

  if (page.diagramComponents.length > 0) {
    sections.push(
      isHi
        ? `चित्र के भाग और लेबल: ${page.diagramComponents.join(', ')}।`
        : `Diagram components and labels: ${page.diagramComponents.join(', ')}.`
    );
  }

  if (page.diagramRelationships.length > 0) {
    sections.push(
      isHi
        ? `भागों के बीच संबंध: ${page.diagramRelationships.join(' ')}`
        : `Spatial relationships in the diagram: ${page.diagramRelationships.join(' ')}`
    );
  }

  if (page.formulasAndEquations.length > 0) {
    sections.push(
      isHi
        ? `सूत्र और समीकरण: ${page.formulasAndEquations.join('; ')}।`
        : `Formulas and equations: ${page.formulasAndEquations.join('; ')}.`
    );
  }

  if (page.stepByStepSolution.length > 0) {
    sections.push(
      isHi
        ? `चरण-दर-चरण समाधान: ${page.stepByStepSolution.join(' ')}`
        : `Step-by-step explanation: ${page.stepByStepSolution.join(' ')}`
    );
  }

  if (page.finalAnswer?.trim()) {
    sections.push(
      isHi ? `अंतिम उत्तर: ${page.finalAnswer.trim()}` : `Final answer: ${page.finalAnswer.trim()}`
    );
  }

  if (page.examImportantPoints.length > 0) {
    sections.push(
      isHi
        ? `परीक्षा के लिए मुख्य बिंदु: ${page.examImportantPoints.join(' ')}`
        : `Key exam takeaways: ${page.examImportantPoints.join(' ')}`
    );
  }

  if (page.limitationsNote?.trim()) {
    sections.push(
      isHi
        ? `सीमा या अस्पष्ट भाग की सूचना: ${page.limitationsNote.trim()}`
        : `Clarity notice: ${page.limitationsNote.trim()}`
    );
  }

  return sections.join('\n\n');
}

/**
 * Searches and organizes saved scans by subject, chapter, and multilingual text.
 */
export function filterSavedScans(
  scans: SavedScanDocument[],
  filters: {
    query?: string;
    subjectId?: string;
    chapterId?: string;
  }
): SavedScanDocument[] {
  const q = (filters.query ?? '').trim().toLowerCase();
  return scans
    .filter((scan) => {
      if (filters.subjectId && scan.subjectId !== filters.subjectId) return false;
      if (filters.chapterId && scan.chapterId !== filters.chapterId) return false;
      if (!q) return true;
      const haystack = [
        scan.title,
        scan.subjectName,
        scan.chapterTitle,
        scan.inferredSubject,
        scan.inferredChapter,
        scan.combinedCorrectedText,
        scan.combinedOriginalText,
        scan.aiExplanationMarkdown,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

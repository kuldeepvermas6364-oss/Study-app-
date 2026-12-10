import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeImageQualityMetrics,
  buildAccessibleScanSpeechScript,
  combineScannedPagesText,
  filterSavedScans,
} from './scanner.ts';
import type { SavedScanDocument, ScannedPageOcrResult } from '../types/scanner.ts';

test('analyzeImageQualityMetrics detects blur, dark lighting, glare, cropped edges, low res, rotation, and 2-page spreads', () => {
  const clean = analyzeImageQualityMetrics({
    width: 1200,
    height: 1600,
    meanBrightness: 145,
    darkPixelRatio: 0.08,
    brightPixelRatio: 0.05,
    blurVariance: 68,
    edgeContentRatio: 0.05,
    verticalInkBalance: 0.2,
  });
  assert.equal(clean.overallStatus, 'good');
  assert.equal(clean.recommendedProceed, true);
  assert.equal(clean.issues.length, 0);

  const problematic = analyzeImageQualityMetrics({
    width: 500,
    height: 260,
    meanBrightness: 30,
    darkPixelRatio: 0.8,
    brightPixelRatio: 0.01,
    blurVariance: 7,
    edgeContentRatio: 0.42,
    verticalInkBalance: 0.85,
  });
  assert.equal(problematic.overallStatus, 'poor');
  assert.equal(problematic.recommendedProceed, false);
  const codes = problematic.issues.map((i) => i.code);
  assert.ok(codes.includes('low_resolution'));
  assert.ok(codes.includes('poor_lighting'));
  assert.ok(codes.includes('blurry'));
  assert.ok(codes.includes('cropped_edges'));
  assert.ok(codes.includes('rotated_page'));
  assert.ok(codes.includes('possible_multiple_pages'));
});

test('combineScannedPagesText preserves page order, keeps original vs corrected text separate, and preserves earlier pages when a later page fails', () => {
  const pages: ScannedPageOcrResult[] = [
    {
      pageNumber: 2,
      status: 'failed',
      readable: false,
      detectedLanguage: 'English',
      contentKind: 'printed_text',
      confidenceScore: 0,
      originalExtractedText: '',
      correctedText: '',
      accessibleImageDescription: '',
      diagramComponents: [],
      diagramRelationships: [],
      formulasAndEquations: [],
      stepByStepSolution: [],
      examImportantPoints: [],
      errorMessage: 'Network interrupted on page 2',
      spokenScript: '',
    },
    {
      pageNumber: 1,
      status: 'completed',
      readable: true,
      detectedLanguage: 'Bilingual',
      contentKind: 'physics' as unknown as ScannedPageOcrResult['contentKind'],
      confidenceScore: 93,
      originalExtractedText: 'Ohm ka niyam: V = IR',
      correctedText: 'ओम का नियम (Ohm Law): V = I × R',
      accessibleImageDescription: 'Circuit showing resistor and ammeter.',
      diagramComponents: ['Battery', 'Resistor R'],
      diagramRelationships: ['Battery drives current I through Resistor R.'],
      formulasAndEquations: ['V = I * R'],
      stepByStepSolution: [],
      examImportantPoints: ['Linear V-I graph indicates ohmic conductor.'],
      spokenScript: '',
    },
  ];

  const combined = combineScannedPagesText(pages);
  assert.equal(combined.completedPages, 1);
  assert.deepEqual(combined.failedOrUnreadablePages, [2]);
  assert.ok(combined.combinedOriginalText.indexOf('Page 1') < combined.combinedOriginalText.indexOf('Page 2'));
  assert.ok(combined.combinedOriginalText.includes('Ohm ka niyam: V = IR'));
  assert.ok(combined.combinedCorrectedText.includes('ओम का नियम (Ohm Law): V = I × R'));
  assert.ok(combined.combinedCorrectedText.includes('Network interrupted on page 2'));
});

test('buildAccessibleScanSpeechScript builds structured English & Hindi explanations for blind learners and honest unreadable messages', () => {
  const scriptEn = buildAccessibleScanSpeechScript(
    {
      pageNumber: 1,
      readable: true,
      contentKind: 'diagram',
      originalExtractedText: 'Human Heart',
      correctedText: 'Human Heart Diagram',
      accessibleImageDescription: 'Four chambers divided into left and right halves.',
      diagramComponents: ['Left Atrium', 'Right Ventricle', 'Aorta'],
      diagramRelationships: ['Left ventricle pumps oxygenated blood into the Aorta.'],
      formulasAndEquations: [],
      stepByStepSolution: [],
      examImportantPoints: ['Double circulation prevents mixing of oxygenated and deoxygenated blood.'],
      limitationsNote: 'One capillary label near bottom margin is slightly faded.',
    },
    'en'
  );
  assert.ok(scriptEn.includes('Diagram components and labels: Left Atrium, Right Ventricle, Aorta.'));
  assert.ok(scriptEn.includes('Clarity notice: One capillary label'));

  const unreadableHi = buildAccessibleScanSpeechScript(
    {
      pageNumber: 3,
      readable: false,
      contentKind: 'handwritten_notes',
      originalExtractedText: '',
      correctedText: '',
      accessibleImageDescription: '',
      diagramComponents: [],
      diagramRelationships: [],
      formulasAndEquations: [],
      stepByStepSolution: [],
      examImportantPoints: [],
      unreadableReason: 'कम रोशनी के कारण लिखावट धुंधली है।',
    },
    'hi'
  );
  assert.ok(unreadableHi.includes('पृष्ठ 3 स्पष्ट रूप से पढ़ने योग्य नहीं है'));
  assert.ok(unreadableHi.includes('कम रोशनी'));
});

test('filterSavedScans searches English/Hindi OCR text and filters by subject', () => {
  const scans: SavedScanDocument[] = [
    {
      id: 'scan-1',
      studentId: 'stu-1',
      title: 'Electrostatics Derivation',
      boardId: 'board-cbse',
      classLevel: 12,
      subjectId: 'sub-phy',
      subjectName: 'Physics',
      language: 'en',
      combinedOriginalText: 'Gauss theorem flux integral',
      combinedCorrectedText: 'Gauss Theorem: Phi = q / epsilon_0',
      pages: [],
      reviewStatus: 'private',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    },
    {
      id: 'scan-2',
      studentId: 'stu-1',
      title: 'रासायनिक समीकरण नोट्स',
      boardId: 'board-up',
      classLevel: 10,
      subjectId: 'sub-chem',
      subjectName: 'Chemistry',
      language: 'hi',
      combinedOriginalText: 'Zn + H2SO4 -> ZnSO4 + H2',
      combinedCorrectedText: 'संतुलित समीकरण: Zn + H2SO4 -> ZnSO4 + H2',
      pages: [],
      reviewStatus: 'private',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-03T00:00:00Z',
    },
  ];

  assert.equal(filterSavedScans(scans, { query: 'संतुलित' }).length, 1);
  assert.equal(filterSavedScans(scans, { subjectId: 'sub-phy' })[0].id, 'scan-1');
  assert.equal(filterSavedScans(scans, { query: 'epsilon_0', subjectId: 'sub-chem' }).length, 0);
});

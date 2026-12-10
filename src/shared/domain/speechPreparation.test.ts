import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSpokenRepresentation,
  detectSpeechLanguage,
  prepareOcrPagesSpeechSegments,
  prepareSpeechSegments,
  selectBestSpeechVoice,
} from './speechPreparation.ts';

test('preserves Hindi Devanagari characters and converts danda without altering original text', () => {
  const originalHindi = 'स्थिर वैद्युतिकी में आवेश का मात्रक कूलॉम है। इसमें F = k × q₁ × q₂ ÷ r² होता है।';
  assert.equal(detectSpeechLanguage(originalHindi), 'hi-IN');

  const spoken = buildSpokenRepresentation(originalHindi, 'hi-IN');
  assert.ok(spoken.includes('स्थिर वैद्युतिकी में आवेश का मात्रक कूलॉम है.'));
  assert.ok(spoken.includes('गुणा'));
  assert.ok(spoken.includes('वर्ग'));
  assert.ok(!spoken.includes('।'));
  // Original text string remains intact
  assert.ok(originalHindi.includes('।'));
});

test('expands English math, formulas, and chemical symbols cleanly for TTS', () => {
  const formula = 'Coulomb law: F = q₁ × q₂ ÷ r² with H₂O solvent and π constant';
  const spoken = buildSpokenRepresentation(formula, 'en-IN');
  assert.ok(spoken.includes('equals'));
  assert.ok(spoken.includes('multiplied by'));
  assert.ok(spoken.includes('divided by'));
  assert.ok(spoken.includes('squared'));
  assert.ok(spoken.includes('H 2 O'));
  assert.ok(spoken.includes('pi'));
});

test('detects logical blocks and splits long paragraphs into bounded segments', () => {
  const note = [
    '# Electrostatics Overview',
    '',
    '## Key Formula',
    '',
    'E = F ÷ q',
    '',
    '| Quantity | Unit |',
    '| Charge | Coulomb |',
    '',
    'First sentence explains electric charge conservation. Second sentence explains quantization. Third sentence explains superposition principle across discrete charges in vacuum.',
  ].join('\n');

  const segments = prepareSpeechSegments(note, {
    preferredLang: 'en-IN',
    maxCharsPerSegment: 140,
  });

  assert.ok(segments.length >= 4);
  assert.equal(segments[0].kind, 'title');
  assert.ok(segments.some((s) => s.kind === 'table' && s.spokenText.includes('Table:')));
  assert.ok(segments.some((s) => s.kind === 'math'));
  segments.forEach((seg, idx) => {
    assert.equal(seg.index, idx);
    assert.equal(seg.total, segments.length);
  });
});

test('orders OCR pages by pageNumber and reports unreadable pages honestly without inventing text', () => {
  const segs = prepareOcrPagesSpeechSegments(
    [
      {
        pageNumber: 2,
        text: '',
        language: 'English',
        readable: false,
        note: 'Page 2 scan is too blurry for automated OCR.',
      },
      {
        pageNumber: 1,
        text: 'Gauss law links electric flux to enclosed charge.',
        language: 'English',
        readable: true,
      },
    ],
    '',
    { title: 'Physics Chapter 1 Scan', preferredLang: 'en-IN' }
  );

  assert.ok(segs[0].kind === 'title');
  assert.equal(segs[1].pageNumber, 1);
  assert.ok(segs.some((s) => s.kind === 'unreadable_page' && s.pageNumber === 2));
});

test('selectBestSpeechVoice provides explicit graceful fallback when Hindi voice is absent', () => {
  const englishOnlyVoices = [
    { name: 'Google UK English Female', lang: 'en-GB' },
    { name: 'Google US English', lang: 'en-US' },
  ];
  const resolved = selectBestSpeechVoice(englishOnlyVoices, 'hi-IN');
  assert.equal(resolved.fallbackUsed, true);
  assert.equal(resolved.selectedVoiceName, 'Google UK English Female');
  assert.ok(resolved.notice.includes('No Hindi (hi-IN) TTS voice'));

  const bilingualVoices = [
    ...englishOnlyVoices,
    { name: 'Google हिन्दी', lang: 'hi-IN' },
  ];
  const hiResolved = selectBestSpeechVoice(bilingualVoices, 'hi-IN');
  assert.equal(hiResolved.fallbackUsed, false);
  assert.equal(hiResolved.selectedVoiceName, 'Google हिन्दी');
});

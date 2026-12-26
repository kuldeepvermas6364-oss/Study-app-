import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FREE_TIER_GEMINI_MCQ_MODELS,
  getMcqGeminiApiKey,
  isDedicatedPersonalMcqKeyConfigured,
  isMcqGeminiConfigured,
  isMcqTaskForTeacher,
  mapPersonalGeminiMcqError,
  shouldUsePersonalGeminiForTeacher,
} from './personalMcqGeminiService.ts';

test('getMcqGeminiApiKey prioritizes MY_PERSONAL_AI over GEMINI_API_KEY', () => {
  const prevPersonal = process.env.MY_PERSONAL_AI;
  const prevGemini = process.env.GEMINI_API_KEY;

  try {
    process.env.MY_PERSONAL_AI = '  personal-key-123  ';
    process.env.GEMINI_API_KEY = 'general-key-456';
    assert.equal(getMcqGeminiApiKey(), 'personal-key-123');
    assert.equal(isDedicatedPersonalMcqKeyConfigured(), true);
    assert.equal(isMcqGeminiConfigured(), true);

    delete process.env.MY_PERSONAL_AI;
    assert.equal(getMcqGeminiApiKey(), 'general-key-456');
    assert.equal(isDedicatedPersonalMcqKeyConfigured(), false);
    assert.equal(isMcqGeminiConfigured(), true);

    delete process.env.GEMINI_API_KEY;
    assert.equal(getMcqGeminiApiKey(), null);
    assert.equal(isMcqGeminiConfigured(), false);
  } finally {
    if (prevPersonal === undefined) delete process.env.MY_PERSONAL_AI;
    else process.env.MY_PERSONAL_AI = prevPersonal;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
  }
});

test('FREE_TIER_GEMINI_MCQ_MODELS uses strictly free-tier Gemini models', () => {
  const paidOnlyModels = new Set([
    'gemini-4-neon',
    'gemini-4-carbon',
    'gemini-4-neon-deep-research',
    'gemini-3.5-pro-preview',
    'gemini-3-pro-preview',
    'gemini-2.5-pro',
    'gemini-3.1-pro-preview',
  ]);

  assert.ok(FREE_TIER_GEMINI_MCQ_MODELS.length >= 2);
  for (const model of FREE_TIER_GEMINI_MCQ_MODELS) {
    assert.equal(paidOnlyModels.has(model), false, `Unexpected paid-only model: ${model}`);
  }
  assert.ok(FREE_TIER_GEMINI_MCQ_MODELS.includes('gemini-helium'));
  assert.ok(FREE_TIER_GEMINI_MCQ_MODELS.includes('gemini-3.5-flash-lite'));
});

test('isMcqTaskForTeacher identifies MCQ generation and MCQ explanation tasks accurately', () => {
  assert.equal(
    isMcqTaskForTeacher({ toolMode: 'practice_generator', practiceType: 'mcq' }),
    true
  );
  assert.equal(
    isMcqTaskForTeacher({ toolMode: 'practice_generator' }),
    true
  );
  assert.equal(
    isMcqTaskForTeacher({ toolMode: 'practice_generator', practiceType: 'short' }),
    false
  );
  assert.equal(
    isMcqTaskForTeacher({ toolMode: 'question_explainer', hasMcqOptions: true }),
    true
  );
  assert.equal(
    isMcqTaskForTeacher({ toolMode: 'question_explainer', hasMcqOptions: false }),
    false
  );
  assert.equal(isMcqTaskForTeacher({ toolMode: 'notes_generator' }), false);
  assert.equal(isMcqTaskForTeacher({ toolMode: 'doubt_solver' }), false);
  assert.equal(isMcqTaskForTeacher({ toolMode: 'concept_explainer' }), false);
});

test('mapPersonalGeminiMcqError maps invalid key and quota errors to structured status codes', () => {
  const authErr = mapPersonalGeminiMcqError(new Error('401 API_KEY_INVALID'));
  assert.equal(authErr.statusCode, 401);
  assert.equal(authErr.code, 'AI_KEY_INVALID');

  const quotaErr = mapPersonalGeminiMcqError(new Error('429 RESOURCE_EXHAUSTED'));
  assert.equal(quotaErr.statusCode, 429);
  assert.equal(quotaErr.code, 'AI_RATE_LIMIT');

  const timeoutErr = mapPersonalGeminiMcqError(new Error('TIMEOUT exceeded'));
  assert.equal(timeoutErr.statusCode, 504);
  assert.equal(timeoutErr.code, 'AI_TIMEOUT');
});

test('shouldUsePersonalGeminiForTeacher routes PDF Study Tools and cropped image doubts directly to MY_PERSONAL_AI', () => {
  assert.equal(
    shouldUsePersonalGeminiForTeacher({
      toolMode: 'doubt_solver',
      hasImage: true,
      sourceContext: 'pdf_study_sheet',
    }),
    true
  );
  assert.equal(
    shouldUsePersonalGeminiForTeacher({
      toolMode: 'notes_generator',
      sourceContext: 'pdf_study_sheet',
    }),
    true
  );
  assert.equal(
    shouldUsePersonalGeminiForTeacher({
      toolMode: 'doubt_solver',
      hasImage: true,
    }),
    true
  );
  assert.equal(
    shouldUsePersonalGeminiForTeacher({
      toolMode: 'chat',
      hasImage: false,
      sourceContext: 'study_assistant',
    }),
    false
  );
});

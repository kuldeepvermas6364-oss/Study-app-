import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FREE_TIER_GEMINI_MCQ_MODELS,
  getMcqGeminiApiKey,
  getMcqGeminiKeyCandidates,
  isDedicatedPersonalMcqKeyConfigured,
  isMcqGeminiConfigured,
  isMcqTaskForTeacher,
  mapPersonalGeminiMcqError,
  sanitizeGeminiApiKey,
  shouldUsePersonalGeminiForTeacher,
} from './personalMcqGeminiService.ts';

test('sanitizeGeminiApiKey strips quotes, whitespace, and Bearer prefix', () => {
  assert.equal(sanitizeGeminiApiKey('  "AIzaSyTest123456"  '), 'AIzaSyTest123456');
  assert.equal(sanitizeGeminiApiKey("'AIzaSySingleQuoted'"), 'AIzaSySingleQuoted');
  assert.equal(sanitizeGeminiApiKey('Bearer AIzaSyBearerKey\n'), 'AIzaSyBearerKey');
  assert.equal(sanitizeGeminiApiKey('   '), '');
  assert.equal(sanitizeGeminiApiKey(undefined), '');
});

test('getMcqGeminiApiKey and getMcqGeminiKeyCandidates prioritize MY_PERSONAL_AI over GEMINI_API_KEY', () => {
  const prevPersonal = process.env.MY_PERSONAL_AI;
  const prevGemini = process.env.GEMINI_API_KEY;

  try {
    process.env.MY_PERSONAL_AI = '  "personal-key-123"  ';
    process.env.GEMINI_API_KEY = 'general-key-456';
    assert.equal(getMcqGeminiApiKey(), 'personal-key-123');
    assert.equal(isDedicatedPersonalMcqKeyConfigured(), true);
    assert.equal(isMcqGeminiConfigured(), true);
    assert.deepEqual(getMcqGeminiKeyCandidates(), [
      { apiKey: 'personal-key-123', source: 'MY_PERSONAL_AI' },
      { apiKey: 'general-key-456', source: 'GEMINI_API_KEY' },
    ]);

    delete process.env.MY_PERSONAL_AI;
    assert.equal(getMcqGeminiApiKey(), 'general-key-456');
    assert.equal(isDedicatedPersonalMcqKeyConfigured(), false);
    assert.equal(isMcqGeminiConfigured(), true);
    assert.deepEqual(getMcqGeminiKeyCandidates(), [
      { apiKey: 'general-key-456', source: 'GEMINI_API_KEY' },
    ]);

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

test('mapPersonalGeminiMcqError distinguishes API_KEY_INVALID from 403 free-tier/permission errors and redacts keys', () => {
  const authErr = mapPersonalGeminiMcqError(new Error('401 API_KEY_INVALID'), 'MY_PERSONAL_AI');
  assert.equal(authErr.statusCode, 401);
  assert.equal(authErr.code, 'AI_KEY_INVALID');

  const freeTierErr = mapPersonalGeminiMcqError(
    new Error('403 The Gemini API free tier is not available for this project.'),
    'MY_PERSONAL_AI'
  );
  assert.equal(freeTierErr.statusCode, 403);
  assert.equal(freeTierErr.code, 'AI_FREE_TIER_UNAVAILABLE');

  const refererErr = mapPersonalGeminiMcqError(
    new Error('403 PERMISSION_DENIED: Requests from referer <empty> are blocked for key AIzaSySecretKey123456'),
    'MY_PERSONAL_AI'
  );
  assert.equal(refererErr.statusCode, 403);
  assert.equal(refererErr.code, 'AI_PERMISSION_DENIED');
  assert.equal(refererErr.message.includes('AIzaSySecretKey123456'), false);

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

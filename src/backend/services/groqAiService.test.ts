import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  AiConfigurationMissingError,
  AiProviderRequestError,
  callGroqChatCompletion,
  DEFAULT_GROQ_TEXT_MODEL,
  DEFAULT_GROQ_VISION_MODEL,
  extractJsonObjectFromText,
  getActiveGroqModel,
  getGroqStatus,
  isGroqConfigured,
  testGroqConnection,
} from './groqAiService.ts';

const ORIGINAL_ENV = {
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  GROQ_MODEL: process.env.GROQ_MODEL,
  GROQ_VISION_MODEL: process.env.GROQ_VISION_MODEL,
};

function restoreEnv(key: keyof typeof ORIGINAL_ENV) {
  const val = ORIGINAL_ENV[key];
  if (val === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = val;
  }
}

afterEach(() => {
  restoreEnv('GROQ_API_KEY');
  restoreEnv('GROQ_MODEL');
  restoreEnv('GROQ_VISION_MODEL');
});

describe('groqAiService', () => {
  it('reports configuration cleanly without exposing GROQ_API_KEY', () => {
    delete process.env.GROQ_API_KEY;
    delete process.env.GROQ_MODEL;

    assert.equal(isGroqConfigured(), false);
    const statusOff = getGroqStatus();
    assert.equal(statusOff.configured, false);
    assert.equal(statusOff.activeModel, DEFAULT_GROQ_TEXT_MODEL);
    assert.equal(statusOff.visionModel, DEFAULT_GROQ_VISION_MODEL);

    process.env.GROQ_API_KEY = 'gsk_test_secret_value_12345';
    process.env.GROQ_MODEL = 'llama-3.1-8b-instant';
    assert.equal(isGroqConfigured(), true);
    const statusOn = getGroqStatus();
    assert.equal(statusOn.configured, true);
    assert.equal(statusOn.activeModel, 'llama-3.1-8b-instant');
    assert.equal(JSON.stringify(statusOn).includes('gsk_test_secret_value_12345'), false);
  });

  it('auto-selects vision model for image attachments', () => {
    assert.equal(getActiveGroqModel(undefined, true), DEFAULT_GROQ_VISION_MODEL);
    assert.equal(getActiveGroqModel('llama-3.1-8b-instant', false), 'llama-3.1-8b-instant');
  });

  it('parses direct, fenced markdown, and embedded JSON blocks cleanly', () => {
    assert.deepEqual(extractJsonObjectFromText('{"ok":true,"lang":"hi"}'), { ok: true, lang: 'hi' });
    assert.deepEqual(
      extractJsonObjectFromText('Here is the JSON:\n```json\n{"answerMarkdown":"ओम का नियम (Ohm\'s Law)"}\n```'),
      { answerMarkdown: "ओम का नियम (Ohm's Law)" }
    );
    assert.deepEqual(
      extractJsonObjectFromText('Summary prefix {"readable":true,"extractedMarkdown":"Hello"} suffix'),
      { readable: true, extractedMarkdown: 'Hello' }
    );
    assert.equal(extractJsonObjectFromText('not json at all'), null);
  });

  it('throws AiConfigurationMissingError when GROQ_API_KEY is missing', async () => {
    delete process.env.GROQ_API_KEY;
    await assert.rejects(
      () =>
        callGroqChatCompletion({
          messages: [{ role: 'user', content: 'Explain Ohm law' }],
        }),
      (err: unknown) => err instanceof AiConfigurationMissingError && err.statusCode === 503
    );
  });

  it('completes bilingual Hindi/English requests and parses token usage', async () => {
    process.env.GROQ_API_KEY = 'gsk_test_key_abc';
    let capturedAuthHeader = '';

    const result = await callGroqChatCompletion({
      messages: [{ role: 'user', content: 'ओम का नियम समझाइए' }],
      expectJsonObject: true,
      fetchImpl: async (_url, init) => {
        const headers = (init?.headers ?? {}) as Record<string, string>;
        capturedAuthHeader = headers.Authorization ?? '';
        return new Response(
          JSON.stringify({
            model: 'llama-3.3-70b-versatile',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    answerMarkdown: 'ओम का नियम कहता है कि V = IR।',
                    spokenSummary: 'ओम का नियम वोल्टेज और करंट का संबंध बताता है।',
                  }),
                },
              },
            ],
            usage: {
              prompt_tokens: 42,
              completion_tokens: 38,
              total_tokens: 80,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });

    assert.equal(capturedAuthHeader, 'Bearer gsk_test_key_abc');
    assert.equal(result.model, 'llama-3.3-70b-versatile');
    assert.deepEqual(result.tokenUsage, {
      promptTokens: 42,
      completionTokens: 38,
      totalTokens: 80,
    });
    const parsed = extractJsonObjectFromText(result.rawText);
    assert.equal(parsed?.answerMarkdown, 'ओम का नियम कहता है कि V = IR।');
  });

  it('maps 401 invalid key, 429 rate limit, 404 model unavailable, and timeout errors clearly', async () => {
    process.env.GROQ_API_KEY = 'gsk_bad_key';

    await assert.rejects(
      () =>
        callGroqChatCompletion({
          messages: [{ role: 'user', content: 'Test 401' }],
          fetchImpl: async () =>
            new Response(JSON.stringify({ error: { message: 'Invalid API Key' } }), { status: 401 }),
        }),
      (err: unknown) =>
        err instanceof AiProviderRequestError && err.statusCode === 401 && err.code === 'AI_KEY_INVALID'
    );

    await assert.rejects(
      () =>
        callGroqChatCompletion({
          messages: [{ role: 'user', content: 'Test 429' }],
          fetchImpl: async () =>
            new Response(JSON.stringify({ error: { message: 'Rate limit reached' } }), { status: 429 }),
        }),
      (err: unknown) =>
        err instanceof AiProviderRequestError && err.statusCode === 429 && err.code === 'AI_RATE_LIMIT'
    );

    await assert.rejects(
      () =>
        callGroqChatCompletion({
          messages: [{ role: 'user', content: 'Test 404' }],
          fetchImpl: async () =>
            new Response(
              JSON.stringify({ error: { message: 'model_not_found', code: 'model_not_found' } }),
              { status: 404 }
            ),
        }),
      (err: unknown) =>
        err instanceof AiProviderRequestError &&
        err.statusCode === 400 &&
        err.code === 'AI_MODEL_UNAVAILABLE'
    );

    await assert.rejects(
      () =>
        callGroqChatCompletion({
          messages: [{ role: 'user', content: 'Test timeout' }],
          fetchImpl: async () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            throw abortErr;
          },
        }),
      (err: unknown) =>
        err instanceof AiProviderRequestError && err.statusCode === 504 && err.code === 'AI_TIMEOUT'
    );
  });

  it('deduplicates identical concurrent requests sharing dedupKeySeed', async () => {
    process.env.GROQ_API_KEY = 'gsk_dedup_key';
    let networkCallCount = 0;

    const slowFetch: typeof fetch = async () => {
      networkCallCount += 1;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(
        JSON.stringify({
          model: DEFAULT_GROQ_TEXT_MODEL,
          choices: [{ message: { content: 'Dedup answer' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }),
        { status: 200 }
      );
    };

    const [a, b] = await Promise.all([
      callGroqChatCompletion({
        messages: [{ role: 'user', content: 'Same prompt' }],
        dedupKeySeed: 'student-1:chat:same-prompt',
        fetchImpl: slowFetch,
      }),
      callGroqChatCompletion({
        messages: [{ role: 'user', content: 'Same prompt' }],
        dedupKeySeed: 'student-1:chat:same-prompt',
        fetchImpl: slowFetch,
      }),
    ]);

    assert.equal(networkCallCount, 1);
    assert.equal(a.rawText, 'Dedup answer');
    assert.equal(b.rawText, 'Dedup answer');
  });

  it('tests Groq /models endpoint cleanly', async () => {
    process.env.GROQ_API_KEY = 'gsk_conn_test';
    const okRes = await testGroqConnection(
      'llama-3.3-70b-versatile',
      async () =>
        new Response(
          JSON.stringify({
            data: [
              { id: 'llama-3.3-70b-versatile' },
              { id: 'meta-llama/llama-4-scout-17b-16e-instruct' },
            ],
          }),
          { status: 200 }
        )
    );
    assert.equal(okRes.ok, true);
    assert.equal(okRes.availableModelsCount, 2);
  });

  it('automatically falls back to free llama-3.1-8b-instant when primary text model hits 429 rate limit', async () => {
    process.env.GROQ_API_KEY = 'gsk_fallback_test';
    const attemptedModels: string[] = [];

    const result = await callGroqChatCompletion({
      messages: [{ role: 'user', content: 'Explain Newton second law' }],
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
        attemptedModels.push(body.model ?? '');
        if (body.model === 'llama-3.3-70b-versatile') {
          return new Response(JSON.stringify({ error: { message: 'Rate limit reached' } }), {
            status: 429,
          });
        }
        return new Response(
          JSON.stringify({
            model: 'llama-3.1-8b-instant',
            choices: [{ message: { content: 'F = ma (fallback free model)' } }],
            usage: { prompt_tokens: 15, completion_tokens: 12, total_tokens: 27 },
          }),
          { status: 200 }
        );
      },
    });

    assert.deepEqual(attemptedModels, ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant']);
    assert.equal(result.model, 'llama-3.1-8b-instant');
    assert.equal(result.rawText, 'F = ma (fallback free model)');
  });

  it('discovers active free model from /openai/v1/models when default models are unavailable', async () => {
    process.env.GROQ_API_KEY = 'gsk_discovery_test';
    const attemptedModels: string[] = [];

    const result = await callGroqChatCompletion({
      messages: [{ role: 'user', content: 'Hi' }],
      fetchImpl: async (url, init) => {
        const target = String(url);
        if (target.endsWith('/models')) {
          return new Response(
            JSON.stringify({
              data: [
                { id: 'whisper-large-v3' },
                { id: 'openai/gpt-oss-20b' },
              ],
            }),
            { status: 200 }
          );
        }
        const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
        attemptedModels.push(body.model ?? '');
        if (body.model === 'openai/gpt-oss-20b') {
          return new Response(
            JSON.stringify({
              model: 'openai/gpt-oss-20b',
              choices: [{ message: { content: 'Namaste! Kaise madad kar sakta hoon?' } }],
              usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({ error: { message: 'The model does not exist', code: 'model_not_found' } }),
          { status: 404 }
        );
      },
    });

    assert.deepEqual(attemptedModels, [
      'llama-3.3-70b-versatile',
      'llama-3.1-8b-instant',
      'openai/gpt-oss-20b',
    ]);
    assert.equal(result.model, 'openai/gpt-oss-20b');
    assert.equal(result.rawText, 'Namaste! Kaise madad kar sakta hoon?');
  });
});

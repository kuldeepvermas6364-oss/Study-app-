import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  __resetGroqTelemetryForTests,
  AiConfigurationMissingError,
  AiProviderRequestError,
  callGroqChatCompletion,
  DEFAULT_ADMIN_JARVIS_MODEL,
  DEFAULT_GROQ_TEXT_MODEL,
  DEFAULT_GROQ_VISION_MODEL,
  DEFAULT_GROQ_WHISPER_MODEL,
  extractJsonObjectFromText,
  getActiveAdminJarvisModel,
  getActiveGroqModel,
  getGroqStatus,
  getGroqTelemetrySnapshot,
  isGroqConfigured,
  testGroqConnection,
  transcribeAudioWithGroqWhisper,
} from './groqAiService.ts';

const ORIGINAL_ENV = {
  GROQ_API_KEY: process.env.GROQ_API_KEY,
  GROQ_MODEL: process.env.GROQ_MODEL,
  GROQ_VISION_MODEL: process.env.GROQ_VISION_MODEL,
  GROQ_JARVIS_MODEL: process.env.GROQ_JARVIS_MODEL,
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
  restoreEnv('GROQ_JARVIS_MODEL');
  __resetGroqTelemetryForTests();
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

  it('auto-selects vision model for image attachments and ignores deprecated Groq models', () => {
    assert.equal(getActiveGroqModel(undefined, true), DEFAULT_GROQ_VISION_MODEL);
    assert.equal(getActiveGroqModel('llama-3.1-8b-instant', false), 'llama-3.1-8b-instant');
    assert.equal(
      getActiveGroqModel('meta-llama/llama-4-scout-17b-16e-instruct', false),
      DEFAULT_GROQ_TEXT_MODEL
    );
    assert.equal(
      getActiveGroqModel('meta-llama/llama-4-scout-17b-16e-instruct', true),
      DEFAULT_GROQ_VISION_MODEL
    );
    process.env.GROQ_VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';
    assert.equal(getActiveGroqModel(undefined, true), DEFAULT_GROQ_VISION_MODEL);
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
              { id: 'qwen/qwen3.8-27b' },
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

  it('caps Qwen multimodal requests at 3 images and falls back to live vision model on 404', async () => {
    process.env.GROQ_API_KEY = 'gsk_vision_fallback';
    const attempted: Array<{ model: string; imageCount: number }> = [];

    const result = await callGroqChatCompletion({
      hasVisionAttachment: true,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAA' } },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,BBB' } },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,CCC' } },
            { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,DDD' } },
            { type: 'text', text: 'Solve these questions' },
          ],
        },
      ],
      fetchImpl: async (url, init) => {
        const target = String(url);
        if (target.endsWith('/models')) {
          return new Response(
            JSON.stringify({
              data: [
                { id: 'llama-3.3-70b-versatile', active: true },
                { id: 'meta-models/muse-spark-open', active: true },
              ],
            }),
            { status: 200 }
          );
        }
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          model?: string;
          messages?: Array<{ content?: Array<{ type?: string }> }>;
        };
        const contentArr = body.messages?.[0]?.content ?? [];
        const imageCount = Array.isArray(contentArr)
          ? contentArr.filter((p) => p.type === 'image_url').length
          : 0;
        attempted.push({ model: body.model ?? '', imageCount });

        if (body.model === 'qwen/qwen3.8-27b') {
          return new Response(
            JSON.stringify({ error: { message: 'model_not_found', code: 'model_not_found' } }),
            { status: 404 }
          );
        }
        return new Response(
          JSON.stringify({
            model: 'meta-models/muse-spark-open',
            choices: [{ message: { content: 'Solved visually!' } }],
            usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 },
          }),
          { status: 200 }
        );
      },
    });

    assert.deepEqual(attempted, [
      { model: 'qwen/qwen3.8-27b', imageCount: 3 },
      { model: 'meta-models/muse-spark-open', imageCount: 4 },
    ]);
    assert.equal(result.model, 'meta-models/muse-spark-open');
    assert.equal(result.rawText, 'Solved visually!');
  });

  it('defaults Admin JARVIS brain to openai/gpt-oss-20b, supports custom fallbackModel, and records telemetry', async () => {
    delete process.env.GROQ_JARVIS_MODEL;
    delete process.env.GROQ_MODEL;
    assert.equal(DEFAULT_ADMIN_JARVIS_MODEL, 'openai/gpt-oss-20b');
    assert.equal(getActiveAdminJarvisModel(), 'openai/gpt-oss-20b');
    assert.equal(getActiveAdminJarvisModel('meta-llama/llama-4-scout-17b-16e-instruct'), 'openai/gpt-oss-20b');
    assert.equal(getActiveAdminJarvisModel('llama-3.3-70b-versatile'), 'llama-3.3-70b-versatile');

    process.env.GROQ_API_KEY = 'gsk_jarvis_telemetry';
    __resetGroqTelemetryForTests();

    const attemptedModels: string[] = [];
    const res = await callGroqChatCompletion({
      model: DEFAULT_ADMIN_JARVIS_MODEL,
      fallbackModel: 'qwen/qwen3-32b',
      messages: [{ role: 'user', content: 'Run system check' }],
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
        attemptedModels.push(body.model ?? '');
        if (body.model === DEFAULT_ADMIN_JARVIS_MODEL) {
          return new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), { status: 429 });
        }
        return new Response(
          JSON.stringify({
            model: 'qwen/qwen3-32b',
            choices: [{ message: { content: '{"toolName":"check_system_health"}' } }],
            usage: { prompt_tokens: 30, completion_tokens: 15, total_tokens: 45 },
          }),
          { status: 200 }
        );
      },
    });

    assert.deepEqual(attemptedModels, ['openai/gpt-oss-20b', 'qwen/qwen3-32b']);
    assert.equal(res.model, 'qwen/qwen3-32b');

    const telemetry = getGroqTelemetrySnapshot(DEFAULT_ADMIN_JARVIS_MODEL, 'qwen/qwen3-32b');
    assert.equal(telemetry.configured, true);
    assert.equal(telemetry.activeModel, 'openai/gpt-oss-20b');
    assert.equal(telemetry.fallbackModel, 'qwen/qwen3-32b');
    assert.equal(telemetry.totalRequests, 1);
    assert.equal(telemetry.successfulRequests, 1);
    assert.equal(telemetry.rateLimitCount, 1);
    assert.equal(telemetry.totalTokens, 45);
  });

  it('transcribes bilingual voice audio via Groq Whisper and rejects empty/oversized samples cleanly', async () => {
    process.env.GROQ_API_KEY = 'gsk_whisper_test';
    __resetGroqTelemetryForTests();

    await assert.rejects(
      () =>
        transcribeAudioWithGroqWhisper({
          audioBuffer: Buffer.from('tiny'),
          mimeType: 'audio/webm',
        }),
      (err: unknown) => err instanceof AiProviderRequestError && err.code === 'AI_AUDIO_EMPTY'
    );

    let capturedUrl = '';
    const sampleBuf = Buffer.alloc(512, 7);
    const out = await transcribeAudioWithGroqWhisper({
      audioBuffer: sampleBuf,
      mimeType: 'audio/webm;codecs=opus',
      languageHint: 'hi',
      fetchImpl: async (url) => {
        capturedUrl = String(url);
        return new Response(
          JSON.stringify({ text: 'Class 12 Physics notes organize karo' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      },
    });

    assert.ok(capturedUrl.includes('/audio/transcriptions'));
    assert.equal(out.model, DEFAULT_GROQ_WHISPER_MODEL);
    assert.equal(out.text, 'Class 12 Physics notes organize karo');

    const telemetry = getGroqTelemetrySnapshot();
    assert.equal(telemetry.voiceTranscriptionsCount, 1);
  });

  it('sends reasoning_effort=low for gpt-oss, strips <think> tags, retries empty reasoning output, and falls back on empty response', async () => {
    process.env.GROQ_API_KEY = 'gsk_reasoning_fix_test';
    __resetGroqTelemetryForTests();

    const payloads: Array<Record<string, unknown>> = [];
    const retryOut = await callGroqChatCompletion({
      model: DEFAULT_ADMIN_JARVIS_MODEL,
      expectJsonObject: true,
      maxTokens: 1100,
      messages: [{ role: 'user', content: 'Namaste friendly chat' }],
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        payloads.push(body);
        if (payloads.length === 1) {
          return new Response(
            JSON.stringify({
              model: DEFAULT_ADMIN_JARVIS_MODEL,
              choices: [{ message: { content: '', reasoning: 'Thinking deeply...' } }],
              usage: { prompt_tokens: 40, completion_tokens: 1100, total_tokens: 1140 },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            model: DEFAULT_ADMIN_JARVIS_MODEL,
            choices: [
              {
                message: {
                  content: '<think>Internal thought</think>{"toolName":"none","replyText":"Bilkul Sir, main ready hoon!"}',
                },
              },
            ],
            usage: { prompt_tokens: 40, completion_tokens: 30, total_tokens: 70 },
          }),
          { status: 200 }
        );
      },
    });

    assert.equal(payloads.length, 2);
    assert.equal(payloads[0]?.reasoning_effort, 'low');
    assert.ok(Number(payloads[0]?.max_tokens) >= 2048);
    assert.ok(Number(payloads[1]?.max_tokens) >= 3072);
    assert.equal(payloads[1]?.response_format, undefined);
    assert.ok(!retryOut.rawText.includes('<think>'));
    assert.ok(retryOut.rawText.includes('Bilkul Sir'));

    // Falls back to llama-3.3-70b-versatile when primary keeps returning empty content
    const fallbackModels: string[] = [];
    const fbOut = await callGroqChatCompletion({
      model: DEFAULT_ADMIN_JARVIS_MODEL,
      messages: [{ role: 'user', content: 'Hello dost' }],
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        fallbackModels.push(String(body.model));
        if (body.model === DEFAULT_ADMIN_JARVIS_MODEL) {
          return new Response(
            JSON.stringify({
              model: DEFAULT_ADMIN_JARVIS_MODEL,
              choices: [{ message: { content: '' } }],
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            model: 'llama-3.3-70b-versatile',
            choices: [{ message: { content: 'Haan Sir, sab badhiya!' } }],
            usage: { prompt_tokens: 10, completion_tokens: 8, total_tokens: 18 },
          }),
          { status: 200 }
        );
      },
    });
    assert.equal(fbOut.model, 'llama-3.3-70b-versatile');
    assert.ok(fallbackModels.includes('llama-3.3-70b-versatile'));
  });
});


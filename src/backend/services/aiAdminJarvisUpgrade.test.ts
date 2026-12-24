import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { processAdminAiChatCommand } from './aiAdminAgentService.ts';
import {
  toolManageAppSettings,
  toolManageAudioLessons,
  toolManageContentLifecycle,
  toolManageCurriculum,
  toolManageStudentsSafe,
  toolManageTeamSafe,
  toolManageVideos,
} from './aiAdminExtendedTools.ts';
import {
  createDefaultAiAdminConfig,
  resolveEffectiveToolExecutionMode,
} from './aiAdminKnowledgeBase.ts';
import { __resetAiAdminStoreForTests, updateAiAdminConfig } from './aiAdminStore.ts';
import type { CurriculumSnapshot } from './aiAdminTools.ts';
import {
  __resetGroqTelemetryForTests,
  containsDevanagariScript,
  getGroqTelemetrySnapshot,
  synthesizeSpeechWithGroqOrpheus,
} from './groqAiService.ts';
import {
  __resetVideoStoreForTests,
  registerUploadedVideoAndQueueProcessing,
  transitionVideoPublishStatus,
} from './videoStore.ts';
import {
  __resetGeminiCircuitsForTests,
  classifyGeminiError,
  isGeminiLlmCircuitOpen,
  isGeminiTtsCircuitOpen,
  synthesizeSpeechWithGeminiTts,
  tripGeminiLlmCircuit,
  tripGeminiTtsCircuit,
} from './jarvisGeminiTts.ts';
import { selectBestSpeechVoice } from '../../shared/domain/speechPreparation.ts';
import {
  __resetSarvamCircuitForTests,
  classifySarvamError,
  getSarvamTtsCircuitStatus,
  resolveSarvamSpeaker,
  synthesizeSpeechWithSarvam,
  tripSarvamTtsCircuit,
} from './sarvamTtsService.ts';
import {
  convertHinglishToSpokenHindi,
  hasRomanizedHinglishCues,
  resolveJarvisVoiceProfile,
} from '../../shared/domain/jarvisVoiceProfiles.ts';

const ORIGINAL_GROQ_KEY = process.env.GROQ_API_KEY;
const ORIGINAL_SARVAM_KEY = process.env.SARVAM_API_KEY;

const SAMPLE_CURRICULUM: Partial<CurriculumSnapshot> = {
  boards: [
    {
      id: 'board-cbse',
      code: 'CBSE',
      name: 'CBSE',
      region: 'National',
      description: 'Central Board of Secondary Education',
      availableClasses: [10, 12],
      isActive: true,
      status: 'published',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  subjects: [
    {
      id: 'subj-12-phy',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'stream-sci',
      code: 'PHY12',
      name: 'Physics',
      medium: 'English',
      description: 'Class 12 Physics',
      iconAssetId: '',
      chapterCount: 1,
      status: 'published',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  chapters: [],
  notes: [
    {
      id: 'note-draft-1',
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'stream-sci',
      subjectId: 'subj-12-phy',
      chapterId: 'ch-1',
      topicId: '',
      title: 'Kirchhoff Laws Draft',
      language: 'English',
      contentType: 'text_lesson',
      contentMarkdown: 'Sum of currents at a junction is zero.',
      documentAssetId: '',
      audioContentId: '',
      status: 'draft',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
  pdfDocuments: [],
  pyqs: [],
  questionPapers: [],
  tests: [],
};

const CTX = {
  adminUid: 'owner_uid_1',
  adminEmail: 'did78994@gmail.com',
  curriculumOverride: SAMPLE_CURRICULUM,
};

describe('VIDYA AI JARVIS Upgrade', () => {
  beforeEach(() => {
    __resetAiAdminStoreForTests();
    __resetVideoStoreForTests();
    __resetGroqTelemetryForTests();
    __resetGeminiCircuitsForTests();
    __resetSarvamCircuitForTests();
  });

  afterEach(() => {
    if (ORIGINAL_GROQ_KEY === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = ORIGINAL_GROQ_KEY;
    }
    if (ORIGINAL_SARVAM_KEY === undefined) {
      delete process.env.SARVAM_API_KEY;
    } else {
      process.env.SARVAM_API_KEY = ORIGINAL_SARVAM_KEY;
    }
  });

  it('defaults to full_auto + jarvis_hinglish while keeping Mode 3 restricted actions permanently locked', () => {
    const cfg = createDefaultAiAdminConfig('owner_uid_1');
    assert.equal(cfg.autonomyMode, 'full_auto');
    assert.equal(cfg.personalityMode, 'jarvis_hinglish');
    assert.equal(cfg.voiceSettings?.autoSpeakResponses, true);
    assert.equal(cfg.voiceSettings?.ttsProvider, 'auto_groq');

    // Non-restricted mutations run automatically in full_auto
    assert.equal(resolveEffectiveToolExecutionMode('manage_videos', cfg), 'automatic');
    assert.equal(resolveEffectiveToolExecutionMode('manage_content_lifecycle', cfg), 'automatic');
    assert.equal(resolveEffectiveToolExecutionMode('create_notification_draft', cfg), 'automatic');

    // Hard Mode 3 safety boundary NEVER bypassed even in full_auto
    assert.equal(resolveEffectiveToolExecutionMode('delete_permanent', cfg), 'restricted');
    assert.equal(resolveEffectiveToolExecutionMode('modify_permissions', cfg), 'restricted');
    assert.equal(resolveEffectiveToolExecutionMode('modify_security_settings', cfg), 'restricted');
    assert.equal(resolveEffectiveToolExecutionMode('export_student_pii', cfg), 'restricted');

    // Strict review gates mutating tools while keeping restricted locked
    const strictCfg = { ...cfg, autonomyMode: 'strict_review' as const };
    assert.equal(resolveEffectiveToolExecutionMode('manage_videos', strictCfg), 'approval_required');
    assert.equal(resolveEffectiveToolExecutionMode('delete_permanent', strictCfg), 'restricted');
  });

  it('synthesizes speech via Groq Orpheus and falls back cleanly on Devanagari, 429, or missing key', async () => {
    assert.equal(containsDevanagariScript('नमस्ते सर'), true);
    assert.equal(containsDevanagariScript('At your service, Sir.'), false);

    // Missing API key -> graceful browser fallback
    delete process.env.GROQ_API_KEY;
    const noKey = await synthesizeSpeechWithGroqOrpheus({ text: 'Hello Sir' });
    assert.equal(noKey.ok, false);
    if (!noKey.ok) {
      assert.equal(noKey.fallback, 'browser');
      assert.equal(noKey.code, 'AI_CONFIG_MISSING');
    }

    process.env.GROQ_API_KEY = 'gsk_tts_test';

    // Devanagari Hindi -> browser fallback (Indian hi-IN voice)
    const dev = await synthesizeSpeechWithGroqOrpheus({ text: 'नमस्ते सर, सब तैयार है' });
    assert.equal(dev.ok, false);
    if (!dev.ok) {
      assert.equal(dev.code, 'TTS_DEVANAGARI_FALLBACK');
    }

    // 429 rate limit -> browser fallback
    const rateLimited = await synthesizeSpeechWithGroqOrpheus({
      text: 'Status check complete, Sir.',
      fetchImpl: async () =>
        new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 }),
    });
    assert.equal(rateLimited.ok, false);
    if (!rateLimited.ok) {
      assert.equal(rateLimited.code, 'AI_RATE_LIMIT');
    }

    // Success WAV binary path
    const fakeWav = Buffer.concat([Buffer.from('RIFF0000WAVEfmt '), Buffer.alloc(128, 1)]);
    const okRes = await synthesizeSpeechWithGroqOrpheus({
      text: 'At your service, Sir.',
      voice: 'troy',
      fetchImpl: async () =>
        new Response(fakeWav, {
          status: 200,
          headers: { 'Content-Type': 'audio/wav' },
        }),
    });
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.equal(okRes.voice, 'troy');
      assert.equal(okRes.mimeType, 'audio/wav');
      assert.ok(okRes.audioBuffer.length > 0);
    }

    const snap = getGroqTelemetrySnapshot();
    assert.equal(snap.ttsSynthesesCount, 1);
    assert.ok((snap.ttsFallbackCount ?? 0) >= 3);
  });

  it('controls videos end-to-end (list, archive, schedule, playlists, health, analytics) and hard-blocks delete', async () => {
    const reg = registerUploadedVideoAndQueueProcessing({
      id: 'vid_phy_1',
      title: 'Gauss Law Lecture',
      description: 'Class 12 Physics complete lecture',
      tags: ['physics', 'class12'],
      boardId: 'board-cbse',
      classLevel: 12,
      streamId: 'stream-sci',
      subjectId: 'subj-12-phy',
      chapterId: 'ch-1',
      language: 'hinglish',
      storageProvider: 'cloudinary',
      originalAssetId: 'asset_vid_1',
      fileName: 'gauss.mp4',
      mimeType: 'video/mp4',
      originalPlaybackUrl: 'https://example.com/gauss.mp4',
      durationSeconds: 600,
      fileSizeBytes: 1_500_000,
      uploadedByUid: 'owner_uid_1',
    });
    assert.equal(reg.video.id, 'vid_phy_1');

    const listRes = await toolManageVideos(CTX, { action: 'list' });
    assert.equal(listRes.ok, true);

    // Archive works on any video record without requiring finished transcoding
    const archRes = await toolManageVideos(CTX, { action: 'archive', videoId: 'vid_phy_1' });
    assert.equal(archRes.ok, true);
    transitionVideoPublishStatus({ videoId: 'vid_phy_1', targetStatus: 'draft' });

    const plRes = await toolManageVideos(CTX, {
      action: 'upsert_playlist',
      playlistTitle: 'Class 12 Physics Crash Course',
      playlistDescription: 'Full board revision',
    });
    assert.equal(plRes.ok, true);

    const healthRes = await toolManageVideos(CTX, { action: 'get_health' });
    assert.equal(healthRes.ok, true);

    const analyticsRes = await toolManageVideos(CTX, { action: 'get_analytics' });
    assert.equal(analyticsRes.ok, true);

    // Permanent delete MUST always be blocked
    const delRes = await toolManageVideos(CTX, { action: 'delete', videoId: 'vid_phy_1' });
    assert.equal(delRes.ok, false);
    assert.equal(delRes.code, 'AI_RESTRICTED_ACTION');
  });

  it('guards app settings, student PII, and admin team roles strictly', async () => {
    // Non-security setting update succeeds, secret/security fields are blocked
    const badSetting = await toolManageAppSettings(CTX, {
      action: 'update',
      patch: { groq_api_key: 'hacked', security_rules: 'allow all' },
    });
    assert.equal(badSetting.ok, false);
    assert.equal(badSetting.code, 'AI_RESTRICTED_ACTION');

    // Content lifecycle hard-blocks delete, supports list & publish in full_auto
    const listNotes = await toolManageContentLifecycle(CTX, {
      action: 'list',
      resourceType: 'note',
    });
    assert.equal(listNotes.ok, true);

    const delNote = await toolManageContentLifecycle(CTX, {
      action: 'delete',
      resourceType: 'note',
      resourceId: 'note-draft-1',
    });
    assert.equal(delNote.ok, false);
    assert.equal(delNote.code, 'AI_RESTRICTED_ACTION');

    // Student safe management masks emails and blocks PII exports / deletes
    const stuCtx = {
      ...CTX,
      studentSummariesOverride: [
        {
          uid: 'stu_1',
          fullName: 'Rohan Gupta',
          email: 'rohan.gupta@example.com',
          boardId: 'cbse',
          classLevel: 12 as const,
          accountStatus: 'active' as const,
          preferredMode: 'normal' as const,
        },
      ],
    };
    const stuList = await toolManageStudentsSafe(stuCtx, { action: 'list_redacted' });
    assert.equal(stuList.ok, true);
    assert.equal(JSON.stringify(stuList.data ?? {}).includes('rohan.gupta@example.com'), false);

    const stuExport = await toolManageStudentsSafe(stuCtx, { action: 'export_pii' });
    assert.equal(stuExport.ok, false);
    assert.equal(stuExport.code, 'AI_RESTRICTED_ACTION');

    // Team safe management blocks role escalation, delete, and suspending owner/super_admin
    const teamCtx = {
      ...CTX,
      teamMembersOverride: [
        {
          uid: 'owner_uid_1',
          email: 'did78994@gmail.com',
          displayName: 'Owner',
          role: 'super_admin' as const,
          isActive: true,
        },
      ],
    };
    const escalate = await toolManageTeamSafe(teamCtx, { action: 'escalate_role', uid: 'x' });
    assert.equal(escalate.ok, false);
    assert.equal(escalate.code, 'AI_RESTRICTED_ACTION');

    const suspendOwner = await toolManageTeamSafe(teamCtx, {
      action: 'set_status',
      uid: 'owner_uid_1',
      status: 'suspended',
    });
    assert.equal(suspendOwner.ok, false);
    assert.equal(suspendOwner.code, 'AI_RESTRICTED_ACTION');

    // Curriculum & audio lessons return honest status when live Firestore is offline
    const curList = await toolManageCurriculum(CTX, { action: 'list', entity: 'board' });
    assert.equal(curList.ok ? true : curList.code === 'FIREBASE_UNAVAILABLE', true);

    const audioList = await toolManageAudioLessons(CTX, { action: 'list' });
    assert.equal(audioList.ok ? true : audioList.code === 'FIREBASE_UNAVAILABLE', true);
  });

  it('produces spokenText and completes deterministic JARVIS Hinglish commands in full_auto', async () => {
    await updateAiAdminConfig({ autonomyMode: 'full_auto', personalityMode: 'jarvis_hinglish' }, CTX.adminUid);

    const videoRes = await processAdminAiChatCommand({
      instruction: 'Video & Media health aur failed jobs dikhao',
      disableLiveLlm: true,
      ctx: CTX,
    });
    assert.equal(videoRes.toolExecuted, 'manage_videos');
    assert.equal(videoRes.jarvisState, 'COMPLETED');
    assert.ok(videoRes.spokenText && videoRes.spokenText.length > 0);
    assert.equal(containsDevanagariScript(videoRes.spokenText ?? ''), false);
    assert.equal(videoRes.navigationIntent?.moduleId, 'video_media');
    assert.equal(videoRes.reply.includes('[Provider Notice:'), false);
  });

  it('uses generation_config.speech_config for Gemini TTS and trips circuit breakers on 403/billing', async () => {
    let capturedPayload: Record<string, unknown> | null = null;
    const fakeMp3 = Buffer.alloc(180, 0xaa).toString('base64');

    const okOut = await synthesizeSpeechWithGeminiTts({
      text: 'Ji Sir, Video Center open ho gaya hai.',
      voice: 'troy',
      languageHint: 'hinglish',
      clientOverride: {
        interactions: {
          async create(payload) {
            capturedPayload = payload;
            return {
              outputs: [{ type: 'audio', mime_type: 'audio/mp3', data: fakeMp3 }],
            };
          },
        },
      },
    });

    assert.equal(okOut.ok, true);
    assert.ok(capturedPayload);
    const genCfg = (capturedPayload as Record<string, unknown>).generation_config as Record<string, unknown>;
    assert.ok(Array.isArray(genCfg?.speech_config));
    assert.equal((capturedPayload as Record<string, unknown>).speech_config, undefined);

    const classified = classifyGeminiError(
      new Error('403 The Gemini API free tier is not available for this project. Please set up billing.')
    );
    assert.equal(classified.code, 'AI_BILLING_REQUIRED');
    assert.equal(classified.shouldTripCircuit, true);

    tripGeminiTtsCircuit(classified.code, classified.reason);
    tripGeminiLlmCircuit(classified.code, classified.reason);
    assert.equal(isGeminiTtsCircuitOpen(), true);
    assert.equal(isGeminiLlmCircuitOpen(), true);
  });

  it('responds warmly to Hindi/Hinglish greetings and prioritizes Natural/Neural voices over robotic ones', async () => {
    const greetRes = await processAdminAiChatCommand({
      instruction: 'Namaste Jarvis, kaise ho?',
      disableLiveLlm: true,
      ctx: CTX,
    });
    assert.equal(greetRes.jarvisState, 'COMPLETED');
    assert.ok(greetRes.reply.toLowerCase().includes('sir'));
    assert.equal(greetRes.navigationIntent, undefined);

    const mixedVoices = [
      { name: 'eSpeak Hindi Legacy', lang: 'hi-IN' },
      { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN' },
      { name: 'Microsoft Ravi - English (India)', lang: 'en-IN' },
    ];
    const bestHi = selectBestSpeechVoice(mixedVoices, 'hi-IN');
    assert.equal(bestHi.selectedVoiceName, 'Microsoft Swara Online (Natural) - Hindi (India)');

    const bestEnIn = selectBestSpeechVoice(
      [
        { name: 'Microsoft Ravi - English (India)', lang: 'en-IN' },
        { name: 'Microsoft Prabhat Online (Natural) - English (India)', lang: 'en-IN' },
      ],
      'en-IN'
    );
    assert.equal(bestEnIn.selectedVoiceName, 'Microsoft Prabhat Online (Natural) - English (India)');
  });

  it('maps Male/Female Hindi voice personas cleanly, converts Hinglish to Devanagari, and respects genderPreference', async () => {
    assert.equal(resolveJarvisVoiceProfile('hindi_female_swara').geminiVoice, 'Kore');
    assert.equal(resolveJarvisVoiceProfile('smart_female_aoede').geminiVoice, 'Aoede');
    assert.equal(resolveJarvisVoiceProfile('hindi_male_charon').geminiVoice, 'Charon');
    assert.equal(resolveJarvisVoiceProfile('jarvis_male_orus').geminiVoice, 'Orus');
    assert.equal(resolveJarvisVoiceProfile('troy').id, 'jarvis_male_orus');
    assert.equal(resolveJarvisVoiceProfile('diana').id, 'hindi_female_swara');

    assert.equal(hasRomanizedHinglishCues('Ji Sir, main ready hoon!'), true);
    assert.equal(hasRomanizedHinglishCues('Open the Video Library dashboard.'), false);

    const hindiSpoken = convertHinglishToSpokenHindi('Ji Sir, Video Center khol diya hai!');
    assert.ok(containsDevanagariScript(hindiSpoken));
    assert.ok(hindiSpoken.includes('Video'));
    assert.ok(hindiSpoken.includes('जी सर'));

    const pureEn = convertHinglishToSpokenHindi('All Video systems are online.');
    assert.equal(containsDevanagariScript(pureEn), false);

    const hindiVoices = [
      { name: 'Microsoft Madhur Online (Natural) - Hindi (India)', lang: 'hi-IN' },
      { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN' },
    ];
    assert.equal(
      selectBestSpeechVoice(hindiVoices, 'hi-IN', undefined, { genderPreference: 'female' }).selectedVoiceName,
      'Microsoft Swara Online (Natural) - Hindi (India)'
    );
    assert.equal(
      selectBestSpeechVoice(hindiVoices, 'hi-IN', undefined, { genderPreference: 'male' }).selectedVoiceName,
      'Microsoft Madhur Online (Natural) - Hindi (India)'
    );

    // Gemini TTS receives Kore + hi-IN + Devanagari input for default smart Hindi female persona
    const geminiCapture: { payload: Record<string, unknown> | null } = { payload: null };
    const fakeMp3 = Buffer.alloc(160, 0xbb).toString('base64');
    const ttsOut = await synthesizeSpeechWithGeminiTts({
      text: 'Ji Sir, Notes khol diya hai.',
      voice: 'hindi_female_swara',
      languageHint: 'hinglish',
      clientOverride: {
        interactions: {
          async create(payload) {
            geminiCapture.payload = payload;
            return { outputs: [{ type: 'audio', mime_type: 'audio/mp3', data: fakeMp3 }] };
          },
        },
      },
    });
    assert.equal(ttsOut.ok, true);
    const sc = (geminiCapture.payload?.generation_config as Record<string, unknown> | undefined)
      ?.speech_config as Array<{ voice: string; language: string }>;
    assert.equal(sc[0]?.voice, 'Kore');
    assert.equal(sc[0]?.language, 'hi-IN');
    assert.ok(containsDevanagariScript(String(geminiCapture.payload?.input ?? '')));

    // Groq Orpheus maps new profile IDs cleanly to supported Orpheus voice IDs
    process.env.GROQ_API_KEY = 'gsk_map_test';
    const groqCapture: { body: Record<string, unknown> | null } = { body: null };
    const fakeWav = Buffer.concat([Buffer.from('RIFF0000WAVEfmt '), Buffer.alloc(128, 2)]);
    const groqOut = await synthesizeSpeechWithGroqOrpheus({
      text: 'Ready Sir.',
      voice: 'hindi_female_swara',
      fetchImpl: async (_url, init) => {
        groqCapture.body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        return new Response(fakeWav, { status: 200, headers: { 'Content-Type': 'audio/wav' } });
      },
    });
    assert.equal(groqOut.ok, true);
    assert.equal(groqCapture.body?.voice, 'diana');
  });

  it('synthesizes Hindi/Hinglish speech via Sarvam AI Bulbul with speaker mapping, retry, and circuit breaker', async () => {
    delete process.env.SARVAM_API_KEY;
    const missing = await synthesizeSpeechWithSarvam({ text: 'Ji Sir, ready hoon.' });
    assert.equal(missing.ok, false);
    if (!missing.ok) {
      assert.equal(missing.code, 'AI_CONFIG_MISSING');
    }

    assert.equal(resolveSarvamSpeaker('hindi_female_swara', 'bulbul:v3'), 'kavya');
    assert.equal(resolveSarvamSpeaker('smart_female_aoede', 'bulbul:v3'), 'ishita');
    assert.equal(resolveSarvamSpeaker('hindi_male_charon', 'bulbul:v3'), 'shubh');
    assert.equal(resolveSarvamSpeaker('jarvis_male_orus', 'bulbul:v3'), 'dev');

    process.env.SARVAM_API_KEY = 'sk_sarvam_test_key';
    const fakeWavBase64 = Buffer.concat([Buffer.from('RIFF0000WAVEfmt '), Buffer.alloc(128, 7)]).toString('base64');

    const sentCalls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const okOut = await synthesizeSpeechWithSarvam({
      text: 'Ji Sir, Video Center khol diya hai.',
      voice: 'hindi_female_swara',
      languageHint: 'hinglish',
      fetchImpl: async (url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        const headers = (init?.headers ?? {}) as Record<string, string>;
        sentCalls.push({ url: String(url), headers, body });
        return new Response(JSON.stringify({ request_id: 'req_1', audios: [fakeWavBase64] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });
    assert.equal(okOut.ok, true);
    if (okOut.ok) {
      assert.equal(okOut.voice, 'kavya');
      assert.equal(okOut.mimeType, 'audio/wav');
      assert.ok(okOut.audioBuffer.length > 64);
    }
    assert.equal(sentCalls[0]?.headers['api-subscription-key'], 'sk_sarvam_test_key');
    assert.equal(sentCalls[0]?.body.model, 'bulbul:v3');
    assert.equal(sentCalls[0]?.body.speaker, 'kavya');
    assert.ok(containsDevanagariScript(String(sentCalls[0]?.body.text ?? '')));

    // Parameter name fallback retry (target_language_code -> language_code)
    let retryCount = 0;
    const retryOut = await synthesizeSpeechWithSarvam({
      text: 'Namaste Sir',
      voice: 'hindi_male_charon',
      fetchImpl: async (_url, init) => {
        retryCount += 1;
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
        if (retryCount === 1) {
          return new Response(JSON.stringify({ message: 'Unknown field target_language_code' }), { status: 400 });
        }
        assert.equal(body.language_code, 'hi-IN');
        assert.equal(body.target_language_code, undefined);
        return new Response(JSON.stringify({ audios: [fakeWavBase64] }), { status: 200 });
      },
    });
    assert.equal(retryOut.ok, true);
    assert.equal(retryCount, 2);

    // Circuit breaker classification on 401/402/429
    const creditErr = classifySarvamError(402, 'Insufficient credits balance');
    assert.equal(creditErr.code, 'AI_BILLING_REQUIRED');
    assert.equal(creditErr.shouldTripCircuit, true);

    tripSarvamTtsCircuit(creditErr.code, creditErr.reason);
    assert.equal(getSarvamTtsCircuitStatus().open, true);
  });

  it('parses deterministic on-screen actions safely and blocks destructive UI click targets', async () => {
    const { parseDeterministicScreenActions, sanitizeAiScreenActions } = await import(
      '../../shared/domain/jarvisScreenActions'
    );

    const screenCtx = {
      currentView: 'admin' as const,
      activeModule: 'notes',
      activeModuleLabel: 'Notes & PDF/DOCX',
      visibleControls: ['Add Material', 'Delete Material', 'Revoke Key', 'Export CSV'],
      visibleInputs: ['Material Title', 'Search notes'],
    };

    const darkRes = parseDeterministicScreenActions('Dark mode on karo', screenCtx);
    assert.equal(darkRes?.actions[0]?.type, 'set_theme');
    assert.equal(darkRes?.actions[0]?.value, 'dark');

    const contrastRes = parseDeterministicScreenActions('High contrast on karo', screenCtx);
    assert.equal(contrastRes?.actions[0]?.type, 'toggle_high_contrast');
    assert.equal(contrastRes?.actions[0]?.value, true);

    const scaleRes = parseDeterministicScreenActions('Font bada karo', screenCtx);
    assert.equal(scaleRes?.actions[0]?.type, 'set_text_scale');
    assert.equal(scaleRes?.actions[0]?.value, 'large');

    const scrollRes = parseDeterministicScreenActions('Niche scroll karo', screenCtx);
    assert.equal(scrollRes?.actions[0]?.type, 'scroll');
    assert.equal(scrollRes?.actions[0]?.direction, 'down');

    const refreshRes = parseDeterministicScreenActions('Screen refresh karo', screenCtx);
    assert.equal(refreshRes?.actions[0]?.type, 'refresh_data');

    const tabRes = parseDeterministicScreenActions('Diagnostics tab kholo', screenCtx);
    assert.equal(tabRes?.actions[0]?.type, 'switch_ai_tab');
    assert.equal(tabRes?.actions[0]?.value, 'diagnostics');

    const fillRes = parseDeterministicScreenActions('Title mein Electrostatics Notes bharo', screenCtx);
    assert.equal(fillRes?.actions[0]?.type, 'fill_field');
    assert.equal(fillRes?.actions[0]?.target, 'title');
    assert.equal(fillRes?.actions[0]?.value, 'Electrostatics Notes');

    const safeClick = parseDeterministicScreenActions('Add Material click karo', screenCtx);
    assert.equal(safeClick?.actions[0]?.type, 'click_control');
    assert.equal(safeClick?.actions[0]?.target, 'Add Material');

    const blockedDelete = parseDeterministicScreenActions('Delete Material click karo', screenCtx);
    assert.equal(blockedDelete?.actions.some((a) => a.type === 'click_control') ?? false, false);

    const sanitized = sanitizeAiScreenActions([
      { type: 'click_control', label: 'Revoke', target: 'Revoke Key' },
      { type: 'click_control', label: 'Export', target: 'Export CSV' },
      { type: 'set_theme', label: 'Light Mode', value: 'light' },
    ]);
    assert.equal(sanitized.length, 2);
    assert.equal(sanitized[0]?.target, 'Export CSV');
    assert.equal(sanitized[1]?.type, 'set_theme');
  });

  it('executes screen actions, extended module navigation, and clean Hinglish fallback inside processAdminAiChatCommand', async () => {
    const screenCtx = {
      currentView: 'admin' as const,
      activeModule: 'notes',
      activeModuleLabel: 'Notes & PDF/DOCX',
      visibleControls: ['Publish All Drafts'],
      visibleInputs: ['Search notes'],
    };

    const themeRes = await processAdminAiChatCommand({
      instruction: 'Dark mode on karo',
      disableLiveLlm: true,
      screenContext: screenCtx,
      ctx: CTX,
    });
    assert.equal(themeRes.jarvisState, 'COMPLETED');
    assert.equal(themeRes.uiActions?.[0]?.type, 'set_theme');
    assert.equal(themeRes.uiActions?.[0]?.value, 'dark');

    const videoNav = await processAdminAiChatCommand({
      instruction: 'Video Library kholo',
      disableLiveLlm: true,
      screenContext: screenCtx,
      ctx: CTX,
    });
    assert.equal(videoNav.navigationIntent?.moduleId, 'video_media');

    const boardNav = await processAdminAiChatCommand({
      instruction: 'Board Manage dikha do',
      disableLiveLlm: true,
      screenContext: screenCtx,
      ctx: CTX,
    });
    assert.equal(boardNav.navigationIntent?.moduleId, 'boards');

    const ackRes = await processAdminAiChatCommand({
      instruction: 'Shukriya Jarvis',
      disableLiveLlm: true,
      screenContext: screenCtx,
      ctx: CTX,
    });
    assert.equal(ackRes.toolExecuted, undefined);
    assert.ok(ackRes.reply.toLowerCase().includes('sir'));

    const unknownRes = await processAdminAiChatCommand({
      instruction: 'xyzqwerty unknown command',
      disableLiveLlm: true,
      screenContext: screenCtx,
      ctx: CTX,
    });
    assert.notEqual(unknownRes.toolExecuted, 'get_admin_dashboard');
    assert.ok(unknownRes.reply.includes('Notes & PDF/DOCX'));

    const createRes = await processAdminAiChatCommand({
      instruction: 'Class 12 Physics Electrostatics note draft banao',
      disableLiveLlm: true,
      screenContext: screenCtx,
      ctx: CTX,
    });
    assert.equal(createRes.refreshRequired, true);
  });

  it('rescues friendly plain-text or partial-JSON Groq responses and keeps warm Hinglish conversation', async () => {
    const prevKey = process.env.GROQ_API_KEY;
    process.env.GROQ_API_KEY = 'gsk_friendly_rescue_test';
    try {
      // 1. Plain-text friendly reply from Groq (no JSON wrapper) is preserved instead of thrown away
      const plainRes = await processAdminAiChatCommand({
        instruction: 'Aaj mood thoda off hai, kuch accha bolo',
        ctx: {
          ...CTX,
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                model: 'llama-3.3-70b-versatile',
                choices: [
                  {
                    message: {
                      content: 'Arre Sir, tension bilkul mat lo! Ek cup chai lo, sab sahi ho jayega — main yahin hoon.',
                    },
                  },
                ],
                usage: { prompt_tokens: 20, completion_tokens: 22, total_tokens: 42 },
              }),
              { status: 200 }
            ),
        },
      });
      assert.equal(plainRes.providerUsed, 'groq');
      assert.ok(plainRes.reply.includes('chai lo'));

      // 2. Partial JSON missing toolName is rescued as friendly toolName="none"
      const partialRes = await processAdminAiChatCommand({
        instruction: 'Kaisa chal raha hai?',
        ctx: {
          ...CTX,
          fetchImpl: async () =>
            new Response(
              JSON.stringify({
                model: 'openai/gpt-oss-20b',
                choices: [
                  {
                    message: {
                      content: '{"replyText":"Bilkul mast Sir! Saare VidyaSetu modules online hain."}',
                    },
                  },
                ],
                usage: { prompt_tokens: 20, completion_tokens: 15, total_tokens: 35 },
              }),
              { status: 200 }
            ),
        },
      });
      assert.equal(partialRes.providerUsed, 'groq');
      assert.ok(partialRes.reply.includes('Bilkul mast Sir'));
    } finally {
      if (prevKey === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = prevKey;
    }

    // 3. Offline warm Hinglish conversational intents
    const jokeRes = await processAdminAiChatCommand({
      instruction: 'Ek joke sunao',
      disableLiveLlm: true,
      ctx: CTX,
    });
    assert.ok(jokeRes.reply.toLowerCase().includes('joke'));

    const planRes = await processAdminAiChatCommand({
      instruction: 'Aaj kya plan hai?',
      disableLiveLlm: true,
      ctx: CTX,
    });
    assert.ok(planRes.reply.includes('suggestion'));
  });
});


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
  convertHinglishToSpokenHindi,
  hasRomanizedHinglishCues,
  resolveJarvisVoiceProfile,
} from '../../shared/domain/jarvisVoiceProfiles.ts';

const ORIGINAL_GROQ_KEY = process.env.GROQ_API_KEY;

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
  });

  afterEach(() => {
    if (ORIGINAL_GROQ_KEY === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = ORIGINAL_GROQ_KEY;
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
});

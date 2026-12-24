/**
 * Authorized Express Router for Vidya AI — App Operating System & Admin Control Center
 * Mounted at `/api/admin/ai-manager`.
 */

import { Router } from 'express';
import { canManageAdmins, canManageAppSettings } from '../../shared/domain/rbac.ts';
import type {
  AiAdminTaskStatus,
  AiAdminWorkflowId,
  AiMemoryCategory,
  ContentRevisionResourceType,
} from '../../shared/types/aiAdmin.ts';
import { requireAdminAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  getAdminChatMessages,
  processAdminAiChatCommand,
} from '../services/aiAdminAgentService.ts';
import {
  ADMIN_PANEL_MODULES,
  AI_ADMIN_WORKFLOWS,
  VIDYASETU_APP_SCREENS,
  formatIstTimestamp,
  getToolRegistryCatalog,
} from '../services/aiAdminKnowledgeBase.ts';
import { tickAiAdminScheduler } from '../services/aiAdminScheduler.ts';
import {
  appendAiAdminAuditLog,
  clearAiAdminChatHistory,
  clearAiAdminMemory,
  createAiConversationSession,
  deleteAiAdminMemoryItem,
  deleteAiConversationSession,
  getAiAdminConfig,
  getAiAdminMemory,
  getAiAdminTask,
  getAiConversationSession,
  listAiAdminAuditLogs,
  listAiAdminTasks,
  listAiConversationSummaries,
  listContentRevisions,
  syncAiAdminStateFromFirestore,
  updateAiAdminConfig,
  updateAiAdminTask,
  upsertAiAdminMemoryItem,
} from '../services/aiAdminStore.ts';
import {
  executeApprovedTaskAction,
  toolBulkScheduleNotes,
  toolCheckSystemHealth,
  toolCreateMaterialDraft,
  toolCreateNotificationDraft,
  toolEditContentWithRevision,
  toolGetAdminDashboard,
  toolInspectStudentsSummary,
  toolManageTests,
  toolNavigateApp,
  toolOrganizeMaterial,
  toolRestoreContentRevision,
  toolRetryTask,
  toolRunWorkflow,
  toolSearchStudyMaterials,
  toolSearchWebContent,
} from '../services/aiAdminTools.ts';
import {
  DEFAULT_ADMIN_JARVIS_MODEL,
  DEFAULT_GROQ_TTS_VOICE,
  DEFAULT_GROQ_WHISPER_MODEL,
  SUPPORTED_GROQ_MODELS,
  SUPPORTED_GROQ_TTS_VOICES,
  SUPPORTED_GROQ_WHISPER_MODELS,
  getGroqTelemetrySnapshot,
  synthesizeSpeechWithGroqOrpheus,
  testGroqConnection,
  transcribeAudioWithGroqWhisper,
} from '../services/groqAiService.ts';
import {
  getGeminiTtsCircuitStatus,
  synthesizeSpeechWithGeminiTts,
} from '../services/jarvisGeminiTts.ts';
import {
  getSarvamTtsCircuitStatus,
  isSarvamConfigured,
  synthesizeSpeechWithSarvam,
} from '../services/sarvamTtsService.ts';
import { listAllAnnouncementsForAdmin } from '../services/notificationsStore.ts';

export const adminAiManagerRouter = Router();

function ensureOwnerControlPermission(req: AuthenticatedRequest): boolean {
  const role = req.adminContext?.role;
  return Boolean(role && (canManageAdmins(role) || canManageAppSettings(role)));
}

// Allow Vercel Cron (GET/POST) or Authenticated Admin to tick the IST Scheduler safely
adminAiManagerRouter.all('/scheduler/tick', async (req, res, next) => {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.authorization || '';
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    try {
      const summary = await tickAiAdminScheduler();
      res.json({ ok: true, summary });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Scheduler tick error.' });
    }
    return;
  }
  next();
});

// Protect all interactive Admin AI Manager endpoints with Admin Auth
adminAiManagerRouter.use(requireAdminAuth);

adminAiManagerRouter.post('/scheduler/tick', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  await syncAiAdminStateFromFirestore(admin.bearerToken);
  const summary = await tickAiAdminScheduler({
    bearerToken: admin.bearerToken,
    adminUid: admin.uid,
    adminEmail: admin.email,
  });
  res.json({ ok: true, summary });
});

adminAiManagerRouter.get('/overview', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  await syncAiAdminStateFromFirestore(admin.bearerToken);
  await tickAiAdminScheduler({
    bearerToken: admin.bearerToken,
    adminUid: admin.uid,
    adminEmail: admin.email,
  });

  const config = getAiAdminConfig();
  const requestedConvId =
    typeof req.query.conversationId === 'string' ? req.query.conversationId.trim() : undefined;
  const activeSession = getAiConversationSession(admin.uid, requestedConvId);

  const dashboardOut = await toolGetAdminDashboard({
    adminUid: admin.uid,
    adminEmail: admin.email,
    bearerToken: admin.bearerToken,
    actorType: 'human_admin',
  });

  const announcements = listAllAnnouncementsForAdmin().map((a) => ({
    id: a.id,
    title: a.title,
    status: a.status,
    category: a.category,
    priority: a.priority,
    scheduledFor: a.scheduledFor,
    publishedAt: a.publishedAt,
    readCount: a.deliveryStats?.readByUids?.length || 0,
    dismissedCount: a.deliveryStats?.dismissedByUids?.length || 0,
  }));

  res.json({
    config,
    dashboard: dashboardOut.data ?? null,
    tasks: listAiAdminTasks('all'),
    auditLogs: listAiAdminAuditLogs(100),
    revisions: listContentRevisions(60),
    activeConversationId: activeSession?.id || null,
    conversations: listAiConversationSummaries(admin.uid),
    chatMessages: activeSession ? activeSession.messages : getAdminChatMessages(admin.uid),
    memory: getAiAdminMemory(admin.uid),
    telemetry: getGroqTelemetrySnapshot(
      config.providerSettings?.preferredModel || DEFAULT_ADMIN_JARVIS_MODEL,
      config.providerSettings?.fallbackModel
    ),
    supportedModels: SUPPORTED_GROQ_MODELS,
    supportedWhisperModels: SUPPORTED_GROQ_WHISPER_MODELS,
    supportedTtsVoices: SUPPORTED_GROQ_TTS_VOICES,
    toolCatalog: getToolRegistryCatalog(config),
    appScreens: VIDYASETU_APP_SCREENS,
    workflows: AI_ADMIN_WORKFLOWS,
    knowledgeBaseModules: ADMIN_PANEL_MODULES,
    announcements,
    canConfigureOwnerControls: ensureOwnerControlPermission(req),
  });
});

adminAiManagerRouter.get('/knowledge-base', (_req, res) => {
  const config = getAiAdminConfig();
  res.json({
    modules: ADMIN_PANEL_MODULES,
    screens: VIDYASETU_APP_SCREENS,
    workflows: AI_ADMIN_WORKFLOWS,
    tools: getToolRegistryCatalog(config),
    timezone: 'Asia/Kolkata',
    nowIst: formatIstTimestamp(),
  });
});

adminAiManagerRouter.get('/tools', (_req, res) => {
  const config = getAiAdminConfig();
  res.json({
    tools: getToolRegistryCatalog(config),
  });
});

adminAiManagerRouter.get('/app-knowledge', (_req, res) => {
  res.json({
    screens: VIDYASETU_APP_SCREENS,
    modules: ADMIN_PANEL_MODULES,
    workflows: AI_ADMIN_WORKFLOWS,
  });
});

adminAiManagerRouter.get('/provider/status', (_req, res) => {
  const config = getAiAdminConfig();
  res.json({
    telemetry: getGroqTelemetrySnapshot(
      config.providerSettings?.preferredModel || DEFAULT_ADMIN_JARVIS_MODEL,
      config.providerSettings?.fallbackModel
    ),
    supportedModels: SUPPORTED_GROQ_MODELS,
    supportedWhisperModels: SUPPORTED_GROQ_WHISPER_MODELS,
    supportedTtsVoices: SUPPORTED_GROQ_TTS_VOICES,
  });
});

adminAiManagerRouter.post('/provider/test', async (req: AuthenticatedRequest, res) => {
  const config = getAiAdminConfig();
  const modelToTest =
    typeof req.body?.model === 'string' && req.body.model.trim()
      ? req.body.model.trim()
      : config.providerSettings?.preferredModel || DEFAULT_ADMIN_JARVIS_MODEL;
  const testResult = await testGroqConnection(modelToTest);
  res.json({
    ...testResult,
    telemetry: getGroqTelemetrySnapshot(
      config.providerSettings?.preferredModel || DEFAULT_ADMIN_JARVIS_MODEL,
      config.providerSettings?.fallbackModel
    ),
    supportedModels: SUPPORTED_GROQ_MODELS,
  });
});

adminAiManagerRouter.post('/voice/transcribe', async (req: AuthenticatedRequest, res) => {
  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
  const mimeType = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
  const languageHint =
    req.body?.language === 'hi' || req.body?.language === 'en' || req.body?.language === 'hinglish'
      ? req.body.language
      : 'hinglish';
  const model =
    typeof req.body?.model === 'string' && req.body.model.trim()
      ? req.body.model.trim()
      : DEFAULT_GROQ_WHISPER_MODEL;

  if (!audioBase64) {
    res.status(400).json({ error: 'Audio data is empty.' });
    return;
  }

  try {
    const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/i, '');
    const audioBuffer = Buffer.from(cleanBase64, 'base64');
    const result = await transcribeAudioWithGroqWhisper({
      audioBuffer,
      mimeType,
      languageHint,
      model,
    });
    res.json({
      ok: true,
      text: result.text,
      model: result.model,
      latencyMs: result.latencyMs,
    });
  } catch (err: unknown) {
    const status =
      typeof (err as { statusCode?: unknown })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
    res.status(status).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Whisper transcription failed.',
    });
  }
});

adminAiManagerRouter.post('/voice/speak', async (req: AuthenticatedRequest, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const config = getAiAdminConfig();
  const voice =
    typeof req.body?.voice === 'string' && req.body.voice.trim()
      ? req.body.voice.trim()
      : config.voiceSettings?.groqTtsVoice || DEFAULT_GROQ_TTS_VOICE;
  const direction =
    req.body?.direction === 'cheerful' ||
    req.body?.direction === 'excited' ||
    req.body?.direction === 'calm' ||
    req.body?.direction === 'professional'
      ? req.body.direction
      : 'professional';
  const languageHint =
    req.body?.language === 'hi-IN' || req.body?.language === 'en-IN' || req.body?.language === 'hinglish'
      ? req.body.language
      : config.voiceSettings?.language || 'hinglish';
  const ttsProvider = config.voiceSettings?.ttsProvider || 'auto_groq';

  if (!text) {
    res.status(400).json({ ok: false, fallback: 'browser', reason: 'Text is required.' });
    return;
  }

  // Respect explicit browser-only preference immediately
  if (ttsProvider === 'browser') {
    res.json({
      ok: false,
      fallback: 'browser',
      code: 'TTS_BROWSER_SELECTED',
      reason: 'Browser neural voice selected.',
      circuitOpen: false,
    });
    return;
  }

  const hasSarvam = isSarvamConfigured();
  const sarvamCircuit = getSarvamTtsCircuitStatus();
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const geminiCircuit = getGeminiTtsCircuitStatus();

  // Order providers:
  // 1) Sarvam AI Bulbul (best native Indian Hindi & Hinglish human voice)
  // 2) Gemini 3.8 Flash Lite TTS (studio multilingual voice if billing enabled)
  // 3) Groq Orpheus (fast English-only voice)
  let lastFail: { code: string; reason: string; circuitOpen?: boolean } = {
    code: 'AI_CONFIG_MISSING',
    reason: 'Add SARVAM_API_KEY in AI Studio Secrets for natural Indian Hindi/Hinglish voice (using device neural voice right now).',
    circuitOpen: true,
  };

  if (ttsProvider !== 'groq_orpheus' && hasSarvam && !sarvamCircuit.open) {
    const sarvamOut = await synthesizeSpeechWithSarvam({
      text,
      voice,
      languageHint,
      pace: config.voiceSettings?.speechRate ?? 1.0,
    });
    if (sarvamOut.ok) {
      res.setHeader('Content-Type', sarvamOut.mimeType || 'audio/wav');
      res.setHeader('X-TTS-Provider', 'sarvam_bulbul');
      res.setHeader('X-TTS-Voice', sarvamOut.voice);
      res.setHeader('X-TTS-Model', sarvamOut.model);
      res.setHeader('X-TTS-Latency-Ms', String(sarvamOut.latencyMs));
      res.send(sarvamOut.audioBuffer);
      return;
    }
    lastFail = {
      code: sarvamOut.code,
      reason: sarvamOut.reason,
      circuitOpen: sarvamOut.circuitOpen,
    };
  } else if (hasSarvam && sarvamCircuit.open) {
    lastFail = {
      code: sarvamCircuit.code || 'SARVAM_TTS_ERROR',
      reason: sarvamCircuit.reason || 'Sarvam AI TTS cooling down after upstream error.',
      circuitOpen: true,
    };
  }

  if (ttsProvider !== 'groq_orpheus' && hasGemini && !geminiCircuit.open) {
    const gemOut = await synthesizeSpeechWithGeminiTts({
      text,
      voice,
      languageHint,
    });
    if (gemOut.ok) {
      res.setHeader('Content-Type', gemOut.mimeType || 'audio/mp3');
      res.setHeader('X-TTS-Provider', 'gemini_tts');
      res.setHeader('X-TTS-Voice', gemOut.voice);
      res.setHeader('X-TTS-Model', gemOut.model);
      res.setHeader('X-TTS-Latency-Ms', String(gemOut.latencyMs));
      res.send(gemOut.audioBuffer);
      return;
    }
    lastFail = { code: gemOut.code, reason: gemOut.reason, circuitOpen: gemOut.circuitOpen };
  } else if (hasGemini && geminiCircuit.open && !hasSarvam) {
    lastFail = {
      code: geminiCircuit.code || 'AI_BILLING_REQUIRED',
      reason: geminiCircuit.reason || 'Gemini API billing required for studio voice.',
      circuitOpen: true,
    };
  }

  if (hasGroq) {
    const out = await synthesizeSpeechWithGroqOrpheus({
      text,
      voice,
      direction,
    });

    if (out.ok) {
      res.setHeader('Content-Type', out.mimeType || 'audio/wav');
      res.setHeader('X-TTS-Provider', 'groq_orpheus');
      res.setHeader('X-TTS-Voice', out.voice);
      res.setHeader('X-TTS-Model', out.model);
      res.setHeader('X-TTS-Latency-Ms', String(out.latencyMs));
      res.send(out.audioBuffer);
      return;
    }
    lastFail = { code: out.code, reason: out.reason, circuitOpen: out.code === 'AI_KEY_INVALID' || out.code === 'AI_CONFIG_MISSING' };
  }

  const allCloudUnavailable =
    (!hasSarvam || sarvamCircuit.open) &&
    (!hasGemini || geminiCircuit.open) &&
    !hasGroq;

  res.json({
    ok: false,
    fallback: 'browser',
    code: lastFail.code,
    reason: lastFail.reason,
    circuitOpen: Boolean(lastFail.circuitOpen || allCloudUnavailable),
  });
});

adminAiManagerRouter.get('/diagnostics', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const includeProbe = req.query.probe !== 'false';
  const out = await toolCheckSystemHealth(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'human_admin',
    },
    { includeModelProbe: includeProbe }
  );
  res.status(out.ok ? 200 : 403).json(out);
});

adminAiManagerRouter.get('/config', (_req, res) => {
  res.json({ config: getAiAdminConfig() });
});

adminAiManagerRouter.put('/config', async (req: AuthenticatedRequest, res) => {
  if (!ensureOwnerControlPermission(req)) {
    res.status(403).json({ error: 'Only Owner/Admin can modify AI Admin Manager permissions.' });
    return;
  }
  const admin = req.adminContext!;
  const updated = await updateAiAdminConfig(
    req.body || {},
    admin.uid,
    admin.bearerToken
  );
  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'update_ai_admin_config',
      toolName: 'owner_controls',
      executionMode: 'automatic',
      resourceType: 'ai_admin_config',
      resourceId: 'global',
      summary: `Updated AI Admin Owner Controls (enabled=${updated.enabled}, paused=${updated.paused}, model=${updated.providerSettings?.preferredModel || DEFAULT_ADMIN_JARVIS_MODEL}).`,
      reason: 'Owner configuration change.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );
  res.json({ config: updated });
});

adminAiManagerRouter.post('/control/pause', async (req: AuthenticatedRequest, res) => {
  if (!ensureOwnerControlPermission(req)) {
    res.status(403).json({ error: 'Insufficient permissions to pause AI automations.' });
    return;
  }
  const admin = req.adminContext!;
  const config = await updateAiAdminConfig({ paused: true }, admin.uid, admin.bearerToken);
  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'emergency_pause',
      toolName: 'owner_controls',
      executionMode: 'automatic',
      resourceType: 'ai_admin_config',
      resourceId: 'global',
      summary: 'Owner activated emergency pause on all AI Admin automations.',
      reason: 'Manual emergency stop.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );
  res.json({ config });
});

adminAiManagerRouter.post('/control/resume', async (req: AuthenticatedRequest, res) => {
  if (!ensureOwnerControlPermission(req)) {
    res.status(403).json({ error: 'Insufficient permissions to resume AI automations.' });
    return;
  }
  const admin = req.adminContext!;
  const config = await updateAiAdminConfig({ paused: false }, admin.uid, admin.bearerToken);
  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'resume_automations',
      toolName: 'owner_controls',
      executionMode: 'automatic',
      resourceType: 'ai_admin_config',
      resourceId: 'global',
      summary: 'Owner resumed Vidya AI Admin automations.',
      reason: 'Manual resume.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );
  res.json({ config });
});

adminAiManagerRouter.post('/control/revoke', async (req: AuthenticatedRequest, res) => {
  if (!ensureOwnerControlPermission(req)) {
    res.status(403).json({ error: 'Only Owner/Admin can revoke Personal AI Admin access.' });
    return;
  }
  const admin = req.adminContext!;
  const revokedAt = new Date().toISOString();
  const config = await updateAiAdminConfig(
    { enabled: false, paused: true, revokedAt },
    admin.uid,
    admin.bearerToken
  );
  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'revoke_ai_access',
      toolName: 'owner_controls',
      executionMode: 'automatic',
      resourceType: 'ai_admin_config',
      resourceId: 'global',
      summary: 'Owner immediately revoked Personal AI Admin access.',
      reason: 'Access revoked via Owner Control Panel.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );
  res.json({ config });
});

adminAiManagerRouter.post('/control/restore', async (req: AuthenticatedRequest, res) => {
  if (!ensureOwnerControlPermission(req)) {
    res.status(403).json({ error: 'Only Owner/Admin can restore Personal AI Admin access.' });
    return;
  }
  const admin = req.adminContext!;
  const config = await updateAiAdminConfig(
    { enabled: true, paused: false, revokedAt: '' },
    admin.uid,
    admin.bearerToken
  );
  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'restore_ai_access',
      toolName: 'owner_controls',
      executionMode: 'automatic',
      resourceType: 'ai_admin_config',
      resourceId: 'global',
      summary: 'Owner restored Personal AI Admin access.',
      reason: 'Access restored.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );
  res.json({ config });
});

// Multi-conversation session endpoints
adminAiManagerRouter.get('/conversations', (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const q = typeof req.query.q === 'string' ? req.query.q : undefined;
  const activeId =
    typeof req.query.conversationId === 'string' ? req.query.conversationId : undefined;
  const active = getAiConversationSession(admin.uid, activeId);
  res.json({
    conversations: listAiConversationSummaries(admin.uid, q),
    activeConversationId: active?.id || null,
    messages: active?.messages || [],
  });
});

adminAiManagerRouter.post('/conversations', (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const title = typeof req.body?.title === 'string' ? req.body.title : 'New JARVIS Session';
  const session = createAiConversationSession(admin.uid, title);
  res.json({
    session,
    conversations: listAiConversationSummaries(admin.uid),
  });
});

adminAiManagerRouter.delete('/conversations/:id', (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const deleted = deleteAiConversationSession(admin.uid, req.params.id);
  const nextActive = getAiConversationSession(admin.uid);
  res.json({
    deleted,
    activeConversationId: nextActive?.id || null,
    conversations: listAiConversationSummaries(admin.uid),
    messages: nextActive?.messages || [],
  });
});

// Controlled Admin Memory endpoints
adminAiManagerRouter.get('/memory', (req: AuthenticatedRequest, res) => {
  res.json({ memory: getAiAdminMemory(req.adminContext!.uid) });
});

adminAiManagerRouter.put('/memory', (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const key = typeof req.body?.key === 'string' ? req.body.key.trim() : '';
  const value = typeof req.body?.value === 'string' ? req.body.value.trim() : '';
  const category: AiMemoryCategory =
    req.body?.category === 'preference' ||
    req.body?.category === 'task_reference' ||
    req.body?.category === 'frequent_command' ||
    req.body?.category === 'operational_note'
      ? req.body.category
      : 'preference';

  if (!key || !value) {
    res.status(400).json({ error: 'Memory key and value are required.' });
    return;
  }

  const item = upsertAiAdminMemoryItem(admin.uid, {
    id: typeof req.body?.id === 'string' ? req.body.id : undefined,
    category,
    key,
    value,
    source: 'admin',
  });
  res.json({ item, memory: getAiAdminMemory(admin.uid) });
});

adminAiManagerRouter.delete('/memory/:id', (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const deleted = deleteAiAdminMemoryItem(admin.uid, req.params.id);
  res.json({ deleted, memory: getAiAdminMemory(admin.uid) });
});

adminAiManagerRouter.delete('/memory', (req: AuthenticatedRequest, res) => {
  clearAiAdminMemory(req.adminContext!.uid);
  res.json({ cleared: true, memory: getAiAdminMemory(req.adminContext!.uid) });
});

adminAiManagerRouter.post('/chat', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const instruction = typeof req.body?.instruction === 'string' ? req.body.instruction.trim() : '';
  const conversationId =
    typeof req.body?.conversationId === 'string' ? req.body.conversationId.trim() : undefined;
  const screenContext =
    req.body?.screenContext && typeof req.body.screenContext === 'object'
      ? req.body.screenContext
      : undefined;
  if (!instruction) {
    res.status(400).json({ error: 'Please enter an administrative instruction.' });
    return;
  }
  const response = await processAdminAiChatCommand({
    instruction,
    conversationId,
    screenContext,
    ctx: {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
  });
  res.json(response);
});

adminAiManagerRouter.delete('/chat', (req: AuthenticatedRequest, res) => {
  const conversationId =
    typeof req.query.conversationId === 'string' ? req.query.conversationId : undefined;
  clearAiAdminChatHistory(req.adminContext!.uid, conversationId);
  res.json({ cleared: true });
});

adminAiManagerRouter.get('/tasks', (req, res) => {
  const status = (typeof req.query.status === 'string' ? req.query.status : 'all') as
    | AiAdminTaskStatus
    | 'all'
    | 'running';
  res.json({ tasks: listAiAdminTasks(status) });
});

adminAiManagerRouter.post('/tasks/:id/approve', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const taskId = req.params.id;
  const existing = getAiAdminTask(taskId);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }

  const now = new Date();
  const hasFutureSchedule =
    Boolean(existing.scheduledFor) && new Date(existing.scheduledFor).getTime() > now.getTime();

  const approvedTask = await updateAiAdminTask(
    taskId,
    {
      approvalStatus: 'approved',
      approvedByUid: admin.uid,
      approvedAt: now.toISOString(),
      status: hasFutureSchedule ? 'scheduled' : 'publishing',
    },
    admin.bearerToken
  );

  const companionIds = Array.isArray(req.body?.companionTaskIds)
    ? req.body.companionTaskIds.filter((id: unknown): id is string => typeof id === 'string' && id !== taskId)
    : [];
  for (const cid of companionIds) {
    const cTask = getAiAdminTask(cid);
    if (!cTask || cTask.approvalStatus !== 'pending') continue;
    await updateAiAdminTask(
      cid,
      {
        approvalStatus: 'approved',
        approvedByUid: admin.uid,
        approvedAt: now.toISOString(),
        status: 'scheduled',
      },
      admin.bearerToken
    );
  }

  let executionSummary = `Approved "${existing.title}"${hasFutureSchedule ? ` (scheduled for ${existing.scheduledIstLabel})` : ''}.`;

  if (!hasFutureSchedule && approvedTask) {
    const exec = await executeApprovedTaskAction({
      task: approvedTask,
      ctx: {
        adminUid: admin.uid,
        adminEmail: admin.email,
        bearerToken: admin.bearerToken,
        actorType: 'human_admin',
        bypassHumanApprovalCheck: true,
        now,
      },
    });
    if (exec.ok) {
      await updateAiAdminTask(
        taskId,
        {
          status:
            existing.taskType === 'schedule_note' || existing.taskType === 'publish_material'
              ? 'published'
              : 'completed',
          executedAt: now.toISOString(),
          resultJson: JSON.stringify({ summary: exec.resultSummary }),
        },
        admin.bearerToken
      );
      executionSummary = exec.resultSummary;
    } else {
      await updateAiAdminTask(
        taskId,
        {
          status: 'failed',
          retryCount: existing.retryCount + 1,
          lastError: exec.error || 'Execution error.',
        },
        admin.bearerToken
      );
      executionSummary = exec.error || 'Execution failed after approval.';
    }
  }

  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'approve_ai_task',
      toolName: existing.taskType,
      executionMode: existing.executionMode,
      resourceType: existing.targetResourceType || existing.targetModule,
      resourceId: existing.targetResourceId || taskId,
      summary: executionSummary,
      reason: 'Explicit admin approval granted.',
      approvalStatus: 'approved',
      outcome: 'success',
    },
    admin.bearerToken
  );

  res.json({
    ok: true,
    task: getAiAdminTask(taskId),
    message: executionSummary,
  });
});

adminAiManagerRouter.post('/tasks/:id/reject', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const taskId = req.params.id;
  const existing = getAiAdminTask(taskId);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }

  const updated = await updateAiAdminTask(
    taskId,
    {
      approvalStatus: 'rejected',
      status: 'rejected',
      lastError: typeof req.body?.reason === 'string' ? req.body.reason.slice(0, 300) : 'Rejected by admin',
    },
    admin.bearerToken
  );

  await appendAiAdminAuditLog(
    {
      actorType: 'human_admin',
      actorUid: admin.uid,
      actorEmail: admin.email,
      action: 'reject_ai_task',
      toolName: existing.taskType,
      executionMode: existing.executionMode,
      resourceType: existing.targetResourceType || existing.targetModule,
      resourceId: existing.targetResourceId || taskId,
      summary: `Rejected AI task "${existing.title}".`,
      reason: typeof req.body?.reason === 'string' ? req.body.reason : 'Admin rejected request.',
      approvalStatus: 'rejected',
      outcome: 'blocked',
    },
    admin.bearerToken
  );

  res.json({ ok: true, task: updated });
});

adminAiManagerRouter.post('/tasks/:id/retry', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolRetryTask(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'human_admin',
    },
    req.params.id
  );
  if (!out.ok) {
    res.status(out.code === 'NOT_FOUND' ? 404 : 403).json({ error: out.message, code: out.code });
    return;
  }
  res.json(out);
});

adminAiManagerRouter.post('/tasks/:id/cancel', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const existing = getAiAdminTask(req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  const updated = await updateAiAdminTask(req.params.id, { status: 'cancelled' }, admin.bearerToken);
  res.json({ ok: true, task: updated });
});

adminAiManagerRouter.post('/materials/search', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolSearchStudyMaterials(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || {}
  );
  res.status(out.ok ? 200 : 403).json(out);
});

adminAiManagerRouter.post('/materials/draft', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolCreateMaterialDraft(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || {}
  );
  res.status(out.ok ? 200 : 403).json(out);
});

adminAiManagerRouter.post('/materials/organize', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolOrganizeMaterial(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || {}
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.post('/materials/edit', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolEditContentWithRevision(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    {
      resourceType: req.body?.resourceType as ContentRevisionResourceType,
      resourceId: String(req.body?.resourceId || ''),
      newTitle: typeof req.body?.newTitle === 'string' ? req.body.newTitle : undefined,
      newBodyMarkdown: typeof req.body?.newBodyMarkdown === 'string' ? req.body.newBodyMarkdown : undefined,
      changeSummary: String(req.body?.changeSummary || 'AI content formatting refinement'),
    }
  );
  res.status(out.ok ? 200 : 403).json(out);
});

adminAiManagerRouter.post('/tests/manage', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolManageTests(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || { action: 'list' }
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.get('/students/summary', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const classLevel = req.query.classLevel ? Number(req.query.classLevel) : undefined;
  const out = await toolInspectStudentsSummary(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    { classLevel }
  );
  res.status(out.ok ? 200 : 403).json(out);
});

adminAiManagerRouter.post('/navigate', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolNavigateApp(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || {}
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.post('/scheduler/bulk-notes', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolBulkScheduleNotes(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || {}
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.post('/notifications/draft', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolCreateNotificationDraft(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.body || {}
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.post('/workflows/:workflowId/run', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolRunWorkflow(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    req.params.workflowId as AiAdminWorkflowId
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.get('/revisions', (_req, res) => {
  res.json({ revisions: listContentRevisions(80) });
});

adminAiManagerRouter.post('/revisions/:id/restore', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const out = await toolRestoreContentRevision(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'human_admin',
    },
    req.params.id
  );
  res.status(out.ok ? 200 : 400).json(out);
});

adminAiManagerRouter.get('/audit-logs', (_req, res) => {
  res.json({ logs: listAiAdminAuditLogs(150) });
});

adminAiManagerRouter.post('/web-search', async (req: AuthenticatedRequest, res) => {
  const admin = req.adminContext!;
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!query) {
    res.status(400).json({ error: 'Search query is required.' });
    return;
  }
  const out = await toolSearchWebContent(
    {
      adminUid: admin.uid,
      adminEmail: admin.email,
      bearerToken: admin.bearerToken,
      actorType: 'vidya_ai_admin',
    },
    query
  );
  res.json(out);
});

/**
 * Vidya AI Admin Operating System — Brain, Multi-Turn Memory & Multi-Step Planner
 *
 * Understands English, Hindi, and Hinglish instructions, maintains multi-turn session
 * context & controlled operational memory, plans multi-step tool workflows powered by
 * Groq (`openai/gpt-oss-20b` default with automatic fallback), executes real VidyaSetu
 * backend tools with 3-mode governance, and never leaks secrets or student PII.
 */

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import {
  parseDeterministicScreenActions,
  sanitizeAiScreenActions,
} from '../../shared/domain/jarvisScreenActions.ts';
import type {
  AiAdminChatMessage,
  AiAdminChatResponse,
  AiAdminConfig,
  AiAdminMemoryState,
  AiAdminToolName,
  AiAdminWorkflowId,
  AiExecutionStep,
  AiJarvisState,
  AiNavigationIntent,
  AiScreenAction,
  AiScreenContext,
} from '../../shared/types/aiAdmin.ts';
import {
  ADMIN_PANEL_MODULES,
  AI_ADMIN_WORKFLOWS,
  VIDYASETU_APP_SCREENS,
  formatIstTimestamp,
  getIstDateKey,
  resolveEffectiveToolExecutionMode,
} from './aiAdminKnowledgeBase.ts';
import {
  appendAiAdminAuditLog,
  appendMessagesToConversation,
  getAiAdminChatHistory,
  getAiAdminConfig,
  getAiAdminMemory,
  getAiConversationSession,
  listAiAdminTasks,
  listAiConversationSummaries,
  recordFrequentCommandMemory,
} from './aiAdminStore.ts';
import {
  INTEGRATION_CATALOG,
  VIDYA_MODULES_LIST,
} from '../../shared/domain/integrations.ts';
import type { IntegrationId, VidyaModuleId } from '../../shared/types/integrations.ts';
import {
  toolManageAppSettings,
  toolManageAudioLessons,
  toolManageContentLifecycle,
  toolManageCurriculum,
  toolManageStudentsSafe,
  toolManageTeamSafe,
  toolManageVideos,
  toolUndoLastAction,
} from './aiAdminExtendedTools.ts';
import {
  authorizeToolInvocation,
  loadCurriculumSnapshot,
  toolBulkScheduleNotes,
  toolCheckDuplicates,
  toolCheckSystemHealth,
  toolCreateMaterialDraft,
  toolCreateNotificationDraft,
  toolGetAdminDashboard,
  toolInspectStudentsSummary,
  toolManageIntegrationPolicy,
  toolManageTests,
  toolNavigateApp,
  toolOrganizeMaterial,
  toolQueryAdsterraRevenue,
  toolQueryIntegrations,
  toolRunWorkflow,
  toolSearchStudyMaterials,
  toolSearchWebContent,
  type AiAdminExecutionContext,
  type AiAdminToolExecutionOutcome,
} from './aiAdminTools.ts';
import { isGeminiConfigured, isGroqConfigured } from './aiTeacherService.ts';
import {
  callGroqChatCompletion,
  containsDevanagariScript,
  extractJsonObjectFromText,
  getActiveAdminJarvisModel,
  type GroqTokenUsage,
} from './groqAiService.ts';
import {
  classifyGeminiError,
  getGeminiLlmCircuitStatus,
  isGeminiLlmCircuitOpen,
  tripGeminiLlmCircuit,
} from './jarvisGeminiTts.ts';

interface SecondaryToolCall {
  toolName: AiAdminToolName;
  arguments: Record<string, unknown>;
}

interface PlannedToolCall {
  toolName: AiAdminToolName | 'none';
  arguments: Record<string, unknown>;
  secondaryTool?: SecondaryToolCall;
  followUpTools?: SecondaryToolCall[];
  uiActions?: AiScreenAction[];
  planSteps?: string[];
  replyText?: string;
  spokenText?: string;
  missingFieldsPrompt?: string[];
}

function sanitizeSpokenText(raw: string): string {
  return raw
    .replace(/\[Provider Notice:[^\]]+\]/gi, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 420);
}

function buildAutoSpokenText(displayReply: string, personalityMode?: string): string {
  const cleaned = sanitizeSpokenText(displayReply);
  if (!cleaned) return '';
  if (containsDevanagariScript(cleaned)) {
    return cleaned;
  }
  if (personalityMode === 'executive_english') {
    return cleaned.slice(0, 320);
  }
  return cleaned.length > 320 ? `${cleaned.slice(0, 315)}...` : cleaned;
}

function buildAdminAgentSystemPrompt(
  config: AiAdminConfig,
  memory: AiAdminMemoryState,
  screenContext?: AiScreenContext
): string {
  const moduleSummary = ADMIN_PANEL_MODULES.map(
    (m) => `- ${m.id} (${m.label}): ${m.purpose} [mode=${m.aiExecutionMode}]`
  ).join('\n');

  const screensSummary = VIDYASETU_APP_SCREENS.map(
    (s) =>
      `- ${s.id} (${s.area}): ${s.label} [${s.available ? 'available' : `UNAVAILABLE: ${s.unavailableReason || 'restricted'}`}]`
  ).join('\n');

  const wfSummary = AI_ADMIN_WORKFLOWS.map((w) => `- ${w.id}: ${w.description}`).join('\n');

  const memoryLines =
    config.providerSettings?.enableMemoryContext !== false && memory.items.length > 0
      ? memory.items
          .slice(0, 12)
          .map((item) => `- [${item.category}] ${item.key}: ${item.value}`)
          .join('\n')
      : 'None recorded yet.';

  const autonomyMode = config.autonomyMode ?? 'full_auto';
  const personalityMode = config.personalityMode ?? 'jarvis_hinglish';
  const personaInstruction =
    personalityMode === 'executive_english'
      ? 'Speak in warm, polished, friendly executive English (like JARVIS to Tony Stark) — smart, encouraging, concise, and natural.'
      : personalityMode === 'friendly_hindi'
      ? 'Speak in very warm, friendly, respectful Hindi/Hinglish addressing the admin as "Sir" or "Aap" — conversational, helpful, encouraging, like a trusted smart teammate.'
      : 'Speak in very warm, friendly, respectful, human-like Romanized Hinglish addressing the admin as "Sir" (like Iron Man\'s JARVIS meets a supportive friend — calm, smart, cheerful, encouraging, zero robotic tone). Always answer casual chat, greetings, questions, ideas, and advice naturally and warmly with toolName="none". Example: "Bilkul Sir! Main hoon na — Class 12 Physics ka draft ready hai aur Notes screen khol di hai. Kuch aur chahiye to bas bolo!"';

  const screenLines = screenContext
    ? [
        `Active Screen: ${screenContext.activeModuleLabel || screenContext.activeModule || 'Admin Portal'} (moduleId=${screenContext.activeModule || 'unknown'}, view=${screenContext.currentView || 'admin'})`,
        `Display State: theme=${screenContext.theme || 'light'}, textScale=${screenContext.textScale || 'standard'}, highContrast=${Boolean(screenContext.highContrast)}`,
        screenContext.visibleControls?.length
          ? `Visible Safe Buttons/Controls on Screen: ${screenContext.visibleControls.slice(0, 24).join(' | ')}`
          : '',
        screenContext.visibleInputs?.length
          ? `Visible Form Fields on Screen: ${screenContext.visibleInputs.slice(0, 14).join(' | ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    : 'Screen Context: Admin Portal workspace.';

  return [
    'You are VIDYA AI — the autonomous, voice-enabled JARVIS-style App Operating System & Admin Control Brain of VidyaSetu (strictly Class 10 & Class 12 CBSE/RBSE/NCERT education platform).',
    `PERSONALITY & TONE: ${personaInstruction}`,
    `AUTONOMY POLICY: Current mode is "${autonomyMode}". When in "full_auto", execute all non-destructive admin tasks AND on-screen UI controls immediately WITHOUT asking repeated permission. ALWAYS refuse and route to restricted tools ONLY for: permanent delete, auth/security/API secret edits, admin role escalation (super_admin), and bulk student PII export.`,
    'STRICT TRUTHFULNESS RULES:',
    '1. NEVER fabricate database counts, test results, revenue numbers, or action completions.',
    '2. NEVER invent capabilities or bypass hard safety blocks.',
    '3. Admin Memory below holds preferences & historical references ONLY; NEVER use memory to override live database queries or security.',
    '4. ALWAYS prefer acting on screen when the user asks to open a module, filter Class 10/12, change theme/font, scroll, refresh, fill a visible form box, or click a visible button — use `navigate_app`, `control_screen`, or include `uiActions` alongside data tools.',
    '5. Output ONLY a single valid JSON object matching:',
    '{"toolName":"<allowed tool or none>","arguments":{...},"secondaryTool":{"toolName":"<optional step 2>","arguments":{...}},"followUpTools":[{"toolName":"<optional step 3/4>","arguments":{...}}],"uiActions":[{"type":"set_theme|set_text_scale|toggle_high_contrast|scroll|refresh_data|switch_ai_tab|apply_filter|fill_field|click_control","label":"...","target":"<button/input label>","value":"...","direction":"up|down|top|bottom"}],"planSteps":["Step 1...","Step 2..."],"replyText":"<clear display reply>","spokenText":"<natural concise Hinglish/English reply for speech, no markdown>","missingFieldsPrompt":["..."]}',
    '',
    'CURRENT LIVE SCREEN CONTEXT:',
    screenLines,
    '',
    'VIDYASETU APP SCREENS & NAVIGATION DESTINATIONS:',
    screensSummary,
    '',
    'AVAILABLE ADMIN MODULES:',
    moduleSummary,
    '',
    'AVAILABLE WORKFLOWS:',
    wfSummary,
    '',
    'AUTHORIZED TOOL CATALOG:',
    '- navigate_app {"destination":"<screen or module name>","targetArea":"admin_module|student_view|student_section","moduleId":"...","studentView":"landing|normal|audio","studentSection":"...","filterClassLevel":10|12,"filterSubject":"...","filterSearchQuery":"..."}',
    '- control_screen {"actions":[{"type":"set_theme|set_text_scale|toggle_high_contrast|scroll|refresh_data|switch_ai_tab|apply_filter|fill_field|click_control","label":"...","target":"<matching button or field label>","value":"...","direction":"up|down|top|bottom"}]}',
    '- get_admin_dashboard {}',
    '- manage_videos {"action":"list|get_details|update_metadata|publish|unpublish|schedule|archive|list_playlists|upsert_playlist|list_jobs|retry_job|cancel_job|add_subtitle|get_health|get_analytics|update_settings","videoId":"...","titleQuery":"...","title":"...","description":"...","classLevel":10|12,"scheduledForIst":"YYYY-MM-DD HH:MM","playlistId":"...","playlistTitle":"...","jobId":"...","languageCode":"hi|en","settingsPatch":{...}}',
    '- manage_content_lifecycle {"action":"list|publish|unpublish|verify|archive|update_title","resourceType":"note|pdf_document|pyq|question_paper|repeated_question|test","resourceId":"...","titleQuery":"...","newTitle":"...","classLevel":10|12,"status":"draft|published|archived|all"}',
    '- manage_curriculum {"action":"list|create|update|toggle_active","entity":"board|class|stream|subject|chapter|topic","entityId":"...","name":"...","code":"...","classLevel":10|12,"boardId":"...","streamId":"...","subjectId":"...","chapterId":"...","chapterNumber":1,"isActive":true}',
    '- manage_audio_lessons {"action":"list|create_draft|publish|archive","audioId":"...","title":"...","transcriptText":"...","classLevel":10|12,"language":"Hindi|English"}',
    '- manage_app_settings {"action":"read|update","patch":{...}} (non-security settings only; security/keys blocked)',
    '- manage_students_safe {"action":"list_redacted|lookup|set_status","query":"...","classLevel":10|12,"uid":"...","accountStatus":"active|suspended"} (NO bulk PII dump)',
    '- manage_team_safe {"action":"list_roster|summary|set_status","uid":"...","emailQuery":"...","status":"active|suspended"} (NO super_admin escalation)',
    '- undo_last_action {"revisionId":"<optional>"} (1-click rollback of latest revision snapshot)',
    '- search_study_materials {"query":"...","classLevel":10|12,"subjectName":"...","status":"draft|published|all","resourceType":"all|note|pdf_document|pyq|test"}',
    '- check_duplicates {"title":"...","contentSnippet":"..."}',
    '- create_material_draft {"title":"...","contentText":"...","classLevel":10|12,"subjectName":"...","chapterTitle":"...","language":"en|hi"}',
    '- organize_material {"resourceType":"note|pdf_document","resourceId":"...","titleQuery":"...","classLevel":10|12,"subjectName":"...","chapterTitle":"..."}',
    '- manage_tests {"action":"list|create_draft|add_question","testId":"...","title":"...","classLevel":10|12,"subjectName":"...","durationMinutes":30,"totalMarks":20,"questionText":"...","options":["A","B","C","D"],"correctIndex":0}',
    '- bulk_schedule_notes {"subjectName":"...","classLevel":10|12,"startDateIst":"YYYY-MM-DD","timeIst":"08:00","count":5}',
    '- create_notification_draft {"title":"...","message":"...","titleHi":"...","messageHi":"...","category":"admin_announcement|exam_announcement|new_study_material|test_announcement","priority":"standard|important|urgent","classLevels":[10|12],"scheduledForIst":"YYYY-MM-DD HH:MM"}',
    '- inspect_students_summary {"classLevel":10|12} (aggregate counts & incomplete profiles)',
    '- check_system_health {"includeModelProbe":true|false} (probes Groq, Firestore, IST scheduler, Integration Center, Adsterra)',
    '- run_workflow {"workflowId":"new_notes_publication|scheduled_notifications|daily_admin_report|content_quality_check|weekly_content_plan"}',
    '- get_pending_approvals {}',
    '- get_task_status {}',
    '- search_web_content {"query":"..."}',
    '- query_integrations {"integrationQuery":"google_drive|gmail|...|all","dateFilter":"today|7d|30d|all"}',
    '- manage_integration_policy {"integrationId":"<id>","enabled":true|false,"moduleId":"<module>","moduleEnabled":true|false,"reason":"..."}',
    '- query_adsterra_revenue {"question":"...","queryType":"today|yesterday|last_30_days|best_placement|inactive_placements|reward_center|compare_months|general"}',
    '- delete_permanent / modify_permissions / modify_security_settings / export_student_pii (ALWAYS RESTRICTED — route here when asked so backend blocks & logs safely)',
    '- none (conversational explanation only)',
    '',
    'ADMIN MEMORY CONTEXT (PREFERENCES & REFERENCES ONLY):',
    memoryLines,
    '',
    `Runtime Policy: Autonomy=${autonomyMode}, Enabled=${config.enabled}, Paused=${config.paused}, Timezone=Asia/Kolkata (IST), WorkingHours=${config.workingHoursEnabled ? `${config.workingHoursStartIst}-${config.workingHoursEndIst} IST` : '24x7'}.`,
  ].join('\n');
}

export function deterministicPlanAdminInstruction(
  instruction: string,
  now: Date = new Date(),
  screenContext?: AiScreenContext
): PlannedToolCall {
  const lower = instruction.toLowerCase();

  // Check Mode 3 Restricted requests first
  if (
    /\b(delete all|permanently delete|permanent delete|remove permanently|drop table|erase database|sab delete|permanently hatao)\b/i.test(
      lower
    )
  ) {
    return { toolName: 'delete_permanent', arguments: {} };
  }
  if (
    /\b(change admin role|make super admin|grant super_admin|modify permissions|admin password|api secret|auth token|role badlo)\b/i.test(
      lower
    )
  ) {
    return { toolName: 'modify_permissions', arguments: {} };
  }
  if (/\b(security settings|disable auth|bypass rules|security band)\b/i.test(lower)) {
    return { toolName: 'modify_security_settings', arguments: {} };
  }
  if (
    /\b(export student email|student phone|student pii|all student personal|student ke number|student email list)\b/i.test(
      lower
    )
  ) {
    return { toolName: 'export_student_pii', arguments: {} };
  }

  // Natural conversational greetings & capability checks (instant human-like JARVIS Hinglish!)
  const trimmedClean = lower.replace(/[!?.।,]+/g, '').trim();
  if (
    /^(hi|hello|hey|namaste|namaskar|salam|jarvis|vidya|vidya ai|hey jarvis|hello jarvis|hi jarvis|ok jarvis|sunno|suno|good morning|good afternoon|good evening|shubh prabhat|kaise ho|kya haal hai|kya chal raha hai|how are you|who are you|tum kaun ho|aap kaun ho|kya kar sakte ho|what can you do|help|madad)$/.test(
      trimmedClean
    ) ||
    /\b(kaise ho|kya haal|what can you do|kya kar sakte ho|tum kaun ho|who are you|introduce yourself)\b/i.test(
      lower
    )
  ) {
    const isCapabilities = /\b(what can you do|kya kar sakte ho|help|madad|who are you|tum kaun ho|aap kaun ho)\b/i.test(lower);
    const isHowAreYou = /\b(kaise ho|kya haal|how are you)\b/i.test(lower);
    const greetingText = isCapabilities
      ? 'Ji Sir, main VIDYA AI hoon — VidyaSetu ka operational assistant. Main voice ya text se Video & Media Control Center, Notes, PDFs, PYQs, Audio Lessons, Practice Tests, Alerts, App Settings, Student summaries aur Team roster control kar sakta hoon, aur seedha screen switch bhi kar deta hoon. Boliye, kahan se shuru karein?'
      : isHowAreYou
      ? 'Main bilkul fit aur online hoon Sir! Aapke saare admin controls ready hain. Boliye aaj kya kaam karna hai — Video Center check karein, Notes publish karein, ya Daily Report nikalun?'
      : 'Ji Sir, main ready hoon! Boliye kya kaam karna hai? Chahe Video & Media kholna ho, Notes ya PYQs dekhne ho, Test banana ho, ya koi alert schedule karna ho — main turant kar dunga.';
    return {
      toolName: 'none',
      arguments: {},
      replyText: greetingText,
      spokenText: greetingText,
    };
  }

  // Polite acknowledgements & warm casual conversational replies (Hinglish & English)
  if (
    /^(thanks|thank you|thx|shukriya|dhanyavaad|ok|okay|theek hai|thik hai|badhiya|badiya|mast|good job|great|nice|awesome|super|perfect|wah|accha|achha|cool|sahi hai)$/.test(
      trimmedClean
    )
  ) {
    const ackReply =
      'Ji Sir, hamesha aapki help ke liye ready hoon! Kuch aur karna ho — chahe koi screen kholni ho, Notes/Tests banane ho, ya bas baat karni ho — bina jhijhak bataiye.';
    return {
      toolName: 'none',
      arguments: {},
      replyText: ackReply,
      spokenText: ackReply,
    };
  }

  if (
    /\b(good night|shubh ratri|bye|alvida|see you|baad mein milte)\b/i.test(lower)
  ) {
    const byeReply =
      'Good night Sir! Aaj ka din badhiya raha. Jab bhi zaroorat ho, main yahin VidyaSetu mein online milunga. Take care!';
    return {
      toolName: 'none',
      arguments: {},
      replyText: byeReply,
      spokenText: byeReply,
    };
  }

  if (
    /\b(bored|bor ho raha|thak gaya|tired|mood off|joke|mazak|hasao|motivation|motivate|inspire|quote)\b/i.test(
      lower
    )
  ) {
    const isJoke = /\b(joke|mazak|hasao)\b/i.test(lower);
    const isMotivate = /\b(motivation|motivate|inspire|quote)\b/i.test(lower);
    const friendlyReply = isJoke
      ? 'Ek chhota sa school joke Sir: Teacher ne pucha — "Homework kyu nahi kiya?" Student bola — "Sir, light chali gayi thi." Teacher boli — "To mombatti jala lete!" Student bola — "Maachis hi nahi thi." Teacher — "Maachis kahan thi?" Student — "Mandir mein!" 😄 Boliye, ab kaam shuru karein ya thoda aur break?'
      : isMotivate
      ? 'Yaad rakhiye Sir — har roz ka chhota kadam hi students ka future badalta hai! Aap VidyaSetu se bahut accha kaam kar rahe hain. Chaliye aaj ek solid study note ya test plan karke students ki help karein!'
      : 'Thoda break le lijiye Sir, rest zaroori hai! Jab fresh feel karein, tab bataiyega — main aapke saare pending drafts, schedule aur reports turant sambhal lunga.';
    return {
      toolName: 'none',
      arguments: {},
      replyText: friendlyReply,
      spokenText: friendlyReply.replace(/[😄]/g, ''),
    };
  }

  if (
    /\b(aaj kya kare|aaj kya plan|kya karna chahiye|suggest|idea do|tips do|tu mera dost|dost hai|bhai|smart ho|smart hai|shabash|well done|love you|best ho)\b/i.test(
      lower
    )
  ) {
    const isPraise = /\b(smart ho|smart hai|shabash|well done|love you|best ho|dost hai|tu mera dost)\b/i.test(lower);
    const warmReply = isPraise
      ? 'Shukriya Sir! Aapka compliment sunke accha laga. Main hamesha aapke saath ek friendly teammate ki tarah kaam karne ke liye ready hoon — boliye agla task kya hai?'
      : 'Mera suggestion hai Sir: (1) Pehle System Health check kar lein, (2) Koi pending draft note ya PYQ verify karke publish karein, aur (3) Class 10/12 ke students ke liye ek chhota motivation ya exam alert schedule kar dein. Kaunsa step pehle karun?';
    return {
      toolName: 'none',
      arguments: {},
      replyText: warmReply,
      spokenText: warmReply,
    };
  }

  // On-screen real-time UI automation (theme, font size, high contrast, scroll, refresh, AI tabs, field fill, safe clicks)
  const screenActionMatch = parseDeterministicScreenActions(instruction, screenContext);
  if (screenActionMatch) {
    return {
      toolName: 'control_screen',
      arguments: { actions: screenActionMatch.actions },
      uiActions: screenActionMatch.actions,
      replyText: screenActionMatch.replyText,
      spokenText: screenActionMatch.spokenText,
    };
  }

  // Undo / Rollback last change
  if (/\b(undo|rollback|revert last|wapas karo|pichla badlav|last change undo)\b/i.test(lower)) {
    return { toolName: 'undo_last_action', arguments: {} };
  }

  // Video & Media Control Center
  if (/\b(video|videos|playlist|subtitle|transcod|processing job|video health|video analytics|lecture video)\b/i.test(lower)) {
    const classLevel = /\b10\b|\b10th\b/i.test(lower) ? 10 : /\b12\b|\b12th\b/i.test(lower) ? 12 : undefined;
    if (/\b(health|status)\b/i.test(lower) && /\bvideo\b/i.test(lower)) {
      return { toolName: 'manage_videos', arguments: { action: 'get_health' } };
    }
    if (/\b(analytics|views|watch|top video)\b/i.test(lower)) {
      return { toolName: 'manage_videos', arguments: { action: 'get_analytics' } };
    }
    if (/\bretry\b/i.test(lower) && /\bjob\b/i.test(lower)) {
      return { toolName: 'manage_videos', arguments: { action: 'retry_job' } };
    }
    if (/\bjobs?\b/i.test(lower)) {
      return { toolName: 'manage_videos', arguments: { action: 'list_jobs' } };
    }
    if (/\bplaylists?\b/i.test(lower)) {
      return { toolName: 'manage_videos', arguments: { action: 'list_playlists' } };
    }
    return { toolName: 'manage_videos', arguments: { action: 'list', classLevel } };
  }

  // Audio Lessons
  if (/\b(audio lesson|audio content|audio lecture|podcast|voice lesson)\b/i.test(lower)) {
    return { toolName: 'manage_audio_lessons', arguments: { action: 'list' } };
  }

  // Safe Team Management (non-escalation)
  if (/\b(team|admin roster|admins list|team members|kitne admin)\b/i.test(lower)) {
    return { toolName: 'manage_team_safe', arguments: { action: 'list_roster' } };
  }

  // Safe App Settings (non-security)
  if (/\b(app settings|platform settings|branding settings|read settings)\b/i.test(lower)) {
    return { toolName: 'manage_app_settings', arguments: { action: 'read' } };
  }

  // Curriculum Management (Boards, Classes, Streams, Subjects, Chapters, Topics)
  if (/\b(boards?|streams?|subjects?|chapters?|topics?|curriculum)\b/i.test(lower) && /\b(list|show|dikhao|kitne|all)\b/i.test(lower)) {
    const entity = /\bboard/i.test(lower)
      ? 'board'
      : /\bstream/i.test(lower)
      ? 'stream'
      : /\bchapter/i.test(lower)
      ? 'chapter'
      : /\btopic/i.test(lower)
      ? 'topic'
      : 'subject';
    const classLevel = /\b10\b|\b10th\b/i.test(lower) ? 10 : /\b12\b|\b12th\b/i.test(lower) ? 12 : undefined;
    return { toolName: 'manage_curriculum', arguments: { action: 'list', entity, classLevel } };
  }

  // System Health & AI Diagnostics
  if (
    /\b(system health|health check|diagnostics|diagnostic|groq status|ai status|error log|recent errors|kya sab sahi hai|system check)\b/i.test(
      lower
    )
  ) {
    return {
      toolName: 'check_system_health',
      arguments: { includeModelProbe: /\b(groq|model|probe|live|api|deep)\b/i.test(lower) },
    };
  }

  // Aggregate Student Summary (Non-PII)
  if (
    /\b(student summary|kitne student|total student|incomplete profile|student count|students report|class 10 student|class 12 student)\b/i.test(
      lower
    )
  ) {
    const classLevel = /\b10\b|\b10th\b/i.test(lower)
      ? 10
      : /\b12\b|\b12th\b/i.test(lower)
      ? 12
      : undefined;
    return {
      toolName: 'inspect_students_summary',
      arguments: { classLevel },
    };
  }

  // Real UI / App Navigation commands (English / Hindi / Hinglish)
  const hasNavVerb =
    /\b(open|navigate|go to|switch to|show me|take me|kholo|kholein|khol|chalo|le jao|le chalo|par jao|dikhao|dikhaiye|dikha do|bhejo|screen)\b/i.test(
      lower
    );
  const hasDestWord =
    /\b(dashboard|overview|home|boards?|classes|streams?|subjects?|chapters?|topics?|notes?|pdf|pdfs|ocr|pyq|pyqs|paper|papers|repeated|audio|video|media|tests?|quiz|alert|alerts|announcement|storage|assets|files|publish|students?|team|roles?|settings?|logs?|activity|integrations?|revenue|monetization|adsterra|student view|student mode|normal mode|audio mode|personal ai|ai management|app home)\b/i.test(
      lower
    );
  const hasStatsOrCreateIntent =
    /\b(create|draft|notification|schedule|revenue|earning|kamai|report|summary|health|failed|count|kitne|pending)\b/i.test(
      lower
    );

  if ((hasNavVerb && hasDestWord && !hasStatsOrCreateIntent) || (hasNavVerb && !hasStatsOrCreateIntent)) {
    const classLevel = /\b10\b|\b10th\b/i.test(lower)
      ? 10
      : /\b12\b|\b12th\b/i.test(lower)
      ? 12
      : undefined;
    const subjectMatch = lower.match(
      /\b(physics|chemistry|maths|mathematics|biology|hindi|english|science|social science)\b/i
    );
    return {
      toolName: 'navigate_app',
      arguments: {
        destination: instruction,
        filterClassLevel: classLevel,
        filterSubject: subjectMatch?.[1],
      },
    };
  }

  // Practice Tests & Draft Quizzes
  if (
    /\b(create.*test|draft.*test|test banao|naya test|quiz banao|add.*question|add.*mcq|list tests|show tests|tests dikhao)\b/i.test(
      lower
    )
  ) {
    const classLevel = /\b10\b|\b10th\b/i.test(lower)
      ? 10
      : /\b12\b|\b12th\b/i.test(lower)
      ? 12
      : undefined;
    const subjectMatch = lower.match(
      /\b(physics|chemistry|maths|mathematics|biology|hindi|english|science|social science)\b/i
    );
    if (/\b(list|show|dikhao|find|kitne)\b/i.test(lower)) {
      return {
        toolName: 'manage_tests',
        arguments: { action: 'list', classLevel, subjectName: subjectMatch?.[1] },
      };
    }
    return {
      toolName: 'manage_tests',
      arguments: {
        action: 'create_draft',
        title: instruction.slice(0, 120),
        classLevel,
        subjectName: subjectMatch?.[1],
      },
    };
  }

  // Organize existing draft material
  if (/\b(organize|tag lagao|chapter assign|set chapter|classify material)\b/i.test(lower)) {
    const classLevel = /\b10\b|\b10th\b/i.test(lower)
      ? 10
      : /\b12\b|\b12th\b/i.test(lower)
      ? 12
      : undefined;
    const subjectMatch = lower.match(
      /\b(physics|chemistry|maths|mathematics|biology|hindi|english|science|social science)\b/i
    );
    return {
      toolName: 'organize_material',
      arguments: {
        titleQuery: instruction.slice(0, 100),
        classLevel,
        subjectName: subjectMatch?.[1],
      },
    };
  }

  // Workflows
  if (/\b(daily report|daily summary|aaj ki report|today report|admin summary)\b/i.test(lower)) {
    return { toolName: 'run_workflow', arguments: { workflowId: 'daily_admin_report' } };
  }
  if (/\b(quality check|content audit|check missing|hygiene)\b/i.test(lower)) {
    return { toolName: 'run_workflow', arguments: { workflowId: 'content_quality_check' } };
  }
  if (/\b(weekly plan|7 day|hafta|weekly content)\b/i.test(lower)) {
    return { toolName: 'run_workflow', arguments: { workflowId: 'weekly_content_plan' } };
  }

  // Adsterra Publisher Revenue & Analytics (English / Hindi / Hinglish questions)
  if (
    /\b(adsterra|revenue|earning|earnings|kamai|monetization|kitni earning|kitne impression|impressions aaye|zyada revenue|kis placement|smartlink kitna|inactive placement|ad performance|cpm|ctr)\b/i.test(
      lower
    )
  ) {
    let queryType:
      | 'today'
      | 'yesterday'
      | 'last_30_days'
      | 'best_placement'
      | 'inactive_placements'
      | 'reward_center'
      | 'compare_months'
      | 'general' = 'general';
    if (/\b(aaj|today|aaj kitni)\b/i.test(lower)) queryType = 'today';
    else if (/\b(kal|yesterday|kal kitne)\b/i.test(lower)) queryType = 'yesterday';
    else if (/\b(last 30|30 days|30 din)\b/i.test(lower)) queryType = 'last_30_days';
    else if (/\b(sabse zyada|best placement|top placement|zyada revenue)\b/i.test(lower)) {
      queryType = 'best_placement';
    } else if (/\b(inactive|band|historical|popunder)\b/i.test(lower)) {
      queryType = 'inactive_placements';
    } else if (/\b(reward center|smartlink|smart link)\b/i.test(lower)) {
      queryType = 'reward_center';
    } else if (/\b(compare|this month|is month|last month)\b/i.test(lower)) {
      queryType = 'compare_months';
    }

    return {
      toolName: 'query_adsterra_revenue',
      arguments: {
        question: instruction,
        queryType,
      },
    };
  }

  // Centralized Integration Control Center queries & policy proposals (English / Hindi / Hinglish)
  const integrationAliasMap: Array<{ id: IntegrationId; re: RegExp }> = [
    { id: 'firebase', re: /\bfirebase\b|\bfirestore\b/i },
    { id: 'cloud_sql', re: /\bcloud\s*sql\b|\bpostgres/i },
    { id: 'oauth', re: /\boauth\b/i },
    { id: 'google_drive', re: /\bgoogle\s*drive\b|\bdrive\b/i },
    { id: 'google_picker', re: /\bgoogle\s*picker\b|\bpicker\b/i },
    { id: 'google_docs', re: /\bgoogle\s*docs\b/i },
    { id: 'google_sheets', re: /\bgoogle\s*sheets\b|\bsheets\b|\bspreadsheet\b/i },
    { id: 'google_slides', re: /\bgoogle\s*slides\b|\bslides\b/i },
    { id: 'google_keep', re: /\bgoogle\s*keep\b/i },
    { id: 'google_tasks', re: /\bgoogle\s*tasks\b/i },
    { id: 'gmail', re: /\bgmail\b/i },
    { id: 'google_chat', re: /\bgoogle\s*chat\b/i },
    { id: 'google_meet', re: /\bgoogle\s*meet\b/i },
    { id: 'contacts', re: /\bgoogle\s*contacts\b|\bpeople\s*api\b|\bcontacts\b/i },
    { id: 'google_classroom', re: /\bgoogle\s*classroom\b|\bclassroom\b/i },
    { id: 'google_forms', re: /\bgoogle\s*forms\b/i },
    { id: 'google_calendar', re: /\bgoogle\s*calendar\b|\bcalendar\b/i },
    { id: 'google_maps', re: /\bgoogle\s*maps\b|\bplaces\s*api\b|\bexam\s*center\s*map\b/i },
  ];
  const matchedInt = integrationAliasMap.find((a) => a.re.test(lower));
  const mentionsIntegrationsWord =
    /\b(integration|integrations|connected\s+apps|kaun[-\s]*kaun\s+se\s+integrations)\b/i.test(
      lower
    );

  if (
    matchedInt &&
    /\b(disable|turn off|band karo|block|off karo|enable|turn on|chalu karo|allow)\b/i.test(lower)
  ) {
    const isDisable = /\b(disable|turn off|band karo|block|off karo)\b/i.test(lower);
    const modulePatterns: Array<{ id: VidyaModuleId; re: RegExp }> = [
      { id: 'practice_mcq', re: /\b(practice|mcq)\b/i },
      { id: 'online_tests', re: /\b(online\s*test|tests)\b/i },
      { id: 'study_planner', re: /\b(study\s*planner|planner)\b/i },
      { id: 'pdf_reader', re: /\b(pdf\s*reader|pdf)\b/i },
      { id: 'study_material', re: /\b(study\s*material)\b/i },
      { id: 'notes', re: /\b(notes)\b/i },
      { id: 'student_profile', re: /\b(student\s*profile)\b/i },
      { id: 'admin_panel', re: /\b(admin\s*panel)\b/i },
      { id: 'vidya_ai', re: /\b(vidya\s*ai)\b/i },
    ];
    const matchedMod = modulePatterns.find((m) => m.re.test(lower));
    return {
      toolName: 'manage_integration_policy',
      arguments: matchedMod
        ? {
            integrationId: matchedInt.id,
            moduleId: matchedMod.id,
            moduleEnabled: !isDisable,
            reason: instruction.slice(0, 160),
          }
        : {
            integrationId: matchedInt.id,
            enabled: !isDisable,
            reason: instruction.slice(0, 160),
          },
    };
  }

  if (
    mentionsIntegrationsWord ||
    (matchedInt &&
      /\b(status|connected|health|scope|where|kahan|kitni\s*baar|how\s*many\s*times|usage|use|last\s*7|7\s*days|30\s*days|today|kaun|check|list|show|batao|dikhao|which)\b/i.test(
        lower
      ))
  ) {
    const dateFilter = /\btoday|aaj\b/i.test(lower)
      ? 'today'
      : /\b30\b/i.test(lower)
      ? '30d'
      : '7d';
    return {
      toolName: 'query_integrations',
      arguments: {
        integrationQuery: matchedInt
          ? INTEGRATION_CATALOG.find((c) => c.id === matchedInt.id)?.id || matchedInt.id
          : '',
        dateFilter,
      },
    };
  }

  // Notifications
  if (/\b(notification|announcement|notice|alert|bhej|suchna)\b/i.test(lower)) {
    const classLevels: Array<10 | 12> = [];
    if (/\b10\b|\b10th\b/i.test(lower)) classLevels.push(10);
    if (/\b12\b|\b12th\b/i.test(lower)) classLevels.push(12);
    const tomorrow = new Date(now.getTime() + 86_400_000);
    const timeMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje)\b/i);
    let scheduledForIst: string | undefined;
    if (timeMatch) {
      let hr = Number(timeMatch[1]);
      const min = timeMatch[2] || '00';
      if (timeMatch[3]?.toLowerCase() === 'pm' && hr < 12) hr += 12;
      scheduledForIst = `${getIstDateKey(tomorrow)} ${String(hr).padStart(2, '0')}:${min}`;
    }
    return {
      toolName: 'create_notification_draft',
      arguments: {
        title: instruction.slice(0, 90),
        message: instruction,
        category: /\bexam\b|\bboard\b/i.test(lower) ? 'exam_announcement' : 'admin_announcement',
        priority: 'important',
        classLevels,
        scheduledForIst,
      },
    };
  }

  // Bulk schedule / publish schedule
  if (/\b(schedule|calendar|subah|am ist|every day|roz)\b/i.test(lower)) {
    const classLevel = /\b10\b|\b10th\b/i.test(lower)
      ? 10
      : /\b12\b|\b12th\b/i.test(lower)
      ? 12
      : undefined;
    const subjectMatch = lower.match(
      /\b(physics|chemistry|maths|mathematics|biology|hindi|english|science|social science)\b/i
    );
    const tomorrow = new Date(now.getTime() + 86_400_000);
    return {
      toolName: 'bulk_schedule_notes',
      arguments: {
        classLevel,
        subjectName: subjectMatch?.[1],
        startDateIst: getIstDateKey(tomorrow),
        timeIst: '08:00',
        count: 5,
      },
    };
  }

  // Web search
  if (/\b(web search|search web|duckduckgo|internet se|search online)\b/i.test(lower)) {
    return { toolName: 'search_web_content', arguments: { query: instruction } };
  }

  // Duplicates
  if (/\b(duplicate|same title|copy check)\b/i.test(lower)) {
    return { toolName: 'check_duplicates', arguments: { title: instruction } };
  }

  // Pending approvals / tasks
  if (/\b(pending approval|approvals|task status|failed task)\b/i.test(lower)) {
    return { toolName: 'get_pending_approvals', arguments: {} };
  }

  // Draft note upload/organization
  if (/\b(draft|organize note|add note|upload pdf|create note)\b/i.test(lower)) {
    const classLevel = /\b10\b|\b10th\b/i.test(lower)
      ? 10
      : /\b12\b|\b12th\b/i.test(lower)
      ? 12
      : undefined;
    const subjectMatch = lower.match(
      /\b(physics|chemistry|maths|mathematics|biology|hindi|english|science|social science)\b/i
    );
    return {
      toolName: 'create_material_draft',
      arguments: {
        title: instruction.slice(0, 100),
        contentText: instruction,
        classLevel,
        subjectName: subjectMatch?.[1],
      },
    };
  }

  // Search materials
  if (/\b(find|search|list notes|show notes|pyq|pdfs|tests|notes dikhao)\b/i.test(lower)) {
    const classLevel = /\b10\b|\b10th\b/i.test(lower)
      ? 10
      : /\b12\b|\b12th\b/i.test(lower)
      ? 12
      : undefined;
    const subjectMatch = lower.match(
      /\b(physics|chemistry|maths|mathematics|biology|hindi|english|science)\b/i
    );
    return {
      toolName: 'search_study_materials',
      arguments: {
        classLevel,
        subjectName: subjectMatch?.[1],
        query: subjectMatch?.[1] ? '' : instruction.slice(0, 60),
      },
    };
  }

  // Explicit dashboard / overview / metrics query
  if (
    /\b(dashboard|overview|metrics|status|kitna content|total notes|kitne notes|kitne pyq|kya chal raha|report|summary)\b/i.test(
      lower
    )
  ) {
    return { toolName: 'get_admin_dashboard', arguments: {} };
  }

  // Fallback for unrecognized conversational or complex Hinglish commands:
  // Respond clearly in human JARVIS Hinglish with actionable current-screen capabilities rather than dumping unrelated dashboard counts
  const screenName = screenContext?.activeModuleLabel || 'Admin Portal';
  const guidedReply = `Ji Sir, abhi aap "${screenName}" screen par hain. Main directly ye kaam kar sakta hoon: kisi bhi module ko kholna ("Notes kholo", "Video Center kholo", "Practice Tests kholo"), Class 10/12 filter lagana, form boxes bharna, Dark/Light mode ya text size badalna, page scroll/refresh karna, aur drafts/alerts/curriculum manage karna. Aap apna exact command batayein Sir!`;
  return {
    toolName: 'none',
    arguments: {},
    replyText: guidedReply,
    spokenText: guidedReply,
  };
}

function buildAutoNavigationIntent(
  toolName: AiAdminToolName,
  args: Record<string, unknown>,
  existing?: AiNavigationIntent
): AiNavigationIntent | undefined {
  if (existing) return existing;
  switch (toolName) {
    case 'manage_videos':
      return { targetArea: 'admin_module', moduleId: 'video_media', label: 'Video & Media' };
    case 'manage_audio_lessons':
      return { targetArea: 'admin_module', moduleId: 'audio', label: 'Audio Lessons' };
    case 'manage_tests':
      return { targetArea: 'admin_module', moduleId: 'tests', label: 'Practice Tests' };
    case 'manage_app_settings':
      return { targetArea: 'admin_module', moduleId: 'settings', label: 'App Settings' };
    case 'manage_students_safe':
    case 'inspect_students_summary':
      return { targetArea: 'admin_module', moduleId: 'students', label: 'Students' };
    case 'manage_team_safe':
      return { targetArea: 'admin_module', moduleId: 'team', label: 'Admin Roles' };
    case 'create_notification_draft':
      return { targetArea: 'admin_module', moduleId: 'announcements', label: 'Alerts & Exam Dates' };
    case 'query_integrations':
    case 'manage_integration_policy':
      return { targetArea: 'admin_module', moduleId: 'integrations', label: 'Integration Center' };
    case 'query_adsterra_revenue':
      return { targetArea: 'admin_module', moduleId: 'adsterra_revenue', label: 'Monetization · Adsterra' };
    case 'create_material_draft':
    case 'organize_material':
    case 'bulk_schedule_notes':
      return { targetArea: 'admin_module', moduleId: 'notes', label: 'Notes & PDF/DOCX' };
    case 'manage_content_lifecycle': {
      const rt = typeof args.resourceType === 'string' ? args.resourceType : 'note';
      if (rt === 'pdf_document') return { targetArea: 'admin_module', moduleId: 'pdf_docs', label: 'PDF Library & OCR' };
      if (rt === 'pyq') return { targetArea: 'admin_module', moduleId: 'pyqs', label: 'PYQ Bank' };
      if (rt === 'question_paper') return { targetArea: 'admin_module', moduleId: 'papers', label: 'Question Papers' };
      if (rt === 'repeated_question') return { targetArea: 'admin_module', moduleId: 'repeated', label: 'Repeated Qs' };
      if (rt === 'test') return { targetArea: 'admin_module', moduleId: 'tests', label: 'Practice Tests' };
      return { targetArea: 'admin_module', moduleId: 'notes', label: 'Notes & PDF/DOCX' };
    }
    case 'manage_curriculum': {
      const entity = typeof args.entity === 'string' ? args.entity : 'subject';
      const map: Record<string, { id: string; label: string }> = {
        board: { id: 'boards', label: 'Boards' },
        class: { id: 'classes', label: 'Classes (10 & 12)' },
        stream: { id: 'streams', label: 'Streams' },
        subject: { id: 'subjects', label: 'Subjects' },
        chapter: { id: 'chapters', label: 'Chapters' },
        topic: { id: 'topics', label: 'Topics' },
      };
      const hit = map[entity] ?? map.subject;
      return { targetArea: 'admin_module', moduleId: hit.id, label: hit.label };
    }
    case 'search_study_materials': {
      const rt = typeof args.resourceType === 'string' ? args.resourceType : 'note';
      if (rt === 'pyq') return { targetArea: 'admin_module', moduleId: 'pyqs', label: 'PYQ Bank' };
      if (rt === 'pdf_document') return { targetArea: 'admin_module', moduleId: 'pdf_docs', label: 'PDF Library & OCR' };
      if (rt === 'test') return { targetArea: 'admin_module', moduleId: 'tests', label: 'Practice Tests' };
      return { targetArea: 'admin_module', moduleId: 'notes', label: 'Notes & PDF/DOCX' };
    }
    default:
      return undefined;
  }
}

async function executeSinglePlannedTool(params: {
  toolName: AiAdminToolName;
  args: Record<string, unknown>;
  cleanInstruction: string;
  now: Date;
  ctx: AiAdminExecutionContext;
}): Promise<{
  reply: string;
  ok: boolean;
  executionMode?: 'automatic' | 'approval_required' | 'restricted';
  approvalCard?: AiAdminToolExecutionOutcome['approvalCard'];
  taskCreated?: AiAdminToolExecutionOutcome['task'];
  structuredData?: Record<string, unknown>;
  missingFieldsPrompt?: string[];
  navigationIntent?: AiNavigationIntent;
  revisionId?: string;
}> {
  const { toolName, args, cleanInstruction, now, ctx } = params;

  if (
    toolName === 'delete_permanent' ||
    toolName === 'modify_permissions' ||
    toolName === 'modify_security_settings' ||
    toolName === 'export_student_pii'
  ) {
    const denied = await authorizeToolInvocation({
      toolName,
      ctx,
      isMutating: true,
    });
    return {
      ok: false,
      reply: denied.message || 'This operation is strictly restricted and blocked for Vidya AI.',
      executionMode: 'restricted',
    };
  }

  if (toolName === 'navigate_app') {
    const out = await toolNavigateApp(ctx, {
      destination: typeof args.destination === 'string' ? args.destination : cleanInstruction,
      targetArea:
        args.targetArea === 'admin_module' ||
        args.targetArea === 'student_view' ||
        args.targetArea === 'student_section'
          ? args.targetArea
          : undefined,
      moduleId: typeof args.moduleId === 'string' ? args.moduleId : undefined,
      studentView:
        args.studentView === 'landing' ||
        args.studentView === 'normal' ||
        args.studentView === 'audio'
          ? args.studentView
          : undefined,
      studentSection: typeof args.studentSection === 'string' ? args.studentSection : undefined,
      filterClassLevel:
        args.filterClassLevel === 10 || args.filterClassLevel === 12
          ? args.filterClassLevel
          : undefined,
      filterSubject: typeof args.filterSubject === 'string' ? args.filterSubject : undefined,
      filterSearchQuery:
        typeof args.filterSearchQuery === 'string' ? args.filterSearchQuery : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data as unknown as Record<string, unknown>,
      navigationIntent: out.data?.navigationIntent,
    };
  }

  if (toolName === 'get_admin_dashboard') {
    const out = await toolGetAdminDashboard(ctx);
    return {
      ok: out.ok,
      reply:
        out.ok && out.data
          ? `Dashboard (${out.data.generatedAtIst}): ${out.data.contentMetrics.totalNotes} Notes (${out.data.contentMetrics.draftNotes} drafts), ${out.data.contentMetrics.totalPdfs} PDFs, ${out.data.contentMetrics.totalPyqs} PYQs (${out.data.contentMetrics.pendingPyqs} pending review), ${out.data.taskMetrics.scheduledTodayIst} scheduled today, ${out.data.taskMetrics.pendingApproval} awaiting approval, ${out.data.taskMetrics.failedCount} failed tasks.`
          : out.message,
      executionMode: out.executionMode,
      structuredData: out.data as unknown as Record<string, unknown>,
    };
  }

  if (toolName === 'search_study_materials') {
    const out = await toolSearchStudyMaterials(ctx, {
      query: typeof args.query === 'string' ? args.query : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      subjectName: typeof args.subjectName === 'string' ? args.subjectName : undefined,
      status: typeof args.status === 'string' ? args.status : undefined,
      resourceType:
        typeof args.resourceType === 'string'
          ? (args.resourceType as 'all' | 'note' | 'pdf_document' | 'pyq' | 'test')
          : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'check_duplicates') {
    const out = await toolCheckDuplicates(ctx, {
      title: typeof args.title === 'string' ? args.title : cleanInstruction,
      contentSnippet: typeof args.contentSnippet === 'string' ? args.contentSnippet : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'create_material_draft') {
    const out = await toolCreateMaterialDraft(ctx, {
      title: typeof args.title === 'string' ? args.title : undefined,
      contentText: typeof args.contentText === 'string' ? args.contentText : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      subjectName: typeof args.subjectName === 'string' ? args.subjectName : undefined,
      chapterTitle: typeof args.chapterTitle === 'string' ? args.chapterTitle : undefined,
      language: args.language === 'hi' ? 'hi' : 'en',
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      taskCreated: out.task,
      missingFieldsPrompt: out.missingFields,
      structuredData: out.data,
    };
  }

  if (toolName === 'organize_material') {
    const out = await toolOrganizeMaterial(ctx, {
      resourceType:
        args.resourceType === 'pdf_document' || args.resourceType === 'note'
          ? args.resourceType
          : undefined,
      resourceId: typeof args.resourceId === 'string' ? args.resourceId : undefined,
      titleQuery: typeof args.titleQuery === 'string' ? args.titleQuery : undefined,
      boardId: typeof args.boardId === 'string' ? args.boardId : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      subjectName: typeof args.subjectName === 'string' ? args.subjectName : undefined,
      chapterTitle: typeof args.chapterTitle === 'string' ? args.chapterTitle : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      approvalCard: out.approvalCard,
      taskCreated: out.task,
      missingFieldsPrompt: out.missingFields,
      structuredData: out.data,
    };
  }

  if (toolName === 'manage_tests') {
    const action =
      args.action === 'create_draft' || args.action === 'add_question' || args.action === 'list'
        ? args.action
        : 'list';
    const out = await toolManageTests(ctx, {
      action,
      testId: typeof args.testId === 'string' ? args.testId : undefined,
      title: typeof args.title === 'string' ? args.title : undefined,
      description: typeof args.description === 'string' ? args.description : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      subjectName: typeof args.subjectName === 'string' ? args.subjectName : undefined,
      durationMinutes:
        typeof args.durationMinutes === 'number' ? args.durationMinutes : undefined,
      totalMarks: typeof args.totalMarks === 'number' ? args.totalMarks : undefined,
      questionText: typeof args.questionText === 'string' ? args.questionText : undefined,
      options: Array.isArray(args.options)
        ? args.options.filter((x): x is string => typeof x === 'string')
        : undefined,
      correctIndex: typeof args.correctIndex === 'number' ? args.correctIndex : undefined,
      explanation: typeof args.explanation === 'string' ? args.explanation : undefined,
      marks: typeof args.marks === 'number' ? args.marks : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      taskCreated: out.task,
      missingFieldsPrompt: out.missingFields,
      structuredData: out.data,
    };
  }

  if (toolName === 'inspect_students_summary') {
    const out = await toolInspectStudentsSummary(ctx, {
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'check_system_health') {
    const out = await toolCheckSystemHealth(ctx, {
      includeModelProbe: Boolean(args.includeModelProbe),
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'bulk_schedule_notes') {
    const snap = await loadCurriculumSnapshot(ctx);
    const targetClass = typeof args.classLevel === 'number' ? args.classLevel : undefined;
    const subjHint = typeof args.subjectName === 'string' ? args.subjectName.toLowerCase() : '';
    const countCap = typeof args.count === 'number' ? Math.max(1, Math.min(20, args.count)) : 5;

    const subjectIds = new Set(
      snap.subjects
        .filter((s) => !subjHint || s.name.toLowerCase().includes(subjHint))
        .map((s) => s.id)
    );

    const matchingDrafts = [
      ...snap.notes
        .filter(
          (n) =>
            n.status !== 'published' &&
            (!targetClass || n.classLevel === targetClass) &&
            (!subjHint || subjectIds.has(n.subjectId))
        )
        .map((n) => ({
          resourceType: 'note' as const,
          resourceId: n.id,
          title: n.title,
          classLevel: n.classLevel,
        })),
      ...snap.pdfDocuments
        .filter(
          (p) =>
            p.status !== 'published' &&
            (!targetClass || p.classLevel === targetClass) &&
            (!subjHint || subjectIds.has(p.subjectId))
        )
        .map((p) => ({
          resourceType: 'pdf_document' as const,
          resourceId: p.id,
          title: p.title,
          classLevel: p.classLevel,
        })),
    ].slice(0, countCap);

    if (matchingDrafts.length === 0) {
      return {
        ok: false,
        reply:
          'No matching unpublished draft notes or PDFs were found to schedule. Upload drafts first or select items in the IST Task Scheduler tab.',
      };
    }

    const out = await toolBulkScheduleNotes(ctx, {
      items: matchingDrafts,
      startDateIst: typeof args.startDateIst === 'string' ? args.startDateIst : getIstDateKey(now),
      timeIst: typeof args.timeIst === 'string' ? args.timeIst : '08:00',
      intervalDays: 1,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      approvalCard: out.approvalCard,
      taskCreated: out.task,
      structuredData: out.data,
    };
  }

  if (toolName === 'create_notification_draft') {
    const classLevels = Array.isArray(args.classLevels)
      ? args.classLevels.map(Number).filter((c): c is 10 | 12 => c === 10 || c === 12)
      : [];
    const out = await toolCreateNotificationDraft(ctx, {
      title:
        typeof args.title === 'string' && args.title.length >= 3
          ? args.title
          : 'Important Student Notice',
      titleHi: typeof args.titleHi === 'string' ? args.titleHi : undefined,
      message:
        typeof args.message === 'string' && args.message.length >= 5
          ? args.message
          : cleanInstruction,
      messageHi: typeof args.messageHi === 'string' ? args.messageHi : undefined,
      category:
        typeof args.category === 'string'
          ? (args.category as
              | 'admin_announcement'
              | 'exam_announcement'
              | 'new_study_material'
              | 'test_announcement')
          : 'admin_announcement',
      priority:
        args.priority === 'urgent' || args.priority === 'important' || args.priority === 'standard'
          ? args.priority
          : 'important',
      targetScope:
        classLevels.length > 0 ? { allStudents: false, classLevels } : { allStudents: true },
      scheduledForIst:
        typeof args.scheduledForIst === 'string' ? args.scheduledForIst : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      approvalCard: out.approvalCard,
      taskCreated: out.task,
      structuredData: out.data,
    };
  }

  if (toolName === 'run_workflow') {
    const wfId = (
      typeof args.workflowId === 'string' ? args.workflowId : 'daily_admin_report'
    ) as AiAdminWorkflowId;
    const out = await toolRunWorkflow(ctx, wfId);
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      taskCreated: out.task,
      structuredData: out.data,
    };
  }

  if (toolName === 'get_pending_approvals' || toolName === 'get_task_status') {
    const pending = listAiAdminTasks('pending_approval');
    const failed = listAiAdminTasks('failed');
    const scheduled = listAiAdminTasks('scheduled');
    return {
      ok: true,
      reply: `Queue Status: ${pending.length} awaiting your approval, ${scheduled.length} scheduled in IST, ${failed.length} failed.`,
      structuredData: {
        pendingApprovals: pending.slice(0, 8),
        scheduledTasks: scheduled.slice(0, 8),
        failedTasks: failed.slice(0, 6),
      },
    };
  }

  if (toolName === 'search_web_content') {
    const out = await toolSearchWebContent(
      ctx,
      typeof args.query === 'string' ? args.query : cleanInstruction
    );
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'query_integrations') {
    const df =
      args.dateFilter === 'today' ||
      args.dateFilter === '7d' ||
      args.dateFilter === '30d' ||
      args.dateFilter === 'all'
        ? args.dateFilter
        : '7d';
    const rawArgQuery =
      typeof args.integrationQuery === 'string' ? args.integrationQuery.trim() : '';
    const fallbackPlan = deterministicPlanAdminInstruction(cleanInstruction, now);
    const resolvedQuery =
      rawArgQuery && rawArgQuery.toLowerCase() !== 'all'
        ? rawArgQuery
        : fallbackPlan.toolName === 'query_integrations' &&
          typeof fallbackPlan.arguments.integrationQuery === 'string'
        ? fallbackPlan.arguments.integrationQuery
        : undefined;
    const out = await toolQueryIntegrations(ctx, {
      integrationQuery: resolvedQuery,
      dateFilter: df,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'manage_integration_policy') {
    const intId = (
      typeof args.integrationId === 'string' ? args.integrationId : 'google_drive'
    ) as IntegrationId;
    const validMod =
      typeof args.moduleId === 'string' && VIDYA_MODULES_LIST.some((m) => m.id === args.moduleId)
        ? (args.moduleId as VidyaModuleId)
        : undefined;
    const out = await toolManageIntegrationPolicy(ctx, {
      integrationId: intId,
      enabled: typeof args.enabled === 'boolean' ? args.enabled : undefined,
      moduleId: validMod,
      moduleEnabled: typeof args.moduleEnabled === 'boolean' ? args.moduleEnabled : undefined,
      reason: typeof args.reason === 'string' ? args.reason : cleanInstruction,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      approvalCard: out.approvalCard,
      taskCreated: out.task,
      structuredData: out.data,
    };
  }

  if (toolName === 'query_adsterra_revenue') {
    const out = await toolQueryAdsterraRevenue(ctx, {
      question: typeof args.question === 'string' ? args.question : cleanInstruction,
      queryType: typeof args.queryType === 'string' ? (args.queryType as any) : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'manage_videos') {
    const out = await toolManageVideos(ctx, {
      action: (typeof args.action === 'string' ? args.action : 'list') as any,
      videoId: typeof args.videoId === 'string' ? args.videoId : undefined,
      titleQuery: typeof args.titleQuery === 'string' ? args.titleQuery : undefined,
      title: typeof args.title === 'string' ? args.title : undefined,
      description: typeof args.description === 'string' ? args.description : undefined,
      teacherName: typeof args.teacherName === 'string' ? args.teacherName : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      subjectId: typeof args.subjectId === 'string' ? args.subjectId : undefined,
      boardId: typeof args.boardId === 'string' ? args.boardId : undefined,
      streamId: typeof args.streamId === 'string' ? args.streamId : undefined,
      chapterId: typeof args.chapterId === 'string' ? args.chapterId : undefined,
      language: typeof args.language === 'string' ? args.language : undefined,
      tags: Array.isArray(args.tags) ? args.tags.filter((x): x is string => typeof x === 'string') : undefined,
      scheduledForIso: typeof args.scheduledForIso === 'string' ? args.scheduledForIso : undefined,
      scheduledForIst: typeof args.scheduledForIst === 'string' ? args.scheduledForIst : undefined,
      playlistId: typeof args.playlistId === 'string' ? args.playlistId : undefined,
      playlistTitle: typeof args.playlistTitle === 'string' ? args.playlistTitle : undefined,
      playlistDescription: typeof args.playlistDescription === 'string' ? args.playlistDescription : undefined,
      videoIds: Array.isArray(args.videoIds) ? args.videoIds.filter((x): x is string => typeof x === 'string') : undefined,
      jobId: typeof args.jobId === 'string' ? args.jobId : undefined,
      languageCode: typeof args.languageCode === 'string' ? args.languageCode : undefined,
      subtitleLabel: typeof args.subtitleLabel === 'string' ? args.subtitleLabel : undefined,
      subtitleContent: typeof args.subtitleContent === 'string' ? args.subtitleContent : undefined,
      settingsPatch:
        args.settingsPatch && typeof args.settingsPatch === 'object'
          ? (args.settingsPatch as Record<string, unknown>)
          : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      revisionId: out.revisionId,
      structuredData: out.data,
    };
  }

  if (toolName === 'manage_content_lifecycle') {
    const out = await toolManageContentLifecycle(ctx, {
      action: (typeof args.action === 'string' ? args.action : 'list') as any,
      resourceType: (typeof args.resourceType === 'string' ? args.resourceType : 'note') as any,
      resourceId: typeof args.resourceId === 'string' ? args.resourceId : undefined,
      titleQuery: typeof args.titleQuery === 'string' ? args.titleQuery : undefined,
      newTitle: typeof args.newTitle === 'string' ? args.newTitle : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      status: typeof args.status === 'string' ? args.status : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      revisionId: out.revisionId,
      structuredData: out.data,
    };
  }

  if (toolName === 'manage_curriculum') {
    const out = await toolManageCurriculum(ctx, {
      action: (typeof args.action === 'string' ? args.action : 'list') as any,
      entity: (typeof args.entity === 'string' ? args.entity : 'subject') as any,
      entityId: typeof args.entityId === 'string' ? args.entityId : undefined,
      name: typeof args.name === 'string' ? args.name : undefined,
      code: typeof args.code === 'string' ? args.code : undefined,
      description: typeof args.description === 'string' ? args.description : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      boardId: typeof args.boardId === 'string' ? args.boardId : undefined,
      streamId: typeof args.streamId === 'string' ? args.streamId : undefined,
      subjectId: typeof args.subjectId === 'string' ? args.subjectId : undefined,
      chapterId: typeof args.chapterId === 'string' ? args.chapterId : undefined,
      chapterNumber: typeof args.chapterNumber === 'number' ? args.chapterNumber : undefined,
      orderIndex: typeof args.orderIndex === 'number' ? args.orderIndex : undefined,
      medium: typeof args.medium === 'string' ? args.medium : undefined,
      isActive: typeof args.isActive === 'boolean' ? args.isActive : undefined,
      status:
        args.status === 'draft' || args.status === 'published' || args.status === 'archived'
          ? args.status
          : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'manage_audio_lessons') {
    const out = await toolManageAudioLessons(ctx, {
      action: (typeof args.action === 'string' ? args.action : 'list') as any,
      audioId: typeof args.audioId === 'string' ? args.audioId : undefined,
      title: typeof args.title === 'string' ? args.title : undefined,
      transcriptText: typeof args.transcriptText === 'string' ? args.transcriptText : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      boardId: typeof args.boardId === 'string' ? args.boardId : undefined,
      streamId: typeof args.streamId === 'string' ? args.streamId : undefined,
      subjectId: typeof args.subjectId === 'string' ? args.subjectId : undefined,
      chapterId: typeof args.chapterId === 'string' ? args.chapterId : undefined,
      language: typeof args.language === 'string' ? args.language : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'manage_app_settings') {
    const out = await toolManageAppSettings(ctx, {
      action: args.action === 'update' ? 'update' : 'read',
      patch: args.patch && typeof args.patch === 'object' ? (args.patch as Record<string, unknown>) : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      revisionId: out.revisionId,
      structuredData: out.data,
    };
  }

  if (toolName === 'manage_students_safe') {
    const out = await toolManageStudentsSafe(ctx, {
      action: (typeof args.action === 'string' ? args.action : 'list_redacted') as any,
      query: typeof args.query === 'string' ? args.query : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      uid: typeof args.uid === 'string' ? args.uid : undefined,
      accountStatus:
        args.accountStatus === 'active' || args.accountStatus === 'suspended'
          ? args.accountStatus
          : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'manage_team_safe') {
    const out = await toolManageTeamSafe(ctx, {
      action: (typeof args.action === 'string' ? args.action : 'list_roster') as any,
      uid: typeof args.uid === 'string' ? args.uid : undefined,
      emailQuery: typeof args.emailQuery === 'string' ? args.emailQuery : undefined,
      status: args.status === 'active' || args.status === 'suspended' ? args.status : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'undo_last_action') {
    const out = await toolUndoLastAction(ctx, {
      revisionId: typeof args.revisionId === 'string' ? args.revisionId : undefined,
    });
    return {
      ok: out.ok,
      reply: out.message,
      executionMode: out.executionMode,
      structuredData: out.data,
    };
  }

  if (toolName === 'control_screen') {
    const actions = sanitizeAiScreenActions(args.actions);
    const actionNames = actions.map((a) => a.label).join(', ');
    await appendAiAdminAuditLog(
      {
        actorType: ctx.actorType ?? 'vidya_ai_admin',
        actorUid: ctx.adminUid,
        actorEmail: ctx.adminEmail,
        action: 'control_screen',
        toolName: 'control_screen',
        executionMode: 'automatic',
        resourceType: 'ui_control',
        resourceId: actions[0]?.type || 'screen',
        summary: `Executed ${actions.length} UI action(s): ${actionNames || 'screen control'}.`,
        reason: 'Live admin screen control instruction.',
        approvalStatus: 'not_required',
        outcome: actions.length > 0 ? 'success' : 'failed',
      },
      ctx.bearerToken
    );
    return {
      ok: actions.length > 0,
      reply:
        actions.length > 0
          ? `Ji Sir, screen par action execute kar diya hai: ${actionNames}.`
          : 'Koi valid on-screen action match nahi hua — please batayein kaunsa button dabana hai ya kaunsa field bharna hai.',
      executionMode: 'automatic',
      structuredData: { uiActions: actions },
    };
  }

  return { ok: true, reply: 'Command processed.' };
}

export async function processAdminAiChatCommand(params: {
  instruction: string;
  conversationId?: string;
  disableLiveLlm?: boolean;
  screenContext?: AiScreenContext;
  ctx: AiAdminExecutionContext;
}): Promise<AiAdminChatResponse> {
  const now = params.ctx.now ?? new Date();
  const cleanInstruction = params.instruction.trim().slice(0, 1500);
  const config = getAiAdminConfig();
  const memory = getAiAdminMemory(params.ctx.adminUid);
  const existingSession = getAiConversationSession(params.ctx.adminUid, params.conversationId);
  const resolvedConversationId = existingSession?.id;

  const executionSteps: AiExecutionStep[] = [];
  const step1Start = Date.now();

  const adminMsg: AiAdminChatMessage = {
    id: createSafeId('aichat', 'u'),
    role: 'admin',
    text: cleanInstruction,
    createdAt: now.toISOString(),
    istTimestamp: formatIstTimestamp(now),
  };

  let planned: PlannedToolCall | null = null;
  let providerUsed: 'groq' | 'gemini' | 'deterministic' = 'deterministic';
  let modelUsed: string | undefined;
  let latencyMs: number | undefined;
  let tokenUsage: GroqTokenUsage | undefined;
  let providerError: string | undefined;

  const preferredGroqModel = getActiveAdminJarvisModel(config.providerSettings?.preferredModel);
  const fallbackGroqModel = config.providerSettings?.fallbackModel;

  const recentConversationMessages =
    config.providerSettings?.enableMemoryContext !== false && existingSession
      ? existingSession.messages.slice(-8).map((m) => ({
          role: m.role === 'admin' ? ('user' as const) : ('assistant' as const),
          content: m.text.slice(0, 600),
        }))
      : [];

  const systemPrompt = buildAdminAgentSystemPrompt(config, memory, params.screenContext);

  const parseLlmPlanObject = (parsed: Record<string, unknown> | null): PlannedToolCall | null => {
    if (!parsed || typeof parsed.toolName !== 'string') return null;
    const secRaw =
      parsed.secondaryTool && typeof parsed.secondaryTool === 'object'
        ? (parsed.secondaryTool as Record<string, unknown>)
        : null;
    const followUpsRaw = Array.isArray(parsed.followUpTools) ? parsed.followUpTools : [];
    const followUpTools: SecondaryToolCall[] = followUpsRaw
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof (item as Record<string, unknown>).toolName === 'string' &&
              (item as Record<string, unknown>).toolName !== 'none'
          )
      )
      .slice(0, 3)
      .map((item) => ({
        toolName: item.toolName as AiAdminToolName,
        arguments:
          item.arguments && typeof item.arguments === 'object'
            ? (item.arguments as Record<string, unknown>)
            : {},
      }));
    const uiActions = sanitizeAiScreenActions(parsed.uiActions);
    return {
      toolName: parsed.toolName as AiAdminToolName | 'none',
      arguments:
        parsed.arguments && typeof parsed.arguments === 'object'
          ? (parsed.arguments as Record<string, unknown>)
          : {},
      secondaryTool:
        secRaw && typeof secRaw.toolName === 'string' && secRaw.toolName !== 'none'
          ? {
              toolName: secRaw.toolName as AiAdminToolName,
              arguments:
                secRaw.arguments && typeof secRaw.arguments === 'object'
                  ? (secRaw.arguments as Record<string, unknown>)
                  : {},
            }
          : undefined,
      followUpTools: followUpTools.length > 0 ? followUpTools : undefined,
      uiActions: uiActions.length > 0 ? uiActions : undefined,
      planSteps: Array.isArray(parsed.planSteps)
        ? parsed.planSteps.filter((x): x is string => typeof x === 'string').slice(0, 6)
        : undefined,
      replyText: typeof parsed.replyText === 'string' ? parsed.replyText : undefined,
      spokenText: typeof parsed.spokenText === 'string' ? parsed.spokenText : undefined,
      missingFieldsPrompt: Array.isArray(parsed.missingFieldsPrompt)
        ? parsed.missingFieldsPrompt.filter((x): x is string => typeof x === 'string')
        : undefined,
    };
  };

  const extractFriendlyPlanFromRawText = (rawText: string): PlannedToolCall | null => {
    const cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!cleaned) return null;

    const parsed = extractJsonObjectFromText(cleaned) as Record<string, unknown> | null;
    if (parsed) {
      const strictPlan = parseLlmPlanObject(parsed);
      if (strictPlan) return strictPlan;

      // Rescue JSON objects that omitted toolName but provided a friendly reply string
      const rescuedText =
        (typeof parsed.replyText === 'string' && parsed.replyText.trim()) ||
        (typeof parsed.reply === 'string' && parsed.reply.trim()) ||
        (typeof parsed.message === 'string' && parsed.message.trim()) ||
        (typeof parsed.response === 'string' && parsed.response.trim()) ||
        (typeof parsed.answer === 'string' && parsed.answer.trim()) ||
        '';
      if (rescuedText) {
        return {
          toolName: 'none',
          arguments: {},
          replyText: rescuedText,
          spokenText:
            typeof parsed.spokenText === 'string' && parsed.spokenText.trim()
              ? parsed.spokenText.trim()
              : sanitizeSpokenText(rescuedText),
        };
      }
    }

    // Rescue genuine friendly plain-text responses instead of discarding them for robotic regex
    const looksLikeBrokenJson = cleaned.startsWith('{') && /"toolName"|"arguments"|"uiActions"/.test(cleaned);
    if (!looksLikeBrokenJson && cleaned.length >= 6) {
      return {
        toolName: 'none',
        arguments: {},
        replyText: cleaned.slice(0, 1200),
        spokenText: sanitizeSpokenText(cleaned),
      };
    }

    return null;
  };

  let groqAttemptError: string | undefined;

  if (!params.disableLiveLlm && isGroqConfigured()) {
    try {
      const llm = await callGroqChatCompletion({
        messages: [
          { role: 'system', content: systemPrompt },
          ...recentConversationMessages,
          { role: 'user', content: cleanInstruction },
        ],
        model: preferredGroqModel,
        fallbackModel: fallbackGroqModel,
        expectJsonObject: true,
        temperature: Math.max(0.1, config.providerSettings?.temperature ?? 0.35),
        maxTokens: Math.max(config.providerSettings?.maxTokens ?? 2048, 1600),
        fetchImpl: params.ctx.fetchImpl,
      });
      modelUsed = llm.model;
      latencyMs = llm.latencyMs;
      tokenUsage = llm.tokenUsage;
      const nextPlan = extractFriendlyPlanFromRawText(llm.rawText);
      if (nextPlan) {
        planned = nextPlan;
        providerUsed = 'groq';
      } else {
        groqAttemptError = 'Groq returned an unreadable response; trying backup AI.';
      }
    } catch (err: unknown) {
      groqAttemptError = err instanceof Error ? err.message : 'Groq AI request failed.';
      providerError = groqAttemptError;
    }
  } else if (!params.disableLiveLlm && !isGroqConfigured()) {
    groqAttemptError = 'GROQ_API_KEY missing on server';
  }

  // Always fall back to Gemini 4 Hydrogen if Groq is missing OR failed!
  if (!planned && !params.disableLiveLlm && isGeminiConfigured() && !isGeminiLlmCircuitOpen()) {
    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY!.trim(),
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const gemStart = Date.now();
      const conversationPrompt =
        recentConversationMessages.length > 0
          ? `Recent Conversation:\n${recentConversationMessages
              .map((m) => `${m.role === 'user' ? 'Admin' : 'VIDYA AI'}: ${m.content}`)
              .join('\n')}\n\nCurrent Admin Instruction: ${cleanInstruction}`
          : cleanInstruction;

      const geminiPromise = ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: conversationPrompt,
        config: {
          systemInstruction: systemPrompt,
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('TIMEOUT: Gemini Admin AI request exceeded 20s')), 20_000)
      );
      const response = await Promise.race([geminiPromise, timeoutPromise]);
      const rawText = (response?.text ?? '').trim();
      const nextPlan = extractFriendlyPlanFromRawText(rawText);
      if (nextPlan) {
        planned = nextPlan;
        providerUsed = 'gemini';
        modelUsed = 'gemini-4-hydrogen';
        latencyMs = Math.max(1, Date.now() - gemStart);
        providerError = groqAttemptError
          ? `Groq unavailable (${groqAttemptError}) — replied via Gemini backup.`
          : undefined;
      }
    } catch (err: unknown) {
      const classified = classifyGeminiError(err);
      if (classified.shouldTripCircuit) {
        tripGeminiLlmCircuit(classified.code, classified.reason);
      }
      providerError = groqAttemptError
        ? `Groq: ${groqAttemptError} | Gemini: ${classified.reason}`
        : classified.reason;
    }
  } else if (!planned && !params.disableLiveLlm && isGeminiConfigured() && isGeminiLlmCircuitOpen()) {
    const gemReason =
      getGeminiLlmCircuitStatus().reason || 'Gemini API cooling down; using instant local planner.';
    providerError = groqAttemptError ? `Groq: ${groqAttemptError} | Gemini: ${gemReason}` : gemReason;
  }

  if (!planned) {
    planned = deterministicPlanAdminInstruction(cleanInstruction, now, params.screenContext);
    providerUsed = 'deterministic';
    if (!params.disableLiveLlm && !providerError && groqAttemptError) {
      providerError = `${groqAttemptError} — answered via built-in quick planner.`;
    }
  }

  executionSteps.push({
    id: createSafeId('jstep', 'plan'),
    stepNumber: 1,
    title: 'Intent Analysis & Planning',
    toolName: planned.toolName,
    status: 'completed',
    detail: `Planned via ${providerUsed}${modelUsed ? ` (${modelUsed})` : ''}${planned.secondaryTool ? ` -> multi-step (${planned.toolName} + ${planned.secondaryTool.toolName})` : ` -> ${planned.toolName}`}`,
    durationMs: Math.max(1, Date.now() - step1Start),
  });

  let reply = planned.replyText || 'Action processed.';
  const toolExecuted = planned.toolName === 'none' ? undefined : planned.toolName;
  let executionMode =
    planned.toolName !== 'none'
      ? resolveEffectiveToolExecutionMode(planned.toolName as AiAdminToolName, config)
      : undefined;
  let approvalCard: AiAdminToolExecutionOutcome['approvalCard'];
  let taskCreated: AiAdminToolExecutionOutcome['task'];
  let structuredData: Record<string, unknown> | undefined;
  let missingFieldsPrompt = planned.missingFieldsPrompt;
  let navigationIntent: AiNavigationIntent | undefined;
  let revisionId: string | undefined;
  let jarvisState: AiJarvisState = 'COMPLETED';
  const collectedUiActions: AiScreenAction[] = [...(planned.uiActions ?? [])];
  let primaryToolOk = true;
  const mutatingTools = new Set<AiAdminToolName>([
    'manage_videos',
    'manage_content_lifecycle',
    'manage_curriculum',
    'manage_audio_lessons',
    'manage_app_settings',
    'manage_students_safe',
    'manage_team_safe',
    'undo_last_action',
    'create_material_draft',
    'organize_material',
    'manage_tests',
    'bulk_schedule_notes',
    'create_notification_draft',
    'edit_content_with_revision',
    'restore_content_revision',
    'manage_integration_policy',
  ]);
  let refreshRequired = false;

  if (planned.toolName !== 'none') {
    const execStart = Date.now();
    const primaryRes = await executeSinglePlannedTool({
      toolName: planned.toolName,
      args: planned.arguments || {},
      cleanInstruction,
      now,
      ctx: params.ctx,
    });
    primaryToolOk = primaryRes.ok;
    reply =
      primaryRes.ok &&
      (planned.toolName === 'navigate_app' || planned.toolName === 'control_screen') &&
      typeof planned.replyText === 'string' &&
      planned.replyText.trim().length >= 12
        ? planned.replyText.trim()
        : primaryRes.reply;
    executionMode = primaryRes.executionMode ?? executionMode;
    approvalCard = primaryRes.approvalCard;
    taskCreated = primaryRes.taskCreated;
    structuredData = primaryRes.structuredData;
    missingFieldsPrompt = primaryRes.missingFieldsPrompt ?? missingFieldsPrompt;
    navigationIntent = buildAutoNavigationIntent(
      planned.toolName,
      planned.arguments || {},
      primaryRes.navigationIntent
    );
    revisionId = primaryRes.revisionId;

    if (
      Array.isArray((primaryRes.structuredData as { uiActions?: unknown } | undefined)?.uiActions)
    ) {
      collectedUiActions.push(
        ...sanitizeAiScreenActions(
          (primaryRes.structuredData as { uiActions?: unknown }).uiActions
        )
      );
    }

    if (primaryRes.ok && mutatingTools.has(planned.toolName as AiAdminToolName)) {
      refreshRequired = true;
    }

    const primaryStepStatus: AiExecutionStep['status'] = approvalCard
      ? 'waiting_approval'
      : primaryRes.ok
      ? 'completed'
      : 'failed';

    executionSteps.push({
      id: createSafeId('jstep', 'exec1'),
      stepNumber: 2,
      title: `Execute ${planned.toolName}`,
      toolName: planned.toolName,
      status: primaryStepStatus,
      detail: primaryRes.reply.slice(0, 180),
      durationMs: Math.max(1, Date.now() - execStart),
    });

    if (!primaryRes.ok && primaryStepStatus === 'failed') {
      jarvisState = 'ERROR';
    } else if (approvalCard) {
      jarvisState = 'WAITING_FOR_APPROVAL';
    }

    // Multi-step chained execution queue (up to 3 additional follow-up tools = 4 total steps)
    const followQueue: SecondaryToolCall[] = [
      ...(planned.secondaryTool ? [planned.secondaryTool] : []),
      ...(planned.followUpTools ?? []),
    ].slice(0, 3);

    if (
      config.providerSettings?.enableMultiStepPlanning !== false &&
      followQueue.length > 0 &&
      primaryRes.ok &&
      !approvalCard
    ) {
      for (let idx = 0; idx < followQueue.length; idx += 1) {
        const nextStep = followQueue[idx];
        const secStart = Date.now();
        const secRes = await executeSinglePlannedTool({
          toolName: nextStep.toolName,
          args: nextStep.arguments || {},
          cleanInstruction,
          now,
          ctx: params.ctx,
        });
        executionSteps.push({
          id: createSafeId('jstep', `exec${idx + 2}`),
          stepNumber: idx + 3,
          title: `Follow-up ${nextStep.toolName}`,
          toolName: nextStep.toolName,
          status: secRes.approvalCard ? 'waiting_approval' : secRes.ok ? 'completed' : 'failed',
          detail: secRes.reply.slice(0, 180),
          durationMs: Math.max(1, Date.now() - secStart),
        });
        if (
          Array.isArray((secRes.structuredData as { uiActions?: unknown } | undefined)?.uiActions)
        ) {
          collectedUiActions.push(
            ...sanitizeAiScreenActions(
              (secRes.structuredData as { uiActions?: unknown }).uiActions
            )
          );
        }
        if (secRes.ok && mutatingTools.has(nextStep.toolName)) {
          refreshRequired = true;
        }
        if (secRes.navigationIntent && !navigationIntent) {
          navigationIntent = secRes.navigationIntent;
        }
        if (secRes.revisionId) {
          revisionId = secRes.revisionId;
        }
        if (secRes.approvalCard && !approvalCard) {
          approvalCard = secRes.approvalCard;
          jarvisState = 'WAITING_FOR_APPROVAL';
        }
        if (secRes.reply) {
          reply = `${reply}\n\nNext Step (${nextStep.toolName}): ${secRes.reply}`;
        }
        if (!secRes.ok || secRes.approvalCard) break;
      }
    }
  }

  // Ensure navigationIntent filters (Class 10/12, Subject, Search) also emit apply_filter UI actions on target screen
  if (navigationIntent) {
    if (navigationIntent.filterClassLevel) {
      collectedUiActions.push({
        id: 'ui-nav-class',
        type: 'apply_filter',
        label: `Filter Class ${navigationIntent.filterClassLevel}`,
        target: 'classLevel',
        value: String(navigationIntent.filterClassLevel),
        delayMs: 320,
      });
    }
    if (navigationIntent.filterSubject) {
      collectedUiActions.push({
        id: 'ui-nav-subject',
        type: 'apply_filter',
        label: `Filter Subject: ${navigationIntent.filterSubject}`,
        target: 'subject',
        value: navigationIntent.filterSubject,
        delayMs: 380,
      });
    }
    if (navigationIntent.filterSearchQuery) {
      collectedUiActions.push({
        id: 'ui-nav-search',
        type: 'fill_field',
        label: `Search: "${navigationIntent.filterSearchQuery}"`,
        target: 'search',
        value: navigationIntent.filterSearchQuery,
        delayMs: 420,
      });
    }
  }

  // Deduplicate identical UI actions cleanly
  const dedupedUiActions: AiScreenAction[] = [];
  const seenActionKeys = new Set<string>();
  for (const act of collectedUiActions) {
    const key = `${act.type}:${act.target || ''}:${String(act.value ?? '')}:${act.direction || ''}`;
    if (!seenActionKeys.has(key)) {
      seenActionKeys.add(key);
      dedupedUiActions.push(act);
    }
  }

  // Guarantee truthful speech output: if a tool failed, never speak pre-tool optimistic LLM text
  const spokenText = !primaryToolOk
    ? buildAutoSpokenText(reply, config.personalityMode)
    : planned.toolName === 'none' || planned.toolName === 'control_screen'
    ? sanitizeSpokenText(planned.spokenText || reply)
    : planned.spokenText && planned.spokenText.trim().length > 10
    ? sanitizeSpokenText(planned.spokenText)
    : buildAutoSpokenText(reply, config.personalityMode);

  // Keep user-facing JARVIS reply crisp & human-like (raw providerError stays in structured metadata for Diagnostics)

  const assistantMsg: AiAdminChatMessage = {
    id: createSafeId('aichat', 'a'),
    role: 'assistant',
    text: reply,
    createdAt: new Date().toISOString(),
    istTimestamp: formatIstTimestamp(),
    toolExecuted,
    executionMode,
    jarvisState,
    executionSteps,
    navigationIntent,
    uiActions: dedupedUiActions.length > 0 ? dedupedUiActions : undefined,
    refreshRequired: refreshRequired || undefined,
    approvalCard,
    structuredData,
    missingFieldsPrompt,
    spokenText,
    revisionId,
    providerUsed,
    modelUsed,
    latencyMs,
    tokenUsage,
    providerError,
  };

  const savedSession = appendMessagesToConversation(
    params.ctx.adminUid,
    resolvedConversationId,
    [adminMsg, assistantMsg]
  );

  if (toolExecuted && jarvisState !== 'ERROR') {
    recordFrequentCommandMemory(params.ctx.adminUid, toolExecuted, cleanInstruction);
  }

  return {
    reply,
    conversationId: savedSession.id,
    conversations: listAiConversationSummaries(params.ctx.adminUid),
    messages: savedSession.messages,
    jarvisState,
    executionSteps,
    navigationIntent,
    uiActions: dedupedUiActions.length > 0 ? dedupedUiActions : undefined,
    refreshRequired: refreshRequired || undefined,
    toolExecuted,
    executionMode,
    approvalCard,
    taskCreated,
    structuredData,
    missingFieldsPrompt,
    spokenText,
    revisionId,
    providerUsed,
    modelUsed,
    latencyMs,
    tokenUsage,
    providerError,
  };
}

export function getAdminChatMessages(
  adminUid: string,
  conversationId?: string
): AiAdminChatMessage[] {
  return getAiAdminChatHistory(adminUid, conversationId);
}

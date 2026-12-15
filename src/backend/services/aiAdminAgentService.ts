/**
 * Vidya AI Admin Chat Command Center Service
 *
 * Understands English, Hindi, and Hinglish administrative instructions, plans
 * authorized backend tool calls, enforces 3-mode governance strictly in backend tools,
 * and NEVER leaks secrets, passwords, or auth tokens to LLM prompts.
 */

import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import type {
  AiAdminChatMessage,
  AiAdminChatResponse,
  AiAdminConfig,
  AiAdminToolName,
  AiAdminWorkflowId,
} from '../../shared/types/aiAdmin.ts';
import {
  ADMIN_PANEL_MODULES,
  AI_ADMIN_WORKFLOWS,
  formatIstTimestamp,
  getIstDateKey,
  resolveEffectiveToolExecutionMode,
} from './aiAdminKnowledgeBase.ts';
import {
  appendAiAdminChatMessages,
  getAiAdminChatHistory,
  getAiAdminConfig,
  listAiAdminTasks,
} from './aiAdminStore.ts';
import {
  INTEGRATION_CATALOG,
  VIDYA_MODULES_LIST,
} from '../../shared/domain/integrations.ts';
import type { IntegrationId, VidyaModuleId } from '../../shared/types/integrations.ts';
import {
  authorizeToolInvocation,
  loadCurriculumSnapshot,
  toolBulkScheduleNotes,
  toolCheckDuplicates,
  toolCreateMaterialDraft,
  toolCreateNotificationDraft,
  toolGetAdminDashboard,
  toolManageIntegrationPolicy,
  toolQueryIntegrations,
  toolQueryAdsterraRevenue,
  toolRunWorkflow,
  toolSearchStudyMaterials,
  toolSearchWebContent,
  type AiAdminExecutionContext,
} from './aiAdminTools.ts';
import { isGeminiConfigured, isGroqConfigured } from './aiTeacherService.ts';
import {
  callGroqChatCompletion,
  extractJsonObjectFromText,
  getActiveGroqModel,
} from './groqAiService.ts';

interface PlannedToolCall {
  toolName: AiAdminToolName | 'none';
  arguments: Record<string, unknown>;
  replyText?: string;
  missingFieldsPrompt?: string[];
}

function buildAdminAgentSystemPrompt(config: AiAdminConfig): string {
  const moduleSummary = ADMIN_PANEL_MODULES.map(
    (m) => `- ${m.id} (${m.label}): ${m.purpose} [mode=${m.aiExecutionMode}]`
  ).join('\n');

  const wfSummary = AI_ADMIN_WORKFLOWS.map((w) => `- ${w.id}: ${w.description}`).join('\n');

  return [
    'You are Vidya AI Admin Manager — the authorized administrative assistant inside the VidyaSetu Admin Panel (strictly Class 10 & Class 12).',
    'Respond naturally in the admin’s language (English, Hindi, or Hinglish).',
    'NEVER fabricate database state, NEVER assume student PII, and NEVER execute restricted operations.',
    'STRICT RULE: Output ONLY a single JSON object matching:',
    '{"toolName":"<one allowed tool or none>","arguments":{...},"replyText":"<helpful response>","missingFieldsPrompt":["..."]}',
    '',
    'AVAILABLE ADMIN MODULES:',
    moduleSummary,
    '',
    'AVAILABLE WORKFLOWS:',
    wfSummary,
    '',
    'ALLOWED TOOL NAMES:',
    '- get_admin_dashboard {}',
    '- search_study_materials {"query":"...","classLevel":10|12,"subjectName":"...","status":"draft|published|all","resourceType":"all|note|pdf_document|pyq|test"}',
    '- check_duplicates {"title":"...","contentSnippet":"..."}',
    '- create_material_draft {"title":"...","contentText":"...","classLevel":10|12,"subjectName":"...","chapterTitle":"...","language":"en|hi"}',
    '- bulk_schedule_notes {"subjectName":"...","classLevel":10|12,"startDateIst":"YYYY-MM-DD","timeIst":"08:00","count":5}',
    '- create_notification_draft {"title":"...","message":"...","titleHi":"...","messageHi":"...","category":"admin_announcement|exam_announcement|new_study_material|test_announcement","priority":"standard|important|urgent","classLevels":[10|12],"scheduledForIst":"YYYY-MM-DD HH:MM"}',
    '- run_workflow {"workflowId":"new_notes_publication|scheduled_notifications|daily_admin_report|content_quality_check|weekly_content_plan"}',
    '- get_pending_approvals {}',
    '- get_task_status {}',
    '- search_web_content {"query":"..."}',
    '- query_integrations {"integrationQuery":"google_drive|gmail|...|all","dateFilter":"today|7d|30d|all"} (read-only status, scope count, module usage & 7d/30d counts; NEVER prints secrets/tokens)',
    '- manage_integration_policy {"integrationId":"<id>","enabled":true|false,"moduleId":"<module>","moduleEnabled":true|false,"reason":"..."} (APPROVAL REQUIRED before changing any integration policy)',
    '- query_adsterra_revenue {"question":"...","queryType":"today|yesterday|last_30_days|best_placement|inactive_placements|reward_center|compare_months|general"} (real synchronized Adsterra publisher revenue, earnings, impressions, CTR, CPM, SmartLink and Reward Center performance; NEVER fabricate figures)',
    '- delete_permanent / modify_permissions / modify_security_settings / export_student_pii (these are RESTRICTED — route to them if asked so the backend blocks & logs safely)',
    '- none (when only conversational clarification is needed)',
    '',
    `Current AI Access Enabled: ${config.enabled}, Paused: ${config.paused}, Timezone: Asia/Kolkata (IST).`,
  ].join('\n');
}

export function deterministicPlanAdminInstruction(
  instruction: string,
  now: Date = new Date()
): PlannedToolCall {
  const lower = instruction.toLowerCase();

  // Check Mode 3 Restricted requests first
  if (/\b(delete all|permanently delete|permanent delete|remove permanently|drop table|erase database)\b/i.test(lower)) {
    return { toolName: 'delete_permanent', arguments: {} };
  }
  if (/\b(change admin role|make super admin|grant super_admin|modify permissions|admin password|api secret|auth token)\b/i.test(lower)) {
    return { toolName: 'modify_permissions', arguments: {} };
  }
  if (/\b(security settings|disable auth|bypass rules)\b/i.test(lower)) {
    return { toolName: 'modify_security_settings', arguments: {} };
  }
  if (/\b(export student email|student phone|student pii|all student personal)\b/i.test(lower)) {
    return { toolName: 'export_student_pii', arguments: {} };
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
    let queryType: 'today' | 'yesterday' | 'last_30_days' | 'best_placement' | 'inactive_placements' | 'reward_center' | 'compare_months' | 'general' = 'general';
    if (/\b(aaj|today|aaj kitni)\b/i.test(lower)) queryType = 'today';
    else if (/\b(kal|yesterday|kal kitne)\b/i.test(lower)) queryType = 'yesterday';
    else if (/\b(last 30|30 days|30 din)\b/i.test(lower)) queryType = 'last_30_days';
    else if (/\b(sabse zyada|best placement|top placement|zyada revenue)\b/i.test(lower)) queryType = 'best_placement';
    else if (/\b(inactive|band|historical|popunder)\b/i.test(lower)) queryType = 'inactive_placements';
    else if (/\b(reward center|smartlink|smart link)\b/i.test(lower)) queryType = 'reward_center';
    else if (/\b(compare|this month|is month|last month)\b/i.test(lower)) queryType = 'compare_months';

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
  const mentionsIntegrationsWord = /\b(integration|integrations|connected\s+apps|kaun[-\s]*kaun\s+se\s+integrations)\b/i.test(lower);

  if (matchedInt && /\b(disable|turn off|band karo|block|off karo|enable|turn on|chalu karo|allow)\b/i.test(lower)) {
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
    const classLevel = /\b10\b|\b10th\b/i.test(lower) ? 10 : /\b12\b|\b12th\b/i.test(lower) ? 12 : undefined;
    const subjectMatch = lower.match(/\b(physics|chemistry|maths|mathematics|biology|hindi|english|science|social science)\b/i);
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
    const classLevel = /\b10\b|\b10th\b/i.test(lower) ? 10 : /\b12\b|\b12th\b/i.test(lower) ? 12 : undefined;
    const subjectMatch = lower.match(/\b(physics|chemistry|maths|mathematics|biology|hindi|english|science|social science)\b/i);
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
  if (/\b(find|search|list notes|show notes|pyq|pdfs|tests)\b/i.test(lower)) {
    const classLevel = /\b10\b|\b10th\b/i.test(lower) ? 10 : /\b12\b|\b12th\b/i.test(lower) ? 12 : undefined;
    const subjectMatch = lower.match(/\b(physics|chemistry|maths|mathematics|biology|hindi|english|science)\b/i);
    return {
      toolName: 'search_study_materials',
      arguments: {
        classLevel,
        subjectName: subjectMatch?.[1],
        query: subjectMatch?.[1] ? '' : instruction.slice(0, 60),
      },
    };
  }

  // Default dashboard overview
  return { toolName: 'get_admin_dashboard', arguments: {} };
}

export async function processAdminAiChatCommand(params: {
  instruction: string;
  ctx: AiAdminExecutionContext;
}): Promise<AiAdminChatResponse> {
  const now = params.ctx.now ?? new Date();
  const cleanInstruction = params.instruction.trim().slice(0, 1500);
  const config = getAiAdminConfig();

  const adminMsg: AiAdminChatMessage = {
    id: createSafeId('aichat', 'u'),
    role: 'admin',
    text: cleanInstruction,
    createdAt: now.toISOString(),
    istTimestamp: formatIstTimestamp(now),
  };

  let planned: PlannedToolCall | null = null;
  let providerUsed: 'groq' | 'gemini' | 'deterministic' = 'deterministic';

  if (isGroqConfigured()) {
    try {
      const llm = await callGroqChatCompletion({
        messages: [
          { role: 'system', content: buildAdminAgentSystemPrompt(config) },
          { role: 'user', content: cleanInstruction },
        ],
        model: getActiveGroqModel(undefined, false),
        expectJsonObject: true,
        temperature: 0.2,
        maxTokens: 900,
      });
      const parsed = extractJsonObjectFromText(llm.rawText) as Record<string, unknown> | null;
      if (parsed && typeof parsed.toolName === 'string') {
        planned = {
          toolName: parsed.toolName as AiAdminToolName | 'none',
          arguments:
            parsed.arguments && typeof parsed.arguments === 'object'
              ? (parsed.arguments as Record<string, unknown>)
              : {},
          replyText: typeof parsed.replyText === 'string' ? parsed.replyText : undefined,
          missingFieldsPrompt: Array.isArray(parsed.missingFieldsPrompt)
            ? parsed.missingFieldsPrompt.filter((x): x is string => typeof x === 'string')
            : undefined,
        };
        providerUsed = 'groq';
      }
    } catch {
      // Fall back safely to deterministic command planner
    }
  } else if (isGeminiConfigured()) {
    try {
      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY!.trim(),
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: cleanInstruction,
        config: {
          systemInstruction: buildAdminAgentSystemPrompt(config),
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const parsed = extractJsonObjectFromText((resp.text ?? '').trim()) as Record<string, unknown> | null;
      if (parsed && typeof parsed.toolName === 'string') {
        planned = {
          toolName: parsed.toolName as AiAdminToolName | 'none',
          arguments:
            parsed.arguments && typeof parsed.arguments === 'object'
              ? (parsed.arguments as Record<string, unknown>)
              : {},
          replyText: typeof parsed.replyText === 'string' ? parsed.replyText : undefined,
          missingFieldsPrompt: Array.isArray(parsed.missingFieldsPrompt)
            ? parsed.missingFieldsPrompt.filter((x): x is string => typeof x === 'string')
            : undefined,
        };
        providerUsed = 'gemini';
      }
    } catch {
      // Fall back to deterministic planner
    }
  }

  if (!planned) {
    planned = deterministicPlanAdminInstruction(cleanInstruction, now);
    providerUsed = 'deterministic';
  }

  // Execute tool strictly through security-enforced layer
  let reply = planned.replyText || 'Action processed.';
  let toolExecuted: string | undefined = planned.toolName === 'none' ? undefined : planned.toolName;
  let executionMode =
    planned.toolName !== 'none'
      ? resolveEffectiveToolExecutionMode(planned.toolName as AiAdminToolName, config)
      : undefined;
  let approvalCard = undefined;
  let taskCreated = undefined;
  let structuredData: Record<string, unknown> | undefined = undefined;
  let missingFieldsPrompt = planned.missingFieldsPrompt;

  const args = planned.arguments || {};

  if (
    planned.toolName === 'delete_permanent' ||
    planned.toolName === 'modify_permissions' ||
    planned.toolName === 'modify_security_settings' ||
    planned.toolName === 'export_student_pii'
  ) {
    const denied = await authorizeToolInvocation({
      toolName: planned.toolName,
      ctx: params.ctx,
      isMutating: true,
    });
    reply = denied.message || 'This operation is strictly restricted and blocked for Vidya AI.';
    executionMode = 'restricted';
  } else if (planned.toolName === 'get_admin_dashboard') {
    const out = await toolGetAdminDashboard(params.ctx);
    reply = out.ok && out.data
      ? `Dashboard (${out.data.generatedAtIst}): ${out.data.contentMetrics.totalNotes} Notes (${out.data.contentMetrics.draftNotes} drafts), ${out.data.contentMetrics.totalPdfs} PDFs, ${out.data.contentMetrics.totalPyqs} PYQs (${out.data.contentMetrics.pendingPyqs} pending review), ${out.data.taskMetrics.scheduledTodayIst} scheduled today, ${out.data.taskMetrics.pendingApproval} awaiting approval, ${out.data.taskMetrics.failedCount} failed tasks.`
      : out.message;
    structuredData = out.data as unknown as Record<string, unknown>;
  } else if (planned.toolName === 'search_study_materials') {
    const out = await toolSearchStudyMaterials(params.ctx, {
      query: typeof args.query === 'string' ? args.query : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      subjectName: typeof args.subjectName === 'string' ? args.subjectName : undefined,
      status: typeof args.status === 'string' ? args.status : undefined,
      resourceType: typeof args.resourceType === 'string' ? (args.resourceType as 'all' | 'note' | 'pdf_document' | 'pyq' | 'test') : undefined,
    });
    reply = out.message;
    structuredData = out.data;
  } else if (planned.toolName === 'check_duplicates') {
    const out = await toolCheckDuplicates(params.ctx, {
      title: typeof args.title === 'string' ? args.title : cleanInstruction,
      contentSnippet: typeof args.contentSnippet === 'string' ? args.contentSnippet : undefined,
    });
    reply = out.message;
    structuredData = out.data;
  } else if (planned.toolName === 'create_material_draft') {
    const out = await toolCreateMaterialDraft(params.ctx, {
      title: typeof args.title === 'string' ? args.title : undefined,
      contentText: typeof args.contentText === 'string' ? args.contentText : undefined,
      classLevel: typeof args.classLevel === 'number' ? args.classLevel : undefined,
      subjectName: typeof args.subjectName === 'string' ? args.subjectName : undefined,
      chapterTitle: typeof args.chapterTitle === 'string' ? args.chapterTitle : undefined,
      language: args.language === 'hi' ? 'hi' : 'en',
    });
    reply = out.message;
    taskCreated = out.task;
    missingFieldsPrompt = out.missingFields;
    structuredData = out.data;
  } else if (planned.toolName === 'bulk_schedule_notes') {
    const snap = await loadCurriculumSnapshot(params.ctx);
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
      reply =
        'No matching unpublished draft notes or PDFs were found to schedule. Please upload drafts first or select items in the Content & Scheduling tab.';
    } else {
      const out = await toolBulkScheduleNotes(params.ctx, {
        items: matchingDrafts,
        startDateIst: typeof args.startDateIst === 'string' ? args.startDateIst : getIstDateKey(now),
        timeIst: typeof args.timeIst === 'string' ? args.timeIst : '08:00',
        intervalDays: 1,
      });
      reply = out.message;
      approvalCard = out.approvalCard;
      taskCreated = out.task;
      structuredData = out.data;
    }
  } else if (planned.toolName === 'create_notification_draft') {
    const classLevels = Array.isArray(args.classLevels)
      ? args.classLevels.map(Number).filter((c): c is 10 | 12 => c === 10 || c === 12)
      : [];
    const out = await toolCreateNotificationDraft(params.ctx, {
      title: typeof args.title === 'string' && args.title.length >= 3 ? args.title : 'Important Student Notice',
      titleHi: typeof args.titleHi === 'string' ? args.titleHi : undefined,
      message:
        typeof args.message === 'string' && args.message.length >= 5
          ? args.message
          : cleanInstruction,
      messageHi: typeof args.messageHi === 'string' ? args.messageHi : undefined,
      category:
        typeof args.category === 'string'
          ? (args.category as 'admin_announcement' | 'exam_announcement' | 'new_study_material' | 'test_announcement')
          : 'admin_announcement',
      priority:
        args.priority === 'urgent' || args.priority === 'important' || args.priority === 'standard'
          ? args.priority
          : 'important',
      targetScope:
        classLevels.length > 0 ? { allStudents: false, classLevels } : { allStudents: true },
      scheduledForIst: typeof args.scheduledForIst === 'string' ? args.scheduledForIst : undefined,
    });
    reply = out.message;
    approvalCard = out.approvalCard;
    taskCreated = out.task;
    structuredData = out.data;
  } else if (planned.toolName === 'run_workflow') {
    const wfId = (typeof args.workflowId === 'string'
      ? args.workflowId
      : 'daily_admin_report') as AiAdminWorkflowId;
    const out = await toolRunWorkflow(params.ctx, wfId);
    reply = out.message;
    taskCreated = out.task;
    structuredData = out.data;
  } else if (planned.toolName === 'get_pending_approvals' || planned.toolName === 'get_task_status') {
    const pending = listAiAdminTasks('pending_approval');
    const failed = listAiAdminTasks('failed');
    const scheduled = listAiAdminTasks('scheduled');
    reply = `Queue Status: ${pending.length} awaiting your approval, ${scheduled.length} scheduled in IST, ${failed.length} failed.`;
    structuredData = {
      pendingApprovals: pending.slice(0, 8),
      scheduledTasks: scheduled.slice(0, 8),
      failedTasks: failed.slice(0, 6),
    };
  } else if (planned.toolName === 'search_web_content') {
    const out = await toolSearchWebContent(
      params.ctx,
      typeof args.query === 'string' ? args.query : cleanInstruction
    );
    reply = out.message;
    structuredData = out.data;
  } else if (planned.toolName === 'query_integrations') {
    const df =
      args.dateFilter === 'today' || args.dateFilter === '7d' || args.dateFilter === '30d' || args.dateFilter === 'all'
        ? args.dateFilter
        : '7d';
    const rawArgQuery = typeof args.integrationQuery === 'string' ? args.integrationQuery.trim() : '';
    const fallbackPlan = deterministicPlanAdminInstruction(cleanInstruction, now);
    const resolvedQuery =
      rawArgQuery && rawArgQuery.toLowerCase() !== 'all'
        ? rawArgQuery
        : fallbackPlan.toolName === 'query_integrations' && typeof fallbackPlan.arguments.integrationQuery === 'string'
        ? fallbackPlan.arguments.integrationQuery
        : undefined;
    const out = await toolQueryIntegrations(params.ctx, {
      integrationQuery: resolvedQuery,
      dateFilter: df,
    });
    reply = out.message;
    structuredData = out.data;
  } else if (planned.toolName === 'manage_integration_policy') {
    const intId = (typeof args.integrationId === 'string' ? args.integrationId : 'google_drive') as IntegrationId;
    const validMod =
      typeof args.moduleId === 'string' && VIDYA_MODULES_LIST.some((m) => m.id === args.moduleId)
        ? (args.moduleId as VidyaModuleId)
        : undefined;
    const out = await toolManageIntegrationPolicy(params.ctx, {
      integrationId: intId,
      enabled: typeof args.enabled === 'boolean' ? args.enabled : undefined,
      moduleId: validMod,
      moduleEnabled: typeof args.moduleEnabled === 'boolean' ? args.moduleEnabled : undefined,
      reason: typeof args.reason === 'string' ? args.reason : cleanInstruction,
    });
    reply = out.message;
    approvalCard = out.approvalCard;
    taskCreated = out.task;
    structuredData = out.data;
  } else if (planned.toolName === 'query_adsterra_revenue') {
    const out = await toolQueryAdsterraRevenue(params.ctx, {
      question: typeof args.question === 'string' ? args.question : cleanInstruction,
      queryType: typeof args.queryType === 'string' ? (args.queryType as any) : undefined,
    });
    reply = out.message;
    structuredData = out.data;
  }

  const assistantMsg: AiAdminChatMessage = {
    id: createSafeId('aichat', 'a'),
    role: 'assistant',
    text: reply,
    createdAt: new Date().toISOString(),
    istTimestamp: formatIstTimestamp(),
    toolExecuted,
    executionMode,
    approvalCard,
    structuredData,
    missingFieldsPrompt,
  };

  const messages = appendAiAdminChatMessages(params.ctx.adminUid, [adminMsg, assistantMsg]);

  return {
    reply,
    messages,
    toolExecuted,
    executionMode,
    approvalCard,
    taskCreated,
    structuredData,
    missingFieldsPrompt,
    providerUsed,
  };
}

export function getAdminChatMessages(adminUid: string): AiAdminChatMessage[] {
  return getAiAdminChatHistory(adminUid);
}

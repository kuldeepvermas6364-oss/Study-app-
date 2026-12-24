/**
 * VIDYA AI — Voice-Controlled App Operating System & Admin Control Center
 * Mounted inside AdminPanel (`personal_ai` module).
 */

import {
  Activity,
  Bot,
  Brain,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Compass,
  Globe,
  History,
  MessageSquarePlus,
  Mic,
  MicOff,
  Navigation,
  Radio,
  RefreshCw,
  Send,
  Shield,
  Sliders,
  Square,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  Wrench,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { AdminRole, PracticeTest } from '../../shared/types/academic.ts';
import type {
  AiAdminAuditLogEntry,
  AiAdminChatMessage,
  AiAdminChatResponse,
  AiAdminConfig,
  AiAdminDashboardIntelligence,
  AiAdminMemoryState,
  AiAdminModuleInfo,
  AiAdminTask,
  AiAdminWorkflowDefinition,
  AiConversationSession,
  AiJarvisState,
  AiMemoryCategory,
  AiNavigationIntent,
  AiProviderTelemetrySnapshot,
  AiScreenContext,
  AiVoiceSettings,
  ContentRevisionRecord,
  ToolRegistryCatalogEntry,
  VidyaSetuAppScreenInfo,
} from '../../shared/types/aiAdmin.ts';
import {
  approveAiAdminTask,
  clearAiAdminChat,
  clearAiMemoryApi,
  controlAiAdminStateApi,
  createAiConversationApi,
  deleteAiConversationApi,
  deleteAiMemoryItemApi,
  fetchAiAdminOverview,
  fetchAiConversationsApi,
  fetchAiDiagnosticsApi,
  rejectAiAdminTask,
  restoreContentRevisionApi,
  retryAiAdminTask,
  runAiAdminWebSearchApi,
  sendAiAdminChatCommand,
  testAiProviderApi,
  tickAiAdminSchedulerApi,
  updateAiAdminConfigApi,
  upsertAiMemoryApi,
  type AiAdminOverviewResponse,
} from '../../services/apiClient.ts';
import type { VoiceOptionSummary } from '../../services/audioPlaybackController.ts';
import {
  DEFAULT_JARVIS_VOICE_PROFILE_ID,
  JARVIS_VOICE_PROFILES,
  getSavedVoiceProfileId,
  resolveJarvisVoiceProfile,
  saveVoiceProfileId,
  subscribeVoiceProfileChanges,
} from '../../shared/domain/jarvisVoiceProfiles.ts';
import {
  getAvailableJarvisVoices,
  resetJarvisCloudTtsBackoff,
  speakJarvisResponse,
  startJarvisVoiceCapture,
  stopAllJarvisListening,
  stopJarvisSpeaking,
  subscribeJarvisVoices,
} from '../../services/aiVoiceEngine.ts';
import { collectJarvisScreenContext } from '../../services/jarvisScreenController.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import type { ContentDataBundle } from './AdminContentManagers.tsx';
import { AiAdminAuditAndRevisions } from './AiAdminAuditAndRevisions.tsx';
import { AiAdminOwnerControls } from './AiAdminOwnerControls.tsx';
import { AiAdminTaskScheduler } from './AiAdminTaskScheduler.tsx';
import {
  JarvisDiagnosticsTab,
  JarvisKnowledgeToolsTab,
  JarvisMemorySessionsTab,
  JarvisVoiceProviderTab,
} from './AiJarvisConsoleTabs.tsx';
import { JarvisCoreVisual } from './JarvisCoreVisual.tsx';

interface PersonalAdminAiAgentProps {
  highContrast: boolean;
  token: string;
  adminRole?: AdminRole;
  data: ContentDataBundle;
  tests?: PracticeTest[];
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
  screenContextMeta?: Omit<AiScreenContext, 'visibleControls' | 'visibleInputs'>;
  requestedTab?: string;
  onConsumeRequestedTab?: () => void;
  onAiCommandExecuted?: (res: AiAdminChatResponse, autoNavigate?: boolean) => void;
  onNavigateIntent?: (intent: AiNavigationIntent) => void;
}

type WorkspaceTab =
  | 'command'
  | 'scheduler'
  | 'tasks'
  | 'voice_ai'
  | 'memory'
  | 'knowledge'
  | 'diagnostics'
  | 'audit'
  | 'controls';

const QUICK_ADMIN_PROMPTS = [
  'Notes kholo (Class 12 Physics)',
  'Video & Media health aur failed jobs dikhao',
  'Dark mode on karo',
  'Draft notes aur pending PYQs list karo',
  'Check system health & Groq status',
  'Student summary dikhao (Class 10 vs 12)',
  'Last AI action undo karo',
  'Page niche scroll karo',
];

const DEFAULT_VOICE: AiVoiceSettings = {
  language: 'hinglish',
  ttsEnabled: true,
  autoSpeakResponses: true,
  speechRate: 1.0,
  preferredVoiceName: '',
  sttMode: 'groq_whisper',
  ttsProvider: 'auto_groq',
  groqTtsVoice: DEFAULT_JARVIS_VOICE_PROFILE_ID,
  handsFreeLoopEnabled: false,
  silenceTimeoutMs: 1600,
};

export function PersonalAdminAiAgent({
  highContrast,
  token,
  data,
  tests = [],
  onRefresh,
  onFeedback,
  screenContextMeta,
  requestedTab,
  onConsumeRequestedTab,
  onAiCommandExecuted,
  onNavigateIntent,
}: PersonalAdminAiAgentProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('command');
  const [jarvisState, setJarvisState] = useState<AiJarvisState>('IDLE');
  const [voiceBanner, setVoiceBanner] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [config, setConfig] = useState<AiAdminConfig | null>(null);
  const [dashboard, setDashboard] = useState<AiAdminDashboardIntelligence | null>(null);
  const [tasks, setTasks] = useState<AiAdminTask[]>([]);
  const [auditLogs, setAuditLogs] = useState<AiAdminAuditLogEntry[]>([]);
  const [revisions, setRevisions] = useState<ContentRevisionRecord[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<
    Array<Omit<AiConversationSession, 'messages'>>
  >([]);
  const [chatMessages, setChatMessages] = useState<AiAdminChatMessage[]>([]);
  const [memory, setMemory] = useState<AiAdminMemoryState | null>(null);
  const [telemetry, setTelemetry] = useState<AiProviderTelemetrySnapshot | null>(null);
  const [supportedModels, setSupportedModels] = useState<
    Array<{ id: string; label: string; vision: boolean }>
  >([]);
  const [supportedTtsVoices, setSupportedTtsVoices] = useState<
    Array<{ id: string; label: string }>
  >([]);
  const [toolCatalog, setToolCatalog] = useState<ToolRegistryCatalogEntry[]>([]);
  const [appScreens, setAppScreens] = useState<VidyaSetuAppScreenInfo[]>([]);
  const [workflows, setWorkflows] = useState<AiAdminWorkflowDefinition[]>([]);
  const [modules, setModules] = useState<AiAdminModuleInfo[]>([]);
  const [announcements, setAnnouncements] = useState<AiAdminOverviewResponse['announcements']>([]);
  const [canConfigure, setCanConfigure] = useState(false);
  const [diagnosticsData, setDiagnosticsData] = useState<Record<string, unknown> | null>(null);
  const [availableVoices, setAvailableVoices] = useState<VoiceOptionSummary[]>(() =>
    getAvailableJarvisVoices()
  );
  const [handsFreeActive, setHandsFreeActive] = useState(false);
  const [activeTtsBadge, setActiveTtsBadge] = useState<string>('');
  const [autoNavigateEnabled, setAutoNavigateEnabled] = useState(true);
  const [voiceNoticeCode, setVoiceNoticeCode] = useState<string>('');
  const [selectedVoiceProfileId, setSelectedVoiceProfileId] = useState<string>(() =>
    resolveJarvisVoiceProfile(getSavedVoiceProfileId() ?? DEFAULT_JARVIS_VOICE_PROFILE_ID).id
  );

  const [instruction, setInstruction] = useState('');
  const [webQuery, setWebQuery] = useState('');
  const [webResults, setWebResults] = useState<
    Array<{
      title: string;
      url: string;
      snippet: string;
      extractedContent?: string;
      contentFetched?: boolean;
    }>
  >([]);

  const activeConvRef = useRef<string | null>(null);
  activeConvRef.current = activeConversationId;
  const handsFreeRef = useRef(false);
  handsFreeRef.current = handsFreeActive;
  const mountedRef = useRef(true);
  const restartHandsFreeFnRef = useRef<(() => void) | null>(null);
  const chatScrollEndRef = useRef<HTMLDivElement | null>(null);
  const autoNavRef = useRef(true);
  autoNavRef.current = autoNavigateEnabled;
  const handoffNavigatingRef = useRef(false);

  useEffect(() => {
    chatScrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatMessages.length, busy]);

  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab as WorkspaceTab);
      onConsumeRequestedTab?.();
    }
  }, [onConsumeRequestedTab, requestedTab]);

  useEffect(() => {
    mountedRef.current = true;
    const unsub = subscribeJarvisVoices(setAvailableVoices);
    const unsubProfile = subscribeVoiceProfileChanges((pid) => {
      setSelectedVoiceProfileId(pid);
    });
    return () => {
      mountedRef.current = false;
      handsFreeRef.current = false;
      unsub();
      unsubProfile();
      stopAllJarvisListening();
      if (!handoffNavigatingRef.current) {
        stopJarvisSpeaking();
      }
      handoffNavigatingRef.current = false;
    };
  }, []);

  const loadOverview = useCallback(
    async (convIdOverride?: string | null) => {
      if (!token) {
        setLoading(false);
        return;
      }
      try {
        const targetConvId =
          convIdOverride === undefined ? activeConvRef.current ?? undefined : convIdOverride ?? undefined;
        const ov = await fetchAiAdminOverview(token, targetConvId);
        setConfig(ov.config);
        setDashboard(ov.dashboard);
        setTasks(ov.tasks);
        setAuditLogs(ov.auditLogs);
        setRevisions(ov.revisions);
        setActiveConversationId(ov.activeConversationId);
        setConversations(ov.conversations ?? []);
        setChatMessages(ov.chatMessages);
        setMemory(ov.memory ?? null);
        setTelemetry(ov.telemetry ?? null);
        setSupportedModels(ov.supportedModels ?? []);
        setSupportedTtsVoices(ov.supportedTtsVoices ?? []);
        setToolCatalog(ov.toolCatalog ?? []);
        setAppScreens(ov.appScreens ?? []);
        setWorkflows(ov.workflows);
        setModules(ov.knowledgeBaseModules);
        setAnnouncements(ov.announcements);
        setCanConfigure(ov.canConfigureOwnerControls);
      } catch (err) {
        onFeedback(
          err instanceof Error ? err.message : 'Unable to load Vidya AI Admin Manager.',
          true
        );
      } finally {
        setLoading(false);
      }
    },
    [token, onFeedback]
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const baseVoiceSettings: AiVoiceSettings = config?.voiceSettings ?? DEFAULT_VOICE;
  const effectiveVoiceSettings: AiVoiceSettings = {
    ...baseVoiceSettings,
    groqTtsVoice: selectedVoiceProfileId || baseVoiceSettings.groqTtsVoice || DEFAULT_JARVIS_VOICE_PROFILE_ID,
  };

  useEffect(() => {
    const savedLocal = getSavedVoiceProfileId();
    if (!savedLocal && config?.voiceSettings?.groqTtsVoice) {
      setSelectedVoiceProfileId(resolveJarvisVoiceProfile(config.voiceSettings.groqTtsVoice).id);
    }
  }, [config?.voiceSettings?.groqTtsVoice]);

  const handleRefreshAll = async () => {
    await Promise.all([loadOverview(), onRefresh()]);
  };

  const speakTextWithState = useCallback(
    (
      text: string,
      fallbackState: AiJarvisState = 'COMPLETED',
      options?: {
        autoContinueHandsFree?: boolean;
        forceRetryCloud?: boolean;
        voiceOverride?: AiVoiceSettings;
      }
    ) => {
      void speakJarvisResponse({
        text,
        token,
        voiceSettings: options?.voiceOverride ?? effectiveVoiceSettings,
        direction: 'professional',
        forceRetryCloud: options?.forceRetryCloud,
        onStart: (providerUsed) => {
          setJarvisState('SPEAKING');
          setActiveTtsBadge(
            providerUsed === 'sarvam_bulbul'
              ? 'Sarvam AI Hindi'
              : providerUsed === 'gemini_tts'
              ? 'Gemini Studio Voice'
              : providerUsed === 'groq_orpheus'
              ? 'Groq Orpheus'
              : 'Device Neural Voice'
          );
          if (providerUsed !== 'browser') {
            setVoiceNoticeCode('');
          }
        },
        onFallbackNotice: (reason, code) => {
          setVoiceBanner(reason);
          setVoiceNoticeCode(code || '');
        },
        onEnd: () => {
          setActiveTtsBadge('');
          setJarvisState(fallbackState);
          if (
            options?.autoContinueHandsFree &&
            handsFreeRef.current &&
            mountedRef.current
          ) {
            setTimeout(() => {
              if (handsFreeRef.current && mountedRef.current) {
                restartHandsFreeFnRef.current?.();
              }
            }, 350);
          }
        },
        onError: () => {
          setActiveTtsBadge('');
          setJarvisState(fallbackState);
        },
      });
    },
    [effectiveVoiceSettings, token]
  );

  const handleSelectVoiceProfile = async (nextProfileId: string) => {
    const profile = resolveJarvisVoiceProfile(nextProfileId);
    setSelectedVoiceProfileId(profile.id);
    saveVoiceProfileId(profile.id);

    const nextVoice: AiVoiceSettings = {
      ...effectiveVoiceSettings,
      ttsEnabled: true,
      groqTtsVoice: profile.id,
      preferredVoiceName: '',
    };

    const sampleLine =
      effectiveVoiceSettings.language === 'en-IN'
        ? profile.sampleEnglish
        : profile.sampleHindi;
    speakTextWithState(sampleLine, 'IDLE', { voiceOverride: nextVoice });
    onFeedback(`Voice switched to ${profile.shortLabel}`);

    if (config && canConfigure) {
      await handleUpdateConfig({ voiceSettings: nextVoice });
    } else if (config) {
      setConfig({ ...config, voiceSettings: nextVoice });
    }
  };

  const handleSendChat = async (e?: FormEvent, preset?: string) => {
    if (e) e.preventDefault();
    const q = (preset ?? instruction).trim();
    if (!q || busy) return;
    if (!preset) setInstruction('');

    stopJarvisSpeaking();
    setBusy(true);
    setJarvisState('THINKING');

    // Immediately render optimistic user message for zero-lag responsiveness
    const optimisticUserMsg: AiAdminChatMessage = {
      id: `optimistic-${Date.now()}`,
      role: 'admin',
      text: q,
      createdAt: new Date().toISOString(),
      istTimestamp: 'Just now',
    };
    setChatMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      const planningTimer = setTimeout(() => {
        if (mountedRef.current) setJarvisState('PLANNING');
      }, 220);
      const liveScreenContext = collectJarvisScreenContext(
        screenContextMeta || {
          activeModule: 'personal_ai',
          activeModuleLabel: 'Personal Admin AI',
          currentView: 'admin',
        }
      );
      const res = await sendAiAdminChatCommand(
        token,
        q,
        activeConversationId ?? undefined,
        liveScreenContext
      );
      clearTimeout(planningTimer);
      setActiveConversationId(res.conversationId);
      setConversations(res.conversations);
      setChatMessages(res.messages);

      const finalState = res.jarvisState || 'COMPLETED';
      setJarvisState(finalState);

      const speechLine = res.spokenText || res.reply;
      if (effectiveVoiceSettings.ttsEnabled && effectiveVoiceSettings.autoSpeakResponses) {
        speakTextWithState(speechLine, finalState, {
          autoContinueHandsFree: handsFreeRef.current,
        });
      } else if (handsFreeRef.current && mountedRef.current) {
        setTimeout(() => {
          if (handsFreeRef.current && mountedRef.current) {
            restartHandsFreeFnRef.current?.();
          }
        }, 450);
      }

      if (res.navigationIntent && autoNavRef.current) {
        handoffNavigatingRef.current = true;
      }

      if (onAiCommandExecuted) {
        onAiCommandExecuted(res, autoNavRef.current);
      } else if (res.navigationIntent && onNavigateIntent && autoNavRef.current) {
        onFeedback(`VIDYA AI opening ${res.navigationIntent.label}...`);
        const navTarget = res.navigationIntent;
        setTimeout(() => {
          if (mountedRef.current) {
            onNavigateIntent(navTarget);
          }
        }, 320);
      } else if (res.navigationIntent && onNavigateIntent) {
        onFeedback(
          `${res.navigationIntent.label} ready — click "Open ${res.navigationIntent.label}" to jump straight there.`
        );
      }

      // Non-blocking background refresh so replies never stall waiting for Firestore overview
      void loadOverview(res.conversationId);
    } catch (err) {
      setChatMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
      setJarvisState('ERROR');
      onFeedback(err instanceof Error ? err.message : 'AI Admin command failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const startCaptureLoop = useCallback(
    async (handsFreeAutoStop: boolean) => {
      stopJarvisSpeaking();
      setVoiceBanner('');
      setJarvisState('LISTENING');

      await startJarvisVoiceCapture({
        token,
        voiceSettings: effectiveVoiceSettings,
        handsFreeAutoStop,
        onStatusChange: (statusText) => setVoiceBanner(statusText),
        onTranscript: (transcript, source) => {
          setVoiceBanner(
            `Heard (${source === 'groq_whisper' ? 'Whisper' : 'Speech'}): "${transcript}"`
          );
          setInstruction(transcript);
          void handleSendChat(undefined, transcript);
        },
        onError: (msg, denied) => {
          setVoiceBanner(msg);
          setJarvisState('ERROR');
          if (denied) {
            setHandsFreeActive(false);
            handsFreeRef.current = false;
          }
        },
        onEnd: () => {
          setJarvisState((prev) => (prev === 'LISTENING' ? 'IDLE' : prev));
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [token, effectiveVoiceSettings]
  );

  restartHandsFreeFnRef.current = () => {
    void startCaptureLoop(true);
  };

  const handleToggleListening = async () => {
    if (jarvisState === 'LISTENING') {
      stopAllJarvisListening();
      setHandsFreeActive(false);
      handsFreeRef.current = false;
      setJarvisState('IDLE');
      setVoiceBanner('');
      return;
    }
    await startCaptureLoop(handsFreeRef.current);
  };

  const handleToggleHandsFreeLive = async () => {
    if (handsFreeActive) {
      setHandsFreeActive(false);
      handsFreeRef.current = false;
      stopAllJarvisListening();
      stopJarvisSpeaking();
      setJarvisState('IDLE');
      setVoiceBanner('JARVIS Live hands-free loop paused.');
      return;
    }
    setHandsFreeActive(true);
    handsFreeRef.current = true;
    await startCaptureLoop(true);
  };

  const handleToggleAutoSpeak = async () => {
    const nextVoice: AiVoiceSettings = {
      ...effectiveVoiceSettings,
      ttsEnabled: !effectiveVoiceSettings.ttsEnabled,
      autoSpeakResponses: !effectiveVoiceSettings.ttsEnabled,
    };
    if (!nextVoice.ttsEnabled) {
      stopJarvisSpeaking();
      if (jarvisState === 'SPEAKING') setJarvisState('IDLE');
    }
    if (config && canConfigure) {
      await handleUpdateConfig({ voiceSettings: nextVoice });
    } else if (config) {
      setConfig({ ...config, voiceSettings: nextVoice });
    }
  };

  const handleClearChat = async () => {
    setBusy(true);
    try {
      await clearAiAdminChat(token, activeConversationId ?? undefined);
      setChatMessages([]);
      setJarvisState('IDLE');
      onFeedback('Active session chat cleared.');
      await loadOverview(activeConversationId);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to clear chat.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateConversation = async (title?: string) => {
    setBusy(true);
    try {
      const res = await createAiConversationApi(token, title);
      setActiveConversationId(res.session.id);
      setConversations(res.conversations);
      setChatMessages(res.session.messages);
      setJarvisState('IDLE');
      onFeedback(`Started session "${res.session.title}".`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to create session.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSelectConversation = async (convId: string) => {
    setBusy(true);
    try {
      const res = await fetchAiConversationsApi(token, undefined, convId);
      setActiveConversationId(res.activeConversationId);
      setConversations(res.conversations);
      setChatMessages(res.messages);
      setActiveTab('command');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to switch session.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    setBusy(true);
    try {
      const res = await deleteAiConversationApi(token, convId);
      setActiveConversationId(res.activeConversationId);
      setConversations(res.conversations);
      setChatMessages(res.messages);
      onFeedback('Conversation session deleted.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to delete session.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSearchConversations = async (query: string) => {
    try {
      const res = await fetchAiConversationsApi(token, query, activeConversationId ?? undefined);
      setConversations(res.conversations);
    } catch {
      // Ignore search transient
    }
  };

  const handleApproveTask = async (taskId: string, companionIds?: string[]) => {
    setBusy(true);
    setJarvisState('EXECUTING');
    try {
      const res = await approveAiAdminTask(token, taskId, companionIds);
      setJarvisState('COMPLETED');
      onFeedback(res.message);
      await handleRefreshAll();
    } catch (err) {
      setJarvisState('ERROR');
      onFeedback(err instanceof Error ? err.message : 'Unable to approve task.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRejectTask = async (taskId: string) => {
    setBusy(true);
    try {
      await rejectAiAdminTask(token, taskId, 'Rejected from Vidya AI Command Center');
      onFeedback('Task rejected.');
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to reject task.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRetryTask = async (taskId: string) => {
    setBusy(true);
    try {
      const res = await retryAiAdminTask(token, taskId);
      onFeedback(res.message);
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to retry task.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRunDueTick = async () => {
    setBusy(true);
    try {
      const res = await tickAiAdminSchedulerApi(token);
      onFeedback(
        res.summary.skippedReason
          ? `Scheduler skipped: ${res.summary.skippedReason}`
          : `Scheduler checked: ${res.summary.dueCount} due · ${res.summary.executedCount} executed · ${res.summary.failedCount} failed.`
      );
      await handleRefreshAll();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Scheduler tick error.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreRevision = async (revisionId: string) => {
    setBusy(true);
    try {
      const res = await restoreContentRevisionApi(token, revisionId);
      onFeedback(res.message);
      await handleRefreshAll();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to restore revision.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateConfig = async (patch: Partial<AiAdminConfig>) => {
    setBusy(true);
    try {
      const res = await updateAiAdminConfigApi(token, patch);
      setConfig(res.config);
      onFeedback('Vidya AI OS settings saved.');
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save owner settings.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleControlAction = async (action: 'pause' | 'resume' | 'revoke' | 'restore') => {
    setBusy(true);
    try {
      const res = await controlAiAdminStateApi(token, action);
      setConfig(res.config);
      onFeedback(`AI Admin access state updated (${action}).`);
      await loadOverview();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Control action failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleTestProvider = async (model?: string) => {
    setBusy(true);
    try {
      const res = await testAiProviderApi(token, model);
      setTelemetry(res.telemetry);
      onFeedback(res.message, !res.ok);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Groq probe failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleRunDiagnostics = async () => {
    setBusy(true);
    setJarvisState('EXECUTING');
    try {
      const res = await fetchAiDiagnosticsApi(token, true);
      if (res.data) {
        setDiagnosticsData(res.data);
        if (res.data.groqTelemetry) {
          setTelemetry(res.data.groqTelemetry as AiProviderTelemetrySnapshot);
        }
      }
      setJarvisState('COMPLETED');
      onFeedback(res.message, !res.ok);
    } catch (err) {
      setJarvisState('ERROR');
      onFeedback(err instanceof Error ? err.message : 'Diagnostics failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleUpsertMemory = async (payload: {
    category: AiMemoryCategory;
    key: string;
    value: string;
  }) => {
    setBusy(true);
    try {
      const res = await upsertAiMemoryApi(token, payload);
      setMemory(res.memory);
      onFeedback('Operational memory saved.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save memory.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMemoryItem = async (id: string) => {
    setBusy(true);
    try {
      const res = await deleteAiMemoryItemApi(token, id);
      setMemory(res.memory);
      onFeedback('Memory item removed.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to remove memory.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleClearMemory = async () => {
    setBusy(true);
    try {
      const res = await clearAiMemoryApi(token);
      setMemory(res.memory);
      onFeedback('Operational memory cleared.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to clear memory.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleWebSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!webQuery.trim() || busy) return;
    setBusy(true);
    try {
      const res = await runAiAdminWebSearchApi(token, webQuery.trim());
      setWebResults(res.data?.results ?? []);
      onFeedback(res.message);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Web search failed.', true);
    } finally {
      setBusy(false);
    }
  };

  const pendingCount = tasks.filter((t) => t.status === 'pending_approval').length;

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: typeof Bot }> = [
    { id: 'command', label: 'JARVIS Command Center', icon: Bot },
    { id: 'scheduler', label: 'IST Schedule', icon: CalendarClock },
    { id: 'tasks', label: `Tasks (${pendingCount} Pending)`, icon: ClipboardList },
    { id: 'voice_ai', label: 'Voice & Groq Model', icon: Brain },
    { id: 'memory', label: `Sessions & Memory (${conversations.length})`, icon: MessageSquarePlus },
    { id: 'knowledge', label: `Tools & App Map (${toolCatalog.length})`, icon: Wrench },
    { id: 'diagnostics', label: 'System Health', icon: Activity },
    { id: 'audit', label: 'Revisions & Audit', icon: History },
    { id: 'controls', label: 'Owner Controls', icon: Sliders },
  ];

  return (
    <div className="space-y-4">
      {/* Top JARVIS OS Core + Voice Control Header */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <JarvisCoreVisual
            state={jarvisState}
            activeModel={config?.providerSettings?.preferredModel || telemetry?.activeModel}
            voiceLabel={activeTtsBadge || undefined}
          />

          <div className="flex flex-wrap items-center gap-2">
            {/* Explicit Mic Toggle */}
            <Button
              type="button"
              variant={jarvisState === 'LISTENING' ? 'primary' : 'secondary'}
              disabled={busy && jarvisState !== 'LISTENING'}
              onClick={() => void handleToggleListening()}
            >
              {jarvisState === 'LISTENING' ? (
                <>
                  <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Stop Listening</span>
                </>
              ) : (
                <>
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Voice Command</span>
                </>
              )}
            </Button>

            <Button
              type="button"
              variant={handsFreeActive ? 'primary' : 'secondary'}
              disabled={busy && !handsFreeActive}
              onClick={() => void handleToggleHandsFreeLive()}
            >
              <Radio
                className={`w-3.5 h-3.5 ${handsFreeActive ? 'animate-pulse' : ''}`}
                aria-hidden="true"
              />
              <span>{handsFreeActive ? 'JARVIS Live On' : 'JARVIS Live'}</span>
            </Button>

            {jarvisState === 'SPEAKING' && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  stopJarvisSpeaking();
                  setActiveTtsBadge('');
                  setJarvisState('IDLE');
                }}
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Stop</span>
              </Button>
            )}

            <Button
              type="button"
              variant="secondary"
              aria-label={effectiveVoiceSettings.ttsEnabled ? 'Mute voice output' : 'Enable voice output'}
              onClick={() => void handleToggleAutoSpeak()}
            >
              {effectiveVoiceSettings.ttsEnabled ? (
                <>
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Voice On</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Muted</span>
                </>
              )}
            </Button>

            <select
              aria-label="Choose VIDYA AI voice"
              value={selectedVoiceProfileId}
              onChange={(e) => void handleSelectVoiceProfile(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-100 max-w-[190px] cursor-pointer"
            >
              {JARVIS_VOICE_PROFILES.map((vp) => (
                <option key={vp.id} value={vp.id}>
                  {vp.shortLabel}
                </option>
              ))}
            </select>

            {config && (
              <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 px-1.5">
                {config.revokedAt
                  ? 'REVOKED'
                  : config.paused
                  ? 'PAUSED'
                  : !config.enabled
                  ? 'DISABLED'
                  : config.autonomyMode === 'balanced_approval'
                  ? 'Approval Mode'
                  : config.autonomyMode === 'strict_review'
                  ? 'Strict Review'
                  : 'Full Auto · Safe Mode'}
                {activeTtsBadge ? ` · ${activeTtsBadge}` : ''}
              </span>
            )}

            <Button
              type="button"
              variant="secondary"
              aria-pressed={autoNavigateEnabled}
              onClick={() => setAutoNavigateEnabled((v) => !v)}
            >
              <Navigation
                className={`w-3.5 h-3.5 ${autoNavigateEnabled ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'}`}
                aria-hidden="true"
              />
              <span>{autoNavigateEnabled ? 'Auto-Nav On' : 'Auto-Nav Off'}</span>
            </Button>

            <Button variant="secondary" disabled={busy} onClick={() => void handleRefreshAll()}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Sync</span>
            </Button>
          </div>
        </div>

        {voiceBanner && (
          <div className="px-3 py-2 rounded-lg border border-sky-300 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 text-xs text-slate-800 dark:text-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span>{voiceBanner}</span>
            <div className="flex items-center gap-2 shrink-0">
              {(voiceNoticeCode === 'AI_BILLING_REQUIRED' ||
                voiceNoticeCode === 'AI_CONFIG_MISSING' ||
                voiceNoticeCode === 'AI_KEY_INVALID') && (
                <button
                  type="button"
                  onClick={() => {
                    resetJarvisCloudTtsBackoff();
                    setVoiceBanner('Retrying studio voice...');
                    speakTextWithState(
                      'Ji Sir, main Vidya AI hoon. Studio voice check complete.',
                      'IDLE',
                      { forceRetryCloud: true }
                    );
                  }}
                  className="text-[11px] font-semibold underline text-sky-700 dark:text-sky-300 cursor-pointer"
                >
                  Retry Studio Voice
                </button>
              )}
              <button
                type="button"
                onClick={() => setVoiceBanner('')}
                className="text-[11px] font-semibold underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Workspace Sub-Navigation */}
        <div
          role="tablist"
          aria-label="Vidya AI Operating System Sections"
          className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-800"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors cursor-pointer ${
                  selected
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </SurfacePanel>

      {/* Intelligence KPI Strip */}
      {dashboard && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Pending Approvals
            </div>
            <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
              {dashboard.taskMetrics.pendingApproval}
            </div>
            <div className="text-[11px] font-mono text-slate-500">Mode 2 Review Gate</div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Scheduled (Today / Total)
            </div>
            <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
              {dashboard.taskMetrics.scheduledTodayIst} / {dashboard.taskMetrics.scheduledUpcoming}
            </div>
            <div className="text-[11px] font-mono text-slate-500">IST Queue</div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Unpublished Drafts
            </div>
            <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
              {dashboard.contentMetrics.draftNotes + dashboard.contentMetrics.draftPdfs}
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              PYQ Pending: {dashboard.contentMetrics.pendingPyqs}
            </div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              Failed Tasks / Model
            </div>
            <div className="text-xl font-bold font-mono tabular-nums mt-0.5 text-rose-600 dark:text-rose-400">
              {dashboard.taskMetrics.failedCount}
            </div>
            <div className="text-[11px] font-mono text-slate-500 truncate">
              {telemetry ? `${telemetry.avgLatencyMs}ms avg · ${telemetry.totalRequests} reqs` : 'IST Ready'}
            </div>
          </SurfacePanel>
        </div>
      )}

      {/* TAB 1: JARVIS Command Center */}
      {activeTab === 'command' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <SurfacePanel
            highContrast={highContrast}
            className="lg:col-span-2 p-4 flex flex-col justify-between gap-3 min-h-[460px]"
          >
            {/* Session Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="jarvis-session-select" className="text-xs font-bold">
                  Session:
                </label>
                <select
                  id="jarvis-session-select"
                  value={activeConversationId ?? ''}
                  onChange={(e) => {
                    if (e.target.value) void handleSelectConversation(e.target.value);
                  }}
                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs max-w-[220px]"
                >
                  {conversations.length === 0 ? (
                    <option value="">Default Session</option>
                  ) : (
                    conversations.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} ({c.messageCount})
                      </option>
                    ))
                  )}
                </select>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void handleCreateConversation()}
                >
                  <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>New</span>
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {telemetry && (
                  <button
                    type="button"
                    onClick={() => setActiveTab(telemetry.configured ? 'diagnostics' : 'voice_ai')}
                    className={`text-[11px] font-mono px-2 py-1 rounded border cursor-pointer transition-colors ${
                      telemetry.configured
                        ? 'border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30'
                    }`}
                    title={
                      telemetry.configured
                        ? `Groq connected (${telemetry.activeModel}). Click to open diagnostics.`
                        : 'GROQ_API_KEY is missing on the server. Click to inspect Voice & Groq Model settings.'
                    }
                  >
                    {telemetry.configured
                      ? `Groq Ready · ${telemetry.activeModel}`
                      : 'Groq Key Missing (Using Backup AI)'}
                  </button>
                )}
                {chatMessages.length > 0 && (
                  <Button variant="secondary" disabled={busy} onClick={() => void handleClearChat()}>
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Clear</span>
                  </Button>
                )}
              </div>
            </div>

            {/* Chat Stream */}
            <div className="flex-1 overflow-y-auto space-y-3 max-h-[400px] pr-1">
              {chatMessages.length === 0 ? (
                <div className="p-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs space-y-2.5">
                  <p className="font-semibold">
                    Speak or type instructions in English, Hindi, or Hinglish to control VidyaSetu:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_ADMIN_PROMPTS.map((q, idx) => (
                      <button
                        key={`quick-prompt-${idx}`}
                        type="button"
                        onClick={() => void handleSendChat(undefined, q)}
                        className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-left text-xs cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                chatMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex vidya-msg-enter ${msg.role === 'admin' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[92%] rounded-lg p-3 text-xs space-y-2 border ${
                        msg.role === 'admin'
                          ? 'bg-blue-700 text-white border-blue-700'
                          : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono opacity-80">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{msg.role === 'admin' ? 'Admin' : 'VIDYA AI OS'}</span>
                          <span>· {msg.istTimestamp}</span>
                          {msg.toolExecuted && <span>· Tool: {msg.toolExecuted}</span>}
                          {msg.providerUsed && <span>· {msg.providerUsed === 'groq' ? 'Groq' : msg.providerUsed === 'gemini' ? 'Gemini Backup' : 'Quick Planner'}</span>}
                          {msg.modelUsed && <span>· {msg.modelUsed}</span>}
                          {typeof msg.latencyMs === 'number' && <span>· {msg.latencyMs}ms</span>}
                        </div>
                        {msg.role === 'assistant' && (
                          <div className="flex items-center gap-2.5">
                            {msg.revisionId && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRestoreRevision(msg.revisionId!)}
                                className="inline-flex items-center gap-1 underline text-amber-700 dark:text-amber-400 cursor-pointer"
                                aria-label="Undo this AI change"
                              >
                                <Undo2 className="w-3 h-3" aria-hidden="true" />
                                <span>Undo</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => speakTextWithState(msg.spokenText || msg.text, 'COMPLETED')}
                              className="inline-flex items-center gap-1 underline cursor-pointer"
                              aria-label="Speak this response"
                            >
                              <Volume2 className="w-3 h-3" aria-hidden="true" />
                              <span>Speak</span>
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>

                      {msg.role === 'assistant' && msg.providerError && (
                        <div className="text-[11px] font-mono text-amber-800 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 rounded px-2 py-1">
                          {msg.providerError}
                        </div>
                      )}

                      {/* Multi-step Execution Trace */}
                      {msg.executionSteps && msg.executionSteps.length > 0 && (
                        <div className="p-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 space-y-1">
                          <div className="text-[10px] font-mono font-bold uppercase text-slate-500">
                            Execution Trace ({msg.executionSteps.length} steps)
                          </div>
                          {msg.executionSteps.map((st) => (
                            <div
                              key={st.id}
                              className="flex items-start justify-between gap-2 text-[11px]"
                            >
                              <span>
                                <strong className="font-mono">{st.stepNumber}.</strong> {st.title}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500 shrink-0">
                                {st.status}
                                {st.durationMs ? ` · ${st.durationMs}ms` : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Direct Real UI Navigation & Screen Actions */}
                      {msg.uiActions && msg.uiActions.length > 0 && (
                        <div className="p-2 rounded border border-sky-200 dark:border-sky-800/80 bg-sky-50/70 dark:bg-sky-950/30 text-[11px] text-sky-900 dark:text-sky-200">
                          <span className="font-semibold">Screen Actions: </span>
                          <span>{msg.uiActions.map((a) => a.label).join(' · ')}</span>
                        </div>
                      )}

                      {msg.navigationIntent && onNavigateIntent && (
                        <div>
                          <Button
                            type="button"
                            variant="primary"
                            onClick={() => onNavigateIntent(msg.navigationIntent!)}
                          >
                            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Open {msg.navigationIntent.label}</span>
                          </Button>
                        </div>
                      )}

                      {msg.missingFieldsPrompt && msg.missingFieldsPrompt.length > 0 && (
                        <div className="p-2 rounded border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200">
                          Missing info needed: {msg.missingFieldsPrompt.join(', ')}
                        </div>
                      )}

                      {msg.approvalCard && (
                        <div className="p-2.5 rounded border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 space-y-2">
                          <div className="font-bold flex items-center gap-1.5">
                            <Shield className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                            <span>{msg.approvalCard.title}</span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            {msg.approvalCard.summary}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="primary"
                              disabled={busy}
                              onClick={() =>
                                void handleApproveTask(
                                  msg.approvalCard!.taskId,
                                  Array.isArray(msg.approvalCard!.previewData?.taskIds)
                                    ? (msg.approvalCard!.previewData!.taskIds as string[])
                                    : undefined
                                )
                              }
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Approve &amp; Execute</span>
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busy}
                              onClick={() => void handleRejectTask(msg.approvalCard!.taskId)}
                            >
                              <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Reject</span>
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
              {busy && (jarvisState === 'THINKING' || jarvisState === 'PLANNING' || jarvisState === 'EXECUTING') && (
                <div className="flex justify-start vidya-msg-enter" aria-live="polite">
                  <div className="rounded-lg px-3 py-2.5 border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/35 flex items-center gap-2.5 text-xs text-slate-800 dark:text-slate-100">
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-500 vidya-typing-dot" />
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-500 vidya-typing-dot" style={{ animationDelay: '0.18s' }} />
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-500 vidya-typing-dot" style={{ animationDelay: '0.36s' }} />
                    </span>
                    <span className="font-medium">
                      {jarvisState === 'PLANNING'
                        ? 'VIDYA AI action plan bana raha hai...'
                        : jarvisState === 'EXECUTING'
                        ? 'VIDYA AI screen par execute kar raha hai...'
                        : 'VIDYA AI samajh raha hai...'}
                    </span>
                  </div>
                </div>
              )}
              <div ref={chatScrollEndRef} />
            </div>

            <form
              onSubmit={(e) => void handleSendChat(e)}
              className="flex flex-wrap sm:flex-nowrap gap-2 pt-2 border-t border-slate-200 dark:border-slate-800"
            >
              <input
                type="text"
                aria-label="Vidya AI command input"
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                placeholder="Speak or type command (e.g., Open Notes Manager, Create Class 12 Physics draft test, Check system health)..."
                className="flex-1 min-w-[200px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
              />
              <Button type="submit" variant="primary" disabled={busy || !instruction.trim()}>
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Execute</span>
              </Button>
            </form>
          </SurfacePanel>

          {/* Right Rail: Pending Approvals + Live Web Search */}
          <div className="space-y-4">
            <SurfacePanel highContrast={highContrast} className="p-4 space-y-2.5">
              <h3 className="text-sm font-bold">Pending Admin Approvals</h3>
              {tasks.filter((t) => t.status === 'pending_approval').length === 0 ? (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Zero pending approvals right now.
                </p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {tasks
                    .filter((t) => t.status === 'pending_approval')
                    .slice(0, 5)
                    .map((t) => (
                      <div
                        key={t.id}
                        className="p-2.5 rounded border border-slate-200 dark:border-slate-800 text-xs space-y-1.5"
                      >
                        <div className="font-bold">{t.title}</div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                          {t.description}
                        </p>
                        <div className="flex gap-1.5">
                          <Button variant="primary" disabled={busy} onClick={() => void handleApproveTask(t.id)}>
                            Approve
                          </Button>
                          <Button variant="secondary" disabled={busy} onClick={() => void handleRejectTask(t.id)}>
                            Reject
                          </Button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} className="p-4 space-y-2.5">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <span>Live Web Content Research</span>
              </h3>
              <form onSubmit={(e) => void handleWebSearch(e)} className="flex gap-1.5">
                <input
                  type="text"
                  aria-label="Web search topic"
                  value={webQuery}
                  onChange={(e) => setWebQuery(e.target.value)}
                  placeholder="Topic to search & extract content..."
                  className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
                <Button type="submit" variant="secondary" disabled={busy || !webQuery.trim()}>
                  Search
                </Button>
              </form>
              {webResults.length > 0 && (
                <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                  {webResults.map((r, i) => (
                    <div
                      key={`${r.url}-${i}`}
                      className="p-2 rounded border border-slate-200 dark:border-slate-800 space-y-1"
                    >
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        referrerPolicy="no-referrer"
                        className="font-bold text-blue-700 dark:text-blue-400 underline block truncate"
                      >
                        {r.title}
                      </a>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-3">
                        {r.extractedContent || r.snippet}
                      </p>
                      <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                        {r.contentFetched ? 'Full Page Content Extracted' : 'Snippet Only'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SurfacePanel>
          </div>
        </div>
      )}

      {/* TAB 2: Content & IST Scheduling Manager */}
      {activeTab === 'scheduler' && (
        <AiAdminTaskScheduler
          highContrast={highContrast}
          token={token}
          data={data}
          tests={tests}
          workflows={workflows}
          announcements={announcements}
          onRefreshAll={handleRefreshAll}
          onFeedback={onFeedback}
        />
      )}

      {/* TAB 3: Tasks Queue & Monitoring */}
      {activeTab === 'tasks' && (
        <AiAdminAuditAndRevisions
          highContrast={highContrast}
          tasks={tasks}
          auditLogs={auditLogs}
          revisions={revisions}
          modules={modules}
          busy={busy}
          mode="tasks"
          onApproveTask={(id) => handleApproveTask(id)}
          onRejectTask={handleRejectTask}
          onRetryTask={handleRetryTask}
          onRunDueTick={handleRunDueTick}
          onRestoreRevision={handleRestoreRevision}
        />
      )}

      {/* TAB 4: Voice & Groq Model Governance */}
      {activeTab === 'voice_ai' && config && (
        <JarvisVoiceProviderTab
          highContrast={highContrast}
          config={config}
          telemetry={telemetry}
          supportedModels={supportedModels}
          supportedTtsVoices={supportedTtsVoices}
          availableVoices={availableVoices}
          canConfigure={canConfigure}
          busy={busy}
          onSaveSettings={handleUpdateConfig}
          onTestProvider={handleTestProvider}
          onSpeakSample={(draftVoice) => {
            const targetVoice: AiVoiceSettings = draftVoice
              ? { ...draftVoice, ttsEnabled: true }
              : effectiveVoiceSettings;
            const profile = resolveJarvisVoiceProfile(targetVoice.groqTtsVoice);
            saveVoiceProfileId(profile.id);
            setSelectedVoiceProfileId(profile.id);
            speakTextWithState(
              targetVoice.language === 'en-IN' ? profile.sampleEnglish : profile.sampleHindi,
              'IDLE',
              { forceRetryCloud: true, voiceOverride: targetVoice }
            );
          }}
        />
      )}

      {/* TAB 5: Sessions & Controlled Memory */}
      {activeTab === 'memory' && (
        <JarvisMemorySessionsTab
          highContrast={highContrast}
          conversations={conversations}
          activeConversationId={activeConversationId}
          memory={memory}
          busy={busy}
          onSelectConversation={handleSelectConversation}
          onCreateConversation={handleCreateConversation}
          onDeleteConversation={handleDeleteConversation}
          onSearchConversations={handleSearchConversations}
          onUpsertMemory={handleUpsertMemory}
          onDeleteMemoryItem={handleDeleteMemoryItem}
          onClearMemory={handleClearMemory}
        />
      )}

      {/* TAB 6: Tool Registry & App Knowledge */}
      {activeTab === 'knowledge' && (
        <JarvisKnowledgeToolsTab
          highContrast={highContrast}
          toolCatalog={toolCatalog}
          appScreens={appScreens}
          onNavigateIntent={onNavigateIntent}
        />
      )}

      {/* TAB 7: System Health & Diagnostics */}
      {activeTab === 'diagnostics' && (
        <JarvisDiagnosticsTab
          highContrast={highContrast}
          telemetry={telemetry}
          diagnosticsData={diagnosticsData}
          busy={busy}
          onRunDiagnostics={handleRunDiagnostics}
        />
      )}

      {/* TAB 8: Revisions & Audit Trail */}
      {activeTab === 'audit' && (
        <AiAdminAuditAndRevisions
          highContrast={highContrast}
          tasks={tasks}
          auditLogs={auditLogs}
          revisions={revisions}
          modules={modules}
          busy={busy}
          mode="audit"
          onApproveTask={(id) => handleApproveTask(id)}
          onRejectTask={handleRejectTask}
          onRetryTask={handleRetryTask}
          onRunDueTick={handleRunDueTick}
          onRestoreRevision={handleRestoreRevision}
        />
      )}

      {/* TAB 9: Owner Control Panel */}
      {activeTab === 'controls' && config && (
        <AiAdminOwnerControls
          highContrast={highContrast}
          config={config}
          canConfigure={canConfigure}
          busy={busy}
          onUpdateConfig={handleUpdateConfig}
          onControlAction={handleControlAction}
        />
      )}
    </div>
  );
}

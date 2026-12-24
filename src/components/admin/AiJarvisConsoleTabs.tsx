/**
 * Modular Console Tabs for Vidya AI — JARVIS App Operating System
 * 1. JarvisVoiceProviderTab (Groq Model Governance, Whisper STT & Browser TTS Settings, Live Telemetry)
 * 2. JarvisMemorySessionsTab (Multi-Conversation Manager + Controlled Operational Memory Editor)
 * 3. JarvisKnowledgeToolsTab (Full Tool Registry Catalog + VidyaSetu App Knowledge & Navigation Map)
 * 4. JarvisDiagnosticsTab (Live Subsystem Health Probes: Groq, Firestore, Scheduler, Integrations, Adsterra)
 */

import {
  Activity,
  AlertTriangle,
  Brain,
  CheckCircle2,
  Database,
  ExternalLink,
  MessageSquarePlus,
  Mic,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  Wrench,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type {
  AiAdminConfig,
  AiAdminMemoryState,
  AiAutonomyMode,
  AiConversationSession,
  AiMemoryCategory,
  AiNavigationIntent,
  AiPersonalityMode,
  AiProviderGovernanceConfig,
  AiProviderTelemetrySnapshot,
  AiTtsProviderMode,
  AiVoiceLanguageMode,
  AiVoiceSettings,
  ToolRegistryCatalogEntry,
  VidyaSetuAppScreenInfo,
} from '../../shared/types/aiAdmin.ts';
import {
  DEFAULT_JARVIS_VOICE_PROFILE_ID,
  JARVIS_VOICE_PROFILES,
} from '../../shared/domain/jarvisVoiceProfiles.ts';
import type { VoiceOptionSummary } from '../../services/audioPlaybackController.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

export function JarvisVoiceProviderTab({
  highContrast,
  config,
  telemetry,
  supportedModels,
  supportedTtsVoices,
  availableVoices,
  canConfigure,
  busy,
  onSaveSettings,
  onTestProvider,
  onSpeakSample,
}: {
  highContrast: boolean;
  config: AiAdminConfig;
  telemetry: AiProviderTelemetrySnapshot | null;
  supportedModels: Array<{ id: string; label: string; vision: boolean }>;
  supportedTtsVoices?: Array<{ id: string; label: string }>;
  availableVoices: VoiceOptionSummary[];
  canConfigure: boolean;
  busy: boolean;
  onSaveSettings: (patch: Partial<AiAdminConfig>) => Promise<void>;
  onTestProvider: (model?: string) => Promise<void>;
  onSpeakSample: (draftVoice?: AiVoiceSettings) => void;
}) {
  const provider: AiProviderGovernanceConfig = config.providerSettings ?? {
    preferredModel: 'openai/gpt-oss-20b',
    fallbackModel: 'llama-3.1-8b-instant',
    temperature: 0.25,
    maxTokens: 1200,
    enableMultiStepPlanning: true,
    enableMemoryContext: true,
  };
  const voice: AiVoiceSettings = {
    language: config.voiceSettings?.language ?? 'hinglish',
    ttsEnabled: config.voiceSettings?.ttsEnabled ?? true,
    autoSpeakResponses: config.voiceSettings?.autoSpeakResponses ?? true,
    speechRate: config.voiceSettings?.speechRate ?? 1.0,
    preferredVoiceName: config.voiceSettings?.preferredVoiceName ?? '',
    sttMode: config.voiceSettings?.sttMode ?? 'groq_whisper',
    ttsProvider: config.voiceSettings?.ttsProvider ?? 'auto_groq',
    groqTtsVoice: config.voiceSettings?.groqTtsVoice ?? DEFAULT_JARVIS_VOICE_PROFILE_ID,
    handsFreeLoopEnabled: config.voiceSettings?.handsFreeLoopEnabled ?? false,
    silenceTimeoutMs: config.voiceSettings?.silenceTimeoutMs ?? 1600,
  };

  const [draftProvider, setDraftProvider] = useState<AiProviderGovernanceConfig>(provider);
  const [draftVoice, setDraftVoice] = useState<AiVoiceSettings>(voice);
  const [draftAutonomy, setDraftAutonomy] = useState<AiAutonomyMode>(
    config.autonomyMode ?? 'full_auto'
  );
  const [draftPersonality, setDraftPersonality] = useState<AiPersonalityMode>(
    config.personalityMode ?? 'jarvis_hinglish'
  );

  const modelChoices = supportedModels.length > 0
    ? supportedModels
    : [
        { id: 'openai/gpt-oss-20b', label: 'GPT OSS 20B (Recommended JARVIS Brain)', vision: false },
        { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B Versatile', vision: false },
        { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B Instant (Fast Fallback)', vision: false },
        { id: 'openai/gpt-oss-120b', label: 'GPT OSS 120B', vision: false },
        { id: 'qwen/qwen3-32b', label: 'Qwen 3 32B', vision: false },
      ];

  const voiceProfileChoices =
    supportedTtsVoices && supportedTtsVoices.length > 0 && supportedTtsVoices.some((v) => v.id === DEFAULT_JARVIS_VOICE_PROFILE_ID)
      ? supportedTtsVoices
      : JARVIS_VOICE_PROFILES.map((p) => ({ id: p.id, label: p.label }));

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    await onSaveSettings({
      autonomyMode: draftAutonomy,
      personalityMode: draftPersonality,
      providerSettings: draftProvider,
      voiceSettings: draftVoice,
    });
  };

  return (
    <div className="space-y-4">
      {/* Live Groq Telemetry Strip */}
      {telemetry && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-2.5">
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] text-slate-500">Groq Status</div>
            <div className={`text-sm font-bold font-mono mt-0.5 ${telemetry.configured ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
              {telemetry.configured ? 'CONFIGURED' : 'KEY MISSING'}
            </div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] text-slate-500">Requests (OK / Fail)</div>
            <div className="text-sm font-bold font-mono tabular-nums mt-0.5">
              {telemetry.successfulRequests} / {telemetry.failedRequests}
            </div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] text-slate-500">Rate Limits (429)</div>
            <div className="text-sm font-bold font-mono tabular-nums mt-0.5">
              {telemetry.rateLimitCount}
            </div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] text-slate-500">Avg Latency</div>
            <div className="text-sm font-bold font-mono tabular-nums mt-0.5">
              {telemetry.avgLatencyMs} ms
            </div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] text-slate-500">Tokens Consumed</div>
            <div className="text-sm font-bold font-mono tabular-nums mt-0.5">
              {telemetry.totalTokens.toLocaleString()}
            </div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] text-slate-500">Whisper STT Runs</div>
            <div className="text-sm font-bold font-mono tabular-nums mt-0.5">
              {telemetry.voiceTranscriptionsCount}
            </div>
          </SurfacePanel>
          <SurfacePanel highContrast={highContrast} className="p-3">
            <div className="text-[11px] text-slate-500">Orpheus TTS / Fallback</div>
            <div className="text-sm font-bold font-mono tabular-nums mt-0.5">
              {telemetry.ttsSynthesesCount ?? 0} / {telemetry.ttsFallbackCount ?? 0}
            </div>
          </SurfacePanel>
        </div>
      )}

      <form onSubmit={(e) => void handleSave(e)} className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Provider & Brain Governance */}
        <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <h3 className="text-sm font-bold">Groq Brain &amp; Reasoning Governance</h3>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => void onTestProvider(draftProvider.preferredModel)}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Test Groq &amp; Models</span>
            </Button>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label htmlFor="jarvis-primary-model" className="block font-semibold mb-1">
                Primary Intelligence Model
              </label>
              <select
                id="jarvis-primary-model"
                value={draftProvider.preferredModel}
                onChange={(e) =>
                  setDraftProvider((p) => ({ ...p, preferredModel: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {modelChoices.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="jarvis-fallback-model" className="block font-semibold mb-1">
                Automatic Fallback Model (on 429 / Degraded)
              </label>
              <select
                id="jarvis-fallback-model"
                value={draftProvider.fallbackModel}
                onChange={(e) =>
                  setDraftProvider((p) => ({ ...p, fallbackModel: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {modelChoices.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="jarvis-temp" className="block font-semibold mb-1">
                  Temperature ({draftProvider.temperature.toFixed(2)})
                </label>
                <input
                  id="jarvis-temp"
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.05}
                  value={draftProvider.temperature}
                  onChange={(e) =>
                    setDraftProvider((p) => ({ ...p, temperature: Number(e.target.value) }))
                  }
                  className="w-full"
                />
              </div>
              <div>
                <label htmlFor="jarvis-max-tokens" className="block font-semibold mb-1">
                  Max Tokens
                </label>
                <input
                  id="jarvis-max-tokens"
                  type="number"
                  min={300}
                  max={4000}
                  step={100}
                  value={draftProvider.maxTokens}
                  onChange={(e) =>
                    setDraftProvider((p) => ({
                      ...p,
                      maxTokens: Math.max(300, Math.min(4000, Number(e.target.value) || 1100)),
                    }))
                  }
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span>Enable Multi-Step Tool Chaining</span>
              <input
                type="checkbox"
                checked={draftProvider.enableMultiStepPlanning}
                onChange={(e) =>
                  setDraftProvider((p) => ({ ...p, enableMultiStepPlanning: e.target.checked }))
                }
              />
            </label>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span>Inject Session History &amp; Operational Memory</span>
              <input
                type="checkbox"
                checked={draftProvider.enableMemoryContext}
                onChange={(e) =>
                  setDraftProvider((p) => ({ ...p, enableMemoryContext: e.target.checked }))
                }
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="jarvis-autonomy-mode" className="block font-semibold mb-1">
                  Execution Autonomy
                </label>
                <select
                  id="jarvis-autonomy-mode"
                  value={draftAutonomy}
                  onChange={(e) => setDraftAutonomy(e.target.value as AiAutonomyMode)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="full_auto">Full Auto (Delete &amp; Security Blocked)</option>
                  <option value="balanced_approval">Balanced (Granular Approvals)</option>
                  <option value="strict_review">Strict Review (Approve Every Write)</option>
                </select>
              </div>
              <div>
                <label htmlFor="jarvis-personality-mode" className="block font-semibold mb-1">
                  Assistant Personality
                </label>
                <select
                  id="jarvis-personality-mode"
                  value={draftPersonality}
                  onChange={(e) => setDraftPersonality(e.target.value as AiPersonalityMode)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="jarvis_hinglish">JARVIS Hinglish (Respectful, &ldquo;Sir&rdquo;)</option>
                  <option value="executive_english">Executive English</option>
                  <option value="friendly_hindi">Friendly Hindi (Devanagari)</option>
                </select>
              </div>
            </div>
          </div>
        </SurfacePanel>

        {/* Bi-Directional Voice & TTS Governance */}
        <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
            <div className="flex items-center gap-2">
              <Mic className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <h3 className="text-sm font-bold">Voice Interaction (STT &amp; TTS)</h3>
            </div>
            <Button type="button" variant="secondary" onClick={() => onSpeakSample(draftVoice)}>
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Test Voice</span>
            </Button>
          </div>

          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="jarvis-lang" className="block font-semibold mb-1">
                  Conversation Language
                </label>
                <select
                  id="jarvis-lang"
                  value={draftVoice.language}
                  onChange={(e) =>
                    setDraftVoice((v) => ({ ...v, language: e.target.value as AiVoiceLanguageMode }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="hinglish">Hinglish (Hindi + English Mix)</option>
                  <option value="hi-IN">Hindi (hi-IN)</option>
                  <option value="en-IN">English India (en-IN)</option>
                </select>
              </div>
              <div>
                <label htmlFor="jarvis-stt-mode" className="block font-semibold mb-1">
                  Voice Recognition Engine
                </label>
                <select
                  id="jarvis-stt-mode"
                  value={draftVoice.sttMode}
                  onChange={(e) =>
                    setDraftVoice((v) => ({
                      ...v,
                      sttMode: e.target.value as AiVoiceSettings['sttMode'],
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="auto">Auto (Browser Speech + Whisper Fallback)</option>
                  <option value="browser">Browser SpeechRecognition Only</option>
                  <option value="groq_whisper">Groq Whisper (whisper-large-v3-turbo)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="jarvis-tts-provider" className="block font-semibold mb-1">
                  TTS Voice Engine
                </label>
                <select
                  id="jarvis-tts-provider"
                  value={draftVoice.ttsProvider ?? 'auto_groq'}
                  onChange={(e) =>
                    setDraftVoice((v) => ({ ...v, ttsProvider: e.target.value as AiTtsProviderMode }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="auto_groq">Auto (Sarvam Hindi + Gemini + Device Neural)</option>
                  <option value="groq_orpheus">Cloud Voice Preferred (with Fallback)</option>
                  <option value="browser">Device Neural Voice Only</option>
                </select>
              </div>
              <div>
                <label htmlFor="jarvis-groq-voice" className="block font-semibold mb-1">
                  Voice Persona (Male / Female · Hindi &amp; EN)
                </label>
                <select
                  id="jarvis-groq-voice"
                  value={draftVoice.groqTtsVoice ?? DEFAULT_JARVIS_VOICE_PROFILE_ID}
                  onChange={(e) =>
                    setDraftVoice((v) => ({ ...v, groqTtsVoice: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {voiceProfileChoices.map((gv) => (
                    <option key={gv.id} value={gv.id}>
                      {gv.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              Add <span className="font-mono">SARVAM_API_KEY</span> in AI Studio Secrets for natural Indian Hindi/Hinglish{' '}
              <strong>Sarvam AI Bulbul</strong> voices (kavya, ishita, shubh, dev, priya, kabir) automatically.
              Falls back cleanly to Gemini TTS or your device neural voice with Devanagari Hindi tuning.
            </p>

            <div>
              <label htmlFor="jarvis-tts-voice" className="block font-semibold mb-1">
                Browser Fallback Voice ({availableVoices.length} detected)
              </label>
              <select
                id="jarvis-tts-voice"
                value={draftVoice.preferredVoiceName}
                onChange={(e) =>
                  setDraftVoice((v) => ({ ...v, preferredVoiceName: e.target.value }))
                }
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="">System Auto Voice (Hindi / Indian English)</option>
                {availableVoices.map((vo, idx) => (
                  <option
                    key={vo.voiceURI ? `jarvis-voice-${vo.voiceURI}` : `jarvis-voice-${vo.name}-${vo.lang}-${idx}`}
                    value={vo.name}
                  >
                    {vo.name} ({vo.lang})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="jarvis-speech-rate" className="block font-semibold mb-1">
                  Speech Speed ({draftVoice.speechRate.toFixed(2)}x)
                </label>
                <input
                  id="jarvis-speech-rate"
                  type="range"
                  min={0.75}
                  max={1.5}
                  step={0.05}
                  value={draftVoice.speechRate}
                  onChange={(e) =>
                    setDraftVoice((v) => ({ ...v, speechRate: Number(e.target.value) }))
                  }
                  className="w-full"
                />
              </div>
              <div>
                <label htmlFor="jarvis-silence-ms" className="block font-semibold mb-1">
                  Hands-Free Pause ({((draftVoice.silenceTimeoutMs ?? 1600) / 1000).toFixed(1)}s)
                </label>
                <input
                  id="jarvis-silence-ms"
                  type="range"
                  min={900}
                  max={3500}
                  step={100}
                  value={draftVoice.silenceTimeoutMs ?? 1600}
                  onChange={(e) =>
                    setDraftVoice((v) => ({ ...v, silenceTimeoutMs: Number(e.target.value) }))
                  }
                  className="w-full"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span>Allow TTS Voice Output</span>
              <input
                type="checkbox"
                checked={draftVoice.ttsEnabled}
                onChange={(e) =>
                  setDraftVoice((v) => ({ ...v, ttsEnabled: e.target.checked }))
                }
              />
            </label>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span>Auto-Speak Every Vidya AI Reply</span>
              <input
                type="checkbox"
                checked={draftVoice.autoSpeakResponses}
                onChange={(e) =>
                  setDraftVoice((v) => ({ ...v, autoSpeakResponses: e.target.checked }))
                }
              />
            </label>
          </div>

          <div className="pt-2 flex justify-end">
            <Button type="submit" variant="primary" disabled={busy || !canConfigure}>
              Save Voice &amp; Model Settings
            </Button>
          </div>
          {!canConfigure && (
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              Only Owner/Super Admin role can persist global configuration updates.
            </p>
          )}
        </SurfacePanel>
      </form>
    </div>
  );
}

export function JarvisMemorySessionsTab({
  highContrast,
  conversations,
  activeConversationId,
  memory,
  busy,
  onSelectConversation,
  onCreateConversation,
  onDeleteConversation,
  onSearchConversations,
  onUpsertMemory,
  onDeleteMemoryItem,
  onClearMemory,
}: {
  highContrast: boolean;
  conversations: Array<Omit<AiConversationSession, 'messages'>>;
  activeConversationId: string | null;
  memory: AiAdminMemoryState | null;
  busy: boolean;
  onSelectConversation: (id: string) => Promise<void>;
  onCreateConversation: (title?: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  onSearchConversations: (query: string) => Promise<void>;
  onUpsertMemory: (payload: {
    category: AiMemoryCategory;
    key: string;
    value: string;
  }) => Promise<void>;
  onDeleteMemoryItem: (id: string) => Promise<void>;
  onClearMemory: () => Promise<void>;
}) {
  const [searchText, setSearchText] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [memCategory, setMemCategory] = useState<AiMemoryCategory>('preference');
  const [memKey, setMemKey] = useState('');
  const [memValue, setMemValue] = useState('');

  const handleAddMemory = async (e: FormEvent) => {
    e.preventDefault();
    if (!memKey.trim() || !memValue.trim()) return;
    await onUpsertMemory({
      category: memCategory,
      key: memKey.trim(),
      value: memValue.trim(),
    });
    setMemKey('');
    setMemValue('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Multi-Conversation Manager */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
          <h3 className="text-sm font-bold">Conversation Sessions ({conversations.length})</h3>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onCreateConversation(newTitle.trim() || undefined);
            setNewTitle('');
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="New session title (optional)..."
            className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          />
          <Button type="submit" variant="primary" disabled={busy}>
            <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New</span>
          </Button>
        </form>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" aria-hidden="true" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                void onSearchConversations(e.target.value);
              }}
              placeholder="Search past conversations..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
          </div>
        </div>

        <div className="space-y-2 max-h-80 overflow-y-auto">
          {conversations.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              No saved sessions yet. Send a command or create a new session above.
            </p>
          ) : (
            conversations.map((conv) => {
              const active = conv.id === activeConversationId;
              return (
                <div
                  key={conv.id}
                  className={`p-2.5 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                    active
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void onSelectConversation(conv.id)}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="font-bold truncate">{conv.title}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {conv.messageCount} msgs · {conv.lastMessagePreview || 'Empty session'}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete session ${conv.title}`}
                    disabled={busy}
                    onClick={() => void onDeleteConversation(conv.id)}
                    className="p-1.5 rounded text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </SurfacePanel>

      {/* Controlled Operational Memory Inspector */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
          <div>
            <h3 className="text-sm font-bold">Controlled Operational Memory</h3>
            <p className="text-[11px] text-slate-500">
              Stores preferences &amp; workflow notes only — never overrides live DB reads or security.
            </p>
          </div>
          {memory && memory.items.length > 0 && (
            <Button variant="secondary" disabled={busy} onClick={() => void onClearMemory()}>
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear All</span>
            </Button>
          )}
        </div>

        <form onSubmit={(e) => void handleAddMemory(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            aria-label="Memory category"
            value={memCategory}
            onChange={(e) => setMemCategory(e.target.value as AiMemoryCategory)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          >
            <option value="preference">Preference</option>
            <option value="operational_note">Operational Note</option>
            <option value="task_reference">Task Reference</option>
          </select>
          <input
            type="text"
            value={memKey}
            onChange={(e) => setMemKey(e.target.value)}
            placeholder="Key (e.g. default_schedule)"
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          />
          <div className="flex gap-1.5">
            <input
              type="text"
              value={memValue}
              onChange={(e) => setMemValue(e.target.value)}
              placeholder="Value..."
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            />
            <Button type="submit" variant="primary" disabled={busy || !memKey.trim() || !memValue.trim()}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </div>
        </form>

        <div className="space-y-2 max-h-72 overflow-y-auto">
          {!memory || memory.items.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              No memory entries stored yet.
            </p>
          ) : (
            memory.items.map((item) => (
              <div
                key={item.id}
                className="p-2.5 rounded border border-slate-200 dark:border-slate-800 text-xs flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[10px]">
                      {item.category}
                    </span>
                    <span className="font-bold truncate">{item.key}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 break-words">
                    {item.value}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Delete memory ${item.key}`}
                  disabled={busy}
                  onClick={() => void onDeleteMemoryItem(item.id)}
                  className="p-1 rounded text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ))
          )}
        </div>
      </SurfacePanel>
    </div>
  );
}

export function JarvisKnowledgeToolsTab({
  highContrast,
  toolCatalog,
  appScreens,
  onNavigateIntent,
}: {
  highContrast: boolean;
  toolCatalog: ToolRegistryCatalogEntry[];
  appScreens: VidyaSetuAppScreenInfo[];
  onNavigateIntent?: (intent: AiNavigationIntent) => void;
}) {
  const [catFilter, setCatFilter] = useState<string>('all');
  const categories = ['all', 'navigation', 'content', 'tests', 'notifications', 'analytics', 'diagnostics', 'integrations', 'restricted'];
  const visibleTools =
    catFilter === 'all'
      ? toolCatalog
      : toolCatalog.filter((t) => t.category === catFilter);

  return (
    <div className="space-y-4">
      {/* Tool Registry */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <h3 className="text-sm font-bold">
              Authorized Tool Registry ({visibleTools.length} / {toolCatalog.length})
            </h3>
          </div>
          <div className="flex flex-wrap gap-1">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                className={`px-2 py-1 rounded text-[11px] font-semibold capitalize border cursor-pointer ${
                  catFilter === cat
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto">
          {visibleTools.map((tool) => (
            <div
              key={tool.toolName}
              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                  {tool.toolName}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                    tool.defaultMode === 'restricted'
                      ? 'border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300'
                      : tool.defaultMode === 'approval_required'
                      ? 'border-amber-300 text-amber-800 dark:border-amber-800 dark:text-amber-300'
                      : 'border-emerald-300 text-emerald-800 dark:border-emerald-800 dark:text-emerald-300'
                  }`}
                >
                  {tool.defaultMode}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">{tool.description}</p>
              <div className="text-[10px] font-mono text-slate-500 truncate">
                Args: {tool.parametersSchema}
              </div>
            </div>
          ))}
        </div>
      </SurfacePanel>

      {/* Complete VidyaSetu Screens & Availability Map */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
          <Sparkles className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <h3 className="text-sm font-bold">
            VidyaSetu App Screen Map &amp; Real Capability Boundaries ({appScreens.length} screens)
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-96 overflow-y-auto">
          {appScreens.map((scr) => (
            <div
              key={scr.id}
              className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex flex-col justify-between gap-2"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="font-bold text-slate-900 dark:text-slate-100">{scr.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                      scr.available
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                    }`}
                  >
                    {scr.available ? 'LIVE' : 'UNAVAILABLE'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">{scr.purpose}</p>
                {!scr.available && scr.unavailableReason && (
                  <p className="text-[11px] text-rose-700 dark:text-rose-400">
                    Reason: {scr.unavailableReason}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                <span className="font-mono text-[10px] text-slate-500 truncate">{scr.routePath}</span>
                {scr.available && onNavigateIntent && (
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateIntent({
                        ...scr.navTarget,
                        label: scr.label,
                      })
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </SurfacePanel>
    </div>
  );
}

export function JarvisDiagnosticsTab({
  highContrast,
  telemetry,
  diagnosticsData,
  busy,
  onRunDiagnostics,
}: {
  highContrast: boolean;
  telemetry: AiProviderTelemetrySnapshot | null;
  diagnosticsData: Record<string, unknown> | null;
  busy: boolean;
  onRunDiagnostics: () => Promise<void>;
}) {
  const subsystems = Array.isArray(diagnosticsData?.subsystems)
    ? (diagnosticsData?.subsystems as Array<{
        id: string;
        label: string;
        status: string;
        detail: string;
      }>)
    : [];
  const failedTasks = Array.isArray(diagnosticsData?.failedTasks)
    ? (diagnosticsData?.failedTasks as Array<{
        id: string;
        title: string;
        lastError: string;
        retryCount: number;
      }>)
    : [];

  return (
    <div className="space-y-4">
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-bold">Real System Health &amp; Diagnostics</h3>
              <p className="text-[11px] text-slate-500">
                Live probe of Groq AI, Firestore, IST Scheduler, Integration Center, and Adsterra.
              </p>
            </div>
          </div>
          <Button variant="primary" disabled={busy} onClick={() => void onRunDiagnostics()}>
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Run Live System Probe</span>
          </Button>
        </div>

        {subsystems.length === 0 ? (
          <div className="p-4 rounded border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400">
            Click &ldquo;Run Live System Probe&rdquo; to execute real connectivity &amp; quota checks across all subsystems.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {subsystems.map((sub) => (
              <div
                key={sub.id}
                className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold flex items-center gap-1.5">
                    {sub.status === 'healthy' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
                    )}
                    <span>{sub.label}</span>
                  </span>
                  <span className="px-1.5 py-0.5 rounded font-mono text-[10px] uppercase border border-slate-300 dark:border-slate-700">
                    {sub.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">{sub.detail}</p>
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>

      {/* Recent Provider Errors & Failed Scheduler Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SurfacePanel highContrast={highContrast} className="p-4 space-y-2.5">
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
            <Database className="w-4 h-4 text-rose-600" aria-hidden="true" />
            <h3 className="text-sm font-bold">
              Recent AI / Whisper Errors ({telemetry?.recentErrors.length ?? 0})
            </h3>
          </div>
          {!telemetry || telemetry.recentErrors.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">Zero Groq/Whisper errors recorded in this runtime.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto text-xs">
              {telemetry.recentErrors.map((err) => (
                <div
                  key={err.id}
                  className="p-2 rounded border border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/20 space-y-0.5"
                >
                  <div className="font-mono text-[10px] text-rose-700 dark:text-rose-300">
                    {err.istTimestamp} · {err.source.toUpperCase()} · {err.code}
                  </div>
                  <p className="text-[11px] text-slate-800 dark:text-slate-200">{err.message}</p>
                </div>
              ))}
            </div>
          )}
        </SurfacePanel>

        <SurfacePanel highContrast={highContrast} className="p-4 space-y-2.5">
          <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" aria-hidden="true" />
            <h3 className="text-sm font-bold">Scheduler Failed Jobs ({failedTasks.length})</h3>
          </div>
          {failedTasks.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">No failed scheduler tasks detected.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto text-xs">
              {failedTasks.map((ft) => (
                <div key={ft.id} className="p-2 rounded border border-slate-200 dark:border-slate-800 space-y-0.5">
                  <div className="font-bold">{ft.title}</div>
                  <div className="text-[11px] text-rose-700 dark:text-rose-400">
                    Error: {ft.lastError || 'Unknown'} · Retries: {ft.retryCount}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SurfacePanel>
      </div>
    </div>
  );
}

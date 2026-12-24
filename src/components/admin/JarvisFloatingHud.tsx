/**
 * Persistent Cross-Screen JARVIS Floating Mini-HUD
 *
 * Stays mounted across ALL Admin Panel modules (Video Center, Notes, Tests, Students,
 * Settings, etc.) so VIDYA AI can automatically jump screens on voice/text commands
 * and keep the conversation alive without disappearing.
 */

import {
  Maximize2,
  Mic,
  MicOff,
  Radio,
  Send,
  Square,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  AiAdminChatResponse,
  AiJarvisState,
  AiNavigationIntent,
  AiScreenContext,
  AiVoiceSettings,
} from '../../shared/types/aiAdmin.ts';
import { sendAiAdminChatCommand } from '../../services/apiClient.ts';
import { collectJarvisScreenContext } from '../../services/jarvisScreenController.ts';
import {
  DEFAULT_JARVIS_VOICE_PROFILE_ID,
  JARVIS_VOICE_PROFILES,
  getSavedVoiceProfileId,
  resolveJarvisVoiceProfile,
  saveVoiceProfileId,
  subscribeVoiceProfileChanges,
} from '../../shared/domain/jarvisVoiceProfiles.ts';
import {
  speakJarvisResponse,
  startJarvisVoiceCapture,
  stopAllJarvisListening,
  stopJarvisSpeaking,
} from '../../services/aiVoiceEngine.ts';
import { JarvisCoreVisual } from './JarvisCoreVisual.tsx';

interface JarvisFloatingHudProps {
  token: string;
  activeModuleLabel: string;
  screenContextMeta?: Omit<AiScreenContext, 'visibleControls' | 'visibleInputs'>;
  sharedConversationId?: string;
  sharedLastReply?: string;
  sharedActionHint?: string;
  defaultExpanded?: boolean;
  onAiCommandExecuted?: (res: AiAdminChatResponse, autoNavigate?: boolean) => void;
  onNavigateIntent: (intent: AiNavigationIntent) => void;
  onExpandFullConsole: () => void;
  onFeedback: (msg: string, isError?: boolean) => void;
}

const HUD_DEFAULT_VOICE: AiVoiceSettings = {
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

export function JarvisFloatingHud({
  token,
  activeModuleLabel,
  screenContextMeta,
  sharedConversationId,
  sharedLastReply,
  sharedActionHint,
  defaultExpanded = false,
  onAiCommandExecuted,
  onNavigateIntent,
  onExpandFullConsole,
  onFeedback,
}: JarvisFloatingHudProps) {
  const [expanded, setExpanded] = useState(Boolean(defaultExpanded));
  const [jarvisState, setJarvisState] = useState<AiJarvisState>('IDLE');
  const [command, setCommand] = useState('');
  const [lastReply, setLastReply] = useState<string>(
    sharedLastReply ||
      `Active on ${activeModuleLabel}. Speak or type any command — I will control this screen & execute automatically.`
  );
  const [statusHint, setStatusHint] = useState(sharedActionHint || '');
  const [voiceLabel, setVoiceLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [voiceProfileId, setVoiceProfileId] = useState<string>(() =>
    resolveJarvisVoiceProfile(getSavedVoiceProfileId() ?? DEFAULT_JARVIS_VOICE_PROFILE_ID).id
  );

  const mountedRef = useRef(true);
  const handsFreeRef = useRef(false);
  handsFreeRef.current = handsFree;
  const convIdRef = useRef<string | undefined>(sharedConversationId);
  const restartLoopRef = useRef<(() => void) | null>(null);
  const expandingConsoleRef = useRef(false);

  useEffect(() => {
    if (sharedConversationId) convIdRef.current = sharedConversationId;
  }, [sharedConversationId]);

  useEffect(() => {
    if (sharedLastReply) setLastReply(sharedLastReply);
  }, [sharedLastReply]);

  useEffect(() => {
    if (sharedActionHint) setStatusHint(sharedActionHint);
  }, [sharedActionHint]);

  useEffect(() => {
    if (defaultExpanded) setExpanded(true);
  }, [defaultExpanded]);

  useEffect(() => {
    mountedRef.current = true;
    const unsubProfile = subscribeVoiceProfileChanges((pid) => {
      setVoiceProfileId(pid);
    });
    return () => {
      mountedRef.current = false;
      handsFreeRef.current = false;
      unsubProfile();
      stopAllJarvisListening();
      if (!expandingConsoleRef.current) {
        stopJarvisSpeaking();
      }
      expandingConsoleRef.current = false;
    };
  }, []);

  const activeVoiceSettings: AiVoiceSettings = {
    ...HUD_DEFAULT_VOICE,
    groqTtsVoice: voiceProfileId,
  };

  const executeHudCommand = useCallback(
    async (rawText: string) => {
      const q = rawText.trim();
      if (!q || !token || busy) return;
      setCommand('');
      setBusy(true);
      stopJarvisSpeaking();
      setJarvisState('THINKING');
      setStatusHint('Understanding command...');

      try {
        const liveContext = collectJarvisScreenContext(
          screenContextMeta || {
            activeModuleLabel,
            currentView: 'admin',
          }
        );
        const res = await sendAiAdminChatCommand(token, q, convIdRef.current, liveContext);
        if (!mountedRef.current) return;
        convIdRef.current = res.conversationId;
        setLastReply(res.reply);
        const finalState = res.jarvisState || 'COMPLETED';
        setJarvisState(finalState);

        if (onAiCommandExecuted) {
          onAiCommandExecuted(res, true);
        } else if (res.navigationIntent) {
          setStatusHint(`Opening ${res.navigationIntent.label}...`);
          setTimeout(() => {
            if (mountedRef.current) onNavigateIntent(res.navigationIntent!);
          }, 260);
        }

        if (res.uiActions && res.uiActions.length > 0) {
          setStatusHint(res.uiActions.map((a) => a.label).join(' · '));
        } else if (res.navigationIntent) {
          setStatusHint(`Opening ${res.navigationIntent.label}...`);
        } else {
          setStatusHint('');
        }

        const speechLine = res.spokenText || res.reply;
        void speakJarvisResponse({
          text: speechLine,
          token,
          voiceSettings: activeVoiceSettings,
          direction: 'professional',
          onStart: (providerUsed) => {
            if (!mountedRef.current) return;
            setJarvisState('SPEAKING');
            setVoiceLabel(
              providerUsed === 'sarvam_bulbul'
                ? 'Sarvam Hindi'
                : providerUsed === 'gemini_tts'
                ? 'Gemini Studio'
                : providerUsed === 'groq_orpheus'
                ? 'Groq Orpheus'
                : 'Device Neural'
            );
          },
          onEnd: () => {
            if (!mountedRef.current) return;
            setVoiceLabel('');
            setJarvisState(finalState);
            if (handsFreeRef.current) {
              setTimeout(() => {
                if (handsFreeRef.current && mountedRef.current) {
                  restartLoopRef.current?.();
                }
              }, 350);
            }
          },
          onError: () => {
            if (!mountedRef.current) return;
            setVoiceLabel('');
            setJarvisState(finalState);
          },
        });
      } catch (err) {
        if (!mountedRef.current) return;
        setJarvisState('ERROR');
        setStatusHint('');
        onFeedback(err instanceof Error ? err.message : 'VIDYA AI command failed.', true);
      } finally {
        if (mountedRef.current) setBusy(false);
      }
    },
    [
      activeModuleLabel,
      activeVoiceSettings,
      busy,
      onAiCommandExecuted,
      onFeedback,
      onNavigateIntent,
      screenContextMeta,
      token,
    ]
  );

  const startCapture = useCallback(
    async (autoStop: boolean) => {
      if (!token) return;
      stopJarvisSpeaking();
      setExpanded(true);
      setJarvisState('LISTENING');
      setStatusHint('Listening... boliye Sir.');

      await startJarvisVoiceCapture({
        token,
        voiceSettings: activeVoiceSettings,
        handsFreeAutoStop: autoStop,
        onStatusChange: (msg) => {
          if (mountedRef.current) setStatusHint(msg);
        },
        onTranscript: (text) => {
          if (!mountedRef.current) return;
          setStatusHint(`Heard: "${text}"`);
          void executeHudCommand(text);
        },
        onError: (msg, denied) => {
          if (!mountedRef.current) return;
          setStatusHint(msg);
          setJarvisState('ERROR');
          if (denied) {
            setHandsFree(false);
            handsFreeRef.current = false;
          }
        },
        onEnd: () => {
          if (mountedRef.current) {
            setJarvisState((prev) => (prev === 'LISTENING' ? 'IDLE' : prev));
          }
        },
      });
    },
    [activeVoiceSettings, executeHudCommand, token]
  );

  restartLoopRef.current = () => {
    void startCapture(true);
  };

  const handleToggleMic = () => {
    if (jarvisState === 'LISTENING') {
      stopAllJarvisListening();
      setHandsFree(false);
      handsFreeRef.current = false;
      setJarvisState('IDLE');
      setStatusHint('');
      return;
    }
    void startCapture(true);
  };

  const handleToggleHandsFree = () => {
    if (handsFree) {
      setHandsFree(false);
      handsFreeRef.current = false;
      stopAllJarvisListening();
      stopJarvisSpeaking();
      setJarvisState('IDLE');
      setStatusHint('Live loop paused.');
      return;
    }
    setHandsFree(true);
    handsFreeRef.current = true;
    void startCapture(true);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void executeHudCommand(command);
  };

  if (!expanded) {
    return (
      <div className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-40" data-jarvis-hud="true">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          aria-label="Open VIDYA AI floating assistant"
          className="group flex items-center gap-2.5 pl-1.5 pr-4 py-1.5 rounded-full border border-sky-300/80 dark:border-sky-700/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-lg hover:shadow-xl transition-all cursor-pointer"
        >
          <JarvisCoreVisual state={jarvisState} orbOnly />
          <div className="text-left leading-tight">
            <div className="text-xs font-bold text-slate-900 dark:text-slate-50">VIDYA AI</div>
            <div className="text-[10px] font-mono text-sky-700 dark:text-sky-400">
              {jarvisState === 'IDLE' ? 'Ask or Speak' : jarvisState}
            </div>
          </div>
        </button>
      </div>
    );
  }

  return (
    <aside
      data-jarvis-hud="true"
      aria-label="VIDYA AI quick control HUD"
      className="fixed bottom-20 md:bottom-6 right-3 md:right-6 z-40 w-[calc(100vw-1.5rem)] max-w-sm rounded-2xl border border-sky-300/80 dark:border-sky-800/80 bg-white/95 dark:bg-slate-950/95 backdrop-blur-xl shadow-2xl p-3.5 space-y-3 vidya-sheet-up"
    >
      <div className="flex items-start justify-between gap-2">
        <JarvisCoreVisual
          state={jarvisState}
          voiceLabel={voiceLabel || undefined}
          compact
        />
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              expandingConsoleRef.current = true;
              onExpandFullConsole();
            }}
            aria-label="Open full VIDYA AI console"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            aria-label="Minimize VIDYA AI HUD"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {statusHint && (
        <div className="text-[11px] font-mono text-sky-700 dark:text-sky-400 truncate">
          {statusHint}
        </div>
      )}

      <div className="max-h-28 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 p-2.5 text-xs leading-relaxed text-slate-800 dark:text-slate-200">
        {lastReply}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={handleToggleMic}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
            jarvisState === 'LISTENING'
              ? 'bg-sky-600 text-white border-sky-600'
              : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {jarvisState === 'LISTENING' ? (
            <>
              <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Stop</span>
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Speak</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleToggleHandsFree}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
            handsFree
              ? 'bg-emerald-600 text-white border-emerald-600'
              : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Radio className={`w-3.5 h-3.5 ${handsFree ? 'animate-pulse' : ''}`} aria-hidden="true" />
          <span>{handsFree ? 'Live On' : 'Live Loop'}</span>
        </button>

        {jarvisState === 'SPEAKING' && (
          <button
            type="button"
            onClick={() => {
              stopJarvisSpeaking();
              setVoiceLabel('');
              setJarvisState('IDLE');
            }}
            aria-label="Stop speaking"
            className="inline-flex items-center justify-center px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Square className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <label htmlFor="hud-voice-select" className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 shrink-0">
          Voice:
        </label>
        <select
          id="hud-voice-select"
          aria-label="Switch VIDYA AI voice"
          value={voiceProfileId}
          onChange={(e) => {
            const profile = resolveJarvisVoiceProfile(e.target.value);
            setVoiceProfileId(profile.id);
            saveVoiceProfileId(profile.id);
            void speakJarvisResponse({
              text: profile.sampleHindi,
              token,
              voiceSettings: {
                ...HUD_DEFAULT_VOICE,
                groqTtsVoice: profile.id,
              },
              direction: 'professional',
              onStart: () => setJarvisState('SPEAKING'),
              onEnd: () => setJarvisState('IDLE'),
              onError: () => setJarvisState('IDLE'),
            });
          }}
          className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] cursor-pointer"
        >
          {JARVIS_VOICE_PROFILES.map((vp) => (
            <option key={vp.id} value={vp.id}>
              {vp.shortLabel}
            </option>
          ))}
        </select>
      </div>

      <form onSubmit={handleSubmit} className="flex gap-1.5">
        <input
          type="text"
          aria-label="Quick VIDYA AI command"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          placeholder='e.g. "Notes kholo" or "Video health"...'
          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
        />
        <button
          type="submit"
          disabled={busy || !command.trim()}
          aria-label="Send quick command"
          className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </form>
    </aside>
  );
}

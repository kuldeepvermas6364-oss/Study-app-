import {
  Check,
  Copy,
  Image as ImageIcon,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { fetchAiServiceStatus, requestAiTeacherAssist } from '../../services/apiClient.ts';
import {
  isSpeechRecognitionSupported,
  startExplicitVoiceRecognition,
  stopExplicitVoiceRecognition,
} from '../../services/voiceRecognitionBridge.ts';
import type { CoordinatedAudioState } from '../../shared/domain/audioManager.ts';
import type { AccessibilityPreferences, AudioSourceType } from '../../shared/types/accessibility.ts';
import {
  compressChatImageFile,
  type CompressedChatImageResult,
} from '../../utils/imageProcessing.ts';
import { VidyaAiComposer, type VidyaComposerAttachment } from './VidyaAiComposer.tsx';
import { VidyaCameraModal } from './VidyaCameraModal.tsx';
import { VidyaMarkdownRenderer } from './VidyaMarkdownRenderer.tsx';

interface FloatingAiAssistantProps {
  highContrast: boolean;
  prefs?: AccessibilityPreferences;
  audioState?: CoordinatedAudioState;
  boardId?: string;
  classLevel?: 10 | 12;
  streamId?: string;
  language?: 'en' | 'hinglish' | 'hi';
  currentContextTitle?: string;
  currentContextText?: string;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
  onStartAudio: (
    id: string,
    title: string,
    text?: string,
    audioUrl?: string,
    sourceType?: AudioSourceType
  ) => void;
  onPauseAudio?: () => void;
  onResumeAudio?: () => void;
  onStopAudio?: () => void;
}

interface FloatingMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imageCount?: number;
  isError?: boolean;
}

const WELCOME_MSG: FloatingMessage = {
  id: 'welcome',
  role: 'assistant',
  text: 'Namaste! I am **Vidya AI**, your study assistant.\n\nAsk any question in **English or हिन्दी**, attach textbook photos, or capture a problem with your camera.',
};

const LAUNCHER_SIZE = 48;
const BOTTOM_BAR_CLEARANCE = 84;

function clampMascotPosition(x: number, y: number): { x: number; y: number } {
  if (typeof window === 'undefined') return { x, y };
  const maxX = Math.max(12, window.innerWidth - LAUNCHER_SIZE - 12);
  const maxY = Math.max(76, window.innerHeight - LAUNCHER_SIZE - BOTTOM_BAR_CLEARANCE);
  return {
    x: Math.max(12, Math.min(maxX, x)),
    y: Math.max(76, Math.min(maxY, y)),
  };
}

export function FloatingAiAssistant({
  highContrast,
  prefs,
  audioState,
  boardId = 'board-cbse',
  classLevel = 12,
  streamId = '',
  language = 'en',
  currentContextTitle,
  currentContextText,
  onAnnounce,
  onStartAudio,
  onPauseAudio,
  onResumeAudio,
  onStopAudio,
}: FloatingAiAssistantProps) {
  const { getFreshToken } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = sessionStorage.getItem('vidyasetu_mascot_pos');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          return clampMascotPosition(parsed.x, parsed.y);
        }
      }
    } catch {}
    return null;
  });

  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ startX: number; startY: number; posX: number; posY: number }>({
    startX: 0,
    startY: 0,
    posX: 0,
    posY: 0,
  });
  const hasMovedRef = useRef(false);

  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<VidyaComposerAttachment[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [allowImages, setAllowImages] = useState(true);
  const [maxImages, setMaxImages] = useState(3);
  const [loading, setLoading] = useState(false);
  const [conversation, setConversation] = useState<FloatingMessage[]>([WELCOME_MSG]);
  const [copiedId, setCopiedId] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState('');

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const reducedMotion = prefs?.reducedMotion === 'reduce';
  const ttsEnabled = prefs ? prefs.ttsEnabled : true;
  const aiVoiceRepliesEnabled = prefs ? prefs.aiVoiceRepliesEnabled : true;
  const autoSpeakAiReplies = prefs ? prefs.autoSpeakAiReplies : true;
  const speechRecognitionEnabled = prefs ? prefs.speechRecognitionEnabled : true;

  useEffect(() => {
    try {
      if (position) {
        sessionStorage.setItem('vidyasetu_mascot_pos', JSON.stringify(position));
      } else {
        sessionStorage.removeItem('vidyasetu_mascot_pos');
      }
    } catch {}
  }, [position]);

  useEffect(() => {
    const onResize = () => {
      setPosition((prev) => (prev ? clampMascotPosition(prev.x, prev.y) : null));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    fetchAiServiceStatus()
      .then((res) => {
        setAllowImages(res.allowImageDoubts);
        if (typeof res.maxImagesPerMessage === 'number' && res.maxImagesPerMessage > 0) {
          setMaxImages(res.maxImagesPerMessage);
        }
      })
      .catch(() => {});
  }, [isOpen]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopExplicitVoiceRecognition();
    };
  }, []);

  useEffect(() => {
    if (!isOpen && isListening) {
      stopExplicitVoiceRecognition();
      setIsListening(false);
    }
  }, [isOpen, isListening]);

  useEffect(() => {
    if (!isOpen) return;
    scrollEndRef.current?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [conversation.length, loading, isOpen, reducedMotion]);

  const handlePointerDown = (e: React.PointerEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setIsDragging(true);
    hasMovedRef.current = false;
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      posX: position?.x ?? rect.left,
      posY: position?.y ?? rect.top,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    const dx = e.clientX - dragStartRef.current.startX;
    const dy = e.clientY - dragStartRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      hasMovedRef.current = true;
    }
    const clamped = clampMascotPosition(
      dragStartRef.current.posX + dx,
      dragStartRef.current.posY + dy
    );
    setPosition(clamped);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleResetPosition = () => {
    setPosition({ x: window.innerWidth - 88, y: window.innerHeight - 140 });
    onAnnounce('Vidya AI launcher position reset.', 'navigation');
  };

  const maybeAutoSpeakReply = (msgId: string, spokenText: string) => {
    if (ttsEnabled && aiVoiceRepliesEnabled && autoSpeakAiReplies && spokenText.trim()) {
      onStartAudio(`vidyabot-${msgId}`, 'Vidya AI Answer', spokenText, undefined, 'explanation');
    }
  };

  const processImageFile = async (file: File, tempId: string) => {
    try {
      const compressed = await compressChatImageFile(file);
      setAttachments((prev) =>
        prev.map((a) =>
          a.id === tempId
            ? {
                ...a,
                mimeType: compressed.mimeType,
                base64Data: compressed.base64Data,
                dataUrl: compressed.dataUrl,
                byteSize: compressed.byteSize,
                status: 'ready',
              }
            : a
        )
      );
    } catch (err: unknown) {
      setAttachments((prev) =>
        prev.map((a) =>
          a.id === tempId
            ? {
                ...a,
                status: 'error',
                errorMessage: err instanceof Error ? err.message : 'Image failed',
              }
            : a
        )
      );
    }
  };

  const handleAddFiles = (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, Math.max(0, maxImages - attachments.length));
    const entries: VidyaComposerAttachment[] = list.map((file, idx) => ({
      id: `fimg-${Date.now()}-${idx}`,
      fileName: file.name,
      mimeType: file.type || 'image/jpeg',
      base64Data: '',
      dataUrl: '',
      byteSize: file.size,
      status: 'compressing',
      sourceFile: file,
    }));
    setAttachments((prev) => [...prev, ...entries]);
    entries.forEach((entry, idx) => {
      void processImageFile(list[idx], entry.id);
    });
  };

  const handleCameraConfirm = (captured: CompressedChatImageResult) => {
    if (attachments.length >= maxImages) return;
    setAttachments((prev) => [
      ...prev,
      {
        id: `fcam-${Date.now()}`,
        fileName: captured.fileName,
        mimeType: captured.mimeType,
        base64Data: captured.base64Data,
        dataUrl: captured.dataUrl,
        byteSize: captured.byteSize,
        status: 'ready',
      },
    ]);
  };

  const sendToVidyaAi = async (customText?: string) => {
    if (loading) return;
    const readyImages = customText
      ? []
      : attachments
          .filter((a) => a.status === 'ready' && a.base64Data)
          .map((a) => ({ imageBase64: a.base64Data, imageMimeType: a.mimeType }));

    const userText =
      (customText ?? prompt).trim() ||
      (readyImages.length > 0
        ? 'Please examine the attached study image and explain clearly.'
        : '');
    if (!userText) return;

    if (!customText) {
      setPrompt('');
      setAttachments([]);
    }
    setVoiceNotice('');

    const userMsgId = `u-${Date.now()}`;
    setConversation((prev) => [
      ...prev,
      {
        id: userMsgId,
        role: 'user',
        text: userText,
        imageCount: readyImages.length || undefined,
      },
    ]);
    setLoading(true);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const token = await getFreshToken();
      if (!token) {
        setConversation((prev) => [
          ...prev,
          {
            id: `a-auth-${Date.now()}`,
            role: 'assistant',
            text: 'Please sign in with your Student Account to chat with Vidya AI.',
          },
        ]);
        setLoading(false);
        return;
      }

      const res = await requestAiTeacherAssist(
        token,
        {
          toolMode: 'chat',
          prompt: userText,
          context: {
            boardId,
            classLevel,
            streamId: streamId || undefined,
            subjectId: '',
            chapterId: '',
            language,
            explanationLevel: 'standard',
          },
          selectedMaterialText: currentContextText,
          imageBase64: readyImages[0]?.imageBase64,
          imageMimeType: readyImages[0]?.imageMimeType,
          images: readyImages.length > 0 ? readyImages : undefined,
        },
        controller.signal
      );

      const reply =
        res.response.answerMarkdown ||
        res.response.spokenSummary ||
        'Here is your study explanation.';
      const spoken = res.response.spokenSummary || reply;
      const replyId = `a-${Date.now()}`;
      setConversation((prev) => [...prev, { id: replyId, role: 'assistant', text: reply }]);
      onAnnounce('Vidya AI responded to your question.', 'navigation');
      maybeAutoSpeakReply(replyId, spoken);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setConversation((prev) => [
          ...prev,
          { id: `stop-${Date.now()}`, role: 'assistant', text: 'Generation stopped.', isError: true },
        ]);
      } else {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to reach Vidya AI right now. Please try again.';
        setConversation((prev) => [
          ...prev,
          { id: `err-${Date.now()}`, role: 'assistant', text: msg, isError: true },
        ]);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegenerate = (msgIdx: number) => {
    const prevUser = [...conversation.slice(0, msgIdx)]
      .reverse()
      .find((m) => m.role === 'user');
    if (prevUser) {
      void sendToVidyaAi(prevUser.text);
    }
  };

  const handleCopy = async (msg: FloatingMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId(''), 1800);
    } catch {}
  };

  const toggleVoice = () => {
    if (!speechRecognitionEnabled) {
      const msg = 'Speech Recognition microphone input is turned OFF in Settings.';
      setVoiceNotice(msg);
      onAnnounce(msg, 'navigation');
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      const msg = 'Speech recognition is not supported in this browser.';
      setVoiceNotice(msg);
      onAnnounce(msg, 'navigation');
      return;
    }
    if (isListening) {
      stopExplicitVoiceRecognition();
      setIsListening(false);
      setVoiceNotice('Voice recognition stopped.');
    } else {
      onStopAudio?.();
      setIsListening(true);
      setVoiceNotice('Listening...');
      void startExplicitVoiceRecognition({
        language: language === 'en' ? 'en-IN' : 'hi-IN',
        onStatusChange: (st) => setVoiceNotice(st),
        onResult: (transcript) => {
          setPrompt((prev) => (prev ? `${prev} ${transcript}` : transcript));
          setVoiceNotice(`Captured: "${transcript}"`);
          setIsListening(false);
        },
        onError: (err) => {
          setVoiceNotice(err);
          setIsListening(false);
        },
        onEnd: () => setIsListening(false),
      });
    }
  };

  if (isMinimized) {
    return (
      <aside aria-label="Minimized Vidya AI Assistant" className="fixed z-40 bottom-24 right-3.5">
        <button
          type="button"
          onClick={() => setIsMinimized(false)}
          aria-label="Open Vidya AI"
          title="Vidya AI"
          className="w-12 h-12 rounded-full bg-[var(--vidya-primary)] text-[var(--vidya-primary-foreground)] shadow-lg flex items-center justify-center border-2 border-white dark:border-slate-900 cursor-pointer hover:scale-105 active:scale-95 transition-transform"
        >
          <Sparkles className="w-5 h-5" aria-hidden="true" />
        </button>
      </aside>
    );
  }

  return (
    <>
      <aside
        aria-label="Floating Vidya AI Launcher"
        style={
          position
            ? { left: `${position.x}px`, top: `${position.y}px` }
            : { right: '14px', bottom: `${BOTTOM_BAR_CLEARANCE}px` }
        }
        className="fixed z-40 select-none touch-none"
      >
        <button
          type="button"
          data-guide-target="floating-ai"
          title="Vidya AI"
          aria-label="Open Vidya AI assistant. Drag to reposition or click to toggle."
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onClick={() => {
            if (!hasMovedRef.current) {
              setIsOpen((prev) => !prev);
              onAnnounce(
                isOpen ? 'Closed Vidya AI panel.' : 'Opened Vidya AI assistant panel.',
                'navigation'
              );
            }
          }}
          className="group w-12 h-12 rounded-full bg-[var(--vidya-primary)] text-[var(--vidya-primary-foreground)] shadow-xl flex items-center justify-center border-2 border-white dark:border-slate-900 cursor-pointer transition-transform hover:scale-105 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--vidya-primary)]"
        >
          <Sparkles className="w-5 h-5" aria-hidden="true" />
        </button>
      </aside>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Vidya AI Quick Assistant"
          className={`fixed z-50 inset-y-0 right-0 w-full sm:w-[420px] bg-[var(--vidya-bg)] border-l shadow-2xl flex flex-col vidya-sheet-up ${
            highContrast
              ? 'border-slate-900 dark:border-slate-100'
              : 'border-[var(--vidya-border)]'
          }`}
        >
          {/* Drawer Header */}
          <div className="px-4 py-3 border-b border-[var(--vidya-border)] bg-[var(--vidya-surface)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[var(--vidya-primary)] text-[var(--vidya-primary-foreground)] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display font-bold text-sm text-[var(--vidya-text)] truncate">
                  Vidya AI
                </h2>
                <p className="text-[11px] text-[var(--vidya-text-muted)] truncate">
                  {currentContextTitle || `Class ${classLevel} Study Assistant`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setConversation([WELCOME_MSG]);
                }}
                title="Clear quick chat"
                aria-label="Clear quick chat"
                className="min-h-10 min-w-10 rounded-xl text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)] inline-flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleResetPosition}
                title="Reset launcher position"
                aria-label="Reset launcher position"
                className="min-h-10 min-w-10 rounded-xl text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)] inline-flex items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                title="Minimize launcher"
                aria-label="Minimize launcher"
                className="min-h-10 min-w-10 rounded-xl text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)] inline-flex items-center justify-center font-bold cursor-pointer"
              >
                —
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close Vidya AI panel"
                className="min-h-10 min-w-10 rounded-xl text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)] inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Scrollable Messages */}
          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3">
            {conversation.map((msg, idx) => {
              const trackId = `vidyabot-${msg.id}`;
              const isTrackActive = audioState?.activeTrackId === trackId;
              const isPlaying = isTrackActive && audioState?.status === 'playing';
              const isPaused = isTrackActive && audioState?.status === 'paused';

              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end vidya-msg-enter">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[var(--vidya-primary)] text-[var(--vidya-primary-foreground)] px-3.5 py-2.5 text-xs sm:text-[13px] space-y-1">
                      {msg.imageCount && (
                        <div className="flex items-center gap-1 text-[11px] opacity-90">
                          <ImageIcon className="w-3 h-3" aria-hidden="true" />
                          <span>
                            {msg.imageCount > 1 ? `${msg.imageCount} images` : 'Image attached'}
                          </span>
                        </div>
                      )}
                      <p className="whitespace-pre-wrap leading-relaxed select-text">{msg.text}</p>
                    </div>
                  </div>
                );
              }

              return (
                <div key={msg.id} className="flex gap-2 justify-start vidya-msg-enter">
                  <div className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-[var(--vidya-primary)] flex items-center justify-center shrink-0 mt-1">
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  </div>
                  <div
                    className={`flex-1 min-w-0 rounded-2xl rounded-bl-sm border px-3.5 py-2.5 ${
                      msg.isError
                        ? 'border-red-300 dark:border-red-800 bg-red-50/70 dark:bg-red-950/30 text-red-900 dark:text-red-200'
                        : 'border-[var(--vidya-border)] bg-[var(--vidya-surface)] text-[var(--vidya-text)]'
                    }`}
                  >
                    <VidyaMarkdownRenderer
                      markdown={msg.text}
                      compact
                      isHindi={language === 'hi'}
                    />

                    {msg.id !== 'welcome' && (
                      <div className="mt-2 pt-2 border-t border-[var(--vidya-border)] flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => void handleCopy(msg)}
                          className="text-[11px] font-semibold text-[var(--vidya-text-muted)] hover:text-[var(--vidya-text)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => handleRegenerate(idx)}
                          className="text-[11px] font-semibold text-[var(--vidya-text-muted)] hover:text-[var(--vidya-text)] inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                        >
                          <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          <span>{msg.isError ? 'Retry' : 'Regenerate'}</span>
                        </button>

                        {ttsEnabled && !msg.isError && (
                          <>
                            {isPlaying ? (
                              <button
                                type="button"
                                onClick={() => onPauseAudio?.()}
                                className="text-[11px] font-semibold text-[var(--vidya-primary)] inline-flex items-center gap-1 hover:underline cursor-pointer"
                              >
                                <Pause className="w-3 h-3" aria-hidden="true" />
                                <span>Pause</span>
                              </button>
                            ) : isPaused && onResumeAudio ? (
                              <button
                                type="button"
                                onClick={onResumeAudio}
                                className="text-[11px] font-semibold text-[var(--vidya-secondary)] inline-flex items-center gap-1 hover:underline cursor-pointer"
                              >
                                <Play className="w-3 h-3" aria-hidden="true" />
                                <span>Resume</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  onStartAudio(
                                    trackId,
                                    'Vidya AI Answer',
                                    msg.text,
                                    undefined,
                                    'explanation'
                                  )
                                }
                                className="text-[11px] font-semibold text-[var(--vidya-primary)] inline-flex items-center gap-1 hover:underline cursor-pointer"
                              >
                                <Volume2 className="w-3 h-3" aria-hidden="true" />
                                <span>Listen</span>
                              </button>
                            )}

                            {isTrackActive && (
                              <button
                                type="button"
                                onClick={() => onStopAudio?.()}
                                className="text-[11px] font-medium text-[var(--vidya-text-muted)] inline-flex items-center gap-1 hover:underline cursor-pointer"
                              >
                                <Square className="w-3 h-3" aria-hidden="true" />
                                <span>Stop</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {loading && (
              <div
                role="status"
                className="flex gap-2.5 items-center rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] px-3 py-2.5 text-xs text-[var(--vidya-text-muted)] vidya-msg-enter"
              >
                <div className="flex items-center gap-1" aria-hidden="true">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--vidya-primary)] vidya-typing-dot" />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[var(--vidya-primary)] vidya-typing-dot"
                    style={{ animationDelay: '180ms' }}
                  />
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[var(--vidya-primary)] vidya-typing-dot"
                    style={{ animationDelay: '360ms' }}
                  />
                </div>
                <span>Vidya AI is thinking...</span>
              </div>
            )}
            <div ref={scrollEndRef} />
          </div>

          {/* Bottom Composer */}
          <div className="p-3 border-t border-[var(--vidya-border)] bg-[var(--vidya-surface)] space-y-2">
            {voiceNotice && (
              <p role="status" className="text-[11px] text-[var(--vidya-secondary)]">
                {voiceNotice}
              </p>
            )}
            <VidyaAiComposer
              compact
              inputId="floating-vidya-composer"
              value={prompt}
              onChange={setPrompt}
              onSubmit={() => void sendToVidyaAi()}
              onStop={() => abortRef.current?.abort()}
              busy={loading}
              allowImages={allowImages}
              maxImages={maxImages}
              attachments={attachments}
              onAddImageFiles={handleAddFiles}
              onRemoveAttachment={(id) =>
                setAttachments((prev) => prev.filter((item) => item.id !== id))
              }
              onOpenCamera={() => setCameraOpen(true)}
              voiceListening={isListening}
              onToggleVoice={toggleVoice}
              voiceDisabled={!speechRecognitionEnabled}
              placeholder={
                language === 'hi'
                  ? 'Vidya AI से प्रश्न पूछें या फ़ोटो जोड़ें...'
                  : 'Ask Vidya AI or attach a photo...'
              }
              sendLabel="Send message to Vidya AI"
            />
          </div>
        </div>
      )}

      <VidyaCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onConfirmCapture={handleCameraConfirm}
        onAnnounce={(msg) => onAnnounce(msg, 'navigation')}
      />
    </>
  );
}

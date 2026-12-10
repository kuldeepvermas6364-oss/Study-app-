import {
  Bot,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { requestAiTeacherAssist } from '../../services/apiClient.ts';
import {
  isSpeechRecognitionSupported,
  startExplicitVoiceRecognition,
  stopExplicitVoiceRecognition,
} from '../../services/voiceRecognitionBridge.ts';
import { Button } from '../design-system/Button.tsx';

interface FloatingAiAssistantProps {
  highContrast: boolean;
  boardId?: string;
  classLevel?: 10 | 12;
  streamId?: string;
  language?: 'en' | 'hi';
  currentContextTitle?: string;
  currentContextText?: string;
  onAnnounce: (msg: string) => void;
  onStartAudio: (id: string, title: string, text?: string) => void;
}

export function FloatingAiAssistant({
  highContrast,
  boardId = 'board-cbse',
  classLevel = 12,
  streamId = '',
  language = 'en',
  currentContextTitle,
  currentContextText,
  onAnnounce,
  onStartAudio,
}: FloatingAiAssistantProps) {
  const { user, getFreshToken } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    try {
      const saved = sessionStorage.getItem('vidyasetu_mascot_pos');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
          return parsed;
        }
      }
    } catch {}
    return { x: window.innerWidth - 88, y: window.innerHeight - 140 };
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
  const [loading, setLoading] = useState(false);
  const [conversation, setConversation] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([
    {
      role: 'assistant',
      text: 'Namaste! Main VidyaBot hoon, aapka AI Study Companion. Bataiye, aaj main aapki kya madad karoon?',
    },
  ]);
  const [isListening, setIsListening] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);

  useEffect(() => {
    try {
      sessionStorage.setItem('vidyasetu_mascot_pos', JSON.stringify(position));
    } catch {}
  }, [position]);

  const handlePointerDown = (e: React.PointerEvent) => {
    setIsDragging(true);
    hasMovedRef.current = false;
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      posX: position.x,
      posY: position.y,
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
    const nextX = Math.max(16, Math.min(window.innerWidth - 80, dragStartRef.current.posX + dx));
    const nextY = Math.max(80, Math.min(window.innerHeight - 80, dragStartRef.current.posY + dy));
    setPosition({ x: nextX, y: nextY });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
  };

  const handleResetPosition = () => {
    const defaultPos = { x: window.innerWidth - 88, y: window.innerHeight - 140 };
    setPosition(defaultPos);
    onAnnounce('VidyaBot mascot position reset.');
  };

  const handleSendMessage = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!prompt.trim() || loading) return;

    const userText = prompt.trim();
    setPrompt('');
    setConversation((prev) => [...prev, { role: 'user', text: userText }]);
    setLoading(true);

    try {
      const token = await getFreshToken();
      if (!token) {
        setConversation((prev) => [
          ...prev,
          { role: 'assistant', text: 'Please log in to chat with VidyaBot AI.' },
        ]);
        setLoading(false);
        return;
      }

      const res = await requestAiTeacherAssist(token, {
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
      });

      const reply = res.response.answerMarkdown || res.response.spokenSummary || 'Maine aapka question samajh liya hai.';
      setConversation((prev) => [...prev, { role: 'assistant', text: reply }]);
      onAnnounce('VidyaBot responded to your question.');
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'Maaf kijiye, abhi AI server se connect nahi ho pa rahe hain. Kripya punah prayas karein.';
      setConversation((prev) => [
        ...prev,
        { role: 'assistant', text: msg },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const toggleVoice = () => {
    if (!isSpeechRecognitionSupported()) {
      onAnnounce('Speech recognition is not supported in this browser.');
      return;
    }
    if (isListening) {
      stopExplicitVoiceRecognition();
      setIsListening(false);
      onAnnounce('Voice recognition stopped.');
    } else {
      setIsListening(true);
      onAnnounce('Listening for your question...');
      void startExplicitVoiceRecognition({
        language: 'hi-IN',
        onStatusChange: (st) => onAnnounce(st),
        onResult: (transcript) => {
          setPrompt(transcript);
          setIsListening(false);
        },
        onError: (err) => {
          onAnnounce(err);
          setIsListening(false);
        },
        onEnd: () => setIsListening(false),
      });
    }
  };

  if (isMinimized) {
    return (
      <aside aria-label="Minimized AI Assistant" className="fixed z-50 bottom-4 right-4">
        <button
          type="button"
          onClick={() => setIsMinimized(false)}
          aria-label="Restore VidyaBot AI Assistant"
          className="w-12 h-12 rounded-full bg-gradient-to-br from-violet-600 to-indigo-700 text-white shadow-xl flex items-center justify-center border-2 border-white dark:border-slate-900 cursor-pointer animate-bounce hover:scale-105 transition-transform"
        >
          <Bot className="w-6 h-6" aria-hidden="true" />
        </button>
      </aside>
    );
  }

  return (
    <>
      <aside
        aria-label="Floating Cartoon AI Assistant"
        style={{ left: `${position.x}px`, top: `${position.y}px` }}
        className="fixed z-50 select-none touch-none"
      >
        <div
          role="button"
          tabIndex={0}
          aria-label="VidyaBot AI Assistant. Drag to move or click to open."
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onClick={() => {
            if (!hasMovedRef.current) {
              setIsOpen((prev) => !prev);
              onAnnounce(isOpen ? 'Closed VidyaBot panel.' : 'Opened VidyaBot AI assistant panel.');
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              setIsOpen((prev) => !prev);
            }
          }}
          className="group relative flex flex-col items-center cursor-pointer focus:outline-none focus:ring-2 focus:ring-violet-500 rounded-full"
        >
          <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-violet-600 via-purple-600 to-indigo-600 text-white shadow-2xl flex items-center justify-center border-3 border-white dark:border-slate-900 transform transition-transform group-hover:scale-110">
            <Bot className="w-8 h-8 text-white animate-pulse" aria-hidden="true" />
          </div>
          <span className="mt-1 px-2 py-0.5 rounded-full bg-violet-900/90 text-white text-[10px] font-bold shadow-md whitespace-nowrap">
            VidyaBot ✨
          </span>
        </div>
      </aside>

      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="VidyaBot AI Study Assistant Panel"
          className="fixed z-50 inset-y-0 right-0 w-full sm:w-96 bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
        >
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-violet-700 text-white">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-full bg-white/20 flex items-center justify-center">
                <Bot className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display font-bold text-sm">VidyaBot AI Teacher</h2>
                <p className="text-[10px] text-violet-200">
                  {currentContextTitle ? `Context: ${currentContextTitle}` : 'Ready to help with your studies'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleResetPosition}
                title="Reset Mascot Position"
                className="p-1.5 rounded-lg text-white/80 hover:bg-white/10 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                title="Minimize Mascot"
                className="p-1.5 rounded-lg text-white/80 hover:bg-white/10 cursor-pointer"
              >
                <span className="text-xs font-bold">—</span>
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close panel"
                className="p-1.5 rounded-lg text-white/80 hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {conversation.map((msg, idx) => (
              <div
                key={idx}
                className={`flex gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-7 h-7 rounded-full bg-violet-100 dark:bg-violet-950 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0 mt-1">
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  </div>
                )}
                <div
                  className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-xs ${
                    msg.role === 'user'
                      ? 'bg-blue-700 text-white rounded-br-xs'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-bl-xs border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                  {msg.role === 'assistant' && (
                    <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-slate-800 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onStartAudio(`vidyabot-${idx}`, 'VidyaBot Answer', msg.text)}
                        className="text-[11px] font-medium text-violet-700 dark:text-violet-400 inline-flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Listen</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex gap-2.5 items-center text-xs text-slate-500 italic">
                <Bot className="w-4 h-4 animate-spin text-violet-600" aria-hidden="true" />
                <span>VidyaBot is thinking...</span>
              </div>
            )}
          </div>

          <form onSubmit={(e) => void handleSendMessage(e)} className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask VidyaBot any academic doubt..."
                className="flex-1 min-h-11 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
              <button
                type="button"
                onClick={toggleVoice}
                aria-label="Voice input"
                className={`min-h-11 min-w-11 rounded-xl border flex items-center justify-center cursor-pointer ${
                  isListening
                    ? 'bg-red-600 text-white border-red-600 animate-pulse'
                    : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" aria-hidden="true" /> : <Mic className="w-4 h-4" aria-hidden="true" />}
              </button>
              <Button type="submit" variant="primary" disabled={loading || !prompt.trim()} aria-label="Send message">
                <Send className="w-4 h-4" aria-hidden="true" />
              </Button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

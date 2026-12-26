import { GripHorizontal, Pause, Play, Sparkles, StickyNote } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  clampFloatingPosition,
  formatTimerClock,
  loadFloatingPillPosition,
  saveFloatingPillPosition,
  type PdfFloatingPosition,
  type PdfTimerPhase,
} from '../../shared/domain/pdfStudyTools.ts';

interface PdfFloatingStudyPillProps {
  timerSeconds: number;
  timerRunning: boolean;
  timerPhase: PdfTimerPhase;
  hasPageNote: boolean;
  onToggleTimer: () => void;
  onOpenSheet: (tab?: 'ai' | 'notes' | 'quiz' | 'timer') => void;
}

export function PdfFloatingStudyPill({
  timerSeconds,
  timerRunning,
  timerPhase,
  hasPageNote,
  onToggleTimer,
  onOpenSheet,
}: PdfFloatingStudyPillProps) {
  const pillRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);

  const [pos, setPos] = useState<PdfFloatingPosition>(() => {
    if (typeof window === 'undefined') return { x: 16, y: 120 };
    return loadFloatingPillPosition(window.innerWidth, window.innerHeight);
  });

  useEffect(() => {
    const handleResize = () => {
      const rect = pillRef.current?.getBoundingClientRect();
      setPos((prev) =>
        clampFloatingPosition(
          prev,
          window.innerWidth,
          window.innerHeight,
          rect?.width || 196,
          rect?.height || 48
        )
      );
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: pos.x,
      originY: pos.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      drag.moved = true;
    }
    const rect = pillRef.current?.getBoundingClientRect();
    setPos(
      clampFloatingPosition(
        { x: drag.originX + dx, y: drag.originY + dy },
        window.innerWidth,
        window.innerHeight,
        rect?.width || 196,
        rect?.height || 48
      )
    );
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragStateRef.current = null;
    if (drag.moved) {
      saveFloatingPillPosition(pos);
    } else {
      onOpenSheet('timer');
    }
  };

  return (
    <div
      ref={pillRef}
      style={{ transform: `translate3d(${pos.x}px, ${pos.y}px, 0)` }}
      className="fixed top-0 left-0 z-30 flex items-center gap-1 rounded-full border border-slate-300/90 dark:border-slate-700/90 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shadow-lg shadow-slate-900/15 px-1.5 py-1 select-none"
      role="region"
      aria-label="Floating study timer and tools"
    >
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        aria-label="Drag floating study timer or tap to open timer"
        title="Drag to move · Tap for timer"
        className="flex items-center gap-1.5 min-h-10 px-2 rounded-full cursor-grab active:cursor-grabbing touch-none text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
      >
        <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
        <span
          className={`font-mono text-xs font-bold tabular-nums whitespace-nowrap ${
            timerPhase === 'break'
              ? 'text-teal-700 dark:text-teal-300'
              : timerRunning
              ? 'text-blue-700 dark:text-blue-300'
              : 'text-slate-800 dark:text-slate-100'
          }`}
        >
          {formatTimerClock(timerSeconds)}
        </span>
      </button>

      <button
        type="button"
        onClick={onToggleTimer}
        aria-label={timerRunning ? 'Pause study timer' : 'Start study timer'}
        className="min-h-10 min-w-10 rounded-full flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
      >
        {timerRunning ? (
          <Pause className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Play className="w-4 h-4" aria-hidden="true" />
        )}
      </button>

      <button
        type="button"
        onClick={() => onOpenSheet('ai')}
        aria-label="Open study tools"
        className="min-h-10 px-3 rounded-full bg-blue-700 hover:bg-blue-800 dark:bg-blue-500 dark:hover:bg-blue-400 text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
      >
        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Tools</span>
        {hasPageNote && <StickyNote className="w-3 h-3 opacity-90" aria-hidden="true" />}
      </button>
    </div>
  );
}

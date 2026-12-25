import { useEffect, useRef } from 'react';
import type { StudentSectionId } from '../../shared/types/accessibility.ts';

export interface StudentSectionItem {
  id: StudentSectionId;
  label: string;
}

export const STUDENT_SECTIONS: readonly StudentSectionItem[] = [
  { id: 'home', label: 'Home' },
  { id: 'classes', label: 'Classes' },
  { id: 'subjects', label: 'Subjects' },
  { id: 'videos', label: 'Video Lessons' },
  { id: 'notes', label: 'Notes' },
  { id: 'pyq', label: 'PYQ' },
  { id: 'practice', label: 'Tests & Practice' },
  { id: 'scanner', label: 'Smart Scanner' },
  { id: 'ai_teacher', label: 'AI Teacher' },
  { id: 'notifications', label: 'Alerts & Dates' },
  { id: 'profile', label: 'Profile' },
  { id: 'settings', label: 'Settings' },
] as const;

interface StudentSectionNavProps {
  activeSection: StudentSectionId;
  onSelectSection: (section: StudentSectionId) => void;
  accentTone?: 'blue' | 'teal';
}

export function StudentSectionNav({
  activeSection,
  onSelectSection,
  accentTone = 'blue',
}: StudentSectionNavProps) {
  const activeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const el = activeRef.current;
    if (!el || typeof el.scrollIntoView !== 'function') return;
    el.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [activeSection]);

  const activeClass =
    accentTone === 'teal'
      ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-400 dark:text-slate-950 dark:border-teal-400 font-semibold shadow-xs'
      : 'bg-blue-700 text-white border-blue-700 dark:bg-blue-500 dark:text-slate-950 dark:border-blue-500 font-semibold shadow-xs';

  return (
    <div className="relative border-b border-slate-200 dark:border-slate-800 pb-3">
      <nav
        aria-label="Student workspace sections"
        className="flex items-center gap-2 lg:gap-1.5 overflow-x-auto flex-nowrap no-scrollbar scroll-smooth -mx-3.5 px-3.5 sm:mx-0 sm:px-0 scroll-px-3.5 py-0.5"
      >
        {STUDENT_SECTIONS.map((sec) => {
          const isActive = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              ref={isActive ? activeRef : undefined}
              type="button"
              onClick={() => onSelectSection(sec.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-11 px-3.5 lg:px-3 py-2 rounded-xl text-sm lg:text-[13px] whitespace-nowrap shrink-0 cursor-pointer border transition-colors active:scale-[0.98] ${
                isActive
                  ? activeClass
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {sec.label}
            </button>
          );
        })}
      </nav>
      {/* Subtle edge fade hint on mobile indicating horizontal scroll */}
      <div
        aria-hidden="true"
        className="pointer-events-none lg:hidden absolute -right-3.5 sm:right-0 top-0 bottom-3 w-5 bg-gradient-to-l from-slate-50 dark:from-slate-950 to-transparent"
      />
    </div>
  );
}

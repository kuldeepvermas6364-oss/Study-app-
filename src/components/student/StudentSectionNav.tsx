import { BookOpen, History, PlayCircle, ScanText, Sparkles, type LucideIcon } from 'lucide-react';
import type { StudentSectionId } from '../../shared/types/accessibility.ts';

export interface StudentSectionItem {
  id: StudentSectionId;
  label: string;
  mobileLabel: string;
  icon: LucideIcon;
}

export const STUDENT_SECTIONS: readonly StudentSectionItem[] = [
  { id: 'subjects', label: 'Subjects', mobileLabel: 'Subjects', icon: BookOpen },
  { id: 'scanner', label: 'Smart Scanner', mobileLabel: 'Scanner', icon: ScanText },
  { id: 'ai_teacher', label: 'AI Teacher', mobileLabel: 'AI Teacher', icon: Sparkles },
  { id: 'videos', label: 'Video Lessons', mobileLabel: 'Videos', icon: PlayCircle },
  { id: 'pyq', label: 'PYQ', mobileLabel: 'PYQ', icon: History },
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
  const activeClass =
    accentTone === 'teal'
      ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-400 dark:text-slate-950 dark:border-teal-400 font-semibold shadow-sm'
      : 'bg-blue-700 text-white border-blue-700 dark:bg-blue-500 dark:text-slate-950 dark:border-blue-500 font-semibold shadow-sm';

  const inactiveClass =
    'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800';

  return (
    <nav
      aria-label="Student workspace sections"
      className="grid grid-cols-5 gap-1.5 sm:flex sm:items-center sm:gap-2 pb-3 border-b border-slate-200 dark:border-slate-800"
    >
      {STUDENT_SECTIONS.map((sec) => {
        const isActive = activeSection === sec.id;
        const Icon = sec.icon;
        return (
          <button
            key={sec.id}
            type="button"
            onClick={() => onSelectSection(sec.id)}
            aria-current={isActive ? 'page' : undefined}
            aria-label={sec.label}
            className={`min-h-[58px] sm:min-h-11 px-1 sm:px-4 py-2 rounded-2xl sm:rounded-xl border flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 transition-colors cursor-pointer active:scale-[0.98] ${
              isActive ? activeClass : inactiveClass
            }`}
          >
            <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
            <span className="sm:hidden text-[11px] leading-tight whitespace-nowrap truncate max-w-full">
              {sec.mobileLabel}
            </span>
            <span className="hidden sm:inline text-sm whitespace-nowrap shrink-0">
              {sec.label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

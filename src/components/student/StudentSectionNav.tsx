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
  const activeClass =
    accentTone === 'teal'
      ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950 font-semibold'
      : 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 font-semibold';

  return (
    <nav
      aria-label="Student workspace sections"
      className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-4"
    >
      {STUDENT_SECTIONS.map((sec) => {
        const isActive = activeSection === sec.id;
        return (
          <button
            key={sec.id}
            type="button"
            onClick={() => onSelectSection(sec.id)}
            aria-current={isActive ? 'page' : undefined}
            className={`min-h-11 px-4 py-2 rounded-lg text-sm whitespace-nowrap shrink-0 cursor-pointer ${
              isActive
                ? activeClass
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {sec.label}
          </button>
        );
      })}
    </nav>
  );
}

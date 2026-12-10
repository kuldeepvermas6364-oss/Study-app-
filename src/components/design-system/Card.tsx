import type { ReactNode } from 'react';

interface SurfacePanelProps {
  children: ReactNode;
  className?: string;
  highContrast?: boolean;
  as?: 'section' | 'article' | 'div' | 'aside';
  ariaLabelledBy?: string;
}

export function SurfacePanel({
  children,
  className = '',
  highContrast = false,
  as: Tag = 'div',
  ariaLabelledBy,
}: SurfacePanelProps) {
  const borderClass = highContrast
    ? 'border-2 border-slate-900 dark:border-slate-200'
    : 'border border-slate-200 dark:border-slate-800';

  return (
    <Tag
      aria-labelledby={ariaLabelledBy}
      className={`bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-xl p-6 ${borderClass} ${className}`}
    >
      {children}
    </Tag>
  );
}

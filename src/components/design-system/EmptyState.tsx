import type { ReactNode } from 'react';
import { Button } from './Button.tsx';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  readinessLabel: string;
  actionLabel?: string;
  onAction?: () => void;
  framed?: boolean;
}

export function EmptyState({
  icon,
  title,
  description,
  readinessLabel,
  actionLabel,
  onAction,
  framed = false,
}: EmptyStateProps) {
  const frameClasses = framed
    ? 'rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-6 sm:p-8'
    : 'py-2';

  return (
    <div
      role="region"
      aria-label={title}
      className={`flex flex-col items-start gap-3 ${frameClasses}`}
    >
      <div className="flex items-center gap-2.5 text-slate-700 dark:text-slate-300">
        <span aria-hidden="true">{icon}</span>
        <span className="text-xs font-mono text-slate-600 dark:text-slate-400">
          {readinessLabel}
        </span>
      </div>
      <div className="space-y-1.5 max-w-2xl">
        <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          {title}
        </h3>
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {description}
        </p>
      </div>
      {actionLabel && onAction && (
        <Button variant="secondary" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

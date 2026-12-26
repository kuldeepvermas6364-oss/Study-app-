import { CheckCircle2, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import type { UploadAssetKind } from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';

export interface BatchQueueItem {
  id: string;
  file: File;
  kind: UploadAssetKind;
  title: string;
  status: 'pending' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
  meta?: string;
}

export function formatFileSizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function stripFileExtension(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
}

export function createBatchQueueItem(
  file: File,
  kind: UploadAssetKind,
  index = 0
): BatchQueueItem {
  return {
    id: `q_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 7)}`,
    file,
    kind,
    title: stripFileExtension(file.name) || file.name,
    status: 'pending',
    progress: 0,
  };
}

interface BatchUploadQueueProps {
  heading: string;
  items: BatchQueueItem[];
  busy: boolean;
  primaryActionLabel: string;
  allowKindEdit?: boolean;
  onUpdateTitle: (id: string, title: string) => void;
  onUpdateKind?: (id: string, kind: UploadAssetKind) => void;
  onRemove: (id: string) => void;
  onRetryItem?: (id: string) => void;
  onUploadAll: () => void;
  onAddMore?: () => void;
  addMoreLabel?: string;
  onClearCompleted: () => void;
  onClearAll: () => void;
}

export function BatchUploadQueue({
  heading,
  items,
  busy,
  primaryActionLabel,
  allowKindEdit = false,
  onUpdateTitle,
  onUpdateKind,
  onRemove,
  onRetryItem,
  onUploadAll,
  onAddMore,
  addMoreLabel = 'Add More',
  onClearCompleted,
  onClearAll,
}: BatchUploadQueueProps) {
  if (items.length === 0) return null;

  const pendingCount = items.filter((item) => item.status === 'pending' || item.status === 'error').length;
  const doneCount = items.filter((item) => item.status === 'done').length;
  const uploadingCount = items.filter((item) => item.status === 'uploading').length;

  return (
    <div
      className="rounded-xl border border-blue-200 dark:border-blue-900 bg-white dark:bg-slate-900 p-4 space-y-3"
      role="region"
      aria-label={heading}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
        <div className="space-y-0.5">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            {heading} ({items.length})
          </h3>
          <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
            {doneCount} uploaded · {uploadingCount} uploading · {pendingCount} pending
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onAddMore && (
            <Button type="button" variant="secondary" disabled={busy} onClick={onAddMore}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{addMoreLabel}</span>
            </Button>
          )}
          {doneCount > 0 && (
            <Button type="button" variant="secondary" disabled={busy} onClick={onClearCompleted}>
              <span>Clear Done</span>
            </Button>
          )}
          <Button type="button" variant="secondary" disabled={busy} onClick={onClearAll}>
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear Queue</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={busy || pendingCount === 0}
            onClick={onUploadAll}
          >
            <Upload className="w-4 h-4" aria-hidden="true" />
            <span>
              {busy ? `Uploading (${doneCount}/${items.length})` : `${primaryActionLabel} (${pendingCount})`}
            </span>
          </Button>
        </div>
      </div>

      <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
        {items.map((item) => (
          <div
            key={item.id}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-3 space-y-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-[200px] space-y-1">
                <label htmlFor={`batch-title-${item.id}`} className="sr-only">
                  Title for {item.file.name}
                </label>
                <input
                  id={`batch-title-${item.id}`}
                  type="text"
                  disabled={item.status === 'uploading' || item.status === 'done'}
                  value={item.title}
                  onChange={(e) => onUpdateTitle(item.id, e.target.value)}
                  placeholder={item.file.name}
                  className="w-full min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-slate-100"
                />
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  {item.file.name} · {formatFileSizeLabel(item.file.size)}
                  {item.meta ? ` · ${item.meta}` : ''}
                </p>
              </div>

              {allowKindEdit && onUpdateKind && (
                <div>
                  <label htmlFor={`batch-kind-${item.id}`} className="sr-only">
                    Category for {item.file.name}
                  </label>
                  <select
                    id={`batch-kind-${item.id}`}
                    disabled={item.status === 'uploading' || item.status === 'done'}
                    value={item.kind}
                    onChange={(e) => onUpdateKind(item.id, e.target.value as UploadAssetKind)}
                    className="min-h-10 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-900 dark:text-slate-100"
                  >
                    <option value="pdf">PDF</option>
                    <option value="docx">DOCX</option>
                    <option value="audio">Audio</option>
                    <option value="video">Video</option>
                    <option value="image">Image</option>
                    <option value="icon">Icon</option>
                  </select>
                </div>
              )}

              <div className="flex items-center gap-2">
                {item.status === 'done' && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>Uploaded</span>
                  </span>
                )}
                {item.status === 'uploading' && (
                  <span className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400">
                    {item.progress}%
                  </span>
                )}
                {item.status === 'pending' && (
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Queued
                  </span>
                )}
                {item.status === 'error' && onRetryItem && (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => onRetryItem(item.id)}
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Retry</span>
                  </Button>
                )}
                {item.status !== 'uploading' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRemove(item.id)}
                    aria-label={`Remove ${item.file.name} from upload queue`}
                    className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {item.status === 'uploading' && (
              <div
                className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
                role="status"
                aria-label={`Uploading ${item.file.name} ${item.progress}%`}
              >
                <div
                  className="h-full bg-blue-700 dark:bg-blue-400 transition-all duration-150"
                  style={{ width: `${item.progress}%` }}
                />
              </div>
            )}

            {item.status === 'error' && item.error && (
              <p role="alert" className="text-xs text-red-700 dark:text-red-300">
                {item.error}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

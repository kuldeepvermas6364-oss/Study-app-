import { AlertTriangle, ExternalLink, Eye, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fetchProtectedAssetObjectUrl } from '../../services/apiClient.ts';
import type { PublishStatus, VerificationStatus } from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';

export function StatusTag({ status }: { status?: PublishStatus | string }) {
  const s = status ?? 'draft';
  const styleMap: Record<string, string> = {
    published:
      'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    verified:
      'bg-blue-50 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    review:
      'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    archived:
      'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
    draft:
      'bg-slate-50 text-slate-700 border-slate-300 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700',
    ai_generated:
      'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    submitted_for_review:
      'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    private:
      'bg-slate-50 text-slate-700 border-slate-300 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700',
    pending_review:
      'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    open:
      'bg-red-50 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
    reviewed:
      'bg-blue-50 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    resolved:
      'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    dismissed:
      'bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
    rejected:
      'bg-red-50 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-mono uppercase tracking-wide ${
        styleMap[s] ?? styleMap.draft
      }`}
    >
      {s.replace(/_/g, ' ')}
    </span>
  );
}

export function VerificationTag({ status }: { status?: VerificationStatus }) {
  const s = status ?? 'pending_review';
  const styleMap: Record<VerificationStatus, string> = {
    verified:
      'bg-teal-50 text-teal-800 border-teal-300 dark:bg-teal-950/60 dark:text-teal-300 dark:border-teal-800',
    pending_review:
      'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    rejected:
      'bg-red-50 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
  };
  const labelMap: Record<VerificationStatus, string> = {
    verified: 'Verified',
    pending_review: 'Pending Review',
    rejected: 'Rejected',
  };
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-mono ${styleMap[s]}`}
    >
      {labelMap[s]}
    </span>
  );
}

export function DeleteConfirmBar({
  itemLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  itemLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-label={`Confirm deletion of ${itemLabel}`}
      className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-3 flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2 text-xs text-red-900 dark:text-red-200">
        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>
          Permanently delete <strong>{itemLabel}</strong>?
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="inline-flex items-center justify-center min-h-11 px-4 py-2 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
        >
          {busy ? 'Deleting...' : 'Confirm Delete'}
        </button>
      </div>
    </div>
  );
}

export function AssetPreviewModal({
  assetId,
  title,
  kind,
  token,
  onClose,
}: {
  assetId: string;
  title: string;
  kind: 'pdf' | 'audio' | 'video' | 'icon' | 'image';
  token?: string | null;
  onClose: () => void;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const mediaRef = useRef<HTMLAudioElement | HTMLVideoElement | null>(null);

  useEffect(() => {
    const previousOverflow =
      typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (typeof document !== 'undefined') {
        try {
          document.body.style.overflow = previousOverflow;
        } catch {
          // ignore
        }
      }
    };
  }, [onClose]);

  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, objectUrl]);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;
    fetchProtectedAssetObjectUrl(assetId, token)
      .then((url) => {
        if (!active) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // ignore
          }
          return;
        }
        createdUrl = url;
        setObjectUrl(url);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to preview file.');
      });

    return () => {
      active = false;
      if (createdUrl) {
        const urlToRevoke = createdUrl;
        createdUrl = null;
        window.setTimeout(() => {
          try {
            URL.revokeObjectURL(urlToRevoke);
          } catch {
            // ignore
          }
        }, 1500);
      }
    };
  }, [assetId, token]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="asset-preview-heading"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-6"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 min-w-0">
            <Eye className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
            <h3
              id="asset-preview-heading"
              className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate"
            >
              {title}
            </h3>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {(kind === 'audio' || kind === 'video') && (
              <div className="flex items-center gap-1" role="group" aria-label="Media playback speed">
                {[0.75, 1, 1.25, 1.5].map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setPlaybackRate(rate)}
                    aria-pressed={playbackRate === rate}
                    className={`min-h-8 px-2 py-1 rounded text-[11px] font-mono cursor-pointer ${
                      playbackRate === rate
                        ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 font-semibold'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
            )}
            {kind === 'pdf' && objectUrl && (
              <a
                href={objectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-xs font-semibold shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Open in New Tab</span>
                <span className="sm:hidden">Open Tab</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close file preview"
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4 bg-slate-50 dark:bg-slate-950 flex items-center justify-center min-h-[300px]">
          {error ? (
            <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
          ) : !objectUrl ? (
            <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Loading validated asset preview...</span>
            </div>
          ) : kind === 'pdf' ? (
            <iframe
              src={objectUrl}
              title={title}
              className="w-full h-[68vh] rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
            />
          ) : kind === 'audio' ? (
            <div className="w-full max-w-md space-y-3 text-center">
              <audio ref={(el) => { mediaRef.current = el; }} src={objectUrl} controls className="w-full" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Play back uploaded lesson audio ({playbackRate}x speed) before publishing to Audio Learning Mode.
              </p>
            </div>
          ) : kind === 'video' ? (
            <div className="w-full max-w-3xl space-y-2 text-center">
              <video ref={(el) => { mediaRef.current = el; }} src={objectUrl} controls className="w-full max-h-[68vh] rounded-lg bg-black" />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Play back uploaded educational video ({playbackRate}x speed) before publishing to Study Material Hub.
              </p>
            </div>
          ) : (
            <img
              src={objectUrl}
              alt={title}
              className="max-h-64 max-w-full rounded-lg border border-slate-200 dark:border-slate-800 object-contain"
            />
          )}
        </div>
      </div>
    </div>
  );
}

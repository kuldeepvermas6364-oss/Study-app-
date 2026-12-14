import { Camera, FileText, ImagePlus, Paperclip, X } from 'lucide-react';
import { useEffect } from 'react';

interface VidyaAttachmentSheetProps {
  open: boolean;
  onClose: () => void;
  allowImages: boolean;
  imageSlotsRemaining: number;
  onPickGalleryImages: () => void;
  onOpenCamera: () => void;
  onPickDocumentText?: () => void;
}

export function VidyaAttachmentSheet({
  open,
  onClose,
  allowImages,
  imageSlotsRemaining,
  onPickGalleryImages,
  onOpenCamera,
  onPickDocumentText,
}: VidyaAttachmentSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vidya-attach-sheet-title"
      onClick={onClose}
      className="fixed inset-0 z-[65] bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[var(--vidya-surface)] border border-[var(--vidya-border)] p-4 sm:p-5 space-y-3.5 shadow-2xl vidya-sheet-up"
      >
        <div className="flex items-center justify-between border-b border-[var(--vidya-border)] pb-3">
          <div className="flex items-center gap-2">
            <Paperclip className="w-4 h-4 text-[var(--vidya-primary)]" aria-hidden="true" />
            <h2
              id="vidya-attach-sheet-title"
              className="font-display text-base font-bold text-[var(--vidya-text)]"
            >
              Add to Vidya AI
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close attachment menu"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-[var(--vidya-border)] text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {!allowImages && (
          <p className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
            Image uploads are currently disabled by an administrator.
          </p>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={!allowImages || imageSlotsRemaining <= 0}
            onClick={() => {
              onClose();
              onPickGalleryImages();
            }}
            className="w-full min-h-14 p-3.5 rounded-2xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] hover:bg-[var(--vidya-surface-elevated)] text-left flex items-center gap-3.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
              <ImagePlus className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--vidya-text)]">
                Upload Image{imageSlotsRemaining > 1 ? 's' : ''}
              </p>
              <p className="text-xs text-[var(--vidya-text-muted)]">
                {imageSlotsRemaining > 0
                  ? `Choose PNG, JPEG, or WebP from your device (${imageSlotsRemaining} slot${imageSlotsRemaining === 1 ? '' : 's'} left)`
                  : 'Maximum 4 images already attached to this message'}
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!allowImages || imageSlotsRemaining <= 0}
            onClick={() => {
              onClose();
              onOpenCamera();
            }}
            className="w-full min-h-14 p-3.5 rounded-2xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] hover:bg-[var(--vidya-surface-elevated)] text-left flex items-center gap-3.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <div className="w-11 h-11 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[var(--vidya-text)]">
                Open Camera
              </p>
              <p className="text-xs text-[var(--vidya-text-muted)]">
                Capture a textbook question, diagram, or handwritten equation
              </p>
            </div>
          </button>

          {onPickDocumentText && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onPickDocumentText();
              }}
              className="w-full min-h-14 p-3.5 rounded-2xl border border-[var(--vidya-border)] bg-[var(--vidya-surface)] hover:bg-[var(--vidya-surface-elevated)] text-left flex items-center gap-3.5 transition-colors cursor-pointer"
            >
              <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-[var(--vidya-text)]">
                  Attach Study Document (.txt, .md, .docx)
                </p>
                <p className="text-xs text-[var(--vidya-text-muted)]">
                  Extract readable text from notes or worksheets for Vidya AI context
                </p>
              </div>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

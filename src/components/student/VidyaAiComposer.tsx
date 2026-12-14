import {
  AlertCircle,
  Camera,
  FileText,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Plus,
  RefreshCw,
  Send,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { VidyaAttachmentSheet } from './VidyaAttachmentSheet.tsx';

export interface VidyaComposerAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  base64Data: string;
  dataUrl: string;
  byteSize: number;
  status: 'compressing' | 'ready' | 'error';
  errorMessage?: string;
  sourceFile?: File;
}

interface VidyaAiComposerProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  onStop?: () => void;
  busy: boolean;
  disabled?: boolean;
  placeholder: string;
  maxLength?: number;
  allowImages: boolean;
  attachments: VidyaComposerAttachment[];
  maxImages?: number;
  onAddImageFiles: (files: FileList | File[]) => void;
  onRetryAttachment?: (id: string) => void;
  onRemoveAttachment: (id: string) => void;
  onOpenCamera: () => void;
  attachedDoc?: { fileName: string; charCount: number } | null;
  onPickDocFile?: (file: File) => void;
  onClearDoc?: () => void;
  voiceListening: boolean;
  onToggleVoice: () => void;
  voiceDisabled?: boolean;
  compact?: boolean;
  inputId?: string;
  ariaLabel?: string;
  sendLabel?: string;
  composerRef?: React.RefObject<HTMLTextAreaElement | null>;
}

function formatShortSize(bytes: number): string {
  if (!bytes) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function VidyaAiComposer({
  value,
  onChange,
  onSubmit,
  onStop,
  busy,
  disabled = false,
  placeholder,
  maxLength = 3500,
  allowImages,
  attachments,
  maxImages = 4,
  onAddImageFiles,
  onRetryAttachment,
  onRemoveAttachment,
  onOpenCamera,
  attachedDoc,
  onPickDocFile,
  onClearDoc,
  voiceListening,
  onToggleVoice,
  voiceDisabled = false,
  compact = false,
  inputId = 'vidya-ai-composer-input',
  ariaLabel = 'Message Vidya AI',
  sendLabel = 'Send message',
  composerRef,
}: VidyaAiComposerProps) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = composerRef ?? internalRef;
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [viewportBottomPad, setViewportBottomPad] = useState(0);

  // Auto-resize textarea height cleanly as user types
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxH = compact ? 112 : 168;
    el.style.height = `${Math.min(maxH, Math.max(compact ? 42 : 48, el.scrollHeight))}px`;
  }, [value, compact, textareaRef]);

  // Adjust keyboard-aware padding via visualViewport on mobile devices
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const handleViewport = () => {
      const keyboardHeight = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setViewportBottomPad(keyboardHeight > 80 ? Math.min(keyboardHeight, 24) : 0);
    };
    vv.addEventListener('resize', handleViewport);
    return () => vv.removeEventListener('resize', handleViewport);
  }, []);

  const readyAttachmentsCount = attachments.filter((a) => a.status === 'ready').length;
  const hasCompressing = attachments.some((a) => a.status === 'compressing');
  const canSend =
    !busy &&
    !disabled &&
    !hasCompressing &&
    (value.trim().length > 0 || readyAttachmentsCount > 0 || Boolean(attachedDoc));

  const imageSlotsRemaining = Math.max(0, maxImages - attachments.length);

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (canSend) {
      onSubmit();
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!busy && canSend) {
        onSubmit();
      }
    }
  };

  return (
    <>
      <form
        onSubmit={handleFormSubmit}
        style={viewportBottomPad ? { paddingBottom: `${viewportBottomPad}px` } : undefined}
        className={`rounded-2xl border transition-colors bg-[var(--vidya-surface)] border-[var(--vidya-border)] focus-within:border-[var(--vidya-primary)] shadow-sm ${
          compact ? 'p-2.5' : 'p-3 sm:p-3.5'
        }`}
      >
        {/* Hidden inputs for gallery images & study documents */}
        <input
          ref={galleryInputRef}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddImageFiles(e.target.files);
            }
            e.target.value = '';
          }}
        />
        {onPickDocFile && (
          <input
            ref={docInputRef}
            type="file"
            accept=".txt,.md,.docx,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="sr-only"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onPickDocFile(file);
              e.target.value = '';
            }}
          />
        )}

        {/* Attachment Preview Strip */}
        {(attachments.length > 0 || attachedDoc) && (
          <div className="mb-2.5 flex flex-wrap gap-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                className={`relative flex items-center gap-2 rounded-xl border p-1.5 pr-8 text-xs max-w-full ${
                  att.status === 'error'
                    ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
                    : 'border-[var(--vidya-border)] bg-[var(--vidya-surface-elevated)] text-[var(--vidya-text)]'
                }`}
              >
                {att.dataUrl ? (
                  <img
                    src={att.dataUrl}
                    alt={att.fileName}
                    className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-lg bg-slate-200 dark:bg-slate-800 flex items-center justify-center shrink-0">
                    {att.status === 'compressing' ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--vidya-primary)]" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-red-600" />
                    )}
                  </div>
                )}

                <div className="min-w-0">
                  <p className="font-medium truncate max-w-[140px]">{att.fileName}</p>
                  {att.status === 'compressing' && (
                    <p className="text-[11px] text-[var(--vidya-primary)] flex items-center gap-1">
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                      <span>Compressing...</span>
                    </p>
                  )}
                  {att.status === 'ready' && (
                    <p className="text-[11px] text-[var(--vidya-text-muted)]">
                      {formatShortSize(att.byteSize)} · Ready
                    </p>
                  )}
                  {att.status === 'error' && (
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[11px] truncate max-w-[120px]">
                        {att.errorMessage || 'Upload failed'}
                      </span>
                      {att.sourceFile && onRetryAttachment && (
                        <button
                          type="button"
                          onClick={() => onRetryAttachment(att.id)}
                          className="inline-flex items-center gap-0.5 text-[11px] font-semibold underline cursor-pointer"
                        >
                          <RefreshCw className="w-3 h-3" aria-hidden="true" />
                          <span>Retry</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onRemoveAttachment(att.id)}
                  aria-label={`Remove image ${att.fileName}`}
                  className="absolute top-1 right-1 min-h-6 min-w-6 rounded-md inline-flex items-center justify-center text-[var(--vidya-text-muted)] hover:text-[var(--vidya-error)] hover:bg-white/70 dark:hover:bg-slate-900/70 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}

            {attachedDoc && (
              <div className="relative flex items-center gap-2 rounded-xl border border-indigo-300 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 px-2.5 py-1.5 pr-8 text-xs text-indigo-950 dark:text-indigo-100">
                <FileText className="w-4 h-4 text-indigo-700 dark:text-indigo-300 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="font-semibold truncate max-w-[160px]">{attachedDoc.fileName}</p>
                  <p className="text-[11px] opacity-80">{attachedDoc.charCount} chars extracted</p>
                </div>
                {onClearDoc && (
                  <button
                    type="button"
                    onClick={onClearDoc}
                    aria-label={`Remove document ${attachedDoc.fileName}`}
                    className="absolute top-1.5 right-1.5 min-h-6 min-w-6 rounded-md inline-flex items-center justify-center hover:bg-white/60 dark:hover:bg-slate-900/60 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Multiline Auto-Expanding Textarea */}
        <label htmlFor={inputId} className="sr-only">
          {ariaLabel}
        </label>
        <textarea
          ref={textareaRef}
          id={inputId}
          rows={compact ? 1 : 2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={maxLength}
          disabled={disabled}
          placeholder={placeholder}
          onFocus={() => {
            // Keep composer smoothly visible above soft mobile keyboards
            window.setTimeout(() => {
              textareaRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
            }, 120);
          }}
          className={`w-full resize-none bg-transparent text-[var(--vidya-text)] placeholder:text-[var(--vidya-text-muted)] focus:outline-none leading-relaxed ${
            compact ? 'text-xs sm:text-[13px]' : 'text-sm sm:text-[15px]'
          }`}
        />

        {/* Composer Action Toolbar */}
        <div className="mt-2 pt-2 border-t border-[var(--vidya-border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              aria-label="Open attachments menu"
              title="Add image, camera photo, or document text"
              className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-[var(--vidya-border)] bg-[var(--vidya-surface-elevated)] text-[var(--vidya-text)] hover:border-[var(--vidya-primary)] hover:text-[var(--vidya-primary)] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={!allowImages || imageSlotsRemaining <= 0}
              onClick={() => galleryInputRef.current?.click()}
              aria-label="Upload image from gallery"
              title={allowImages ? 'Upload image(s)' : 'Image uploads disabled by admin'}
              className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-[var(--vidya-border)] text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)] hover:text-[var(--vidya-text)] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ImagePlus className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={!allowImages || imageSlotsRemaining <= 0}
              onClick={onOpenCamera}
              aria-label="Open camera to capture question"
              title={allowImages ? 'Open camera' : 'Image uploads disabled by admin'}
              className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-[var(--vidya-border)] text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)] hover:text-[var(--vidya-text)] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Camera className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onToggleVoice}
              aria-label={voiceListening ? 'Stop voice input' : 'Ask by voice'}
              aria-pressed={voiceListening}
              title={voiceDisabled ? 'Enable Speech Recognition in Settings' : 'Voice input'}
              className={`min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                voiceListening
                  ? 'border-red-600 bg-red-600 text-white'
                  : voiceDisabled
                  ? 'border-[var(--vidya-border)] text-[var(--vidya-text-muted)] opacity-55'
                  : 'border-[var(--vidya-border)] text-[var(--vidya-text-muted)] hover:bg-[var(--vidya-surface-elevated)] hover:text-[var(--vidya-text)]'
              }`}
            >
              {voiceListening ? (
                <MicOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Mic className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-2">
            {!compact && (
              <span className="hidden sm:inline text-[11px] font-mono text-[var(--vidya-text-muted)] tabular-nums">
                {value.length}/{maxLength}
              </span>
            )}

            {busy && onStop ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop generation"
                className="min-h-11 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSend}
                aria-label={sendLabel}
                className={`min-h-11 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  canSend
                    ? 'bg-[var(--vidya-primary)] hover:bg-[var(--vidya-primary-hover)] text-[var(--vidya-primary-foreground)] shadow-sm active:scale-[0.98]'
                    : 'bg-[var(--vidya-surface-elevated)] text-[var(--vidya-text-muted)]'
                }`}
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                {!compact && <span>Send</span>}
              </button>
            )}
          </div>
        </div>
      </form>

      <VidyaAttachmentSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        allowImages={allowImages}
        imageSlotsRemaining={imageSlotsRemaining}
        onPickGalleryImages={() => galleryInputRef.current?.click()}
        onOpenCamera={onOpenCamera}
        onPickDocumentText={onPickDocFile ? () => docInputRef.current?.click() : undefined}
      />
    </>
  );
}

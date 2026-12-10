import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSearch,
  Maximize2,
  Minimize2,
  ScanText,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { clampPdfPage, computeReadingProgressPercent } from '../../shared/domain/studyMaterials.ts';
import { Button } from '../design-system/Button.tsx';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export interface PdfReaderModalProps {
  assetId: string;
  title: string;
  allowDownload?: boolean;
  extractedOcrText?: string;
  initialPage?: number;
  token?: string | null;
  bookmarkedPages?: number[];
  ttsEnabled?: boolean;
  onPageChange?: (pageNumber: number, totalPages: number) => void;
  onBookmarkPage?: (pageNumber: number) => void;
  onStartAudio?: (id: string, title: string, text: string) => void;
  onClose: () => void;
}

interface SearchPageMatch {
  pageNumber: number;
  snippet: string;
}

export function PdfReaderModal({
  assetId,
  title,
  allowDownload = true,
  extractedOcrText = '',
  initialPage = 1,
  token,
  bookmarkedPages = [],
  ttsEnabled = true,
  onPageChange,
  onBookmarkPage,
  onStartAudio,
  onClose,
}: PdfReaderModalProps) {
  const modalRootRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const pageTextCacheRef = useRef<Map<number, string>>(new Map());

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(Math.max(1, initialPage));
  const [jumpInput, setJumpInput] = useState(String(Math.max(1, initialPage)));
  const [zoomScale, setZoomScale] = useState(1);
  const [fitToWidth, setFitToWidth] = useState(true);
  const [isExpanded, setIsExpanded] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const [searchMatches, setSearchMatches] = useState<SearchPageMatch[]>([]);

  const [showTextView, setShowTextView] = useState(false);
  const [currentPageText, setCurrentPageText] = useState('');

  // Load PDF document bytes cleanly and clean up PDFDocumentProxy on unmount
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);
    pageTextCacheRef.current.clear();

    const loadPdf = async () => {
      try {
        const headers: Record<string, string> = {};
        if (token) headers.Authorization = `Bearer ${token}`;

        const res = await fetch(`/api/files/${encodeURIComponent(assetId)}`, { headers });
        if (!res.ok) {
          throw new Error(`Unable to open PDF (${res.status}). Verify publication or permissions.`);
        }
        const buf = await res.arrayBuffer();
        if (!active) return;

        if (allowDownload) {
          objectUrl = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
          setDownloadUrl(objectUrl);
        } else {
          setDownloadUrl(null);
        }

        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
        const doc = await loadingTask.promise;
        if (!active) {
          await (doc as unknown as { destroy: () => void }).destroy();
          return;
        }

        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        const startPage = clampPdfPage(initialPage, doc.numPages);
        setCurrentPage(startPage);
        setJumpInput(String(startPage));
        setLoading(false);
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to render this PDF file. It may be corrupted or unsupported.'
        );
        setLoading(false);
      }
    };

    void loadPdf();

    return () => {
      active = false;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // ignore
        }
      }
      if (pdfDocRef.current) {
        void (pdfDocRef.current as unknown as { destroy: () => void }).destroy();
        pdfDocRef.current = null;
      }
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [assetId, token, allowDownload, initialPage]);

  // Render active page onto canvas
  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || loading || error) return;

    let cancelled = false;

    const renderPage = async () => {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore
          }
        }

        const page = await doc.getPage(currentPage);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const containerWidth = Math.max(280, (canvasWrapRef.current?.clientWidth ?? 720) - 32);
        const effectiveScale = fitToWidth
          ? Math.max(0.5, Math.min(2.5, (containerWidth / baseViewport.width) * zoomScale))
          : Math.max(0.6, Math.min(2.5, zoomScale * 1.2));

        const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
        const viewport = page.getViewport({ scale: effectiveScale });
        const context = canvas.getContext('2d');
        if (!context) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const renderContext = {
          canvasContext: context,
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        };

        const task = page.render(renderContext);
        renderTaskRef.current = task;
        await task.promise;
        if (cancelled) return;

        // Extract embedded text layer for current page (cached)
        if (!pageTextCacheRef.current.has(currentPage)) {
          const textContent = await page.getTextContent();
          const joined = textContent.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          pageTextCacheRef.current.set(currentPage, joined);
        }
        setCurrentPageText(pageTextCacheRef.current.get(currentPage) ?? '');
      } catch (err: unknown) {
        if (
          err &&
          typeof err === 'object' &&
          'name' in err &&
          (err as { name: string }).name === 'RenderingCancelledException'
        ) {
          return;
        }
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to display PDF page.');
        }
      }
    };

    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [currentPage, zoomScale, fitToWidth, isExpanded, loading, error]);

  // Notify parent when page changes cleanly
  useEffect(() => {
    if (!loading && !error && numPages >= 1) {
      onPageChange?.(currentPage, numPages);
    }
  }, [currentPage, numPages, loading, error, onPageChange]);

  const goToPage = useCallback(
    (target: number) => {
      const clamped = clampPdfPage(target, numPages);
      setCurrentPage(clamped);
      setJumpInput(String(clamped));
    },
    [numPages]
  );

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        goToPage(currentPage - 1);
      } else if (e.key === 'ArrowRight') {
        goToPage(currentPage + 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentPage, goToPage, onClose]);

  const handleJumpSubmit = (e: FormEvent) => {
    e.preventDefault();
    goToPage(Number(jumpInput));
  };

  const handleToggleFullscreen = async () => {
    const nextExpanded = !isExpanded;
    setIsExpanded(nextExpanded);
    try {
      if (nextExpanded && modalRootRef.current?.requestFullscreen && !document.fullscreenElement) {
        await modalRootRef.current.requestFullscreen();
      } else if (!nextExpanded && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Safe CSS full-viewport fallback handles iframe environments cleanly
    }
  };

  const handleInPdfSearch = async (e: FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim().normalize('NFC').toLowerCase();
    if (!q) {
      setSearchMatches([]);
      setSearchNotice(null);
      return;
    }

    const doc = pdfDocRef.current;
    if (!doc) return;

    setSearching(true);
    setSearchNotice(null);
    const matches: SearchPageMatch[] = [];
    let embeddedTextFound = false;

    try {
      const maxSearchPages = Math.min(doc.numPages, 120);
      for (let p = 1; p <= maxSearchPages; p += 1) {
        let text = pageTextCacheRef.current.get(p);
        if (text === undefined) {
          const page = await doc.getPage(p);
          const tc = await page.getTextContent();
          text = tc.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          pageTextCacheRef.current.set(p, text);
        }
        if (text.length > 0) embeddedTextFound = true;
        const lower = text.normalize('NFC').toLowerCase();
        const idx = lower.indexOf(q);
        if (idx !== -1) {
          const start = Math.max(0, idx - 32);
          const end = Math.min(text.length, idx + q.length + 72);
          matches.push({
            pageNumber: p,
            snippet: `${start > 0 ? '...' : ''}${text.slice(start, end)}${end < text.length ? '...' : ''}`,
          });
        }
      }

      setSearchMatches(matches);
      if (matches.length > 0) {
        goToPage(matches[0].pageNumber);
        setSearchNotice(`Found ${matches.length} page match(es) inside the PDF.`);
      } else if (!embeddedTextFound && extractedOcrText.trim()) {
        const ocrLower = extractedOcrText.normalize('NFC').toLowerCase();
        if (ocrLower.includes(q)) {
          setShowTextView(true);
          setSearchNotice('Matched inside verified OCR text transcript (shown in Text / OCR view).');
        } else {
          setSearchNotice('No matches found in PDF pages or verified OCR text.');
        }
      } else if (!embeddedTextFound) {
        setSearchNotice(
          'This scanned PDF has no embedded text layer. Ask an Admin to run Gemini OCR for searchable text.'
        );
      } else {
        setSearchNotice('No matching text found across document pages.');
      }
    } finally {
      setSearching(false);
    }
  };

  const progressPct = computeReadingProgressPercent(currentPage, numPages);
  const pageIsBookmarked = bookmarkedPages.includes(currentPage);
  const speakablePageText = currentPageText || extractedOcrText || '';

  return (
    <div
      ref={modalRootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`PDF Reader: ${title}`}
      className={`fixed inset-0 z-50 flex flex-col bg-slate-950/85 ${
        isExpanded ? 'p-0' : 'p-2 sm:p-4'
      }`}
    >
      <div
        className={`flex flex-col flex-1 min-h-0 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 overflow-hidden shadow-2xl ${
          isExpanded ? 'rounded-none' : 'rounded-2xl max-w-6xl w-full mx-auto'
        }`}
      >
        {/* Top Toolbar */}
        <header className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
              {title}
            </h2>
            <p className="text-[11px] font-mono text-slate-600 dark:text-slate-400 tabular-nums">
              Page {currentPage} of {numPages} · {progressPct}% read
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant={searchOpen ? 'primary' : 'secondary'}
              onClick={() => setSearchOpen((v) => !v)}
              aria-label="Search inside PDF"
              className="px-2.5 text-xs"
            >
              <FileSearch className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Search</span>
            </Button>

            {(extractedOcrText.trim() || currentPageText.trim()) && (
              <Button
                variant={showTextView ? 'primary' : 'secondary'}
                onClick={() => setShowTextView((v) => !v)}
                aria-pressed={showTextView}
                className="px-2.5 text-xs"
              >
                <ScanText className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">{showTextView ? 'Page View' : 'Text / OCR'}</span>
              </Button>
            )}

            {onBookmarkPage && (
              <Button
                variant={pageIsBookmarked ? 'primary' : 'secondary'}
                onClick={() => onBookmarkPage(currentPage)}
                aria-pressed={pageIsBookmarked}
                aria-label={`Bookmark page ${currentPage}`}
                className="px-2.5 text-xs"
              >
                <Bookmark className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {pageIsBookmarked ? `Saved p.${currentPage}` : `Save p.${currentPage}`}
                </span>
              </Button>
            )}

            {ttsEnabled && onStartAudio && speakablePageText && (
              <Button
                variant="audio"
                onClick={() =>
                  onStartAudio(
                    `pdf-${assetId}-p${currentPage}`,
                    `${title} (Page ${currentPage})`,
                    currentPageText || extractedOcrText
                  )
                }
                className="px-2.5 text-xs"
                aria-label={`Read page ${currentPage} aloud`}
              >
                <Volume2 className="w-4 h-4" aria-hidden="true" />
                <span className="hidden md:inline">Listen</span>
              </Button>
            )}

            {allowDownload && downloadUrl && (
              <a
                href={downloadUrl}
                download={`${title.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`}
                className="min-h-11 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium bg-slate-100 text-slate-900 border border-slate-300 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span className="hidden md:inline">Download</span>
              </a>
            )}

            <Button
              variant="secondary"
              onClick={() => void handleToggleFullscreen()}
              aria-label={isExpanded ? 'Exit full screen' : 'Enter full screen'}
              className="px-2.5 text-xs"
            >
              {isExpanded ? (
                <Minimize2 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-4 h-4" aria-hidden="true" />
              )}
            </Button>

            <Button variant="secondary" onClick={onClose} aria-label="Close PDF reader" className="px-2.5">
              <X className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>
        </header>

        {/* Secondary Navigation & Zoom Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs">
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              disabled={loading || currentPage <= 1}
              onClick={() => goToPage(currentPage - 1)}
              aria-label="Previous PDF page"
              className="px-2.5 text-xs"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              <span>Prev</span>
            </Button>

            <form onSubmit={handleJumpSubmit} className="flex items-center gap-1">
              <label htmlFor="pdf-jump-page" className="sr-only">
                Jump to page number
              </label>
              <input
                id="pdf-jump-page"
                type="number"
                min={1}
                max={numPages}
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value)}
                onBlur={() => goToPage(Number(jumpInput))}
                className="w-16 min-h-11 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono text-xs text-slate-900 dark:text-slate-100"
              />
              <span className="font-mono text-slate-500 dark:text-slate-400">/ {numPages}</span>
            </form>

            <Button
              variant="secondary"
              disabled={loading || currentPage >= numPages}
              onClick={() => goToPage(currentPage + 1)}
              aria-label="Next PDF page"
              className="px-2.5 text-xs"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </Button>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              onClick={() => setZoomScale((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
              aria-label="Zoom out"
              className="px-2.5"
            >
              <ZoomOut className="w-4 h-4" aria-hidden="true" />
            </Button>
            <span className="font-mono w-12 text-center text-slate-700 dark:text-slate-300 tabular-nums">
              {Math.round(zoomScale * 100)}%
            </span>
            <Button
              variant="secondary"
              onClick={() => setZoomScale((z) => Math.min(2.25, Number((z + 0.25).toFixed(2))))}
              aria-label="Zoom in"
              className="px-2.5"
            >
              <ZoomIn className="w-4 h-4" aria-hidden="true" />
            </Button>
            <Button
              variant={fitToWidth ? 'primary' : 'secondary'}
              onClick={() => setFitToWidth((v) => !v)}
              aria-pressed={fitToWidth}
              className="px-2.5 text-xs"
            >
              Fit Width
            </Button>
          </div>
        </div>

        {/* In-PDF Search Drawer */}
        {searchOpen && (
          <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
            <form onSubmit={(e) => void handleInPdfSearch(e)} className="flex flex-wrap gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search English or Hindi words inside PDF..."
                aria-label="Search text inside PDF"
                className="flex-1 min-w-[200px] min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
              />
              <Button type="submit" variant="primary" disabled={searching}>
                <span>{searching ? 'Searching...' : 'Find'}</span>
              </Button>
            </form>
            {searchNotice && (
              <p className="text-xs text-slate-700 dark:text-slate-300" role="status">
                {searchNotice}
              </p>
            )}
            {searchMatches.length > 0 && (
              <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                {searchMatches.map((m) => (
                  <button
                    key={m.pageNumber}
                    type="button"
                    onClick={() => goToPage(m.pageNumber)}
                    className={`min-h-9 px-2.5 py-1 rounded-md text-xs font-mono cursor-pointer ${
                      m.pageNumber === currentPage
                        ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                        : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200'
                    }`}
                    title={m.snippet}
                  >
                    Page {m.pageNumber}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Main Viewport */}
        <div
          ref={canvasWrapRef}
          className="flex-1 min-h-0 overflow-auto bg-slate-100 dark:bg-slate-950 p-3 sm:p-5 flex flex-col items-center"
        >
          {loading ? (
            <div className="my-auto text-center space-y-2 py-12" aria-busy="true">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Loading PDF study document...
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Preparing paginated canvas and search layer
              </p>
            </div>
          ) : error ? (
            <div
              role="alert"
              className="my-auto max-w-md rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-5 text-sm text-red-800 dark:text-red-200 space-y-2"
            >
              <p className="font-semibold">Unable to display PDF</p>
              <p className="text-xs">{error}</p>
            </div>
          ) : showTextView ? (
            <article className="w-full max-w-3xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Accessible Text / OCR Layer — Page {currentPage}
              </h3>
              {currentPageText ? (
                <div className="space-y-2">
                  <p className="text-xs font-mono text-blue-700 dark:text-blue-400">
                    Embedded PDF Text (Page {currentPage})
                  </p>
                  <p className="whitespace-pre-wrap text-sm sm:text-base leading-[1.85] text-slate-800 dark:text-slate-200">
                    {currentPageText}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Page {currentPage} appears to be a scanned image without an embedded text layer.
                </p>
              )}
              {extractedOcrText.trim() && (
                <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
                  <p className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                    Verified Extracted OCR Notes (Full Document)
                  </p>
                  <div className="whitespace-pre-wrap text-sm sm:text-base leading-[1.85] text-slate-800 dark:text-slate-200">
                    {extractedOcrText}
                  </div>
                </div>
              )}
            </article>
          ) : (
            <canvas
              ref={canvasRef}
              aria-label={`${title} page ${currentPage} of ${numPages}`}
              className="rounded-lg shadow-md border border-slate-300 dark:border-slate-700 bg-white max-w-none"
            />
          )}
        </div>
      </div>
    </div>
  );
}

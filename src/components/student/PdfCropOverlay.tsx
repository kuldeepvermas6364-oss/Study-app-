import { Check, Crop, X } from 'lucide-react';
import { useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { normalizeCropRect, type CropRect } from '../../shared/domain/pdfStudyTools.ts';

interface PdfCropOverlayProps {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  onCancel: () => void;
  onCapture: (dataUrl: string, mimeType: string) => void;
}

export function PdfCropOverlay({ canvasRef, onCancel, onCapture }: PdfCropOverlayProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const [rect, setRect] = useState<CropRect | null>(null);
  const [dragging, setDragging] = useState(false);

  const getLocalPoint = (e: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = overlayRef.current?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0, w: 0, h: 0 };
    return {
      x: e.clientX - bounds.left,
      y: e.clientY - bounds.top,
      w: bounds.width,
      h: bounds.height,
    };
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getLocalPoint(e);
    startRef.current = { x: pt.x, y: pt.y };
    setDragging(true);
    setRect({ x: pt.x, y: pt.y, width: 0, height: 0 });
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging || !startRef.current) return;
    const pt = getLocalPoint(e);
    setRect(normalizeCropRect(startRef.current.x, startRef.current.y, pt.x, pt.y, pt.w, pt.h));
  };

  const handlePointerUp = () => {
    if (!dragging) return;
    setDragging(false);
    startRef.current = null;
    if (rect && (rect.width < 24 || rect.height < 24)) {
      setRect(null);
    }
  };

  const handleConfirmCrop = () => {
    const srcCanvas = canvasRef.current;
    const overlayEl = overlayRef.current;
    if (!srcCanvas || !overlayEl || !rect || rect.width < 20 || rect.height < 20) return;

    const bounds = overlayEl.getBoundingClientRect();
    const scaleX = srcCanvas.width / Math.max(1, bounds.width);
    const scaleY = srcCanvas.height / Math.max(1, bounds.height);

    const sx = Math.max(0, Math.round(rect.x * scaleX));
    const sy = Math.max(0, Math.round(rect.y * scaleY));
    const sw = Math.max(1, Math.min(srcCanvas.width - sx, Math.round(rect.width * scaleX)));
    const sh = Math.max(1, Math.min(srcCanvas.height - sy, Math.round(rect.height * scaleY)));

    const maxDim = 1400;
    const ratio = Math.min(1, maxDim / Math.max(sw, sh));
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(sw * ratio));
    out.height = Math.max(1, Math.round(sh * ratio));
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, out.width, out.height);

    const dataUrl = out.toDataURL('image/jpeg', 0.9);
    onCapture(dataUrl, 'image/jpeg');
  };

  const hasValidRect = Boolean(rect && rect.width >= 24 && rect.height >= 24);

  return (
    <div
      ref={overlayRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className="absolute inset-0 z-20 cursor-crosshair touch-none select-none overflow-hidden"
      style={{ backgroundColor: hasValidRect ? 'transparent' : 'rgba(15, 23, 42, 0.35)' }}
      aria-label="Drag over the PDF page to select your doubt area"
    >
      <div className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-full bg-slate-900/90 text-white px-3.5 py-1.5 text-xs font-medium shadow-md whitespace-nowrap">
        <Crop className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Drag box around your doubt</span>
      </div>

      {rect && rect.width > 4 && rect.height > 4 && (
        <div
          className="absolute border-2 border-blue-500 rounded-md pointer-events-none"
          style={{
            left: `${rect.x}px`,
            top: `${rect.y}px`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.45)',
          }}
        />
      )}

      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-11 px-4 rounded-full bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 shadow-lg cursor-pointer whitespace-nowrap"
        >
          <X className="w-4 h-4" aria-hidden="true" />
          <span>Cancel</span>
        </button>

        {hasValidRect && (
          <button
            type="button"
            onClick={handleConfirmCrop}
            className="min-h-11 px-4 rounded-full bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-lg cursor-pointer whitespace-nowrap"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>Ask AI This Part</span>
          </button>
        )}
      </div>
    </div>
  );
}

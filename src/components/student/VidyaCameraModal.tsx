import { Camera, Check, ImagePlus, RefreshCw, RotateCcw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  captureVideoFrameToDataUrl,
  compressChatImageDataUrl,
  compressChatImageFile,
  isCameraCaptureSupported,
  startRearCameraStream,
  stopCameraStream,
  type CompressedChatImageResult,
} from '../../utils/imageProcessing.ts';
import { Button } from '../design-system/Button.tsx';

interface VidyaCameraModalProps {
  open: boolean;
  onClose: () => void;
  onConfirmCapture: (image: CompressedChatImageResult) => void;
  onFallbackToGallery?: () => void;
  onAnnounce?: (msg: string) => void;
}

export function VidyaCameraModal({
  open,
  onClose,
  onConfirmCapture,
  onFallbackToGallery,
  onAnnounce,
}: VidyaCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement | null>(null);

  const [status, setStatus] = useState<'starting' | 'live' | 'captured' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState('');
  const [capturedRawUrl, setCapturedRawUrl] = useState('');
  const [compressing, setCompressing] = useState(false);

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      stopCameraStream(streamRef.current);
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    stopTracks();
    setCapturedRawUrl('');
    setErrorMsg('');
    setStatus('starting');

    if (!isCameraCaptureSupported()) {
      setStatus('error');
      setErrorMsg('Live camera preview is not supported in this browser. Upload an image from your gallery instead.');
      return;
    }

    try {
      const stream = await startRearCameraStream();
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setStatus('live');
      onAnnounce?.('Camera preview ready.');
    } catch (err: unknown) {
      setStatus('error');
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to access camera. Check permissions or upload an image.'
      );
    }
  }, [stopTracks, onAnnounce]);

  useEffect(() => {
    if (!open) {
      stopTracks();
      return;
    }
    void startCamera();
    return () => {
      stopTracks();
    };
  }, [open, startCamera, stopTracks]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopTracks();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, stopTracks]);

  if (!open) return null;

  const handleCapture = () => {
    if (!videoRef.current || status !== 'live') return;
    try {
      const snap = captureVideoFrameToDataUrl(videoRef.current);
      setCapturedRawUrl(snap.dataUrl);
      setStatus('captured');
      stopTracks();
      onAnnounce?.('Photo captured. Review or confirm to attach.');
    } catch (err: unknown) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Unable to capture frame from camera.');
      stopTracks();
    }
  };

  const handleConfirm = async () => {
    if (!capturedRawUrl || compressing) return;
    setCompressing(true);
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const compressed = await compressChatImageDataUrl(
        capturedRawUrl,
        `vidya-camera-${stamp}.jpg`,
        'image/jpeg'
      );
      stopTracks();
      onConfirmCapture(compressed);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to process captured photo.');
      setStatus('error');
    } finally {
      setCompressing(false);
    }
  };

  const handleFallbackFilePick = async (file?: File) => {
    if (!file) return;
    setCompressing(true);
    try {
      const compressed = await compressChatImageFile(file);
      stopTracks();
      onConfirmCapture(compressed);
      onClose();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read selected image.');
    } finally {
      setCompressing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="vidya-camera-title"
      className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      onClick={() => {
        stopTracks();
        onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden vidya-sheet-up"
      >
        <input
          ref={fallbackInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            void handleFallbackFilePick(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Camera className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <div>
              <h2 id="vidya-camera-title" className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-slate-50">
                Capture Study Photo
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Point your camera clearly at the question, equation, or diagram.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopTracks();
              onClose();
            }}
            aria-label="Close camera"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
            {status !== 'captured' && status !== 'error' && (
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                aria-label="Live camera preview"
                className="w-full h-full object-cover"
              />
            )}

            {status === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 text-white text-xs gap-2">
                <span>Starting device camera...</span>
              </div>
            )}

            {status === 'captured' && capturedRawUrl && (
              <img
                src={capturedRawUrl}
                alt="Captured photo preview"
                className="w-full h-full object-contain bg-slate-950"
              />
            )}

            {status === 'error' && (
              <div className="p-5 text-center space-y-3 max-w-md">
                <Camera className="w-8 h-8 text-amber-400 mx-auto" aria-hidden="true" />
                <p role="alert" className="text-xs sm:text-sm text-slate-100 font-medium">
                  {errorMsg}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button variant="secondary" onClick={() => void startCamera()}>
                    <RefreshCw className="w-4 h-4" aria-hidden="true" />
                    <span>Try Camera Again</span>
                  </Button>
                  <Button
                    variant="primary"
                    onClick={() => {
                      if (onFallbackToGallery) {
                        stopTracks();
                        onClose();
                        onFallbackToGallery();
                      } else {
                        fallbackInputRef.current?.click();
                      }
                    }}
                  >
                    <ImagePlus className="w-4 h-4" aria-hidden="true" />
                    <span>Upload Image Instead</span>
                  </Button>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                stopTracks();
                onClose();
              }}
            >
              <span>Cancel</span>
            </Button>

            {status === 'live' && (
              <Button variant="primary" onClick={handleCapture}>
                <Camera className="w-4 h-4" aria-hidden="true" />
                <span>Capture Photo</span>
              </Button>
            )}

            {status === 'captured' && (
              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={() => void startCamera()} disabled={compressing}>
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>Retake</span>
                </Button>
                <Button variant="primary" onClick={() => void handleConfirm()} disabled={compressing}>
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>{compressing ? 'Compressing...' : 'Attach Photo'}</span>
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

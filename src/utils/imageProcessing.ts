/**
 * Client-Side Camera Lifecycle, Accessible Crop/Rotate/Enhance Canvas Processing,
 * and Pre-OCR Image Quality Measurement.
 *
 * PRIVACY GUARANTEE:
 * - Camera access (`navigator.mediaDevices.getUserMedia`) is requested ONLY when the student
 *   explicitly activates "Open Camera".
 * - Every stream track is stopped immediately upon capture, camera cancel, or component unmount.
 */

import { analyzeImageQualityMetrics } from '../shared/domain/scanner.ts';
import type { ScanImageTransform, ScanQualityReport } from '../shared/types/scanner.ts';

const MAX_PROCESSED_EDGE = 1600;
const MAX_UPLOAD_BYTES = 1850 * 1024; // Keep comfortably under backend 2 MB uploadSecurity limit

export function isCameraCaptureSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

export async function startRearCameraStream(): Promise<MediaStream> {
  if (!isCameraCaptureSupported()) {
    throw new Error('Live camera preview is not supported in this browser. Use Upload Image instead.');
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920 },
        height: { ideal: 1440 },
      },
      audio: false,
    });
  } catch (err: unknown) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      throw new Error(
        'Camera permission was denied. Enable camera access in your browser settings or upload an image file instead.'
      );
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      throw new Error('No camera device was detected. You can still upload images from your device.');
    }
    throw new Error(
      err instanceof Error ? err.message : 'Unable to start camera. Use Upload Image instead.'
    );
  }
}

export function stopCameraStream(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already stopped tracks
    }
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to decode image file.'));
    img.src = src;
  });
}

export function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) reject(new Error('Selected image file was empty.'));
      else resolve(result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

export function captureVideoFrameToDataUrl(video: HTMLVideoElement): {
  dataUrl: string;
  width: number;
  height: number;
} {
  const vw = video.videoWidth || 1280;
  const vh = video.videoHeight || 960;
  const scale = Math.min(1, MAX_PROCESSED_EDGE / Math.max(vw, vh));
  const width = Math.max(1, Math.round(vw * scale));
  const height = Math.max(1, Math.round(vh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable for frame capture.');
  }
  ctx.drawImage(video, 0, 0, width, height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  return { dataUrl, width, height };
}

/**
 * Computes brightness, glare, blur variance (3x3 Laplacian approximation), edge margin ink ratio,
 * and vertical center-gutter split check directly from an HTMLCanvasElement.
 */
export function measureCanvasImageQuality(canvas: HTMLCanvasElement): ScanQualityReport {
  const sampleW = Math.min(320, Math.max(40, canvas.width));
  const sampleH = Math.max(40, Math.round((canvas.height / Math.max(1, canvas.width)) * sampleW));

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = sampleW;
  sampleCanvas.height = sampleH;
  const sCtx = sampleCanvas.getContext('2d');
  if (!sCtx) {
    return analyzeImageQualityMetrics({
      width: canvas.width,
      height: canvas.height,
      meanBrightness: 128,
      darkPixelRatio: 0,
      brightPixelRatio: 0,
      blurVariance: 40,
      edgeContentRatio: 0,
    });
  }

  sCtx.drawImage(canvas, 0, 0, sampleW, sampleH);
  const { data } = sCtx.getImageData(0, 0, sampleW, sampleH);
  const totalPixels = sampleW * sampleH;
  const luma = new Float32Array(totalPixels);

  let lumaSum = 0;
  let darkCount = 0;
  let brightCount = 0;

  for (let i = 0; i < totalPixels; i += 1) {
    const p = i * 4;
    const y = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    luma[i] = y;
    lumaSum += y;
    if (y < 48) darkCount += 1;
    if (y > 238) brightCount += 1;
  }

  const meanBrightness = lumaSum / Math.max(1, totalPixels);

  // Compute Laplacian response mean squared / variance on interior pixels
  let lapSum = 0;
  let lapSqSum = 0;
  let interiorCount = 0;

  for (let row = 1; row < sampleH - 1; row += 1) {
    for (let col = 1; col < sampleW - 1; col += 1) {
      const idx = row * sampleW + col;
      const lap =
        luma[idx - sampleW] +
        luma[idx + sampleW] +
        luma[idx - 1] +
        luma[idx + 1] -
        4 * luma[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      interiorCount += 1;
    }
  }
  const lapMean = lapSum / Math.max(1, interiorCount);
  const blurVariance = Math.max(0, lapSqSum / Math.max(1, interiorCount) - lapMean * lapMean) / 14;

  // Check if high-contrast ink sits right along outer 2% borders (possible clipped words)
  const borderPadX = Math.max(2, Math.floor(sampleW * 0.025));
  const borderPadY = Math.max(2, Math.floor(sampleH * 0.025));
  let borderSamples = 0;
  let borderDarkInk = 0;

  for (let row = 0; row < sampleH; row += 1) {
    for (let col = 0; col < sampleW; col += 1) {
      const isBorder =
        row < borderPadY ||
        row >= sampleH - borderPadY ||
        col < borderPadX ||
        col >= sampleW - borderPadX;
      if (!isBorder) continue;
      borderSamples += 1;
      const diffFromMean = Math.abs(luma[row * sampleW + col] - meanBrightness);
      if (diffFromMean > 42) borderDarkInk += 1;
    }
  }
  const edgeContentRatio = borderDarkInk / Math.max(1, borderSamples);

  // Measure middle vertical band brightness vs flanks to warn on 2-page book spreads
  const midStart = Math.floor(sampleW * 0.47);
  const midEnd = Math.ceil(sampleW * 0.53);
  let midEdgeCount = 0;
  let flankEdgeCount = 0;
  for (let row = 4; row < sampleH - 4; row += 2) {
    for (let col = 4; col < sampleW - 4; col += 2) {
      const idx = row * sampleW + col;
      const diff = Math.abs(luma[idx] - meanBrightness);
      if (diff > 35) {
        if (col >= midStart && col <= midEnd) midEdgeCount += 1;
        else flankEdgeCount += 1;
      }
    }
  }
  const verticalInkBalance =
    flankEdgeCount > 40 ? Math.min(1, 1 - midEdgeCount / (flankEdgeCount * 0.14)) : 0;

  return analyzeImageQualityMetrics({
    width: canvas.width,
    height: canvas.height,
    meanBrightness,
    darkPixelRatio: darkCount / Math.max(1, totalPixels),
    brightPixelRatio: brightCount / Math.max(1, totalPixels),
    blurVariance,
    edgeContentRatio,
    verticalInkBalance,
  });
}

function encodeCanvasWithinLimit(canvas: HTMLCanvasElement): string {
  const qualities = [0.88, 0.78, 0.66];
  for (const q of qualities) {
    const dataUrl = canvas.toDataURL('image/jpeg', q);
    const approxBytes = Math.ceil(((dataUrl.split(',')[1] || '').length * 3) / 4);
    if (approxBytes <= MAX_UPLOAD_BYTES || q === qualities[qualities.length - 1]) {
      return dataUrl;
    }
  }
  return canvas.toDataURL('image/jpeg', 0.75);
}

/**
 * Applies Crop, Rotation (0/90/180/270), Brightness & Contrast filters to a source image,
 * keeps dimensions optimal (<= 1600px, <= 1.85 MB JPEG), and returns fresh quality analysis.
 */
export async function transformScanImage(
  sourceDataUrl: string,
  transform: ScanImageTransform
): Promise<{
  processedDataUrl: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  qualityReport: ScanQualityReport;
}> {
  const img = await loadImageElement(sourceDataUrl);
  const srcW = img.naturalWidth || img.width || 800;
  const srcH = img.naturalHeight || img.height || 600;

  const cropX = Math.max(0, Math.min(0.8, transform.cropRect.xPct / 100)) * srcW;
  const cropY = Math.max(0, Math.min(0.8, transform.cropRect.yPct / 100)) * srcH;
  const cropW = Math.max(
    40,
    Math.min(srcW - cropX, (Math.max(20, transform.cropRect.wPct) / 100) * srcW)
  );
  const cropH = Math.max(
    40,
    Math.min(srcH - cropY, (Math.max(20, transform.cropRect.hPct) / 100) * srcH)
  );

  const swapAxes = transform.rotationDeg === 90 || transform.rotationDeg === 270;
  const rotW = swapAxes ? cropH : cropW;
  const rotH = swapAxes ? cropW : cropH;

  const scale = Math.min(1, MAX_PROCESSED_EDGE / Math.max(rotW, rotH));
  const outW = Math.max(1, Math.round(rotW * scale));
  const outH = Math.max(1, Math.round(rotH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to create image editing canvas.');
  }

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outW, outH);
  ctx.filter = `brightness(${Math.max(50, Math.min(150, transform.brightness))}%) contrast(${Math.max(
    50,
    Math.min(150, transform.contrast)
  )}%)`;

  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((transform.rotationDeg * Math.PI) / 180);

  const drawW = Math.round(cropW * scale);
  const drawH = Math.round(cropH * scale);
  ctx.drawImage(img, cropX, cropY, cropW, cropH, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  const qualityReport = measureCanvasImageQuality(canvas);
  const processedDataUrl = encodeCanvasWithinLimit(canvas);

  return {
    processedDataUrl,
    mimeType: 'image/jpeg',
    width: outW,
    height: outH,
    qualityReport,
  };
}

export interface CompressedChatImageResult {
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Data: string;
  dataUrl: string;
  width: number;
  height: number;
  byteSize: number;
}

export async function compressChatImageDataUrl(
  sourceDataUrl: string,
  fileName = 'image.jpg',
  preferredMime: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg'
): Promise<CompressedChatImageResult> {
  const img = await loadImageElement(sourceDataUrl);
  const srcW = img.naturalWidth || img.width || 800;
  const srcH = img.naturalHeight || img.height || 600;
  const scale = Math.min(1, MAX_PROCESSED_EDGE / Math.max(srcW, srcH));
  const width = Math.max(1, Math.round(srcW * scale));
  const height = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image compression canvas is unavailable in this browser.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  // Use JPEG for oversized PNG/WebP or compress iteratively under 1.6 MB so multi-image vision stays reliable
  const targetMaxBytes = 1550 * 1024;
  let outMime: 'image/jpeg' | 'image/png' | 'image/webp' =
    preferredMime === 'image/png' ? 'image/jpeg' : preferredMime;

  const tryEncode = (mime: 'image/jpeg' | 'image/webp', quality: number) => {
    const dataUrl = canvas.toDataURL(mime, quality);
    const base64Data = dataUrl.split(',')[1] || '';
    const byteSize = Math.ceil((base64Data.length * 3) / 4);
    return { dataUrl, base64Data, byteSize };
  };

  if (preferredMime === 'image/png') {
    const pngDataUrl = canvas.toDataURL('image/png');
    const pngBase64 = pngDataUrl.split(',')[1] || '';
    const pngBytes = Math.ceil((pngBase64.length * 3) / 4);
    if (pngBytes <= targetMaxBytes) {
      return {
        fileName,
        mimeType: 'image/png',
        base64Data: pngBase64,
        dataUrl: pngDataUrl,
        width,
        height,
        byteSize: pngBytes,
      };
    }
    outMime = 'image/jpeg';
  }

  const qualities = [0.88, 0.78, 0.68, 0.56];
  let best = tryEncode(outMime === 'image/webp' ? 'image/webp' : 'image/jpeg', qualities[0]);
  for (const q of qualities) {
    best = tryEncode(outMime === 'image/webp' ? 'image/webp' : 'image/jpeg', q);
    if (best.byteSize <= targetMaxBytes) break;
  }

  return {
    fileName,
    mimeType: outMime,
    base64Data: best.base64Data,
    dataUrl: best.dataUrl,
    width,
    height,
    byteSize: best.byteSize,
  };
}

export async function compressChatImageFile(file: File): Promise<CompressedChatImageResult> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Only PNG, JPEG, and WebP images are supported.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error(`"${file.name}" exceeds the 15 MB image limit.`);
  }
  const sourceDataUrl = await readImageFileAsDataUrl(file);
  return compressChatImageDataUrl(
    sourceDataUrl,
    file.name,
    file.type as 'image/jpeg' | 'image/png' | 'image/webp'
  );
}


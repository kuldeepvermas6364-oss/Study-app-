/**
 * Safe Document, Audio, and Subject Icon Upload Validation & Extraction
 * Prevents arbitrary executable/HTML uploads and safely extracts text from DOCX/import payloads.
 */

import JSZip from 'jszip';
import type { PyqQuestion, UploadAssetKind } from '../types/academic.ts';

export const DEFAULT_MAX_UPLOAD_MEGABYTES = 25;
export const MAX_CONFIGURABLE_UPLOAD_MEGABYTES = 100;
export const CHUNK_RAW_BYTES = 450_000; // divisible by 3 -> exact 600,000 base64 chars per chunk
export const CHUNK_CHAR_LIMIT = 600_000;
export const MAX_FIRESTORE_CHUNKS = 240; // supports up to ~108 MB in chunked Firestore fallback

export const MAX_ASSET_BYTES = DEFAULT_MAX_UPLOAD_MEGABYTES * 1024 * 1024; // 25 MB default (raised from 3 MB)
export const MAX_ICON_BYTES = 2 * 1024 * 1024; // 2 MB for subject icons
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // 15 MB for study diagrams & images
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // 100 MB for video lessons
export const MAX_CLOUDINARY_DOC_BYTES = 50 * 1024 * 1024; // 50 MB default for Cloudinary PDFs & audio

const ALLOWED_MIME_MAP: Record<UploadAssetKind, readonly string[]> = {
  pdf: [
    'application/pdf',
    'application/x-pdf',
    'application/acrobat',
    'applications/pdf',
    'text/pdf',
    'application/octet-stream',
    'binary/octet-stream',
    'application/download',
    'application/force-download',
  ],
  docx: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/zip',
    'application/x-zip',
    'application/x-zip-compressed',
    'application/octet-stream',
  ],
  audio: [
    'audio/mpeg',
    'audio/mpeg3',
    'audio/x-mpeg-3',
    'audio/mp3',
    'audio/wav',
    'audio/x-wav',
    'audio/wave',
    'audio/ogg',
    'audio/opus',
    'audio/mp4',
    'audio/m4a',
    'audio/x-m4a',
    'audio/webm',
    'audio/aac',
    'audio/x-aac',
    'audio/flac',
    'audio/x-flac',
    'application/octet-stream',
  ],
  video: [
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/x-m4v',
    'video/x-matroska',
    'application/octet-stream',
  ],
  icon: [
    'image/png',
    'image/x-png',
    'image/jpeg',
    'image/pjpeg',
    'image/jpg',
    'image/webp',
    'image/gif',
    'application/octet-stream',
  ],
  image: [
    'image/png',
    'image/x-png',
    'image/jpeg',
    'image/pjpeg',
    'image/jpg',
    'image/webp',
    'image/gif',
    'application/octet-stream',
  ],
};

const ALLOWED_EXT_MAP: Record<UploadAssetKind, readonly string[]> = {
  pdf: ['.pdf'],
  docx: ['.docx'],
  audio: ['.mp3', '.wav', '.ogg', '.m4a', '.webm', '.aac', '.opus', '.flac'],
  video: ['.mp4', '.webm', '.mov', '.m4v', '.mkv'],
  icon: ['.png', '.jpg', '.jpeg', '.webp', '.gif'],
  image: ['.png', '.jpg', '.jpeg', '.webp', '.gif'],
};

export function normalizeConfiguredMaxMegabytes(raw?: number | null): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 1) {
    return DEFAULT_MAX_UPLOAD_MEGABYTES;
  }
  return Math.max(1, Math.min(MAX_CONFIGURABLE_UPLOAD_MEGABYTES, Math.round(raw)));
}

export function formatBytesLimitLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    const mb = bytes / (1024 * 1024);
    return Number.isInteger(mb) ? `${mb} MB` : `${mb.toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function normalizeMimeType(mimeType = ''): string {
  return mimeType.split(';')[0].trim().toLowerCase();
}

export function detectUploadAssetKind(
  fileName: string,
  mimeType = ''
): UploadAssetKind | null {
  const lower = fileName.trim().toLowerCase();
  if (ALLOWED_EXT_MAP.pdf.some((ext) => lower.endsWith(ext))) return 'pdf';
  if (ALLOWED_EXT_MAP.docx.some((ext) => lower.endsWith(ext))) return 'docx';
  if (ALLOWED_EXT_MAP.audio.some((ext) => lower.endsWith(ext))) return 'audio';
  if (ALLOWED_EXT_MAP.video.some((ext) => lower.endsWith(ext))) return 'video';
  if (ALLOWED_EXT_MAP.image.some((ext) => lower.endsWith(ext))) return 'image';

  const mime = normalizeMimeType(mimeType);
  if (mime === 'application/pdf' || mime === 'application/x-pdf') return 'pdf';
  if (mime.includes('wordprocessingml')) return 'docx';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  if (mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp' || mime === 'image/gif') {
    return 'image';
  }
  return null;
}

export function splitBase64IntoChunks(
  strippedBase64: string,
  chunkCharLimit = CHUNK_CHAR_LIMIT
): string[] {
  const clean = strippedBase64.trim();
  if (!clean) return [];
  const step = Math.max(4, chunkCharLimit - (chunkCharLimit % 4));
  const chunks: string[] = [];
  for (let i = 0; i < clean.length; i += step) {
    chunks.push(clean.slice(i, i + step));
  }
  return chunks;
}

export function hasMagicHeader(kind: UploadAssetKind, bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  if (kind === 'pdf') {
    // PDF spec permits %PDF- anywhere within the first 1024 bytes (e.g. after UTF-8 BOM or whitespace)
    const searchLimit = Math.min(bytes.length - 3, 1024);
    for (let i = 0; i < searchLimit; i += 1) {
      if (
        bytes[i] === 0x25 &&
        bytes[i + 1] === 0x50 &&
        bytes[i + 2] === 0x44 &&
        bytes[i + 3] === 0x46
      ) {
        return true;
      }
    }
    return false;
  }
  if (kind === 'docx') {
    return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04; // PK\x03\x04
  }
  if (kind === 'icon' || kind === 'image') {
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isGif =
      bytes.length >= 6 &&
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61;
    const isWebp =
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50;
    return isPng || isJpg || isGif || isWebp;
  }
  if (kind === 'video') {
    const isEbml = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    const isIsoBmff =
      bytes.length >= 8 &&
      ((bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) || // ftyp
        (bytes[4] === 0x6d && bytes[5] === 0x6f && bytes[6] === 0x6f && bytes[7] === 0x76) || // moov
        (bytes[4] === 0x6d && bytes[5] === 0x64 && bytes[6] === 0x61 && bytes[7] === 0x74) || // mdat
        (bytes[4] === 0x77 && bytes[5] === 0x69 && bytes[6] === 0x64 && bytes[7] === 0x65) || // wide
        (bytes[4] === 0x66 && bytes[5] === 0x72 && bytes[6] === 0x65 && bytes[7] === 0x65)); // free
    return isEbml || isIsoBmff;
  }
  // Audio: ID3, MPEG/ADTS sync (FF Ex / FF Fx), RIFF (WAV), OggS, fLaC, ftyp (M4A/MP4), EBML (WebM)
  const isId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
  const isMp3OrAdtsSync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
  const isRiff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  const isOgg = bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
  const isFlac = bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43;
  const isEbml = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  const isFtyp =
    bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  return isId3 || isMp3OrAdtsSync || isRiff || isOgg || isFlac || isEbml || isFtyp;
}

export function buildSecureStoragePath(
  kind: UploadAssetKind,
  assetId: string,
  sanitizedFileName: string
): string {
  const year = new Date().getUTCFullYear();
  const safeAsset = assetId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeName = sanitizedFileName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `uploads/${kind}/${year}/${safeAsset}-${safeName}`;
}

export function getMaxAllowedBytesForKind(
  kind: UploadAssetKind,
  cloudinaryEnabled = false,
  configuredMaxMegabytes?: number | null
): number {
  const hasExplicitConfig =
    typeof configuredMaxMegabytes === 'number' &&
    Number.isFinite(configuredMaxMegabytes) &&
    configuredMaxMegabytes >= 1;

  if (hasExplicitConfig) {
    const configuredBytes = normalizeConfiguredMaxMegabytes(configuredMaxMegabytes) * 1024 * 1024;
    if (kind === 'icon') return Math.min(5 * 1024 * 1024, configuredBytes);
    if (kind === 'image') return Math.min(25 * 1024 * 1024, configuredBytes);
    if (kind === 'video') {
      return cloudinaryEnabled
        ? Math.min(MAX_VIDEO_BYTES, Math.max(configuredBytes, 50 * 1024 * 1024))
        : configuredBytes;
    }
    return configuredBytes;
  }

  if (kind === 'icon') return MAX_ICON_BYTES;
  if (kind === 'image') return MAX_IMAGE_BYTES;
  if (kind === 'video') return cloudinaryEnabled ? MAX_VIDEO_BYTES : 50 * 1024 * 1024;
  if (cloudinaryEnabled && (kind === 'pdf' || kind === 'audio')) return MAX_CLOUDINARY_DOC_BYTES;
  return MAX_ASSET_BYTES;
}

export function validateUploadMetadata(params: {
  kind: UploadAssetKind;
  fileName: string;
  mimeType: string;
  byteSize: number;
  maxBytesOverride?: number;
}): { valid: boolean; reason?: string; sanitizedFileName?: string } {
  const cleanName = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 200);
  const lower = cleanName.toLowerCase();
  const allowedExts = ALLOWED_EXT_MAP[params.kind];
  if (!allowedExts || !allowedExts.some((ext) => lower.endsWith(ext))) {
    return {
      valid: false,
      reason: `Unsupported file extension for ${params.kind}. Allowed: ${(allowedExts ?? []).join(', ')}`,
    };
  }

  const maxLimit = params.maxBytesOverride ?? getMaxAllowedBytesForKind(params.kind, false);
  if (!Number.isFinite(params.byteSize) || params.byteSize <= 0 || params.byteSize > maxLimit) {
    return {
      valid: false,
      reason: `File size must be between 1 byte and ${formatBytesLimitLabel(maxLimit)}.`,
    };
  }

  const normalizedMime = normalizeMimeType(params.mimeType);
  if (normalizedMime && !ALLOWED_MIME_MAP[params.kind].includes(normalizedMime)) {
    return {
      valid: false,
      reason: `MIME type "${params.mimeType}" is not permitted for ${params.kind} uploads.`,
    };
  }

  return { valid: true, sanitizedFileName: cleanName };
}

export function validateUploadBuffer(params: {
  kind: UploadAssetKind;
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  maxBytesOverride?: number;
}): { valid: boolean; reason?: string; sanitizedFileName?: string } {
  const metaCheck = validateUploadMetadata({
    kind: params.kind,
    fileName: params.fileName,
    mimeType: params.mimeType,
    byteSize: params.bytes.byteLength,
    maxBytesOverride: params.maxBytesOverride,
  });
  if (!metaCheck.valid) return metaCheck;

  if (!hasMagicHeader(params.kind, params.bytes)) {
    return {
      valid: false,
      reason: `File signature does not match a valid ${params.kind.toUpperCase()} file.`,
    };
  }

  return metaCheck;
}

export function extractTextFromDocxXml(xml: string): string {
  // Replace paragraph and break tags with newlines, then strip remaining XML tags safely
  const withBreaks = xml
    .replace(/<\/w:p>/g, '\n\n')
    .replace(/<w:br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '');
  return withBreaks
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function safelyExtractDocxPlainText(bytes: Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new Error('Invalid DOCX document: word/document.xml missing.');
  }
  const xml = await docFile.async('string');
  return extractTextFromDocxXml(xml).slice(0, 60000);
}

/**
 * Parses imported PYQ text blocks (separated by "---" or "Q:" prefixes).
 * Always flags extracted questions as sourceType: 'document_import' and verificationStatus: 'pending_review',
 * ensuring unverified imported questions are NEVER automatically published.
 */
export function parsePyqImportCandidates(rawText: string): Array<
  Pick<
    PyqQuestion,
    'questionText' | 'answerText' | 'explanationText' | 'marks' | 'sourceType' | 'verificationStatus'
  > & { status: 'draft' }
> {
  const blocks = rawText
    .split(/\n-{3,}\n|\n(?=Q[:.)]\s)/i)
    .map((b) => b.trim())
    .filter((b) => b.length >= 5);

  return blocks.slice(0, 50).map((block) => {
    const qMatch = block.match(/^(?:Q[:.)]\s*)?([\s\S]*?)(?=\n(?:A|Ans|Answer)[:.)]|\n(?:Exp|Explanation)[:.)]|$)/i);
    const aMatch = block.match(/\n(?:A|Ans|Answer)[:.)]\s*([\s\S]*?)(?=\n(?:Exp|Explanation|Marks)[:.)]|$)/i);
    const eMatch = block.match(/\n(?:Exp|Explanation)[:.)]\s*([\s\S]*?)(?=\nMarks[:.)]|$)/i);
    const mMatch = block.match(/\nMarks[:.)]\s*(\d+)/i);

    const parsedMarks = mMatch ? Number(mMatch[1]) : 2;
    const marks = Number.isInteger(parsedMarks) && parsedMarks >= 1 && parsedMarks <= 100 ? parsedMarks : 2;

    return {
      questionText: (qMatch?.[1] ?? block).trim().slice(0, 8000),
      answerText: (aMatch?.[1] ?? '').trim().slice(0, 12000),
      explanationText: (eMatch?.[1] ?? '').trim().slice(0, 12000),
      marks,
      sourceType: 'document_import',
      verificationStatus: 'pending_review',
      status: 'draft',
    };
  });
}

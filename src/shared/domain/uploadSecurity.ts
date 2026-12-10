/**
 * Safe Document, Audio, and Subject Icon Upload Validation & Extraction
 * Prevents arbitrary executable/HTML uploads and safely extracts text from DOCX/import payloads.
 */

import JSZip from 'jszip';
import type { PyqQuestion, UploadAssetKind } from '../types/academic.ts';

export const MAX_ASSET_BYTES = 3 * 1024 * 1024; // 3 MB persisted safely in chunked storage
export const MAX_ICON_BYTES = 512 * 1024; // 512 KB for subject icons
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB for study diagrams & images
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB for video lessons
export const MAX_CLOUDINARY_DOC_BYTES = 25 * 1024 * 1024; // 25 MB for Cloudinary PDFs & audio

const ALLOWED_MIME_MAP: Record<UploadAssetKind, readonly string[]> = {
  pdf: ['application/pdf'],
  docx: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/zip',
    'application/octet-stream',
  ],
  audio: ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/webm'],
  video: ['video/mp4', 'video/webm', 'video/quicktime'],
  icon: ['image/png', 'image/jpeg', 'image/webp'],
  image: ['image/png', 'image/jpeg', 'image/webp'],
};

const ALLOWED_EXT_MAP: Record<UploadAssetKind, readonly string[]> = {
  pdf: ['.pdf'],
  docx: ['.docx'],
  audio: ['.mp3', '.wav', '.ogg', '.m4a', '.webm'],
  video: ['.mp4', '.webm', '.mov'],
  icon: ['.png', '.jpg', '.jpeg', '.webp'],
  image: ['.png', '.jpg', '.jpeg', '.webp'],
};

export function hasMagicHeader(kind: UploadAssetKind, bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  if (kind === 'pdf') {
    return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF
  }
  if (kind === 'docx') {
    return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04; // PK\x03\x04
  }
  if (kind === 'icon' || kind === 'image') {
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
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
    return isPng || isJpg || isWebp;
  }
  if (kind === 'video') {
    const isEbml = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    const isFtyp =
      bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
    return isEbml || isFtyp;
  }
  // Audio: ID3, MPEG frame sync (FF FB / FF F3 / FF F2), RIFF (WAV), OggS, ftyp (M4A), EBML (WebM)
  const isId3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
  const isMp3Sync = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
  const isRiff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  const isOgg = bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53;
  const isEbml = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
  const isFtyp =
    bytes.length >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
  return isId3 || isMp3Sync || isRiff || isOgg || isEbml || isFtyp;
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
  cloudinaryEnabled = false
): number {
  if (kind === 'icon') return MAX_ICON_BYTES;
  if (kind === 'image') return MAX_IMAGE_BYTES;
  if (kind === 'video') return cloudinaryEnabled ? MAX_VIDEO_BYTES : MAX_ASSET_BYTES;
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
      reason: `File size must be between 1 byte and ${Math.round(maxLimit / 1024)} KB.`,
    };
  }

  const normalizedMime = params.mimeType.trim().toLowerCase();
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

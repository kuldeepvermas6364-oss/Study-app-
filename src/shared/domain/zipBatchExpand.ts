import JSZip from 'jszip';

const MAX_FILES_PER_ZIP = 100;
const MAX_SINGLE_FILE_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 250 * 1024 * 1024;

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

export interface ZipExpandResult {
  files: File[];
  zipCount: number;
  extractedCount: number;
  warnings: string[];
}

export function isZipFile(file: Pick<File, 'name' | 'type'>): boolean {
  const name = (file.name || '').trim().toLowerCase();
  const type = (file.type || '').trim().toLowerCase();
  return (
    name.endsWith('.zip') ||
    type === 'application/zip' ||
    type === 'application/x-zip-compressed' ||
    type === 'application/x-zip'
  );
}

function getBaseFileName(entryPath: string): string {
  const normalized = entryPath.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  return (parts[parts.length - 1] ?? '').trim();
}

function inferMimeTypeFromFileName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot < 0) return 'application/octet-stream';
  const ext = fileName.slice(dot + 1).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function shouldSkipZipEntry(entryPath: string, isDir: boolean): boolean {
  if (isDir) return true;
  const normalized = entryPath.replace(/\\/g, '/');
  if (normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) return true;
  const baseName = getBaseFileName(normalized);
  if (!baseName || baseName.startsWith('.')) return true;
  if (baseName.toLowerCase() === 'thumbs.db' || baseName.toLowerCase() === 'desktop.ini') {
    return true;
  }
  if (baseName.toLowerCase().endsWith('.zip')) return true;
  return false;
}

/**
 * Expands any .zip archive inside a selected FileList into individual File objects
 * so users on Android pickers that force single-file selection (1/1) can still
 * batch-upload 15-20+ PDFs, DOCX notes, papers, or audio files in one tap.
 */
export async function expandSelectedFilesWithZip(
  fileList: FileList | File[] | null,
  options?: {
    maxFilesPerZip?: number;
    maxSingleFileBytes?: number;
    maxTotalUncompressedBytes?: number;
  }
): Promise<ZipExpandResult> {
  if (!fileList || fileList.length === 0) {
    return { files: [], zipCount: 0, extractedCount: 0, warnings: [] };
  }

  const maxFiles = options?.maxFilesPerZip ?? MAX_FILES_PER_ZIP;
  const maxSingleBytes = options?.maxSingleFileBytes ?? MAX_SINGLE_FILE_BYTES;
  const maxTotalBytes = options?.maxTotalUncompressedBytes ?? MAX_TOTAL_UNCOMPRESSED_BYTES;

  const inputFiles = Array.from(fileList);
  const output: File[] = [];
  const warnings: string[] = [];
  let zipCount = 0;
  let extractedCount = 0;

  for (const file of inputFiles) {
    if (!isZipFile(file)) {
      output.push(file);
      continue;
    }

    zipCount += 1;
    try {
      const buf = await file.arrayBuffer();
      const zip = await JSZip.loadAsync(buf);
      const candidateEntries = Object.values(zip.files)
        .filter((entry) => !shouldSkipZipEntry(entry.name, entry.dir))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

      if (candidateEntries.length === 0) {
        warnings.push(`"${file.name}" has no usable files inside.`);
        continue;
      }

      if (candidateEntries.length > maxFiles) {
        warnings.push(
          `"${file.name}" contains ${candidateEntries.length} files — extracted the first ${maxFiles}.`
        );
      }

      let totalBytes = 0;
      const slice = candidateEntries.slice(0, maxFiles);
      for (const entry of slice) {
        const bytes = await entry.async('uint8array');
        if (bytes.byteLength === 0) continue;
        if (bytes.byteLength > maxSingleBytes) {
          warnings.push(
            `Skipped "${getBaseFileName(entry.name)}" from "${file.name}" (exceeds ${Math.round(
              maxSingleBytes / (1024 * 1024)
            )} MB).`
          );
          continue;
        }
        if (totalBytes + bytes.byteLength > maxTotalBytes) {
          warnings.push(
            `Stopped extracting "${file.name}" after reaching the ${Math.round(
              maxTotalBytes / (1024 * 1024)
            )} MB safety limit.`
          );
          break;
        }
        totalBytes += bytes.byteLength;
        const baseName = getBaseFileName(entry.name);
        const mimeType = inferMimeTypeFromFileName(baseName);
        const copiedBuffer = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(copiedBuffer).set(bytes);
        output.push(new File([copiedBuffer], baseName, { type: mimeType }));
        extractedCount += 1;
      }
    } catch {
      warnings.push(`Could not read ZIP archive "${file.name}". Please ensure it is a valid .zip file.`);
    }
  }

  return { files: output, zipCount, extractedCount, warnings };
}

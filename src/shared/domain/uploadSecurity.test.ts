import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  DEFAULT_MAX_UPLOAD_MEGABYTES,
  MAX_ASSET_BYTES,
  MAX_CONFIGURABLE_UPLOAD_MEGABYTES,
  detectUploadAssetKind,
  extractTextFromDocxXml,
  getMaxAllowedBytesForKind,
  parsePyqImportCandidates,
  safelyExtractDocxPlainText,
  splitBase64IntoChunks,
  validateUploadBuffer,
  validateUploadMetadata,
} from './uploadSecurity.ts';

test('validates PDF, PNG icon, and rejects mismatched executable headers', () => {
  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  const pdfResult = validateUploadBuffer({
    kind: 'pdf',
    fileName: 'physics-notes.pdf',
    mimeType: 'application/pdf',
    bytes: pdfBytes,
  });
  assert.equal(pdfResult.valid, true);

  // Android file pickers often report application/octet-stream or parameterized MIME, and some PDFs have leading UTF-8 BOM
  const bomPdfBytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
  const androidPdfResult = validateUploadBuffer({
    kind: 'pdf',
    fileName: 'notes-whatsapp.pdf',
    mimeType: 'application/octet-stream; charset=binary',
    bytes: bomPdfBytes,
  });
  assert.equal(androidPdfResult.valid, true);

  const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00]);
  assert.equal(
    validateUploadBuffer({
      kind: 'image',
      fileName: 'diagram.gif',
      mimeType: 'image/gif',
      bytes: gifBytes,
    }).valid,
    true
  );

  const flacBytes = new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0x00, 0x00, 0x00, 0x22]);
  assert.equal(
    validateUploadBuffer({
      kind: 'audio',
      fileName: 'lecture.flac',
      mimeType: 'audio/flac',
      bytes: flacBytes,
    }).valid,
    true
  );

  const fakeHtmlAsPdf = new TextEncoder().encode('<script>alert(1)</script>');
  const rejected = validateUploadBuffer({
    kind: 'pdf',
    fileName: 'malicious.pdf',
    mimeType: 'application/pdf',
    bytes: fakeHtmlAsPdf,
  });
  assert.equal(rejected.valid, false);

  const rejectedSvgIcon = validateUploadBuffer({
    kind: 'icon',
    fileName: 'icon.svg',
    mimeType: 'image/svg+xml',
    bytes: new TextEncoder().encode('<svg onload="alert(1)"></svg>'),
  });
  assert.equal(rejectedSvgIcon.valid, false);
});

test('supports uploads larger than 3 MB and respects configurable MB limit up to 100 MB', () => {
  assert.ok(DEFAULT_MAX_UPLOAD_MEGABYTES >= 25);
  assert.ok(MAX_ASSET_BYTES >= 25 * 1024 * 1024);
  assert.equal(MAX_CONFIGURABLE_UPLOAD_MEGABYTES, 100);

  // 15 MB PDF must pass without Cloudinary using raised default limit
  const meta15Mb = validateUploadMetadata({
    kind: 'pdf',
    fileName: 'ncert-class12-physics-full.pdf',
    mimeType: 'application/pdf',
    byteSize: 15 * 1024 * 1024,
    maxBytesOverride: getMaxAllowedBytesForKind('pdf', false),
  });
  assert.equal(meta15Mb.valid, true);

  // 60 MB PDF passes when admin configures 80 MB limit
  const meta60Mb = validateUploadMetadata({
    kind: 'pdf',
    fileName: 'complete-reference-book.pdf',
    mimeType: 'application/pdf',
    byteSize: 60 * 1024 * 1024,
    maxBytesOverride: getMaxAllowedBytesForKind('pdf', false, 80),
  });
  assert.equal(meta60Mb.valid, true);

  // 90 MB rejected when configured limit is 80 MB
  const metaOver = validateUploadMetadata({
    kind: 'pdf',
    fileName: 'too-large.pdf',
    mimeType: 'application/pdf',
    byteSize: 90 * 1024 * 1024,
    maxBytesOverride: getMaxAllowedBytesForKind('pdf', false, 80),
  });
  assert.equal(metaOver.valid, false);
  assert.ok(metaOver.reason?.includes('80 MB'));
});

test('auto-detects asset kind for batch uploads and splits base64 cleanly along 4-char boundaries', () => {
  assert.equal(detectUploadAssetKind('chapter-1.pdf'), 'pdf');
  assert.equal(detectUploadAssetKind('notes.DOCX'), 'docx');
  assert.equal(detectUploadAssetKind('lecture.mp3'), 'audio');
  assert.equal(detectUploadAssetKind('video-01.mp4'), 'video');
  assert.equal(detectUploadAssetKind('diagram.png'), 'image');
  assert.equal(detectUploadAssetKind('script.exe'), null);

  const raw = 'ABCD'.repeat(50); // 200 chars
  const chunks = splitBase64IntoChunks(raw, 65); // aligns to 64
  assert.equal(chunks.length, 4);
  assert.equal(chunks[0].length, 64);
  assert.equal(chunks.join(''), raw);
});

test('extracts plain text cleanly from DOCX zip archive', async () => {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    '<w:document><w:body><w:p><w:r><w:t>Chapter 1: Electrostatics &amp; Gauss Law</w:t></w:r></w:p><w:p><w:r><w:t>Electric flux equals enclosed charge divided by epsilon zero.</w:t></w:r></w:p></w:body></w:document>'
  );
  const docxBytes = await zip.generateAsync({ type: 'uint8array' });

  const validation = validateUploadBuffer({
    kind: 'docx',
    fileName: 'electrostatics.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes: docxBytes,
  });
  assert.equal(validation.valid, true);

  const extracted = await safelyExtractDocxPlainText(docxBytes);
  assert.ok(extracted.includes('Chapter 1: Electrostatics & Gauss Law'));
  assert.ok(extracted.includes('Electric flux equals enclosed charge'));
  assert.equal(extractTextFromDocxXml('<w:p><w:t>Hi &lt;script&gt;</w:t></w:p>'), 'Hi <script>');
});

test('parses imported PYQ text as unverified drafts only', () => {
  const candidates = parsePyqImportCandidates(`
Q: Define electric dipole moment.
Ans: Product of magnitude of either charge and distance between them.
Exp: Vector quantity directed from -q to +q.
Marks: 2
---
Q: State Ohm's law.
Ans: V = IR at constant temperature.
Marks: 3
  `);

  assert.equal(candidates.length, 2);
  assert.equal(candidates[0].verificationStatus, 'pending_review');
  assert.equal(candidates[0].status, 'draft');
  assert.equal(candidates[0].marks, 2);
  assert.equal(candidates[1].marks, 3);
});

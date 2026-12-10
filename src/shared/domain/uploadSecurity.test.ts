import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {
  extractTextFromDocxXml,
  parsePyqImportCandidates,
  safelyExtractDocxPlainText,
  validateUploadBuffer,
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

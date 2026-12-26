import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import { expandSelectedFilesWithZip, isZipFile } from './zipBatchExpand.ts';

test('isZipFile detects zip archives by extension or MIME type', () => {
  assert.equal(isZipFile({ name: 'papers.zip', type: '' }), true);
  assert.equal(isZipFile({ name: 'PAPERS.ZIP', type: 'application/octet-stream' }), true);
  assert.equal(isZipFile({ name: 'bundle', type: 'application/zip' }), true);
  assert.equal(isZipFile({ name: 'bundle.pdf', type: 'application/pdf' }), false);
  assert.equal(isZipFile({ name: 'notes.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), false);
});

test('expandSelectedFilesWithZip extracts PDFs/DOCX, preserves regular files, and skips junk entries', async () => {
  const zip = new JSZip();
  zip.file('Hindi/paper_2.pdf', new TextEncoder().encode('%PDF-1.4 fake2'));
  zip.file('Hindi/paper_10.pdf', new TextEncoder().encode('%PDF-1.4 fake10'));
  zip.file('Hindi/notes.docx', new TextEncoder().encode('PK\x03\x04fake'));
  zip.file('__MACOSX/._paper_2.pdf', new TextEncoder().encode('junk'));
  zip.file('Hindi/.DS_Store', new TextEncoder().encode('junk'));
  zip.file('nested.zip', new TextEncoder().encode('nested'));
  zip.file('empty.pdf', new Uint8Array(0));
  const zipBytes = await zip.generateAsync({ type: 'arraybuffer' });

  const zipFile = new File([zipBytes], 'hindi_papers.zip', { type: 'application/zip' });
  const directPdf = new File([new TextEncoder().encode('%PDF-1.4 direct')], 'direct.pdf', {
    type: 'application/pdf',
  });

  const res = await expandSelectedFilesWithZip([zipFile, directPdf]);
  assert.equal(res.zipCount, 1);
  assert.equal(res.extractedCount, 3);
  assert.equal(res.warnings.length, 0);
  assert.deepEqual(
    res.files.map((f) => f.name),
    ['notes.docx', 'paper_2.pdf', 'paper_10.pdf', 'direct.pdf']
  );
  assert.equal(res.files[1].type, 'application/pdf');
  assert.equal(res.files[0].type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
});

test('expandSelectedFilesWithZip warns cleanly on invalid ZIP and enforces maxFilesPerZip', async () => {
  const badZip = new File([new TextEncoder().encode('not-a-zip')], 'broken.zip', { type: 'application/zip' });
  const badRes = await expandSelectedFilesWithZip([badZip]);
  assert.equal(badRes.files.length, 0);
  assert.equal(badRes.warnings.length, 1);

  const zip = new JSZip();
  for (let i = 1; i <= 5; i += 1) {
    zip.file(`doc_${i}.pdf`, new TextEncoder().encode(`%PDF-1.4 ${i}`));
  }
  const zipBytes = await zip.generateAsync({ type: 'arraybuffer' });
  const okZip = new File([zipBytes], 'many.zip', { type: 'application/zip' });
  const capped = await expandSelectedFilesWithZip([okZip], { maxFilesPerZip: 3 });
  assert.equal(capped.extractedCount, 3);
  assert.equal(capped.warnings.length, 1);
});

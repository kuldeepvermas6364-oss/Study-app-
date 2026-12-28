import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  __setPdfErrorStorePathForTests,
  deletePdfErrorAlert,
  enrichPdfErrorMetadata,
  listPdfErrorAlerts,
  recordPdfErrorAlert,
  resolveAlertsForAsset,
  resolvePdfErrorAlert,
} from './pdfErrorStore.ts';

test('pdfErrorStore deduplicates repeated failures, enriches metadata, resolves, and deletes', () => {
  const tmpFile = path.join(os.tmpdir(), `vidyasetu-pdf-err-test-${Date.now()}.json`);
  __setPdfErrorStorePathForTests(tmpFile);
  try {
    const first = recordPdfErrorAlert({
      assetId: 'ast-missing-301',
      code: 'ASSET_NOT_FOUND',
      message: 'Asset not found.',
      httpStatus: 404,
      reportedBy: 'server',
    });
    assert.equal(first.hitCount, 1);
    assert.equal(first.status, 'open');

    // Second hit increments count instead of duplicating
    const second = recordPdfErrorAlert({
      assetId: 'ast-missing-301',
      code: 'ASSET_NOT_FOUND',
      message: 'Asset not found.',
      title: 'UP Board Class 12 Hindi 2025 301 HA',
      httpStatus: 404,
      reportedBy: 'client',
    });
    assert.equal(second.id, first.id);
    assert.equal(second.hitCount, 2);
    assert.equal(second.title, 'UP Board Class 12 Hindi 2025 301 HA');

    // Metadata enrichment fills sourceType & recordId
    enrichPdfErrorMetadata('ast-missing-301', {
      sourceType: 'question_paper',
      recordId: 'paper-301-ha',
    });
    const list1 = listPdfErrorAlerts('open');
    assert.equal(list1.alerts.length, 1);
    assert.equal(list1.alerts[0].sourceType, 'question_paper');
    assert.equal(list1.alerts[0].recordId, 'paper-301-ha');
    assert.equal(list1.summary.openCount, 1);
    assert.equal(list1.summary.totalHits, 2);

    // Resolve alert
    resolvePdfErrorAlert(first.id, 'admin-1', 'Replaced PDF');
    const list2 = listPdfErrorAlerts('open');
    assert.equal(list2.summary.openCount, 0);
    assert.equal(list2.summary.resolvedCount, 1);

    // Re-open on new failure
    recordPdfErrorAlert({
      assetId: 'ast-missing-301',
      code: 'ASSET_NOT_FOUND',
      message: 'Still missing',
      reportedBy: 'server',
    });
    assert.equal(listPdfErrorAlerts('open').summary.openCount, 1);

    // Bulk resolve by asset
    const bulkCount = resolveAlertsForAsset('ast-missing-301', 'admin-1', 'Synced');
    assert.equal(bulkCount, 1);
    assert.equal(listPdfErrorAlerts('open').summary.openCount, 0);

    // Delete alert
    assert.equal(deletePdfErrorAlert(first.id), true);
    assert.equal(listPdfErrorAlerts('all').alerts.length, 0);
  } finally {
    __setPdfErrorStorePathForTests(null);
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractErrorMessageFromBody,
  looksLikeHtmlDocument,
  readSafeJsonResponse,
  safeParseJsonText,
} from './jsonResponse.ts';

test('detects HTML responses cleanly and refuses raw JSON SyntaxError', () => {
  assert.equal(looksLikeHtmlDocument('<!doctype html><html></html>', 'text/html'), true);
  assert.equal(looksLikeHtmlDocument('   <!DOCTYPE html><body>Not Found</body>'), true);
  assert.equal(looksLikeHtmlDocument('{"ok":true}', 'application/json'), false);

  const htmlResult = safeParseJsonText(
    '<!doctype html><html lang="en"><head></head><body>SPA</body></html>',
    'text/html; charset=utf-8',
    'Cloudinary signature'
  );
  assert.equal(htmlResult.ok, false);
  assert.equal(htmlResult.isHtml, true);
  assert.equal(htmlResult.data, null);
  assert.match(htmlResult.errorMessage ?? '', /HTML page instead of JSON/);
});

test('parses valid JSON and handles empty or malformed non-HTML responses gracefully', async () => {
  const okRes = new Response(JSON.stringify({ assetId: 'ast_1', ok: true }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const parsed = await readSafeJsonResponse<{ assetId: string; ok: boolean }>(okRes, 'Upload');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.isHtml, false);
  assert.equal(parsed.data?.assetId, 'ast_1');

  const htmlRes = new Response('<!doctype html><html><body>Fallback</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  });
  const parsedHtml = await readSafeJsonResponse(htmlRes, 'Upload signature');
  assert.equal(parsedHtml.ok, false);
  assert.equal(parsedHtml.isHtml, true);
  assert.match(parsedHtml.errorMessage ?? '', /Upload signature/);

  const badJson = safeParseJsonText('{broken', 'application/json', 'Asset upload');
  assert.equal(badJson.ok, false);
  assert.equal(badJson.isHtml, false);
  assert.match(badJson.errorMessage ?? '', /invalid non-JSON response/i);
});

test('extracts nested error messages cleanly', () => {
  assert.equal(extractErrorMessageFromBody({ error: 'File too large' }, 'Fallback'), 'File too large');
  assert.equal(
    extractErrorMessageFromBody({ error: { message: 'Invalid signature' } }, 'Fallback'),
    'Invalid signature'
  );
  assert.equal(extractErrorMessageFromBody({ message: 'Forbidden' }, 'Fallback'), 'Forbidden');
  assert.equal(extractErrorMessageFromBody(null, 'Fallback'), 'Fallback');
});

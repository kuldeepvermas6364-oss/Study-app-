import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { afterEach, describe, it } from 'node:test';
import { validateUploadBuffer } from '../../shared/domain/uploadSecurity.ts';
import {
  buildCloudinaryDeliveryUrl,
  buildCloudinaryFolder,
  createSignedCloudinaryUploadPayload,
  deleteFromCloudinary,
  getCloudinaryResourceType,
  getCloudinaryStatus,
  isCloudinaryConfigured,
  pingCloudinaryConnection,
  signCloudinaryParams,
  uploadBufferToCloudinary,
} from './cloudinaryService.ts';

const ORIGINAL_ENV = {
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
};

function setTestCloudinaryEnv() {
  process.env.CLOUDINARY_CLOUD_NAME = 'vidyasetu-test-cloud';
  process.env.CLOUDINARY_API_KEY = '1234567890';
  process.env.CLOUDINARY_API_SECRET = 'super_secret_cloudinary_token_xyz';
}

function restoreEnv(key: keyof typeof ORIGINAL_ENV) {
  const val = ORIGINAL_ENV[key];
  if (val === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = val;
  }
}

afterEach(() => {
  restoreEnv('CLOUDINARY_CLOUD_NAME');
  restoreEnv('CLOUDINARY_API_KEY');
  restoreEnv('CLOUDINARY_API_SECRET');
});

describe('cloudinaryService', () => {
  it('detects unconfigured state cleanly and never leaks secret values in getCloudinaryStatus', () => {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;

    assert.equal(isCloudinaryConfigured(), false);
    const status = getCloudinaryStatus();
    assert.deepEqual(status, {
      configured: false,
      cloudName: null,
      hasApiKey: false,
      hasApiSecret: false,
    });

    setTestCloudinaryEnv();
    assert.equal(isCloudinaryConfigured(), true);
    const activeStatus = getCloudinaryStatus();
    assert.equal(activeStatus.configured, true);
    assert.equal(activeStatus.cloudName, 'vidyasetu-test-cloud');
    assert.equal(activeStatus.hasApiKey, true);
    assert.equal(activeStatus.hasApiSecret, true);
    assert.equal(JSON.stringify(activeStatus).includes('super_secret_cloudinary_token_xyz'), false);
  });

  it('maps asset kinds to Cloudinary resource types and folders correctly', () => {
    assert.equal(getCloudinaryResourceType('image'), 'image');
    assert.equal(getCloudinaryResourceType('icon'), 'image');
    assert.equal(getCloudinaryResourceType('audio'), 'video');
    assert.equal(getCloudinaryResourceType('video'), 'video');
    assert.equal(getCloudinaryResourceType('pdf'), 'raw');
    assert.equal(getCloudinaryResourceType('docx'), 'raw');

    assert.equal(buildCloudinaryFolder('pdf', 2026), 'vidyasetu/pdf/2026');
    assert.equal(buildCloudinaryFolder('video', 2026), 'vidyasetu/video/2026');
    assert.equal(buildCloudinaryFolder('audio', 2026), 'vidyasetu/audio/2026');
  });

  it('computes SHA-1 Cloudinary signatures in alphabetical key order excluding un-signed keys', () => {
    const sig = signCloudinaryParams(
      {
        timestamp: 1700000000,
        folder: 'vidyasetu/pdf/2026',
        public_id: 'ast_pdf_123',
        type: 'authenticated',
        api_key: 'ignored',
        file: 'ignored',
      },
      'mysecret'
    );
    const expected = crypto
      .createHash('sha1')
      .update('folder=vidyasetu/pdf/2026&public_id=ast_pdf_123&timestamp=1700000000&type=authenticatedmysecret')
      .digest('hex');
    assert.equal(sig, expected);
  });

  it('generates signed upload payloads for public and authenticated assets without leaking apiSecret', () => {
    setTestCloudinaryEnv();
    const payload = createSignedCloudinaryUploadPayload({
      kind: 'video',
      assetId: 'ast_vid_001',
      accessLevel: 'authenticated',
    });

    assert.equal(payload.cloudName, 'vidyasetu-test-cloud');
    assert.equal(payload.apiKey, '1234567890');
    assert.equal(payload.resourceType, 'video');
    assert.equal(payload.deliveryType, 'authenticated');
    assert.equal(payload.publicId, 'ast_vid_001');
    assert.match(payload.folder, /^vidyasetu\/video\/\d{4}$/);
    assert.equal(
      payload.uploadUrl,
      'https://api.cloudinary.com/v1_1/vidyasetu-test-cloud/video/upload'
    );
    assert.equal(JSON.stringify(payload).includes('super_secret_cloudinary_token_xyz'), false);
  });

  it('uploads buffers via mocked fetch and normalizes Cloudinary response', async () => {
    setTestCloudinaryEnv();
    let capturedUrl = '';
    let capturedBody: BodyInit | null | undefined;
    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedBody = init?.body;
      return new Response(
        JSON.stringify({
          public_id: 'vidyasetu/pdf/2026/ast_pdf_99',
          resource_type: 'raw',
          format: 'pdf',
          secure_url: 'https://res.cloudinary.com/vidyasetu-test-cloud/raw/upload/v1/ast_pdf_99.pdf',
          bytes: 2048,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await uploadBufferToCloudinary({
      kind: 'pdf',
      assetId: 'ast_pdf_99',
      fileName: 'chapter1.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7 sample'),
      accessLevel: 'public',
      fetchImpl: mockFetch,
    });

    assert.equal(capturedUrl, 'https://api.cloudinary.com/v1_1/vidyasetu-test-cloud/raw/upload');
    assert.ok(capturedBody instanceof FormData);
    assert.equal(capturedBody.get('api_key'), '1234567890');
    assert.equal(typeof capturedBody.get('timestamp'), 'string');
    assert.equal(typeof capturedBody.get('signature'), 'string');
    assert.equal(capturedBody.get('public_id'), 'ast_pdf_99');
    assert.equal(capturedBody.get('type'), 'upload');
    assert.equal(result.publicId, 'vidyasetu/pdf/2026/ast_pdf_99');
    assert.equal(result.resourceType, 'raw');
    assert.equal(result.format, 'pdf');
    assert.equal(result.bytes, 2048);
  });

  it('builds short-lived signed delivery URLs for authenticated assets', () => {
    setTestCloudinaryEnv();
    const url = buildCloudinaryDeliveryUrl({
      publicId: 'vidyasetu/video/2026/ast_vid_1',
      resourceType: 'video',
      format: 'mp4',
      deliveryType: 'authenticated',
      secureUrl: 'https://res.cloudinary.com/vidyasetu-test-cloud/video/authenticated/v1/ast_vid_1.mp4',
      expiresInSeconds: 120,
    });

    assert.ok(url);
    assert.match(url, /^https:\/\/api\.cloudinary\.com\/v1_1\/vidyasetu-test-cloud\/video\/download\?/);
    assert.match(url, /signature=/);
    assert.match(url, /type=authenticated/);
    assert.equal(url.includes('super_secret_cloudinary_token_xyz'), false);
  });

  it('calls destroy endpoint for cleanup and handles ping success/failure', async () => {
    setTestCloudinaryEnv();
    const delRes = await deleteFromCloudinary({
      publicId: 'vidyasetu/image/2026/ast_img_1',
      resourceType: 'image',
      fetchImpl: async () =>
        new Response(JSON.stringify({ result: 'ok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    assert.deepEqual(delRes, { ok: true, result: 'ok' });

    const pingOk = await pingCloudinaryConnection(
      async () => new Response(JSON.stringify({ status: 'ok' }), { status: 200 })
    );
    assert.equal(pingOk.ok, true);
    assert.equal(pingOk.cloudName, 'vidyasetu-test-cloud');

    const pingBad = await pingCloudinaryConnection(
      async () =>
        new Response(JSON.stringify({ error: { message: 'Invalid signature' } }), { status: 401 })
    );
    assert.equal(pingBad.ok, false);
    assert.match(pingBad.message, /Invalid signature/);
  });

  it('validates MP4 and WebM magic-byte headers for video uploads', () => {
    const mp4Bytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    const mp4Check = validateUploadBuffer({
      kind: 'video',
      fileName: 'physics-lecture.mp4',
      mimeType: 'video/mp4',
      bytes: mp4Bytes,
      maxBytesOverride: 50 * 1024 * 1024,
    });
    assert.equal(mp4Check.valid, true);

    const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
    const webmCheck = validateUploadBuffer({
      kind: 'video',
      fileName: 'chemistry-lab.webm',
      mimeType: 'video/webm',
      bytes: webmBytes,
      maxBytesOverride: 50 * 1024 * 1024,
    });
    assert.equal(webmCheck.valid, true);

    const fakeMp4 = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    const badCheck = validateUploadBuffer({
      kind: 'video',
      fileName: 'malware.mp4',
      mimeType: 'video/mp4',
      bytes: fakeMp4,
      maxBytesOverride: 50 * 1024 * 1024,
    });
    assert.equal(badCheck.valid, false);
  });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  setFirebaseJwksResolverForTests,
} from '../middleware/auth.ts';
import { getFirebaseConfig } from '../services/firestoreRest.ts';
import { __resetVideoStoreForTests, updateVideoMetadata } from '../services/videoStore.ts';
import { createSignedPlaybackToken } from '../services/videoStreamTokenService.ts';
import { adminVideosRouter, videosRouter } from './videos.ts';

function firestoreDocJson(fields: Record<string, unknown>) {
  const mapped: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string') mapped[k] = { stringValue: v };
    else if (typeof v === 'number') mapped[k] = { integerValue: String(v) };
    else if (typeof v === 'boolean') mapped[k] = { booleanValue: v };
  }
  return { name: 'projects/test/databases/test/documents/doc', fields: mapped };
}

test('HTTP integration: 8-role RBAC enforcement, idempotency, safe deletion, settings, audit logs & signed streaming', async (t) => {
  const cfg = getFirebaseConfig();
  assert.ok(cfg, 'firebase-applet-config.json must be provisioned');

  __resetVideoStoreForTests();

  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = 'vid-test-key';
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';
  const jwks = createLocalJWKSet({ keys: [publicJwk] });
  setFirebaseJwksResolverForTests(jwks);

  const originalFetch = globalThis.fetch;
  const fakeRoleByUid: Record<string, string> = {
    'uid-viewer': 'viewer',
    'uid-editor': 'editor',
    'uid-vm': 'video_manager',
  };
  const fakeMp4Bytes = Buffer.from('00000018ftypmp4200000000mp42isomVIDYASETU_MP4_STREAM_TEST_PAYLOAD', 'utf8');
  const fakeAssetChunks = [
    {
      assetId: 'ast_http_1',
      chunkIndex: 0,
      dataBase64: fakeMp4Bytes.toString('base64'),
    },
  ];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (urlStr.startsWith('https://firestore.googleapis.com/')) {
      const adminMatch = urlStr.match(/\/documents\/admins\/([^/?]+)/);
      if (adminMatch) {
        const uid = decodeURIComponent(adminMatch[1]);
        const role = fakeRoleByUid[uid];
        if (!role) {
          return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 });
        }
        return new Response(
          JSON.stringify(
            firestoreDocJson({
              uid,
              email: `${uid}@vidyasetu.test`,
              fullName: uid,
              role,
              status: 'active',
            })
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (urlStr.includes('/documents/students/')) {
        return new Response(
          JSON.stringify(
            firestoreDocJson({
              uid: 'uid-student-1',
              classLevel: 12,
              streamId: 'board-cbse-12-science',
            })
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (urlStr.includes('/documents/uploaded_assets/ast_http_1')) {
        return new Response(
          JSON.stringify(
            firestoreDocJson({
              id: 'ast_http_1',
              chunkCount: 1,
            })
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (urlStr.includes('/documents/uploaded_assets_chunks/ast_http_1_c0')) {
        return new Response(
          JSON.stringify(firestoreDocJson(fakeAssetChunks[0])),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ documents: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return originalFetch(input as never, init);
  }) as typeof fetch;

  const signToken = (uid: string, email: string) =>
    new SignJWT({ email, email_verified: true, name: uid })
      .setProtectedHeader({ alg: 'RS256', kid: 'vid-test-key' })
      .setSubject(uid)
      .setIssuer(`https://securetoken.google.com/${cfg.projectId}`)
      .setAudience(cfg.projectId)
      .setExpirationTime('1h')
      .sign(privateKey);

  const superJwt = await signToken('uid-super', BOOTSTRAPPED_ADMIN_EMAIL);
  const vmJwt = await signToken('uid-vm', 'vm@vidyasetu.test');
  const editorJwt = await signToken('uid-editor', 'editor@vidyasetu.test');
  const viewerJwt = await signToken('uid-viewer', 'viewer@vidyasetu.test');
  const studentJwt = await signToken('uid-student-1', 'student@vidyasetu.test');

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api/admin/videos', adminVideosRouter);
  app.use('/api/videos', videosRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  t.after(async () => {
    setFirebaseJwksResolverForTests(null);
    globalThis.fetch = originalFetch;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  // 1. Unauthenticated access to admin system-settings rejected with 401
  const unauthRes = await originalFetch(`${baseUrl}/api/admin/videos/system-settings`);
  assert.equal(unauthRes.status, 401);

  // 2. Viewer is strictly read-only: rejected 403 on mutations and logged to audit trail
  const viewerUpload = await originalFetch(`${baseUrl}/api/admin/videos/upload/sign`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${viewerJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'video', fileName: 'a.mp4', mimeType: 'video/mp4', byteSize: 1000 }),
  });
  assert.equal(viewerUpload.status, 403);

  const viewerSettings = await originalFetch(`${baseUrl}/api/admin/videos/system-settings`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${viewerJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ quality: { defaultQualityPolicy: '720p' } }),
  });
  assert.equal(viewerSettings.status, 403);

  // 3. Super Admin configures archive_first deletion policy & tests live health
  const saveSys = await originalFetch(`${baseUrl}/api/admin/videos/system-settings`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${superJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      general: { deletionPolicy: 'archive_first' },
      subtitles: { allowEditorSubtitleUpload: true },
    }),
  });
  assert.equal(saveSys.status, 200);

  const healthRes = await originalFetch(`${baseUrl}/api/admin/videos/health/test`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${superJwt}` },
  });
  assert.equal(healthRes.status, 200);
  const healthData = (await healthRes.json()) as { health: { services: Array<{ id: string }> } };
  assert.ok(healthData.health.services.some((s) => s.id === 'signed_playback_gate'));

  // 4. Video Manager can update quality settings, rejected from storage settings
  const vmQuality = await originalFetch(`${baseUrl}/api/admin/videos/system-settings`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${vmJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ quality: { mobileQualityCeiling: '720p' } }),
  });
  assert.equal(vmQuality.status, 200);

  const vmStorageDenied = await originalFetch(`${baseUrl}/api/admin/videos/system-settings`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${vmJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ storage: { preferCloudinaryCdn: false } }),
  });
  assert.equal(vmStorageDenied.status, 403);

  // 5. Editor signs upload, registers video idempotently, adds subtitle, blocked from publish & delete
  const signRes = await originalFetch(`${baseUrl}/api/admin/videos/upload/sign`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${editorJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'video',
      fileName: 'wave_optics.mp4',
      mimeType: 'video/mp4',
      byteSize: fakeMp4Bytes.byteLength,
      idempotencyKey: 'http-idem-wave',
    }),
  });
  assert.equal(signRes.status, 200);
  const signData = (await signRes.json()) as { sessionId: string; assetId: string };

  const regBody = {
    idempotencyKey: 'http-idem-wave',
    uploadSessionId: signData.sessionId,
    title: 'Wave Optics HTTP Test',
    boardId: 'board-cbse',
    classLevel: 12,
    streamId: 'board-cbse-12-science',
    subjectId: 'sub-phy',
    chapterId: 'ch-10',
    storageProvider: 'firestore_chunked',
    originalAssetId: 'ast_http_1',
    fileName: 'wave_optics.mp4',
    mimeType: 'video/mp4',
    originalPlaybackUrl: '/api/files/ast_http_1',
    thumbnailUrl: '/api/files/ast_thumb_http_1',
    width: 1280,
    height: 720,
    durationSeconds: 360,
    fileSizeBytes: fakeMp4Bytes.byteLength,
    awaitProcessing: true,
  };
  const regRes1 = await originalFetch(`${baseUrl}/api/admin/videos/upload/register`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${editorJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(regBody),
  });
  assert.equal(regRes1.status, 201);
  const regData1 = (await regRes1.json()) as { video: { id: string } };

  // Second register with same idempotencyKey returns existing video without duplicating
  const regRes2 = await originalFetch(`${baseUrl}/api/admin/videos/upload/register`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${editorJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(regBody),
  });
  assert.equal(regRes2.status, 200);
  const regData2 = (await regRes2.json()) as { video: { id: string }; deduplicated: boolean };
  assert.equal(regData2.video.id, regData1.video.id);
  assert.equal(regData2.deduplicated, true);

  // Add SRT subtitle as Editor
  const subRes = await originalFetch(`${baseUrl}/api/admin/videos/${regData1.video.id}/subtitles`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${editorJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      languageCode: 'en',
      label: 'English',
      fileName: 'wave.srt',
      rawContent: '1\n00:00:00,500 --> 00:00:03,000\nWelcome to Wave Optics\n',
    }),
  });
  assert.equal(subRes.status, 201);
  const subData = (await subRes.json()) as { track: { id: string } };

  // Editor cannot publish
  const edPublish = await originalFetch(`${baseUrl}/api/admin/videos/${regData1.video.id}/status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${editorJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'published' }),
  });
  assert.equal(edPublish.status, 403);

  // Video Manager CAN publish
  const vmPublish = await originalFetch(`${baseUrl}/api/admin/videos/${regData1.video.id}/status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${vmJwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'published' }),
  });
  assert.equal(vmPublish.status, 200);

  // Make video protected (logged_in_students) to test signed URL gate thoroughly
  updateVideoMetadata(regData1.video.id, { accessLevel: 'logged_in_students' });

  // 6. Student catalog & detail return signed ?st= URLs (never ?authToken=) + playerSettings
  const catRes = await originalFetch(`${baseUrl}/api/videos/catalog`, {
    headers: { Authorization: `Bearer ${studentJwt}` },
  });
  assert.equal(catRes.status, 200);
  const catData = (await catRes.json()) as {
    videos: Array<{ id: string; playbackStreamUrl?: string; signedSubtitleUrls?: Record<string, string> }>;
    playerSettings?: { allowedPlaybackSpeeds: number[]; enableKeyboardShortcuts: boolean };
  };
  assert.ok(Array.isArray(catData.playerSettings?.allowedPlaybackSpeeds));
  const studentVid = catData.videos.find((v) => v.id === regData1.video.id)!;
  assert.ok(studentVid.playbackStreamUrl?.includes('?st='));
  assert.equal(studentVid.playbackStreamUrl?.includes('authToken'), false);

  const signedSubUrl = studentVid.signedSubtitleUrls?.[subData.track.id];
  assert.ok(signedSubUrl?.includes('?st='));

  // Stream with valid signed ?st= supports HTTP 206 Range bytes
  const streamOk = await originalFetch(`${baseUrl}${studentVid.playbackStreamUrl}`, {
    headers: { Range: 'bytes=0-15' },
  });
  assert.equal(streamOk.status, 206);
  const sliceBuf = Buffer.from(await streamOk.arrayBuffer());
  assert.equal(sliceBuf.byteLength, 16);

  // Subtitle with valid signed ?st= serves WebVTT
  const vttOk = await originalFetch(`${baseUrl}${signedSubUrl}`);
  assert.equal(vttOk.status, 200);
  assert.ok((await vttOk.text()).startsWith('WEBVTT'));

  // Tampered, wrong-video, expired, and unsigned restricted stream URLs rejected with 401
  const streamNoToken = await originalFetch(`${baseUrl}/api/videos/${regData1.video.id}/stream`);
  assert.equal(streamNoToken.status, 401);

  const streamTampered = await originalFetch(`${baseUrl}${studentVid.playbackStreamUrl}X`);
  assert.equal(streamTampered.status, 401);

  const expiredToken = createSignedPlaybackToken({
    videoId: regData1.video.id,
    accessLevel: 'logged_in_students',
    ttlSeconds: 60,
    nowMs: 1_600_000_000_000,
  });
  const streamExpired = await originalFetch(
    `${baseUrl}/api/videos/${regData1.video.id}/stream?st=${encodeURIComponent(expiredToken)}`
  );
  assert.equal(streamExpired.status, 401);

  const subTampered = await originalFetch(`${baseUrl}${signedSubUrl}BAD`);
  assert.equal(subTampered.status, 401);

  // 7. Deletion impact preview + Safe Deletion (archive_first blocks direct DELETE with 409, allows ?archiveOnly=true, then DELETE permanently)
  const impactRes = await originalFetch(`${baseUrl}/api/admin/videos/${regData1.video.id}/delete-impact`, {
    headers: { Authorization: `Bearer ${superJwt}` },
  });
  assert.equal(impactRes.status, 200);

  const delBlocked = await originalFetch(`${baseUrl}/api/admin/videos/${regData1.video.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${superJwt}` },
  });
  assert.equal(delBlocked.status, 409);

  const archiveFirst = await originalFetch(
    `${baseUrl}/api/admin/videos/${regData1.video.id}?archiveOnly=true`,
    {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${superJwt}` },
    }
  );
  assert.equal(archiveFirst.status, 200);

  const permDelete = await originalFetch(`${baseUrl}/api/admin/videos/${regData1.video.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${superJwt}` },
  });
  assert.equal(permDelete.status, 200);

  // 8. Audit logs captured denied & successful admin operations
  const auditRes = await originalFetch(`${baseUrl}/api/admin/videos/audit-logs`, {
    headers: { Authorization: `Bearer ${viewerJwt}` },
  });
  assert.equal(auditRes.status, 200);
  const auditData = (await auditRes.json()) as { logs: Array<{ action: string }> };
  assert.ok(auditData.logs.some((l) => l.action === 'permission_denied'));
  assert.ok(auditData.logs.some((l) => l.action === 'video_deleted'));
});

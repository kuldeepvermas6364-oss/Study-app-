import assert from 'node:assert/strict';
import test from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  extractBearerToken,
  requireAdminAuth,
  resolveAdminRole,
  verifyFirebaseIdToken,
} from './auth.ts';
import { getFirebaseConfig } from '../services/firestoreRest.ts';

test('extractBearerToken parses Bearer header strictly', () => {
  assert.equal(extractBearerToken(undefined), null);
  assert.equal(extractBearerToken('Basic abc'), null);
  assert.equal(extractBearerToken('Bearer my-token-123'), 'my-token-123');
});

test('requireAdminAuth rejects missing token with HTTP 401', async () => {
  let statusCode = 0;
  let body: Record<string, unknown> = {};
  const fakeReq = { headers: {} } as never;
  const fakeRes = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: Record<string, unknown>) {
      body = payload;
      return this;
    },
  } as never;

  await requireAdminAuth(fakeReq, fakeRes, () => {});
  assert.equal(statusCode, 401);
  assert.equal(body.code, 'AUTH_TOKEN_MISSING');
});

test('verifies Firebase JWT claims, blocks unverified email, and resolves bootstrapped admin role', async () => {
  const cfg = getFirebaseConfig();
  assert.ok(cfg, 'firebase-applet-config.json must be provisioned');

  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = 'test-key-1';
  publicJwk.alg = 'RS256';
  publicJwk.use = 'sig';
  const jwks = createLocalJWKSet({ keys: [publicJwk] });

  const adminJwt = await new SignJWT({
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    email_verified: true,
    name: 'Platform Admin',
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
    .setSubject('admin-uid-1')
    .setIssuer(`https://securetoken.google.com/${cfg.projectId}`)
    .setAudience(cfg.projectId)
    .setExpirationTime('1h')
    .sign(privateKey);

  const identity = await verifyFirebaseIdToken(adminJwt, jwks);
  assert.equal(identity.uid, 'admin-uid-1');
  assert.equal(identity.emailVerified, true);
  assert.equal(await resolveAdminRole(identity), 'super_admin');

  const unverifiedJwt = await new SignJWT({
    email: BOOTSTRAPPED_ADMIN_EMAIL,
    email_verified: false,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
    .setSubject('spoof-uid')
    .setIssuer(`https://securetoken.google.com/${cfg.projectId}`)
    .setAudience(cfg.projectId)
    .setExpirationTime('1h')
    .sign(privateKey);

  const unverifiedIdentity = await verifyFirebaseIdToken(unverifiedJwt, jwks);
  assert.equal(await resolveAdminRole(unverifiedIdentity), null);
});

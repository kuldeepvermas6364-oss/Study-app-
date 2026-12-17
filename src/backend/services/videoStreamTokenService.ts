/**
 * Server-Side Signed Playback URL Token Service (HMAC-SHA256)
 * Issues time-limited playback tokens bound to videoId + optional viewerUid so
 * video/subtitle URLs cannot be reused after expiry or forged without server secret.
 */

import crypto from 'node:crypto';
import type { VideoLessonRecord } from '../../shared/types/video.ts';

let ephemeralStreamSigningSecret: string | null = null;

function getStreamSigningSecret(overrideSecret?: string): string {
  if (overrideSecret && overrideSecret.trim()) {
    return overrideSecret.trim();
  }
  const envSecret =
    process.env.VIDEO_STREAM_SIGNING_SECRET?.trim() ||
    process.env.REWARDED_AD_SIGNING_SECRET?.trim();
  if (envSecret) {
    return envSecret;
  }
  if (!ephemeralStreamSigningSecret) {
    ephemeralStreamSigningSecret = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralStreamSigningSecret;
}

export interface SignedPlaybackClaims {
  videoId: string;
  viewerUid?: string;
  accessLevel: VideoLessonRecord['accessLevel'];
  exp: number; // unix epoch seconds
}

export function createSignedPlaybackToken(params: {
  videoId: string;
  viewerUid?: string;
  accessLevel: VideoLessonRecord['accessLevel'];
  ttlSeconds?: number;
  nowMs?: number;
  secretOverride?: string;
}): string {
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const ttl = Math.max(30, Math.min(86_400, Math.round(params.ttlSeconds ?? 900)));
  const claims: SignedPlaybackClaims = {
    videoId: params.videoId,
    viewerUid: params.viewerUid || undefined,
    accessLevel: params.accessLevel,
    exp: nowSec + ttl,
  };
  const encoded = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getStreamSigningSecret(params.secretOverride))
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySignedPlaybackToken(params: {
  token: string;
  expectedVideoId: string;
  nowMs?: number;
  secretOverride?: string;
}): { valid: boolean; claims?: SignedPlaybackClaims; reason?: string } {
  const raw = params.token.trim();
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 0 || dotIdx === raw.length - 1) {
    return { valid: false, reason: 'Malformed playback signature token.' };
  }
  const encoded = raw.slice(0, dotIdx);
  const providedSig = raw.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', getStreamSigningSecret(params.secretOverride))
    .update(encoded)
    .digest('base64url');

  try {
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, reason: 'Invalid playback token signature.' };
    }
    const claims = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as SignedPlaybackClaims;

    if (!claims || claims.videoId !== params.expectedVideoId) {
      return { valid: false, reason: 'Playback token does not match requested video.' };
    }
    const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
    if (typeof claims.exp !== 'number' || claims.exp < nowSec) {
      return { valid: false, reason: 'Signed playback URL has expired.' };
    }
    return { valid: true, claims };
  } catch {
    return { valid: false, reason: 'Unable to decode playback token.' };
  }
}

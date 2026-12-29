/**
 * Server-Side Cloudinary Media Storage Service
 *
 * Uses Cloudinary REST APIs with server-side SHA-1 signing (`CLOUDINARY_*` env vars).
 * Secrets (`CLOUDINARY_API_SECRET`) are NEVER sent to browsers, logged, or bundled.
 */

import crypto from 'node:crypto';
import type { UploadAssetKind } from '../../shared/types/academic.ts';

export type CloudinaryResourceType = 'image' | 'video' | 'raw';

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export interface CloudinaryServiceStatus {
  configured: boolean;
  cloudName: string | null;
  hasApiKey: boolean;
  hasApiSecret: boolean;
}

export interface CloudinarySignedUploadPayload {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
  publicId: string;
  resourceType: CloudinaryResourceType;
  deliveryType: 'upload' | 'authenticated';
  uploadUrl: string;
}

export interface CloudinaryUploadResult {
  publicId: string;
  resourceType: CloudinaryResourceType;
  format: string;
  secureUrl: string;
  bytes: number;
  deliveryType: 'upload' | 'authenticated';
}

const REQUEST_TIMEOUT_MS = 30_000;

function cleanEnvCredential(value: string | undefined): string {
  return (value || '').trim().replace(/^['"]|['"]$/g, '').trim();
}

export function getCloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = cleanEnvCredential(process.env.CLOUDINARY_CLOUD_NAME);
  const apiKey = cleanEnvCredential(process.env.CLOUDINARY_API_KEY);
  const apiSecret = cleanEnvCredential(process.env.CLOUDINARY_API_SECRET);
  if (!cloudName || !apiKey || !apiSecret) {
    return null;
  }
  return { cloudName, apiKey, apiSecret };
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(getCloudinaryConfig());
}

export function getCloudinaryStatus(): CloudinaryServiceStatus {
  const cloudName = cleanEnvCredential(process.env.CLOUDINARY_CLOUD_NAME);
  const apiKey = cleanEnvCredential(process.env.CLOUDINARY_API_KEY);
  const apiSecret = cleanEnvCredential(process.env.CLOUDINARY_API_SECRET);
  return {
    configured: Boolean(cloudName && apiKey && apiSecret),
    cloudName: cloudName || null,
    hasApiKey: Boolean(apiKey),
    hasApiSecret: Boolean(apiSecret),
  };
}

export function getCloudinaryResourceType(kind: UploadAssetKind): CloudinaryResourceType {
  if (kind === 'image' || kind === 'icon') return 'image';
  if (kind === 'audio' || kind === 'video') return 'video';
  return 'raw';
}

export function buildCloudinaryFolder(kind: UploadAssetKind, year = new Date().getUTCFullYear()): string {
  return `vidyasetu/${kind}/${year}`;
}

export function signCloudinaryParams(
  params: Record<string, string | number | undefined>,
  apiSecret: string
): string {
  const toSign = Object.entries(params)
    .filter(
      ([k, v]) =>
        v !== undefined &&
        v !== '' &&
        k !== 'file' &&
        k !== 'api_key' &&
        k !== 'resource_type' &&
        k !== 'cloud_name'
    )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');

  return crypto.createHash('sha1').update(`${toSign}${apiSecret}`).digest('hex');
}

export function createSignedCloudinaryUploadPayload(params: {
  kind: UploadAssetKind;
  assetId: string;
  accessLevel?: 'public' | 'authenticated';
}): CloudinarySignedUploadPayload {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    throw new Error('Cloudinary credentials are not configured on the server.');
  }
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = buildCloudinaryFolder(params.kind);
  const publicId = params.assetId.replace(/[^a-zA-Z0-9_-]/g, '');
  const resourceType = getCloudinaryResourceType(params.kind);
  const deliveryType = params.accessLevel === 'authenticated' ? 'authenticated' : 'upload';

  const signFields: Record<string, string | number> = {
    folder,
    public_id: publicId,
    timestamp,
    type: deliveryType,
  };
  const signature = signCloudinaryParams(signFields, cfg.apiSecret);

  return {
    cloudName: cfg.cloudName,
    apiKey: cfg.apiKey,
    timestamp,
    signature,
    folder,
    publicId,
    resourceType,
    deliveryType,
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/${resourceType}/upload`,
  };
}

export async function uploadBufferToCloudinary(params: {
  kind: UploadAssetKind;
  assetId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  accessLevel?: 'public' | 'authenticated';
  fetchImpl?: typeof fetch;
}): Promise<CloudinaryUploadResult> {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    throw new Error('Cloudinary credentials are not configured on the server.');
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const signed = createSignedCloudinaryUploadPayload({
    kind: params.kind,
    assetId: params.assetId,
    accessLevel: params.accessLevel,
  });

  const form = new FormData();
  const safeBytes = new Uint8Array(params.buffer);
  const blob = new Blob([safeBytes], { type: params.mimeType || 'application/octet-stream' });
  form.append('file', blob, params.fileName);
  form.append('api_key', signed.apiKey);
  form.append('timestamp', String(signed.timestamp));
  form.append('signature', signed.signature);
  form.append('folder', signed.folder);
  form.append('public_id', signed.publicId);
  form.append('type', signed.deliveryType);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchFn(signed.uploadUrl, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    const rawText = await response.text();
    let body: Record<string, unknown> = {};
    try {
      body = rawText.trim() ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      body = {};
    }
    if (!response.ok || typeof body.secure_url !== 'string') {
      const errObj = body.error as Record<string, unknown> | undefined;
      const errMsg =
        (typeof errObj?.message === 'string' && errObj.message) ||
        `Cloudinary upload failed (${response.status}).`;
      throw new Error(errMsg);
    }

    return {
      publicId:
        typeof body.public_id === 'string' ? body.public_id : `${signed.folder}/${signed.publicId}`,
      resourceType: signed.resourceType,
      format: typeof body.format === 'string' ? body.format : '',
      secureUrl: typeof body.secure_url === 'string' ? body.secure_url : '',
      bytes: typeof body.bytes === 'number' ? body.bytes : params.buffer.byteLength,
      deliveryType: signed.deliveryType,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildSignedCloudinaryDownloadUrl(params: {
  publicId: string;
  resourceType: CloudinaryResourceType;
  format?: string;
  deliveryType?: 'upload' | 'authenticated';
  expiresInSeconds?: number;
}): string | null {
  const cfg = getCloudinaryConfig();
  if (!cfg || !params.publicId) {
    return null;
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const fmt = params.format || '';
  const deliveryType = params.deliveryType ?? 'upload';
  const sigParams: Record<string, string | number> = {
    public_id: params.publicId,
    timestamp,
    type: deliveryType,
    ...(fmt ? { format: fmt } : {}),
  };
  const signature = signCloudinaryParams(sigParams, cfg.apiSecret);
  const qs = new URLSearchParams({
    public_id: params.publicId,
    timestamp: String(timestamp),
    type: deliveryType,
    api_key: cfg.apiKey,
    signature,
    ...(fmt ? { format: fmt } : {}),
  });
  return `https://api.cloudinary.com/v1_1/${encodeURIComponent(
    cfg.cloudName
  )}/${params.resourceType}/download?${qs.toString()}`;
}

/**
 * Generates an authenticated or download-signed URL for server-side streaming proxy.
 */
export function buildCloudinaryDeliveryUrl(params: {
  publicId: string;
  resourceType: CloudinaryResourceType;
  format?: string;
  deliveryType?: 'upload' | 'authenticated';
  secureUrl?: string;
  expiresInSeconds?: number;
}): string | null {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    return params.secureUrl || null;
  }

  if (params.deliveryType === 'authenticated' || !params.secureUrl) {
    return buildSignedCloudinaryDownloadUrl(params);
  }

  return params.secureUrl;
}

export function buildCloudinaryDeliveryCandidates(params: {
  publicId: string;
  resourceType: CloudinaryResourceType;
  format?: string;
  deliveryType?: 'upload' | 'authenticated';
  secureUrl?: string;
}): string[] {
  const candidates: string[] = [];
  const pushUnique = (url: string | null | undefined) => {
    if (url && !candidates.includes(url)) {
      candidates.push(url);
    }
  };

  if (params.deliveryType !== 'authenticated' && params.secureUrl) {
    pushUnique(params.secureUrl);
  }

  pushUnique(
    buildSignedCloudinaryDownloadUrl({
      publicId: params.publicId,
      resourceType: params.resourceType,
      format: params.format,
      deliveryType: params.deliveryType,
    })
  );

  if (params.format) {
    pushUnique(
      buildSignedCloudinaryDownloadUrl({
        publicId: params.publicId,
        resourceType: params.resourceType,
        format: '',
        deliveryType: params.deliveryType,
      })
    );
  }

  return candidates;
}

export interface CloudinaryProbeResult {
  deliverable: boolean;
  workingUrl: string | null;
  status: number;
  blockedByAccountSecurity: boolean;
}

export async function probeCloudinaryDelivery(
  candidateUrls: string[],
  fetchImpl: typeof fetch = fetch
): Promise<CloudinaryProbeResult> {
  let lastStatus = 0;
  let sawSecurityBlock = false;

  for (const url of candidateUrls) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8_000);
      try {
        const res = await fetchImpl(url, {
          method: 'GET',
          headers: { Range: 'bytes=0-15' },
          signal: controller.signal,
        });
        lastStatus = res.status;
        await res.body?.cancel().catch(() => {});
        if (res.ok || res.status === 206) {
          return {
            deliverable: true,
            workingUrl: url,
            status: res.status,
            blockedByAccountSecurity: false,
          };
        }
        if (res.status === 401 || res.status === 403) {
          sawSecurityBlock = true;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Try next candidate URL
    }
  }

  return {
    deliverable: false,
    workingUrl: null,
    status: lastStatus,
    blockedByAccountSecurity: sawSecurityBlock,
  };
}

export async function deleteFromCloudinary(params: {
  publicId: string;
  resourceType: CloudinaryResourceType;
  deliveryType?: 'upload' | 'authenticated';
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; result: string }> {
  const cfg = getCloudinaryConfig();
  if (!cfg || !params.publicId) {
    return { ok: false, result: 'skipped' };
  }

  const fetchFn = params.fetchImpl ?? fetch;
  const timestamp = Math.floor(Date.now() / 1000);
  const deliveryType = params.deliveryType ?? 'upload';
  const signature = signCloudinaryParams(
    {
      public_id: params.publicId,
      timestamp,
      type: deliveryType,
    },
    cfg.apiSecret
  );

  const body = new URLSearchParams({
    public_id: params.publicId,
    timestamp: String(timestamp),
    type: deliveryType,
    api_key: cfg.apiKey,
    signature,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(
      cfg.cloudName
    )}/${params.resourceType}/destroy`;
    const response = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: controller.signal,
    });
    const parsed = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    return {
      ok: response.ok,
      result: typeof parsed.result === 'string' ? parsed.result : response.ok ? 'ok' : 'failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function pingCloudinaryConnection(
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; latencyMs: number; cloudName: string | null; message: string }> {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    return {
      ok: false,
      latencyMs: 0,
      cloudName: null,
      message:
        'Cloudinary is not configured yet. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in environment variables.',
    };
  }

  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const auth = Buffer.from(`${cfg.apiKey}:${cfg.apiSecret}`).toString('base64');
    const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/ping`;
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Basic ${auth}` },
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const msg =
        (errBody.error as { message?: string } | undefined)?.message ||
        `Cloudinary rejected credentials (${res.status}).`;
      return {
        ok: false,
        latencyMs,
        cloudName: cfg.cloudName,
        message: msg,
      };
    }
    return {
      ok: true,
      latencyMs,
      cloudName: cfg.cloudName,
      message: `Connected cleanly to Cloudinary cloud "${cfg.cloudName}" (${latencyMs} ms).`,
    };
  } catch (err: unknown) {
    const latencyMs = Date.now() - start;
    return {
      ok: false,
      latencyMs,
      cloudName: cfg.cloudName,
      message: err instanceof Error ? err.message : 'Network error reaching Cloudinary.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface CloudinaryAccountUsageResult {
  configured: boolean;
  connected: boolean;
  cloudName: string | null;
  message: string;
  planName: string | null;
  storageUsedBytes: number | null;
  storageLimitBytes: number | null;
  bandwidthUsedBytes: number | null;
  bandwidthLimitBytes: number | null;
  creditsUsed: number | null;
  creditsLimit: number | null;
  adaptiveStreamingSupported: boolean;
}

export async function inspectCloudinaryInfrastructure(
  fetchImpl: typeof fetch = fetch
): Promise<CloudinaryAccountUsageResult> {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    return {
      configured: false,
      connected: false,
      cloudName: null,
      message:
        'Cloudinary is not configured yet. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in environment variables.',
      planName: null,
      storageUsedBytes: null,
      storageLimitBytes: null,
      bandwidthUsedBytes: null,
      bandwidthLimitBytes: null,
      creditsUsed: null,
      creditsLimit: null,
      adaptiveStreamingSupported: false,
    };
  }

  const auth = Buffer.from(`${cfg.apiKey}:${cfg.apiSecret}`).toString('base64');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/usage`;
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Basic ${auth}` },
      signal: controller.signal,
    });
    if (!res.ok) {
      const ping = await pingCloudinaryConnection(fetchImpl);
      return {
        configured: true,
        connected: ping.ok,
        cloudName: cfg.cloudName,
        message: ping.ok
          ? `${ping.message} (Usage metrics endpoint returned ${res.status}.)`
          : ping.message,
        planName: null,
        storageUsedBytes: null,
        storageLimitBytes: null,
        bandwidthUsedBytes: null,
        bandwidthLimitBytes: null,
        creditsUsed: null,
        creditsLimit: null,
        adaptiveStreamingSupported: ping.ok,
      };
    }

    const body = (await res.json().catch(() => ({}))) as Record<string, any>;
    const storageObj = body.storage as { usage?: number; limit?: number } | undefined;
    const bwObj = body.bandwidth as { usage?: number; limit?: number } | undefined;
    const creditsObj = body.credits as { usage?: number; limit?: number } | undefined;

    return {
      configured: true,
      connected: true,
      cloudName: cfg.cloudName,
      message: `Connected cleanly to Cloudinary cloud "${cfg.cloudName}" (${typeof body.plan === 'string' ? body.plan : 'Active Plan'}).`,
      planName: typeof body.plan === 'string' ? body.plan : 'Cloudinary Account',
      storageUsedBytes: typeof storageObj?.usage === 'number' ? storageObj.usage : null,
      storageLimitBytes: typeof storageObj?.limit === 'number' ? storageObj.limit : null,
      bandwidthUsedBytes: typeof bwObj?.usage === 'number' ? bwObj.usage : null,
      bandwidthLimitBytes: typeof bwObj?.limit === 'number' ? bwObj.limit : null,
      creditsUsed: typeof creditsObj?.usage === 'number' ? creditsObj.usage : null,
      creditsLimit: typeof creditsObj?.limit === 'number' ? creditsObj.limit : null,
      adaptiveStreamingSupported: true,
    };
  } catch (err: unknown) {
    return {
      configured: true,
      connected: false,
      cloudName: cfg.cloudName,
      message: err instanceof Error ? err.message : 'Unable to reach Cloudinary usage endpoint.',
      planName: null,
      storageUsedBytes: null,
      storageLimitBytes: null,
      bandwidthUsedBytes: null,
      bandwidthLimitBytes: null,
      creditsUsed: null,
      creditsLimit: null,
      adaptiveStreamingSupported: false,
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface CloudinaryVideoMetadataResult {
  ok: boolean;
  width?: number;
  height?: number;
  durationSeconds?: number;
  frameRate?: number;
  bitrateKbps?: number;
  videoCodec?: string;
  audioCodec?: string;
  hasAudio?: boolean;
  format?: string;
  bytes?: number;
  secureUrl?: string;
  errorMessage?: string;
}

export async function inspectCloudinaryVideoMetadata(
  publicId: string,
  fetchImpl: typeof fetch = fetch
): Promise<CloudinaryVideoMetadataResult> {
  const cfg = getCloudinaryConfig();
  if (!cfg || !publicId) {
    return { ok: false, errorMessage: 'Cloudinary not configured or publicId missing.' };
  }

  const auth = Buffer.from(`${cfg.apiKey}:${cfg.apiSecret}`).toString('base64');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const encodedId = publicId
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const url = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/resources/video/upload/${encodedId}`;
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Authorization: `Basic ${auth}` },
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) {
      return {
        ok: false,
        errorMessage: body?.error?.message || `Cloudinary metadata fetch failed (${res.status}).`,
      };
    }

    const videoInfo = (body.video as Record<string, any>) || {};
    const audioInfo = (body.audio as Record<string, any>) || {};
    return {
      ok: true,
      width: typeof body.width === 'number' ? body.width : undefined,
      height: typeof body.height === 'number' ? body.height : undefined,
      durationSeconds: typeof body.duration === 'number' ? Math.round(body.duration) : undefined,
      frameRate: typeof body.frame_rate === 'number' ? Math.round(body.frame_rate) : undefined,
      bitrateKbps: typeof body.bit_rate === 'number' ? Math.round(body.bit_rate / 1000) : undefined,
      videoCodec: typeof videoInfo.codec === 'string' ? videoInfo.codec : undefined,
      audioCodec: typeof audioInfo.codec === 'string' ? audioInfo.codec : undefined,
      hasAudio: Boolean(audioInfo.codec || audioInfo.channels),
      format: typeof body.format === 'string' ? body.format : undefined,
      bytes: typeof body.bytes === 'number' ? body.bytes : undefined,
      secureUrl: typeof body.secure_url === 'string' ? body.secure_url : undefined,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      errorMessage: err instanceof Error ? err.message : 'Failed to inspect Cloudinary video resource.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildCloudinaryVideoTransformUrl(params: {
  publicId: string;
  height?: number;
  format?: 'mp4' | 'webm' | 'm3u8' | 'mpd' | 'jpg';
  streamingProfile?: boolean;
  thumbnailFrame?: boolean;
  cropMode?: 'limit' | 'fill';
  width?: number;
}): string | null {
  const cfg = getCloudinaryConfig();
  if (!cfg || !params.publicId) return null;

  const cleanId = params.publicId.replace(/^\/+/, '');
  const parts: string[] = [];

  if (params.thumbnailFrame) {
    parts.push('so_auto');
    if (params.width && params.height) {
      parts.push(`c_fill,w_${params.width},h_${params.height}`);
    } else {
      parts.push('c_fill,w_1280,h_720');
    }
    parts.push('q_auto:good,f_jpg');
  } else if (params.streamingProfile) {
    parts.push('sp_auto');
  } else {
    const mode = params.cropMode || 'limit';
    if (params.height) {
      parts.push(`c_${mode},h_${params.height}`);
    }
    parts.push('q_auto:good');
    if (params.format) {
      parts.push(`f_${params.format}`);
    }
  }

  const transform = parts.join(',');
  const ext = params.thumbnailFrame ? '.jpg' : params.format ? `.${params.format}` : '.mp4';
  const idWithoutExt = cleanId.replace(/\.[^/.]+$/, '');
  return `https://res.cloudinary.com/${encodeURIComponent(cfg.cloudName)}/video/upload/${transform}/${idWithoutExt}${ext}`;
}

export function buildCloudinaryImageCropUrl(params: {
  publicId: string;
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  targetWidth?: number;
  targetHeight?: number;
}): string | null {
  const cfg = getCloudinaryConfig();
  if (!cfg || !params.publicId) return null;
  const x = Math.max(0, Math.min(1, params.xPercent / 100)).toFixed(3);
  const y = Math.max(0, Math.min(1, params.yPercent / 100)).toFixed(3);
  const w = Math.max(0.05, Math.min(1, params.widthPercent / 100)).toFixed(3);
  const h = Math.max(0.05, Math.min(1, params.heightPercent / 100)).toFixed(3);
  const resize =
    params.targetWidth && params.targetHeight
      ? `/c_fill,w_${params.targetWidth},h_${params.targetHeight}`
      : '';
  const cleanId = params.publicId.replace(/^\/+/, '');
  return `https://res.cloudinary.com/${encodeURIComponent(cfg.cloudName)}/image/upload/c_crop,x_${x},y_${y},w_${w},h_${h}${resize}/f_auto,q_auto/${cleanId}`;
}

export function verifyCloudinaryWebhookSignature(
  rawBody: string,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  maxSkewSeconds: number = 300
): boolean {
  const cfg = getCloudinaryConfig();
  if (!cfg || !timestampHeader || !signatureHeader) return false;
  const parsedTs = Number(timestampHeader.trim());
  if (!Number.isFinite(parsedTs) || parsedTs <= 0) return false;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - parsedTs) > maxSkewSeconds) return false;

  const expected = crypto
    .createHash('sha1')
    .update(`${rawBody}${timestampHeader.trim()}${cfg.apiSecret}`)
    .digest('hex');
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(signatureHeader.trim(), 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}



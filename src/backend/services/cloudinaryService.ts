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

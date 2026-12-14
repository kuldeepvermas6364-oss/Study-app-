/**
 * Resilient Cloudinary Asset Delivery Helper
 * Handles public CDN redirects (for large audio/video), server-side candidate fallback
 * (secureUrl -> signed /download URL), and detection of Cloudinary PDF/ZIP account blocks.
 */

import type { UploadedAssetRecord } from '../../shared/types/academic.ts';
import {
  buildCloudinaryDeliveryCandidates,
  getCloudinaryResourceType,
} from './cloudinaryService.ts';

export type CloudinaryDeliveryOutcome =
  | {
      action: 'redirect';
      redirectUrl: string;
    }
  | {
      action: 'stream';
      status: number;
      buffer: Buffer;
      contentType: string;
      acceptRanges: string | null;
      contentRange: string | null;
      contentLength: string | null;
    }
  | {
      action: 'unavailable';
      lastStatus: number;
      blockedByAccountSecurity: boolean;
    };

export async function resolveCloudinaryAssetDelivery(params: {
  asset: UploadedAssetRecord;
  rangeHeader?: string;
  fetchImpl?: typeof fetch;
}): Promise<CloudinaryDeliveryOutcome> {
  const { asset, rangeHeader } = params;
  const fetchFn = params.fetchImpl ?? fetch;

  if (!asset.cloudinaryPublicId) {
    return { action: 'unavailable', lastStatus: 404, blockedByAccountSecurity: false };
  }

  const resourceType =
    asset.cloudinaryResourceType ?? getCloudinaryResourceType(asset.kind);
  const deliveryType = asset.accessLevel === 'authenticated' ? 'authenticated' : 'upload';

  const candidates = buildCloudinaryDeliveryCandidates({
    publicId: asset.cloudinaryPublicId,
    resourceType,
    format: asset.cloudinaryFormat,
    deliveryType,
    secureUrl: asset.cloudinarySecureUrl,
  });

  if (candidates.length === 0) {
    return { action: 'unavailable', lastStatus: 404, blockedByAccountSecurity: false };
  }

  // Only redirect large streamed audio/video assets straight to public Cloudinary CDN.
  // PDFs, DOCX, and images must be verified/streamed via server candidates so Cloudinary's
  // default free-tier PDF delivery 401 block is caught and recovered automatically.
  const isStreamableMedia = asset.kind === 'audio' || asset.kind === 'video';
  if (
    isStreamableMedia &&
    asset.accessLevel !== 'authenticated' &&
    asset.status === 'published' &&
    candidates[0].startsWith('https://res.cloudinary.com/')
  ) {
    return { action: 'redirect', redirectUrl: candidates[0] };
  }

  const upstreamHeaders: Record<string, string> = {};
  if (rangeHeader) {
    upstreamHeaders.Range = rangeHeader;
  }

  let lastStatus = 0;
  let blockedByAccountSecurity = false;

  for (const url of candidates) {
    try {
      const cloudRes = await fetchFn(url, { headers: upstreamHeaders });
      lastStatus = cloudRes.status;

      if (!cloudRes.ok && cloudRes.status !== 206) {
        await cloudRes.body?.cancel().catch(() => {});
        if (cloudRes.status === 401 || cloudRes.status === 403) {
          blockedByAccountSecurity = true;
        }
        continue;
      }

      const contentLengthHeader = cloudRes.headers.get('content-length');
      const declaredBytes = contentLengthHeader ? Number(contentLengthHeader) : 0;
      if (
        Number.isFinite(declaredBytes) &&
        declaredBytes > 3_800_000 &&
        url.startsWith('https://res.cloudinary.com/')
      ) {
        await cloudRes.body?.cancel().catch(() => {});
        return { action: 'redirect', redirectUrl: url };
      }

      const contentType =
        asset.mimeType || cloudRes.headers.get('content-type') || 'application/octet-stream';
      const buffer = Buffer.from(await cloudRes.arrayBuffer());

      return {
        action: 'stream',
        status: cloudRes.status === 206 ? 206 : 200,
        buffer,
        contentType,
        acceptRanges: cloudRes.headers.get('accept-ranges'),
        contentRange: cloudRes.headers.get('content-range'),
        contentLength: contentLengthHeader,
      };
    } catch {
      // Try next fallback URL
    }
  }

  return {
    action: 'unavailable',
    lastStatus,
    blockedByAccountSecurity,
  };
}

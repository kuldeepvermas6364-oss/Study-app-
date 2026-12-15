/**
 * Graceful AdFallback handler.
 * When an ad unit is blocked, returns 0 bytes, or times out without rendering creative DOM,
 * it collapses visual layout completely (0px height, no blank white rectangles or fake ads)
 * while preserving a hidden semantic DOM marker for runtime verification.
 */

export type AdLoadStatus = 'loading' | 'loaded' | 'empty' | 'blocked' | 'error' | 'suppressed';

interface AdFallbackProps {
  unitId: string;
  status: AdLoadStatus;
}

export function AdFallback({ unitId, status }: AdFallbackProps) {
  return (
    <span
      hidden
      aria-hidden="true"
      data-vidya-ad-unit={unitId}
      data-vidya-ad-status={status}
    />
  );
}

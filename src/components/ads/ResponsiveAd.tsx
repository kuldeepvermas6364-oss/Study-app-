/**
 * ResponsiveAd Component
 * Actively mounts ONLY the banner matching the current viewport tier:
 * - Mobile (<640px): Banner 2 (320x50)
 * - Tablet (640px–1023px): Banner 6 (468x60)
 * - Desktop (>=1024px): Banner 1 (728x90)
 * Prevents desktop scripts from loading or colliding on mobile screens.
 */

import { useEffect, useState } from 'react';
import {
  resolveViewportTier,
  selectHorizontalBannerForTier,
  type ViewportTier,
} from '../../shared/domain/ads.ts';
import { BannerAd } from './BannerAd.tsx';

export function useViewportTier(): ViewportTier {
  const [tier, setTier] = useState<ViewportTier>(() =>
    typeof window !== 'undefined' ? resolveViewportTier(window.innerWidth) : 'desktop'
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => {
      const next = resolveViewportTier(window.innerWidth);
      setTier((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('resize', update, { passive: true });
    return () => window.removeEventListener('resize', update);
  }, []);

  return tier;
}

export function useIsXlDesktop(): boolean {
  const [isXl, setIsXl] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => {
      const next = window.innerWidth >= 1280;
      setIsXl((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('resize', update, { passive: true });
    return () => window.removeEventListener('resize', update);
  }, []);

  return isXl;
}

export function ResponsiveHorizontalBanner({
  label = 'Sponsored',
  className = '',
}: {
  label?: string;
  className?: string;
}) {
  const tier = useViewportTier();
  const unit = selectHorizontalBannerForTier(tier);

  return <BannerAd key={unit.id} bannerId={unit.id} label={label} className={className} />;
}

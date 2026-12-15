/**
 * Centralized AdManager Provider, Global Script Deduplicator, Safety Gate & Placement Slots
 */

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react';
import {
  SCRIPT_AD_UNITS,
  canDisplayAdsOnSurface,
  type AdDisplaySurfaceContext,
  type BannerUnitId,
  type ScriptUnitId,
} from '../../shared/domain/ads.ts';
import { BannerAd } from './BannerAd.tsx';
import { NativeAd, SponsoredDirectLink } from './NativeAd.tsx';
import { ResponsiveHorizontalBanner, useIsXlDesktop } from './ResponsiveAd.tsx';

interface AdManagerContextValue {
  adsPermitted: boolean;
  surface: AdDisplaySurfaceContext;
}

const AdManagerContext = createContext<AdManagerContextValue>({
  adsPermitted: true,
  surface: { currentView: 'landing' },
});

const loadedGlobalScripts = new Set<string>();

function loadGlobalScriptOnce(unitId: ScriptUnitId) {
  if (typeof document === 'undefined') return;
  const unit = SCRIPT_AD_UNITS[unitId];
  if (!unit || unit.isLink || unit.containerId) return;

  if (loadedGlobalScripts.has(unit.id)) return;
  if (document.querySelector(`script[data-vidya-ad-id="${unit.id}"]`)) {
    loadedGlobalScripts.add(unit.id);
    return;
  }

  loadedGlobalScripts.add(unit.id);
  const script = document.createElement('script');
  script.type = 'text/javascript';
  script.async = true;
  if (unit.dataCfasync) {
    script.setAttribute('data-cfasync', unit.dataCfasync);
  }
  script.setAttribute('data-vidya-ad-id', unit.id);
  script.src = unit.src;
  script.onerror = () => {
    // Allow silent degradation on ad-blocker / network refusal
  };
  document.body.appendChild(script);
}

export function AdManagerProvider({
  surface,
  children,
}: {
  surface: AdDisplaySurfaceContext;
  children: ReactNode;
}) {
  const adsPermitted = useMemo(() => canDisplayAdsOnSurface(surface), [
    surface.currentView,
    surface.activeSection,
    surface.isExamRunning,
    surface.isAuthScreen,
    surface.isPdfModalOpen,
    surface.hasActiveOverlayBlockingContent,
  ]);

  // Inject global overlay/popunder script units (Unit 1 & Unit 2) ONLY ONCE and ONLY when on safe content screens
  useEffect(() => {
    if (!adsPermitted) return;
    if (surface.currentView === 'landing' || surface.currentView === 'normal') {
      loadGlobalScriptOnce('script1'); // Ad Unit 1: https://abscloud.org/1/42416a4524ae6482b1b5255f43ee6079
      loadGlobalScriptOnce('script2'); // Ad Unit 2: https://bauval.org/14/d473b7ff927f46052dc4ec77db74370b
    }
  }, [adsPermitted, surface.currentView]);

  const value = useMemo(
    () => ({
      adsPermitted,
      surface,
    }),
    [adsPermitted, surface]
  );

  return <AdManagerContext.Provider value={value}>{children}</AdManagerContext.Provider>;
}

export function useAdManager() {
  return useContext(AdManagerContext);
}

export function AdPlacement({
  children,
  suppress = false,
}: {
  children: ReactNode;
  suppress?: boolean;
}) {
  const { adsPermitted } = useAdManager();
  if (!adsPermitted || suppress) return null;
  return <>{children}</>;
}

export function BannerAdWidget({
  bannerId,
  label = 'Sponsored',
  className = '',
}: {
  bannerId: BannerUnitId;
  label?: string;
  className?: string;
}) {
  return (
    <AdPlacement>
      <BannerAd bannerId={bannerId} label={label} className={className} />
    </AdPlacement>
  );
}

export function ScriptAdWidget({
  scriptId,
  label = 'Sponsored Partner Content',
  className = '',
}: {
  scriptId: ScriptUnitId;
  label?: string;
  className?: string;
}) {
  return (
    <AdPlacement>
      {scriptId === 'script4' ? (
        <NativeAd label={label} className={className} />
      ) : scriptId === 'script3' ? (
        <SponsoredDirectLink title={label} className={className} />
      ) : null}
    </AdPlacement>
  );
}

export function HomeFeedAdSlot() {
  return (
    <AdPlacement>
      <div className="space-y-3 my-4">
        <BannerAd bannerId="banner5" label="Sponsored Study Partner" />
        <NativeAd label="Sponsored Learning Resource" />
      </div>
    </AdPlacement>
  );
}

export function HomeBottomAdSlot() {
  return (
    <AdPlacement>
      <div className="my-3">
        <ResponsiveHorizontalBanner label="Sponsored" />
      </div>
    </AdPlacement>
  );
}

export function ExplorePageAdSlot() {
  return (
    <AdPlacement>
      <div className="space-y-3 my-5">
        <BannerAd bannerId="banner5" label="Sponsored Discovery" />
        <NativeAd label="Sponsored Learning Tool" />
      </div>
    </AdPlacement>
  );
}

export function StudyContentAdSlot() {
  return (
    <AdPlacement>
      <div className="my-5 space-y-3">
        <BannerAd bannerId="banner5" label="Sponsored Resource" />
        <NativeAd label="Sponsored Study Partner" />
      </div>
    </AdPlacement>
  );
}

export function DesktopSidebarAdSlot() {
  const isXl = useIsXlDesktop();
  if (!isXl) return null;

  return (
    <AdPlacement>
      <aside aria-label="Sponsored sidebar" className="hidden xl:flex flex-col gap-4 w-48 shrink-0">
        <div className="sticky top-20 space-y-4">
          <BannerAd bannerId="banner4" label="Sponsored" />
          <BannerAd bannerId="banner3" label="Sponsored" />
        </div>
      </aside>
    </AdPlacement>
  );
}

export function NotesFooterAdSlot() {
  return (
    <AdPlacement>
      <div className="pt-2">
        <ResponsiveHorizontalBanner label="Sponsored" />
      </div>
    </AdPlacement>
  );
}

export function TestIntroAdSlot() {
  return (
    <AdPlacement>
      <div className="pt-1">
        <ResponsiveHorizontalBanner label="Sponsored" />
      </div>
    </AdPlacement>
  );
}

export function TestResultAdSlot() {
  return (
    <AdPlacement>
      <div className="space-y-3 pt-2">
        <BannerAd bannerId="banner5" label="Sponsored" />
        <SponsoredDirectLink title="Explore Additional Exam Prep Guides" />
      </div>
    </AdPlacement>
  );
}

export function ProfileFooterAdSlot({ isAuthenticated }: { isAuthenticated: boolean }) {
  return (
    <AdPlacement suppress={!isAuthenticated}>
      <div className="pt-2">
        <ResponsiveHorizontalBanner label="Sponsored" />
      </div>
    </AdPlacement>
  );
}

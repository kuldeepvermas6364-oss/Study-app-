/**
 * Centralized AdManager Provider, Version-Synced Cached Fetch (zero onSnapshot listener),
 * Global Script Injector, Safety Gate & Placement Slots controlled via Admin Panel.
 */

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { fetchPublicAdControls } from '../../services/apiClient.ts';
import {
  fetchRemoteContentVersions,
  getCachedData,
  setCachedData,
} from '../../services/firestoreCache.ts';
import {
  SCRIPT_AD_UNITS,
  canDisplayAdsOnSurface,
  createDefaultAdControlsConfig,
  isAdUnitAllowed,
  normalizeAdControlsConfig,
  type AdControlsConfig,
  type AdDisplaySurfaceContext,
  type AdPlacementAreaKey,
  type AdUnitId,
  type BannerUnitId,
  type ScriptUnitId,
} from '../../shared/domain/ads.ts';
import { BannerAd } from './BannerAd.tsx';
import { NativeAd, SponsoredDirectLink } from './NativeAd.tsx';
import { ResponsiveHorizontalBanner, useIsXlDesktop } from './ResponsiveAd.tsx';

interface AdManagerContextValue {
  adsPermitted: boolean;
  surface: AdDisplaySurfaceContext;
  adControls: AdControlsConfig;
  isUnitAllowed: (unitId: AdUnitId, placement?: AdPlacementAreaKey) => boolean;
}

const AdManagerContext = createContext<AdManagerContextValue>({
  adsPermitted: true,
  surface: { currentView: 'landing' },
  adControls: createDefaultAdControlsConfig(),
  isUnitAllowed: () => true,
});

/**
 * Manages global script injection (Popunder script1 and Social Overlay script2)
 * strictly when enabled by admin and permitted on the current surface.
 */
function useGlobalScriptInjector(adsPermitted: boolean, adControls: AdControlsConfig) {
  useEffect(() => {
    if (typeof document === 'undefined') return;

    const scriptIds: ScriptUnitId[] = ['script1', 'script2'];

    for (const unitId of scriptIds) {
      const unit = SCRIPT_AD_UNITS[unitId];
      if (!unit) continue;

      const shouldRun = adsPermitted && isAdUnitAllowed(adControls, unitId);
      const existing = document.querySelector(`script[data-vidya-ad-id="${unit.id}"]`);

      if (shouldRun && !existing) {
        try {
          const script = document.createElement('script');
          script.type = 'text/javascript';
          script.async = true;
          if (unit.dataCfasync) {
            script.setAttribute('data-cfasync', unit.dataCfasync);
          }
          if (unit.fetchPriority) {
            script.setAttribute('fetchpriority', unit.fetchPriority);
          }
          script.setAttribute('data-vidya-ad-id', unit.id);
          script.src = unit.src;
          script.onerror = () => {
            // Silent degradation on network refusal / ad blocker
          };
          document.body.appendChild(script);
        } catch {
          // ignore
        }
      } else if (!shouldRun && existing) {
        try {
          existing.remove();
        } catch {
          // ignore
        }
      }
    }
  }, [adsPermitted, adControls]);
}

export function AdManagerProvider({
  surface,
  children,
}: {
  surface: AdDisplaySurfaceContext;
  children: ReactNode;
}) {
  const [adControls, setAdControls] = useState<AdControlsConfig>(() => createDefaultAdControlsConfig());
  const adsPermitted = useMemo(() => canDisplayAdsOnSurface(surface), [
    surface.currentView,
    surface.activeSection,
    surface.isExamRunning,
    surface.isAuthScreen,
    surface.isPdfModalOpen,
    surface.hasActiveOverlayBlockingContent,
  ]);

  // Version-synced cached fetch (replaces continuous onSnapshot listener to save daily quota)
  useEffect(() => {
    let cancelled = false;
    const cacheKey = 'ad_controls_global';

    const localCached = getCachedData<AdControlsConfig>(cacheKey, { allowStale: true });
    if (localCached) {
      setAdControls(normalizeAdControlsConfig(localCached));
    }

    fetchRemoteContentVersions(false)
      .then(async (versions) => {
        if (cancelled) return;
        const freshCached = getCachedData<AdControlsConfig>(cacheKey, {
          expectedVersion: versions?.adControlsVersion,
        });
        if (freshCached) {
          setAdControls(normalizeAdControlsConfig(freshCached));
          return;
        }
        const remote = await fetchPublicAdControls();
        if (!cancelled && remote) {
          const normalized = normalizeAdControlsConfig(remote);
          setAdControls(normalized);
          setCachedData(cacheKey, normalized, versions?.adControlsVersion);
        }
      })
      .catch(() => {
        // Silent fallback to cached/default config
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useGlobalScriptInjector(adsPermitted, adControls);

  const isUnitAllowed = useMemo(
    () => (unitId: AdUnitId, placement?: AdPlacementAreaKey) => {
      if (!adsPermitted) return false;
      return isAdUnitAllowed(adControls, unitId, placement);
    },
    [adsPermitted, adControls]
  );

  const value = useMemo(
    () => ({
      adsPermitted,
      surface,
      adControls,
      isUnitAllowed,
    }),
    [adsPermitted, surface, adControls, isUnitAllowed]
  );

  return <AdManagerContext.Provider value={value}>{children}</AdManagerContext.Provider>;
}

export function useAdManager() {
  return useContext(AdManagerContext);
}

export function AdPlacement({
  children,
  unitId,
  placement,
  suppress = false,
}: {
  children: ReactNode;
  unitId?: AdUnitId;
  placement?: AdPlacementAreaKey;
  suppress?: boolean;
}) {
  const { isUnitAllowed, adsPermitted } = useAdManager();
  if (!adsPermitted || suppress) return null;
  if (unitId && !isUnitAllowed(unitId, placement)) {
    return null;
  }
  if (placement && !isUnitAllowed('banner5', placement)) {
    return null;
  }
  return <>{children}</>;
}

export function BannerAdWidget({
  bannerId,
  label = 'Sponsored',
  className = '',
  placement,
}: {
  bannerId: BannerUnitId;
  label?: string;
  className?: string;
  placement?: AdPlacementAreaKey;
}) {
  return (
    <AdPlacement unitId={bannerId} placement={placement}>
      <BannerAd bannerId={bannerId} label={label} className={className} />
    </AdPlacement>
  );
}

export function ScriptAdWidget({
  scriptId,
  label = 'Sponsored Partner Content',
  className = '',
  placement,
}: {
  scriptId: ScriptUnitId;
  label?: string;
  className?: string;
  placement?: AdPlacementAreaKey;
}) {
  return (
    <AdPlacement unitId={scriptId} placement={placement}>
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
    <AdPlacement placement="homeFeed">
      <div className="space-y-3 my-4">
        <BannerAd bannerId="banner5" label="Sponsored Study Partner" />
        <NativeAd label="Sponsored Learning Resource" />
      </div>
    </AdPlacement>
  );
}

export function HomeBottomAdSlot() {
  return (
    <AdPlacement placement="homeFeed">
      <div className="my-3">
        <ResponsiveHorizontalBanner label="Sponsored" />
      </div>
    </AdPlacement>
  );
}

export function ExplorePageAdSlot() {
  return (
    <AdPlacement placement="explore">
      <div className="space-y-3 my-5">
        <BannerAd bannerId="banner5" label="Sponsored Discovery" />
        <NativeAd label="Sponsored Learning Tool" />
      </div>
    </AdPlacement>
  );
}

export function StudyContentAdSlot() {
  return (
    <AdPlacement placement="studyMaterial">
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
    <AdPlacement placement="desktopSidebar">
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
    <AdPlacement placement="notesFooter">
      <div className="pt-2">
        <ResponsiveHorizontalBanner label="Sponsored" />
      </div>
    </AdPlacement>
  );
}

export function TestIntroAdSlot() {
  return (
    <AdPlacement placement="testsPages">
      <div className="pt-1">
        <ResponsiveHorizontalBanner label="Sponsored" />
      </div>
    </AdPlacement>
  );
}

export function TestResultAdSlot() {
  return (
    <AdPlacement placement="testsPages">
      <div className="space-y-3 pt-2">
        <BannerAd bannerId="banner5" label="Sponsored" />
      </div>
    </AdPlacement>
  );
}

export function ProfileFooterAdSlot({ isAuthenticated }: { isAuthenticated: boolean }) {
  return (
    <AdPlacement placement="notesFooter" suppress={!isAuthenticated}>
      <div className="pt-2">
        <ResponsiveHorizontalBanner label="Sponsored" />
      </div>
    </AdPlacement>
  );
}

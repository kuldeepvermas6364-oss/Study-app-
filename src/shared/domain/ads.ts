/**
 * Pure Domain Registry & Placement Safety Rules for VidyaSetu Advertising
 * Preserves all 10 supplied publisher ad units, dimensions, and keys verbatim.
 */

export type BannerUnitId = 'banner1' | 'banner2' | 'banner3' | 'banner4' | 'banner5' | 'banner6';
export type ScriptUnitId = 'script1' | 'script2' | 'script3' | 'script4';
export type ViewportTier = 'mobile' | 'tablet' | 'desktop';

export interface BannerAdDefinition {
  id: BannerUnitId;
  name: string;
  width: number;
  height: number;
  key: string;
  scriptUrl: string;
}

export interface ScriptAdDefinition {
  id: ScriptUnitId;
  name: string;
  kind: 'popunder' | 'social_bar' | 'direct_link' | 'native_banner';
  src: string;
  containerId?: string;
  isLink?: boolean;
  dataCfasync?: 'false';
  fetchPriority?: 'high';
}

export const BANNER_AD_UNITS: Record<BannerUnitId, BannerAdDefinition> = {
  banner1: {
    id: 'banner1',
    name: 'Banner 1 (Desktop Leaderboard)',
    width: 728,
    height: 90,
    key: 'ea4f0d3fc14bc08fd142afdaa26f91f5',
    scriptUrl: 'https://www.highperformanceformat.com/ea4f0d3fc14bc08fd142afdaa26f91f5/invoke.js',
  },
  banner2: {
    id: 'banner2',
    name: 'Banner 2 (Mobile Banner)',
    width: 320,
    height: 50,
    key: '54a0efa481158b2b8dc70449a9119615',
    scriptUrl: 'https://www.highperformanceformat.com/54a0efa481158b2b8dc70449a9119615/invoke.js',
  },
  banner3: {
    id: 'banner3',
    name: 'Banner 3 (Desktop Tall Sidebar)',
    width: 160,
    height: 600,
    key: 'f4447724d2a57e670a6e2642d9d20df3',
    scriptUrl: 'https://www.highperformanceformat.com/f4447724d2a57e670a6e2642d9d20df3/invoke.js',
  },
  banner4: {
    id: 'banner4',
    name: 'Banner 4 (Desktop Vertical Sidebar)',
    width: 160,
    height: 300,
    key: 'c16f166f663d72e492f651c241515d64',
    scriptUrl: 'https://www.highperformanceformat.com/c16f166f663d72e492f651c241515d64/invoke.js',
  },
  banner5: {
    id: 'banner5',
    name: 'Banner 5 (In-Feed Medium Rectangle)',
    width: 300,
    height: 250,
    key: '8186f3ea42480cb80a3fa95ee6e5ca27',
    scriptUrl: 'https://www.highperformanceformat.com/8186f3ea42480cb80a3fa95ee6e5ca27/invoke.js',
  },
  banner6: {
    id: 'banner6',
    name: 'Banner 6 (Tablet Banner)',
    width: 468,
    height: 60,
    key: 'c8efb06a0f4f03ebd1ad63a7401f4f4b',
    scriptUrl: 'https://www.highperformanceformat.com/c8efb06a0f4f03ebd1ad63a7401f4f4b/invoke.js',
  },
};

export const SCRIPT_AD_UNITS: Record<ScriptUnitId, ScriptAdDefinition> = {
  script1: {
    id: 'script1',
    name: 'Ad Unit 1 (Popunder)',
    kind: 'popunder',
    src: 'https://abscloud.org/1/42416a4524ae6482b1b5255f43ee6079',
    dataCfasync: 'false',
  },
  script2: {
    id: 'script2',
    name: 'Ad Unit 2 (Social Overlay)',
    kind: 'social_bar',
    src: 'https://bauval.org/14/d473b7ff927f46052dc4ec77db74370b',
    dataCfasync: 'false',
  },
  script3: {
    id: 'script3',
    name: 'Ad Unit 3 (Direct Link)',
    kind: 'direct_link',
    src: 'https://araplhn.org/4/73a4e56aa7a8680ad49dc7375168823d',
    isLink: true,
  },
  script4: {
    id: 'script4',
    name: 'Ad Unit 4 (Native Banner)',
    kind: 'native_banner',
    src: 'https://bauval.org/21/1aa062814ca0d65039a79a7f1157a9b5',
    containerId: 'container-1aa062814ca0d65039a79a7f1157a9b5',
    dataCfasync: 'false',
    fetchPriority: 'high',
  },
};

export interface AdDisplaySurfaceContext {
  currentView: 'landing' | 'normal' | 'audio' | 'admin-login' | 'admin';
  activeSection?: string;
  isExamRunning?: boolean;
  isAuthScreen?: boolean;
  isPdfModalOpen?: boolean;
  hasActiveOverlayBlockingContent?: boolean;
}

/**
 * Strictly determines whether advertisements are permitted on the current screen.
 * Blocks ads during active tests, authentication screens, PDF overlays, and all admin views.
 */
export function canDisplayAdsOnSurface(ctx: AdDisplaySurfaceContext): boolean {
  if (ctx.currentView === 'admin' || ctx.currentView === 'admin-login') {
    return false;
  }
  if (ctx.isExamRunning) {
    return false;
  }
  if (ctx.isAuthScreen) {
    return false;
  }
  if (ctx.isPdfModalOpen) {
    return false;
  }
  if (ctx.hasActiveOverlayBlockingContent) {
    return false;
  }
  return true;
}

/**
 * Determines viewport tier based on window innerWidth without mounting hidden desktop ads on mobile.
 */
export function resolveViewportTier(widthPx: number): ViewportTier {
  if (widthPx >= 1024) return 'desktop';
  if (widthPx >= 640) return 'tablet';
  return 'mobile';
}

/**
 * Selects the responsive horizontal banner unit matching the active viewport tier.
 */
export function selectHorizontalBannerForTier(tier: ViewportTier): BannerAdDefinition {
  if (tier === 'desktop') return BANNER_AD_UNITS.banner1;
  if (tier === 'tablet') return BANNER_AD_UNITS.banner6;
  return BANNER_AD_UNITS.banner2;
}

/**
 * Builds isolated HTML document string for a banner unit inside a sandboxed/same-origin iframe
 * so synchronous document.write() and per-slot window.atOptions never collide across concurrent banners.
 */
export function buildBannerIframeSrcDoc(unit: BannerAdDefinition): string {
  const optionsJson = JSON.stringify({
    key: unit.key,
    format: 'iframe',
    height: unit.height,
    width: unit.width,
    params: {},
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: ${unit.width}px;
    height: ${unit.height}px;
    overflow: hidden;
    background: transparent;
    display: flex;
    align-items: center;
    justify-content: center;
  }
</style>
</head>
<body>
<script type="text/javascript">
  window.atOptions = ${optionsJson};
</script>
<script type="text/javascript" src="${unit.scriptUrl}"></script>
</body>
</html>`;
}

/**
 * Splits study material cards into groups of 8-10 items so an in-feed 300x250 banner
 * is inserted naturally after ~9 items (never mid-question or inside previews).
 */
export function chunkStudyItemsForAds<T>(items: readonly T[], chunkSize = 9, maxAdBreaks = 3): T[][] {
  if (items.length === 0) return [];
  const safeSize = Math.max(8, Math.min(10, Math.round(chunkSize)));
  const groups: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    if (groups.length >= maxAdBreaks) {
      groups.push(items.slice(i));
      break;
    }
    groups.push(items.slice(i, i + safeSize));
  }
  return groups;
}

export const POPUNDER_DISABLED = true as const;

export const REWARD_CENTER_SMARTLINK_URL = SCRIPT_AD_UNITS.script3.src;

export function isPopunderUnit(unitId: ScriptUnitId): boolean {
  return SCRIPT_AD_UNITS[unitId]?.kind === 'popunder';
}

export function buildRewardCenterSmartLinkUrl(subId: string): string {
  const cleanSubId = subId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'reward_center';
  const url = new URL(REWARD_CENTER_SMARTLINK_URL);
  url.searchParams.set('sub_id', cleanSubId);
  return url.toString();
}


/**
 * Pure Domain Registry, Placement Safety Rules & Live Admin Ad Controls for VidyaSetu Advertising
 * Preserves all 10 supplied publisher ad units, dimensions, keys, and URLs verbatim.
 */

export type BannerUnitId = 'banner1' | 'banner2' | 'banner3' | 'banner4' | 'banner5' | 'banner6';
export type ScriptUnitId = 'script1' | 'script2' | 'script3' | 'script4';
export type AdUnitId = BannerUnitId | ScriptUnitId;
export type ViewportTier = 'mobile' | 'tablet' | 'desktop';

export type AdPlacementAreaKey =
  | 'homeFeed'
  | 'explore'
  | 'studyMaterial'
  | 'desktopSidebar'
  | 'notesFooter'
  | 'testsPages'
  | 'rewardCenter';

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

export interface AdUnitCatalogItem {
  id: AdUnitId;
  title: string;
  formatLabel: string;
  dimensions: string;
  hostLabel: string;
  placementSummary: string;
}

export interface AdControlsConfig {
  id: 'global';
  masterEnabled: boolean;
  units: Record<AdUnitId, boolean>;
  placements: Record<AdPlacementAreaKey, boolean>;
  updatedByUid: string;
  updatedAt: string;
}

export const ALL_BANNER_UNIT_IDS: readonly BannerUnitId[] = [
  'banner1',
  'banner2',
  'banner3',
  'banner4',
  'banner5',
  'banner6',
] as const;

export const ALL_SCRIPT_UNIT_IDS: readonly ScriptUnitId[] = [
  'script1',
  'script2',
  'script3',
  'script4',
] as const;

export const ALL_AD_UNIT_IDS: readonly AdUnitId[] = [
  ...ALL_SCRIPT_UNIT_IDS,
  ...ALL_BANNER_UNIT_IDS,
] as const;

export const ALL_AD_PLACEMENT_KEYS: readonly AdPlacementAreaKey[] = [
  'homeFeed',
  'explore',
  'studyMaterial',
  'desktopSidebar',
  'notesFooter',
  'testsPages',
  'rewardCenter',
] as const;

export const BANNER_AD_UNITS: Record<BannerUnitId, BannerAdDefinition> = {
  banner1: {
    id: 'banner1',
    name: 'Banner 1 (Desktop Leaderboard)',
    width: 728,
    height: 90,
    key: 'ea4f0d3fc14bc08fd142afdaa26f91f5',
    scriptUrl: 'https://bauval.org/22/ea4f0d3fc14bc08fd142afdaa26f91f5',
  },
  banner2: {
    id: 'banner2',
    name: 'Banner 2 (Mobile Banner)',
    width: 320,
    height: 50,
    key: '54a0efa481158b2b8dc70449a9119615',
    scriptUrl: 'https://bauval.org/22/54a0efa481158b2b8dc70449a9119615',
  },
  banner3: {
    id: 'banner3',
    name: 'Banner 3 (Desktop Tall Sidebar)',
    width: 160,
    height: 600,
    key: 'f4447724d2a57e670a6e2642d9d20df3',
    scriptUrl: 'https://bauval.org/22/f4447724d2a57e670a6e2642d9d20df3',
  },
  banner4: {
    id: 'banner4',
    name: 'Banner 4 (Desktop Vertical Sidebar)',
    width: 160,
    height: 300,
    key: 'c16f166f663d72e492f651c241515d64',
    scriptUrl: 'https://bauval.org/22/c16f166f663d72e492f651c241515d64',
  },
  banner5: {
    id: 'banner5',
    name: 'Banner 5 (In-Feed Medium Rectangle)',
    width: 300,
    height: 250,
    key: '8186f3ea42480cb80a3fa95ee6e5ca27',
    scriptUrl: 'https://bauval.org/22/8186f3ea42480cb80a3fa95ee6e5ca27',
  },
  banner6: {
    id: 'banner6',
    name: 'Banner 6 (Tablet Banner)',
    width: 468,
    height: 60,
    key: 'c8efb06a0f4f03ebd1ad63a7401f4f4b',
    scriptUrl: 'https://bauval.org/22/c8efb06a0f4f03ebd1ad63a7401f4f4b',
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
    name: 'Ad Unit 3 (Direct Link / SmartLink)',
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

export const ALL_AD_UNIT_CATALOG: readonly AdUnitCatalogItem[] = [
  {
    id: 'script1',
    title: 'Popunder Script',
    formatLabel: 'Popunder',
    dimensions: 'Full Window Trigger',
    hostLabel: 'abscloud.org/1/4241...',
    placementSummary: 'Global public learning shell (auto-blocked in Admin, Exam, Auth & PDF reader)',
  },
  {
    id: 'script2',
    title: 'Social Bar / Overlay',
    formatLabel: 'Social Overlay',
    dimensions: 'Floating Responsive',
    hostLabel: 'bauval.org/14/d473...',
    placementSummary: 'Global floating student bar (auto-hidden in Admin, Exam, Auth & PDF reader)',
  },
  {
    id: 'script3',
    title: 'Direct Link / SmartLink',
    formatLabel: 'Direct Link',
    dimensions: 'Action Button / Card',
    hostLabel: 'araplhn.org/4/73a4...',
    placementSummary: 'Reward Center (+3 Coins Click-to-Earn) & Sponsored Resource cards',
  },
  {
    id: 'script4',
    title: 'Native Banner Widget',
    formatLabel: 'Native Banner',
    dimensions: 'Fluid Container',
    hostLabel: 'bauval.org/21/1aa0...',
    placementSummary: 'Home Feed, Explore Discovery & Study Material hub breaks',
  },
  {
    id: 'banner1',
    title: 'Desktop Leaderboard',
    formatLabel: 'Iframe Banner',
    dimensions: '728 × 90',
    hostLabel: 'bauval.org/22/ea4f...',
    placementSummary: 'Desktop footer banners (Home bottom, Notes footer, Practice Test intro, Profile)',
  },
  {
    id: 'banner2',
    title: 'Mobile Compact Banner',
    formatLabel: 'Iframe Banner',
    dimensions: '320 × 50',
    hostLabel: 'bauval.org/22/54a0...',
    placementSummary: 'Mobile viewport horizontal banner slots (<640px screens)',
  },
  {
    id: 'banner3',
    title: 'Desktop Tall Skyscraper',
    formatLabel: 'Iframe Banner',
    dimensions: '160 × 600',
    hostLabel: 'bauval.org/22/f444...',
    placementSummary: 'XL Desktop right sticky sidebar (Normal Dashboard)',
  },
  {
    id: 'banner4',
    title: 'Desktop Vertical Sidebar',
    formatLabel: 'Iframe Banner',
    dimensions: '160 × 300',
    hostLabel: 'bauval.org/22/c16f...',
    placementSummary: 'XL Desktop right sticky sidebar above 160×600 unit',
  },
  {
    id: 'banner5',
    title: 'Medium Rectangle',
    formatLabel: 'Iframe Banner',
    dimensions: '300 × 250',
    hostLabel: 'bauval.org/22/8186...',
    placementSummary: 'Home feed, Explore, Study Material breaks & Test Result summary',
  },
  {
    id: 'banner6',
    title: 'Tablet Horizontal Banner',
    formatLabel: 'Iframe Banner',
    dimensions: '468 × 60',
    hostLabel: 'bauval.org/22/c8ef...',
    placementSummary: 'Tablet viewport horizontal banner slots (640px–1023px screens)',
  },
] as const;

export const AD_PLACEMENT_LABELS: Record<
  AdPlacementAreaKey,
  { label: string; description: string }
> = {
  homeFeed: {
    label: 'Home Feed & Landing',
    description: 'Home dashboard feed card and bottom horizontal banner',
  },
  explore: {
    label: 'Explore & Discovery',
    description: 'Explore section in-feed 300×250 & Native Banner',
  },
  studyMaterial: {
    label: 'Study Material Hub',
    description: 'Subject cards list breaks & bottom study partner block',
  },
  desktopSidebar: {
    label: 'Desktop Sticky Sidebar',
    description: 'Right rail 160×300 and 160×600 skyscraper ads on large screens',
  },
  notesFooter: {
    label: 'Notes & Profile Footers',
    description: 'Non-intrusive bottom horizontal banners below Notes Reader and Profile',
  },
  testsPages: {
    label: 'Practice Tests (Intro & Result)',
    description: 'Shown before test starts and on result summary (never during live test)',
  },
  rewardCenter: {
    label: 'Reward Center (+3 Coins Click-to-Earn)',
    description: 'Controls Click-to-Earn Sponsored Direct Link offers inside Student Wallet',
  },
};

export const DEFAULT_AD_CONTROLS_CONFIG: AdControlsConfig = {
  id: 'global',
  masterEnabled: true,
  units: {
    script1: true,
    script2: true,
    script3: true,
    script4: true,
    banner1: true,
    banner2: true,
    banner3: true,
    banner4: true,
    banner5: true,
    banner6: true,
  },
  placements: {
    homeFeed: true,
    explore: true,
    studyMaterial: true,
    desktopSidebar: true,
    notesFooter: true,
    testsPages: true,
    rewardCenter: true,
  },
  updatedByUid: 'system-default',
  updatedAt: new Date(0).toISOString(),
};

export function createDefaultAdControlsConfig(): AdControlsConfig {
  return {
    id: 'global',
    masterEnabled: DEFAULT_AD_CONTROLS_CONFIG.masterEnabled,
    units: { ...DEFAULT_AD_CONTROLS_CONFIG.units },
    placements: { ...DEFAULT_AD_CONTROLS_CONFIG.placements },
    updatedByUid: DEFAULT_AD_CONTROLS_CONFIG.updatedByUid,
    updatedAt: DEFAULT_AD_CONTROLS_CONFIG.updatedAt,
  };
}

export function normalizeAdControlsConfig(input: unknown): AdControlsConfig {
  const base = createDefaultAdControlsConfig();
  if (!input || typeof input !== 'object') {
    return base;
  }
  const obj = input as Record<string, unknown>;

  if (typeof obj.masterEnabled === 'boolean') {
    base.masterEnabled = obj.masterEnabled;
  }

  if (obj.units && typeof obj.units === 'object') {
    const rawUnits = obj.units as Record<string, unknown>;
    for (const unitId of ALL_AD_UNIT_IDS) {
      if (typeof rawUnits[unitId] === 'boolean') {
        base.units[unitId] = rawUnits[unitId] as boolean;
      }
    }
  }

  if (obj.placements && typeof obj.placements === 'object') {
    const rawPlacements = obj.placements as Record<string, unknown>;
    for (const key of ALL_AD_PLACEMENT_KEYS) {
      if (typeof rawPlacements[key] === 'boolean') {
        base.placements[key] = rawPlacements[key] as boolean;
      }
    }
  }

  if (typeof obj.updatedByUid === 'string' && obj.updatedByUid.trim()) {
    base.updatedByUid = obj.updatedByUid.trim().slice(0, 128);
  }
  if (typeof obj.updatedAt === 'string' && obj.updatedAt.trim()) {
    base.updatedAt = obj.updatedAt.trim().slice(0, 64);
  }

  return base;
}

export function isAdUnitAllowed(
  config: AdControlsConfig,
  unitId: AdUnitId,
  placement?: AdPlacementAreaKey
): boolean {
  if (!config.masterEnabled) return false;
  if (!config.units[unitId]) return false;
  if (placement && !config.placements[placement]) return false;
  return true;
}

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
 * so synchronous execution and per-slot atOptions never collide across concurrent banners.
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
  atOptions = ${optionsJson};
</script>
<script type="text/javascript" data-cfasync="false" src="${unit.scriptUrl}"></script>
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

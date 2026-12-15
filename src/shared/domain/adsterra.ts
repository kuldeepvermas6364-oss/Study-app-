/**
 * Pure Domain Logic for VidyaSetu Adsterra Publisher Analytics
 * Zero fake data: performs deterministic normalization, aggregation, period comparison,
 * SmartLink/Reward Center separation, historical Popunder tagging, and CSV serialization.
 */

import type {
  AdsterraAppPlacementRegistryItem,
  AdsterraChartPoint,
  AdsterraCountryAnalytics,
  AdsterraDatePreset,
  AdsterraDeviceAnalytics,
  AdsterraDimensionMetricRow,
  AdsterraGroupBy,
  AdsterraGroupedReportRow,
  AdsterraKpiOverview,
  AdsterraMetricComparison,
  AdsterraPlacementAnalytics,
  AdsterraPlacementMetadata,
  AdsterraSmartLinkAnalytics,
  AdsterraStatRow,
  AdsterraWebsiteRecord,
} from '../types/adsterra.ts';
import { REWARD_CENTER_SMARTLINK_URL } from './ads.ts';

export const ADSTERRA_API_BASE_URL = 'https://api3.adsterratools.com/publisher';
export const ADSTERRA_ENV_VAR_NAME = 'ADSTERRA_API_KEY' as const;

export const VIDYASETU_AD_PLACEMENT_REGISTRY: readonly Omit<
  AdsterraAppPlacementRegistryItem,
  'lastActivityDate'
>[] = [
  {
    id: 'reward_center_daily_offer',
    page: 'Student Profile -> Daily Rewards Center',
    location: 'DailyRewardsSection -> Explore Partner Study & Scholarship Offers button',
    smartLinkId: 'script3 (araplhn.org)',
    subId: 'reward_center_daily_offer',
    format: 'SmartLink',
    status: 'active',
    triggerPolicy: 'Designated Reward Center user-click only (opens in new tab).',
  },
  {
    id: 'test_result_smartlink',
    page: 'Practice Test -> Test Results Screen',
    location: 'TestResultAdSlot (removed)',
    smartLinkId: 'script3 (araplhn.org)',
    subId: 'test_result',
    format: 'SmartLink',
    status: 'removed',
    triggerPolicy: 'Removed so SmartLink only triggers on Reward Center user clicks.',
  },
  {
    id: 'global_popunder_script1',
    page: 'Global App Shell (AdManagerProvider)',
    location: 'Global Script Injection (removed)',
    smartLinkId: 'script1 (abscloud.org)',
    subId: 'legacy_popunder',
    format: 'Popunder',
    status: 'removed',
    triggerPolicy: 'Permanently disabled and removed from application.',
  },
];

export function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value.replace(/[$,%\s,]/g, '');
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

export function roundMoney(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 10000) / 10000;
}

export function roundDisplayMoney(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

export function computeCtr(clicks: number, impressions: number): number {
  if (impressions <= 0 || clicks <= 0) return 0;
  return Math.round(((clicks / impressions) * 100) * 100) / 100;
}

export function computeCpm(revenue: number, impressions: number): number {
  if (impressions <= 0 || revenue <= 0) return 0;
  return Math.round(((revenue / (impressions / 1000)) * 100)) / 100;
}

export function computePercentChange(
  current: number,
  previous: number | null,
  hasPreviousData: boolean
): AdsterraMetricComparison {
  if (!hasPreviousData || previous === null || previous <= 0) {
    return {
      current: roundMoney(current),
      previous: hasPreviousData ? roundMoney(previous ?? 0) : null,
      changePercent: null,
    };
  }
  const pct = ((current - previous) / previous) * 100;
  return {
    current: roundMoney(current),
    previous: roundMoney(previous),
    changePercent: Math.round(pct * 10) / 10,
  };
}

export function isPopunderFormat(rawFormat: string, rawName = ''): boolean {
  const hay = `${rawFormat} ${rawName}`.toLowerCase();
  return hay.includes('popunder') || hay.includes('pop-under') || hay.includes('pop under');
}

export function isSmartLinkFormat(rawFormat: string, rawName = ''): boolean {
  const hay = `${rawFormat} ${rawName}`.toLowerCase();
  return hay.includes('smartlink') || hay.includes('smart link') || hay.includes('direct link') || hay.includes('direct_link');
}

export function isRewardCenterSubId(subId: string): boolean {
  const clean = subId.trim().toLowerCase();
  return (
    clean.includes('reward_center') ||
    clean.includes('reward-center') ||
    clean.includes('rewardcenter') ||
    clean.includes('reward_streak')
  );
}

export function formatUtcDateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftUtcDateKey(dateKey: string, deltaDays: number): string {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateKey;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatUtcDateKey(dt);
}

export function daysBetweenInclusive(startDate: string, finishDate: string): number {
  const s = Date.parse(`${startDate}T00:00:00Z`);
  const f = Date.parse(`${finishDate}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(f) || f < s) return 1;
  return Math.max(1, Math.round((f - s) / 86_400_000) + 1);
}

export function resolveAdsterraDateRange(params: {
  preset?: AdsterraDatePreset;
  startDate?: string;
  finishDate?: string;
  now?: Date;
}): {
  preset: AdsterraDatePreset;
  startDate: string;
  finishDate: string;
  prevStartDate: string;
  prevFinishDate: string;
} {
  const now = params.now ?? new Date();
  const todayKey = formatUtcDateKey(now);
  const yesterdayKey = shiftUtcDateKey(todayKey, -1);
  const preset: AdsterraDatePreset = params.preset || 'last_30_days';

  let startDate = shiftUtcDateKey(todayKey, -29);
  let finishDate = todayKey;

  if (preset === 'today') {
    startDate = todayKey;
    finishDate = todayKey;
  } else if (preset === 'yesterday') {
    startDate = yesterdayKey;
    finishDate = yesterdayKey;
  } else if (preset === 'last_7_days') {
    startDate = shiftUtcDateKey(todayKey, -6);
    finishDate = todayKey;
  } else if (preset === 'last_30_days') {
    startDate = shiftUtcDateKey(todayKey, -29);
    finishDate = todayKey;
  } else if (preset === 'this_month') {
    startDate = `${todayKey.slice(0, 7)}-01`;
    finishDate = todayKey;
  } else if (preset === 'last_month') {
    const firstOfThisMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 86_400_000);
    const firstOfPrevMonth = new Date(
      Date.UTC(lastOfPrevMonth.getUTCFullYear(), lastOfPrevMonth.getUTCMonth(), 1)
    );
    startDate = formatUtcDateKey(firstOfPrevMonth);
    finishDate = formatUtcDateKey(lastOfPrevMonth);
  } else if (preset === 'custom') {
    const validStart = typeof params.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.startDate.trim())
      ? params.startDate.trim()
      : shiftUtcDateKey(todayKey, -29);
    const validFinish = typeof params.finishDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(params.finishDate.trim())
      ? params.finishDate.trim()
      : todayKey;
    if (validStart <= validFinish) {
      startDate = validStart;
      finishDate = validFinish;
    } else {
      startDate = validFinish;
      finishDate = validStart;
    }
  }

  const spanDays = daysBetweenInclusive(startDate, finishDate);
  const prevFinishDate = shiftUtcDateKey(startDate, -1);
  const prevStartDate = shiftUtcDateKey(prevFinishDate, -(spanDays - 1));

  return {
    preset,
    startDate,
    finishDate,
    prevStartDate,
    prevFinishDate,
  };
}

function unwrapItemsArray(payload: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(payload)) {
    return payload.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
  }
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      return obj.items.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
    }
    if (Array.isArray(obj.data)) {
      return obj.data.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
    }
  }
  return [];
}

export function normalizeAdsterraDomains(payload: unknown): AdsterraWebsiteRecord[] {
  return unwrapItemsArray(payload).map((item, idx) => {
    const id = String(item.id ?? item.domain_id ?? idx + 1);
    const title = String(item.title ?? item.name ?? item.domain ?? `Website ${id}`).trim();
    const domain = String(item.domain ?? item.url ?? item.alias ?? title).trim();
    const alias = typeof item.alias === 'string' ? item.alias.trim() : undefined;
    const status = String(item.status ?? item.state ?? 'active').toLowerCase();
    return { id, title, domain, alias, status };
  });
}

export function normalizeAdsterraPlacements(
  payload: unknown,
  websites: AdsterraWebsiteRecord[]
): AdsterraPlacementMetadata[] {
  const siteById = new Map(websites.map((w) => [w.id, w]));

  return unwrapItemsArray(payload).map((item, idx) => {
    const id = String(item.id ?? item.placement_id ?? idx + 1);
    const name = String(item.title ?? item.name ?? item.alias ?? `Placement ${id}`).trim();
    const alias = typeof item.alias === 'string' ? item.alias.trim() : undefined;
    const websiteId = String(item.domain_id ?? item.website_id ?? '');
    const site = siteById.get(websiteId);
    const websiteName = String(
      item.domain_title ?? item.domain ?? site?.title ?? site?.domain ?? (websiteId ? `Domain ${websiteId}` : 'Unassigned')
    ).trim();
    const adFormat = String(item.format ?? item.type ?? item.ad_format ?? 'Unknown').trim();
    const popunder = isPopunderFormat(adFormat, name);
    const smartLink = isSmartLinkFormat(adFormat, name);
    const rawState = String(item.status ?? item.state ?? 'active').toLowerCase();
    const isInactive = popunder || rawState.includes('inactive') || rawState.includes('removed') || rawState.includes('paused');

    return {
      id,
      name,
      alias,
      websiteId,
      websiteName,
      adFormat: popunder ? 'Popunder (Removed)' : smartLink ? 'SmartLink' : adFormat,
      isSmartLink: smartLink,
      isPopunder: popunder,
      status: isInactive ? 'historical_inactive' : 'active',
    };
  });
}

export function normalizeAdsterraStatsRows(
  payload: unknown,
  websites: AdsterraWebsiteRecord[],
  placements: AdsterraPlacementMetadata[]
): AdsterraStatRow[] {
  const siteById = new Map(websites.map((w) => [w.id, w]));
  const placementById = new Map(placements.map((p) => [p.id, p]));

  return unwrapItemsArray(payload).map((item) => {
    const rawDate = item.date ?? item.day ?? '';
    const date = typeof rawDate === 'string' ? rawDate.trim().slice(0, 10) : '';

    const rawWebsiteId = item.domain_id ?? item.website_id ?? (typeof item.domain === 'number' ? item.domain : '');
    const websiteId = rawWebsiteId !== undefined && rawWebsiteId !== null ? String(rawWebsiteId) : '';
    const siteFromList = websiteId ? siteById.get(websiteId) : undefined;

    const rawPlacementId = item.placement_id ?? (typeof item.placement === 'number' ? item.placement : '');
    const placementId = rawPlacementId !== undefined && rawPlacementId !== null ? String(rawPlacementId) : '';
    const plFromList = placementId ? placementById.get(placementId) : undefined;

    const websiteName = String(
      item.domain_title ??
        (typeof item.domain === 'string' ? item.domain : '') ??
        plFromList?.websiteName ??
        siteFromList?.title ??
        siteFromList?.domain ??
        (websiteId ? `Domain ${websiteId}` : '')
    ).trim();

    const placementName = String(
      item.placement_title ??
        (typeof item.placement === 'string' ? item.placement : '') ??
        plFromList?.name ??
        (placementId ? `Placement ${placementId}` : '')
    ).trim();

    const adFormat = String(
      item.format ?? item.ad_format ?? plFromList?.adFormat ?? (isSmartLinkFormat('', placementName) ? 'SmartLink' : '')
    ).trim();

    const popunder = Boolean(plFromList?.isPopunder) || isPopunderFormat(adFormat, placementName);
    const smartLink = Boolean(plFromList?.isSmartLink) || isSmartLinkFormat(adFormat, placementName);

    const subId = String(item.placement_sub_id ?? item.sub_id ?? item.subid ?? '').trim();
    const rewardCenter = isRewardCenterSubId(subId) || placementName.toLowerCase().includes('reward');
    const country = String(item.country ?? item.country_code ?? '').trim();
    const os = typeof item.os === 'string' ? item.os.trim() : undefined;
    const browser = typeof item.browser === 'string' ? item.browser.trim() : undefined;

    const impressions = Math.max(0, Math.round(toNumber(item.impression ?? item.impressions)));
    const clicks = Math.max(0, Math.round(toNumber(item.clicks ?? item.click)));
    const revenue = roundMoney(Math.max(0, toNumber(item.revenue ?? item.money ?? item.earnings)));
    const rawCtr = toNumber(item.ctr);
    const rawCpm = toNumber(item.cpm ?? item.ecpm);

    return {
      date,
      websiteId: websiteId || plFromList?.websiteId || '',
      websiteName: websiteName || 'Unknown Website',
      placementId,
      placementName: placementName || (placementId ? `Placement ${placementId}` : 'All Placements'),
      adFormat: popunder ? 'Popunder (Removed)' : smartLink ? 'SmartLink' : adFormat || 'Unknown',
      isSmartLink: smartLink,
      isHistoricalPopunder: popunder,
      smartLinkId: smartLink ? placementId || placementName : '',
      smartLinkName: smartLink ? placementName : '',
      subId,
      isRewardCenter: rewardCenter,
      country,
      os,
      browser,
      impressions,
      clicks,
      ctr: rawCtr > 0 ? Math.round(rawCtr * 100) / 100 : computeCtr(clicks, impressions),
      cpm: rawCpm > 0 ? Math.round(rawCpm * 100) / 100 : computeCpm(revenue, impressions),
      revenue,
    };
  });
}

function sumRows(rows: readonly AdsterraStatRow[]) {
  let impressions = 0;
  let clicks = 0;
  let revenue = 0;
  for (const row of rows) {
    impressions += row.impressions;
    clicks += row.clicks;
    revenue += row.revenue;
  }
  return {
    impressions,
    clicks,
    revenue: roundMoney(revenue),
    ctr: computeCtr(clicks, impressions),
    cpm: computeCpm(revenue, impressions),
  };
}

function filterByDateBounds(rows: readonly AdsterraStatRow[], startDate: string, finishDate: string): AdsterraStatRow[] {
  return rows.filter((r) => r.date && r.date >= startDate && r.date <= finishDate);
}

export function computeAdsterraKpis(params: {
  dailyRows: readonly AdsterraStatRow[];
  startDate: string;
  finishDate: string;
  prevStartDate: string;
  prevFinishDate: string;
  now?: Date;
}): AdsterraKpiOverview {
  const now = params.now ?? new Date();
  const todayKey = formatUtcDateKey(now);
  const yesterdayKey = shiftUtcDateKey(todayKey, -1);
  const last7Start = shiftUtcDateKey(todayKey, -6);
  const prev7Start = shiftUtcDateKey(todayKey, -13);
  const prev7End = shiftUtcDateKey(todayKey, -7);
  const last30Start = shiftUtcDateKey(todayKey, -29);
  const prev30Start = shiftUtcDateKey(todayKey, -59);
  const prev30End = shiftUtcDateKey(todayKey, -30);

  const thisMonthStart = `${todayKey.slice(0, 7)}-01`;
  const lastMonthBounds = resolveAdsterraDateRange({ preset: 'last_month', now });

  const todayRows = filterByDateBounds(params.dailyRows, todayKey, todayKey);
  const yesterdayRows = filterByDateBounds(params.dailyRows, yesterdayKey, yesterdayKey);
  const last7Rows = filterByDateBounds(params.dailyRows, last7Start, todayKey);
  const prev7Rows = filterByDateBounds(params.dailyRows, prev7Start, prev7End);
  const last30Rows = filterByDateBounds(params.dailyRows, last30Start, todayKey);
  const prev30Rows = filterByDateBounds(params.dailyRows, prev30Start, prev30End);
  const thisMonthRows = filterByDateBounds(params.dailyRows, thisMonthStart, todayKey);
  const lastMonthRows = filterByDateBounds(
    params.dailyRows,
    lastMonthBounds.startDate,
    lastMonthBounds.finishDate
  );

  const rangeRows = filterByDateBounds(params.dailyRows, params.startDate, params.finishDate);
  const prevRangeRows = filterByDateBounds(params.dailyRows, params.prevStartDate, params.prevFinishDate);

  const allTotals = sumRows(params.dailyRows);
  const todayTotals = sumRows(todayRows);
  const yesterdayTotals = sumRows(yesterdayRows);
  const last7Totals = sumRows(last7Rows);
  const prev7Totals = sumRows(prev7Rows);
  const last30Totals = sumRows(last30Rows);
  const prev30Totals = sumRows(prev30Rows);
  const thisMonthTotals = sumRows(thisMonthRows);
  const lastMonthTotals = sumRows(lastMonthRows);
  const rangeTotals = sumRows(rangeRows);
  const prevRangeTotals = sumRows(prevRangeRows);

  return {
    hasData: params.dailyRows.length > 0,
    currency: 'USD',
    totalRevenue: allTotals.revenue,
    todayRevenue: todayTotals.revenue,
    yesterdayRevenue: yesterdayTotals.revenue,
    last7DaysRevenue: last7Totals.revenue,
    last30DaysRevenue: last30Totals.revenue,
    thisMonthRevenue: thisMonthTotals.revenue,
    lastMonthRevenue: lastMonthTotals.revenue,
    totalImpressions: rangeTotals.impressions,
    totalClicks: rangeTotals.clicks,
    averageCtr: rangeTotals.ctr,
    averageCpm: rangeTotals.cpm,
    todayImpressions: todayTotals.impressions,
    yesterdayImpressions: yesterdayTotals.impressions,
    todayClicks: todayTotals.clicks,
    yesterdayClicks: yesterdayTotals.clicks,
    comparisons: {
      todayVsYesterday: computePercentChange(
        todayTotals.revenue,
        yesterdayTotals.revenue,
        yesterdayRows.length > 0
      ),
      last7VsPrev7: computePercentChange(last7Totals.revenue, prev7Totals.revenue, prev7Rows.length > 0),
      last30VsPrev30: computePercentChange(last30Totals.revenue, prev30Totals.revenue, prev30Rows.length > 0),
      thisMonthVsLastMonth: computePercentChange(
        thisMonthTotals.revenue,
        lastMonthTotals.revenue,
        lastMonthRows.length > 0
      ),
      rangeImpressions: computePercentChange(
        rangeTotals.impressions,
        prevRangeTotals.impressions,
        prevRangeRows.length > 0
      ),
      rangeClicks: computePercentChange(
        rangeTotals.clicks,
        prevRangeTotals.clicks,
        prevRangeRows.length > 0
      ),
      rangeCtr: computePercentChange(rangeTotals.ctr, prevRangeTotals.ctr, prevRangeRows.length > 0),
      rangeCpm: computePercentChange(rangeTotals.cpm, prevRangeTotals.cpm, prevRangeRows.length > 0),
    },
  };
}

function getIsoWeekKey(dateKey: string): string {
  const dt = new Date(`${dateKey}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return dateKey;
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function buildChartSeriesFromDailyRows(dailyRows: readonly AdsterraStatRow[]): {
  daily: AdsterraChartPoint[];
  weekly: AdsterraChartPoint[];
  monthly: AdsterraChartPoint[];
} {
  const dailyMap = new Map<string, { impressions: number; clicks: number; revenue: number }>();
  const weeklyMap = new Map<string, { impressions: number; clicks: number; revenue: number }>();
  const monthlyMap = new Map<string, { impressions: number; clicks: number; revenue: number }>();

  for (const row of dailyRows) {
    if (!row.date) continue;
    const dBucket = dailyMap.get(row.date) ?? { impressions: 0, clicks: 0, revenue: 0 };
    dBucket.impressions += row.impressions;
    dBucket.clicks += row.clicks;
    dBucket.revenue += row.revenue;
    dailyMap.set(row.date, dBucket);

    const wKey = getIsoWeekKey(row.date);
    const wBucket = weeklyMap.get(wKey) ?? { impressions: 0, clicks: 0, revenue: 0 };
    wBucket.impressions += row.impressions;
    wBucket.clicks += row.clicks;
    wBucket.revenue += row.revenue;
    weeklyMap.set(wKey, wBucket);

    const mKey = row.date.slice(0, 7);
    const mBucket = monthlyMap.get(mKey) ?? { impressions: 0, clicks: 0, revenue: 0 };
    mBucket.impressions += row.impressions;
    mBucket.clicks += row.clicks;
    mBucket.revenue += row.revenue;
    monthlyMap.set(mKey, mBucket);
  }

  const toPoints = (map: Map<string, { impressions: number; clicks: number; revenue: number }>) =>
    Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, agg]) => ({
        key,
        label: key,
        revenue: roundMoney(agg.revenue),
        impressions: agg.impressions,
        clicks: agg.clicks,
        ctr: computeCtr(agg.clicks, agg.impressions),
        cpm: computeCpm(agg.revenue, agg.impressions),
      }));

  return {
    daily: toPoints(dailyMap),
    weekly: toPoints(weeklyMap),
    monthly: toPoints(monthlyMap),
  };
}

export function buildPlacementAnalytics(params: {
  placementsMeta: readonly AdsterraPlacementMetadata[];
  placementRows: readonly AdsterraStatRow[];
}): {
  placements: AdsterraPlacementAnalytics[];
  bestPlacement: AdsterraPlacementAnalytics | null;
} {
  const aggMap = new Map<
    string,
    {
      meta?: AdsterraPlacementMetadata;
      placementName: string;
      websiteId: string;
      websiteName: string;
      adFormat: string;
      isSmartLink: boolean;
      isPopunder: boolean;
      impressions: number;
      clicks: number;
      revenue: number;
      lastActivityDate: string | null;
    }
  >();

  for (const meta of params.placementsMeta) {
    aggMap.set(meta.id, {
      meta,
      placementName: meta.name,
      websiteId: meta.websiteId,
      websiteName: meta.websiteName,
      adFormat: meta.adFormat,
      isSmartLink: meta.isSmartLink,
      isPopunder: meta.isPopunder,
      impressions: 0,
      clicks: 0,
      revenue: 0,
      lastActivityDate: null,
    });
  }

  for (const row of params.placementRows) {
    const id = row.placementId || row.placementName || 'unknown';
    const existing = aggMap.get(id) ?? {
      placementName: row.placementName,
      websiteId: row.websiteId,
      websiteName: row.websiteName,
      adFormat: row.adFormat,
      isSmartLink: row.isSmartLink,
      isPopunder: row.isHistoricalPopunder,
      impressions: 0,
      clicks: 0,
      revenue: 0,
      lastActivityDate: null,
    };
    existing.impressions += row.impressions;
    existing.clicks += row.clicks;
    existing.revenue += row.revenue;
    if (row.date && (!existing.lastActivityDate || row.date > existing.lastActivityDate)) {
      if (row.impressions > 0 || row.clicks > 0 || row.revenue > 0) {
        existing.lastActivityDate = row.date;
      }
    }
    aggMap.set(id, existing);
  }

  const placements: AdsterraPlacementAnalytics[] = Array.from(aggMap.entries())
    .map(([placementId, item]) => {
      const popunder = item.isPopunder || isPopunderFormat(item.adFormat, item.placementName);
      const isInactive =
        popunder ||
        item.meta?.status === 'historical_inactive' ||
        (!item.isSmartLink && item.impressions === 0 && item.clicks === 0 && item.revenue === 0);

      return {
        placementId,
        placementName: item.placementName,
        websiteId: item.websiteId,
        websiteName: item.websiteName,
        adFormat: popunder ? 'Popunder (Removed · Historical)' : item.adFormat,
        isSmartLink: item.isSmartLink,
        isPopunder: popunder,
        status: isInactive ? ('historical_inactive' as const) : ('active' as const),
        impressions: item.impressions,
        clicks: item.clicks,
        ctr: computeCtr(item.clicks, item.impressions),
        cpm: computeCpm(item.revenue, item.impressions),
        revenue: roundMoney(item.revenue),
        lastActivityDate: item.lastActivityDate,
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.impressions - a.impressions);

  const nonZeroPlacements = placements.filter(
    (p) => p.revenue > 0 || p.impressions > 0 || p.clicks > 0
  );
  const activeBest = nonZeroPlacements.find((p) => p.status === 'active');
  const bestPlacement = activeBest ?? nonZeroPlacements[0] ?? null;

  return { placements, bestPlacement };
}

export function buildSmartLinkAnalytics(params: {
  placementsMeta: readonly AdsterraPlacementMetadata[];
  placementRows: readonly AdsterraStatRow[];
  subIdRows: readonly AdsterraStatRow[];
}): {
  smartLinks: AdsterraSmartLinkAnalytics[];
  rewardCenterSummary: {
    impressions: number;
    clicks: number;
    ctr: number;
    cpm: number;
    revenue: number;
    otherSmartLinksRevenue: number;
    otherSmartLinksClicks: number;
  };
} {
  const sourceRows =
    params.subIdRows.length > 0
      ? params.subIdRows
      : params.placementRows.filter((r) => r.isSmartLink || r.isRewardCenter);

  const grouped = new Map<
    string,
    {
      id: string;
      name: string;
      websiteId: string;
      websiteName: string;
      placementId: string;
      subId: string;
      isRewardCenter: boolean;
      rows: AdsterraStatRow[];
    }
  >();

  for (const row of sourceRows) {
    if (!row.isSmartLink && !row.isRewardCenter && !row.subId) continue;
    const subId = row.subId || 'default';
    const key = `${row.placementId || 'sl'}__${subId}`;
    const bucket = grouped.get(key) ?? {
      id: key,
      name: row.smartLinkName || row.placementName || 'SmartLink',
      websiteId: row.websiteId,
      websiteName: row.websiteName,
      placementId: row.placementId,
      subId,
      isRewardCenter: row.isRewardCenter || isRewardCenterSubId(subId),
      rows: [],
    };
    bucket.rows.push(row);
    grouped.set(key, bucket);
  }

  // Include configured SmartLink placements with zero rows so admin sees active SmartLink registry metadata
  for (const pl of params.placementsMeta) {
    if (!pl.isSmartLink) continue;
    const hasEntry = Array.from(grouped.values()).some((g) => g.placementId === pl.id);
    if (!hasEntry) {
      grouped.set(`${pl.id}__default`, {
        id: `${pl.id}__default`,
        name: pl.name,
        websiteId: pl.websiteId,
        websiteName: pl.websiteName,
        placementId: pl.id,
        subId: 'reward_center_daily_offer',
        isRewardCenter: pl.name.toLowerCase().includes('reward'),
        rows: [],
      });
    }
  }

  const smartLinks: AdsterraSmartLinkAnalytics[] = Array.from(grouped.values())
    .map((entry) => {
      const totals = sumRows(entry.rows);
      const byDate = buildChartSeriesFromDailyRows(entry.rows).daily;
      const lastActivityDate =
        byDate.length > 0 ? byDate[byDate.length - 1].key : null;

      return {
        id: entry.id,
        name: entry.name,
        websiteId: entry.websiteId,
        websiteName: entry.websiteName,
        placementId: entry.placementId,
        subId: entry.subId,
        isRewardCenter: entry.isRewardCenter,
        impressions: totals.impressions,
        clicks: totals.clicks,
        ctr: totals.ctr,
        cpm: totals.cpm,
        revenue: totals.revenue,
        lastActivityDate,
        byDate,
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.clicks - a.clicks);

  const rewardItems = smartLinks.filter((s) => s.isRewardCenter);
  const otherItems = smartLinks.filter((s) => !s.isRewardCenter);

  const rewardImpressions = rewardItems.reduce((a, b) => a + b.impressions, 0);
  const rewardClicks = rewardItems.reduce((a, b) => a + b.clicks, 0);
  const rewardRevenue = roundMoney(rewardItems.reduce((a, b) => a + b.revenue, 0));

  return {
    smartLinks,
    rewardCenterSummary: {
      impressions: rewardImpressions,
      clicks: rewardClicks,
      ctr: computeCtr(rewardClicks, rewardImpressions),
      cpm: computeCpm(rewardRevenue, rewardImpressions),
      revenue: rewardRevenue,
      otherSmartLinksRevenue: roundMoney(otherItems.reduce((a, b) => a + b.revenue, 0)),
      otherSmartLinksClicks: otherItems.reduce((a, b) => a + b.clicks, 0),
    },
  };
}

export function buildCountryAnalytics(countryRows: readonly AdsterraStatRow[]): AdsterraCountryAnalytics[] {
  const map = new Map<string, { impressions: number; clicks: number; revenue: number }>();
  for (const row of countryRows) {
    const country = row.country || 'Unknown';
    const cur = map.get(country) ?? { impressions: 0, clicks: 0, revenue: 0 };
    cur.impressions += row.impressions;
    cur.clicks += row.clicks;
    cur.revenue += row.revenue;
    map.set(country, cur);
  }
  return Array.from(map.entries())
    .map(([country, agg]) => ({
      country,
      impressions: agg.impressions,
      clicks: agg.clicks,
      ctr: computeCtr(agg.clicks, agg.impressions),
      cpm: computeCpm(agg.revenue, agg.impressions),
      revenue: roundMoney(agg.revenue),
    }))
    .sort((a, b) => b.revenue - a.revenue || b.impressions - a.impressions);
}

export function buildDeviceAnalytics(
  osRowsInput: readonly AdsterraStatRow[],
  browserRowsInput: readonly AdsterraStatRow[]
): AdsterraDeviceAnalytics {
  const aggregateDim = (rows: readonly AdsterraStatRow[], field: 'os' | 'browser'): AdsterraDimensionMetricRow[] => {
    const map = new Map<string, { impressions: number; clicks: number; revenue: number }>();
    for (const row of rows) {
      const name = (field === 'os' ? row.os : row.browser)?.trim();
      if (!name) continue;
      const cur = map.get(name) ?? { impressions: 0, clicks: 0, revenue: 0 };
      cur.impressions += row.impressions;
      cur.clicks += row.clicks;
      cur.revenue += row.revenue;
      map.set(name, cur);
    }
    return Array.from(map.entries())
      .map(([name, agg]) => ({
        name,
        impressions: agg.impressions,
        clicks: agg.clicks,
        ctr: computeCtr(agg.clicks, agg.impressions),
        cpm: computeCpm(agg.revenue, agg.impressions),
        revenue: roundMoney(agg.revenue),
      }))
      .sort((a, b) => b.revenue - a.revenue || b.impressions - a.impressions);
  };

  const osRows = aggregateDim(osRowsInput, 'os');
  const browserRows = aggregateDim(browserRowsInput, 'browser');
  const supportedByApi = osRows.length > 0 || browserRows.length > 0;

  return {
    supportedByApi,
    message: supportedByApi
      ? 'Operating system and browser metrics returned directly by Adsterra Publisher API.'
      : 'Device, OS, and browser dimensions were not returned by Adsterra Publisher API for this account/period (no synthetic estimates generated).',
    osRows,
    browserRows,
  };
}

export function buildGroupedReport(params: {
  groupBy: AdsterraGroupBy;
  dailyRows: readonly AdsterraStatRow[];
  placementRows: readonly AdsterraStatRow[];
  subIdRows: readonly AdsterraStatRow[];
  countryRows: readonly AdsterraStatRow[];
}): AdsterraGroupedReportRow[] {
  const map = new Map<
    string,
    { label: string; secondaryLabel?: string; statusTag?: string; impressions: number; clicks: number; revenue: number }
  >();

  let source: readonly AdsterraStatRow[] = params.dailyRows;
  if (params.groupBy === 'placement' || params.groupBy === 'website' || params.groupBy === 'smartlink') {
    source = params.placementRows.length > 0 ? params.placementRows : params.dailyRows;
  } else if (params.groupBy === 'sub_id') {
    source = params.subIdRows.length > 0 ? params.subIdRows : params.placementRows;
  } else if (params.groupBy === 'country') {
    source = params.countryRows;
  }

  for (const row of source) {
    if (params.groupBy === 'smartlink' && !row.isSmartLink && !row.isRewardCenter) {
      continue;
    }

    let key = row.date || 'unknown';
    let label = row.date || 'Unknown Date';
    let secondaryLabel = row.websiteName || undefined;
    let statusTag: string | undefined;

    if (params.groupBy === 'website') {
      key = row.websiteId || row.websiteName || 'unknown';
      label = row.websiteName || `Website ${key}`;
      secondaryLabel = row.websiteId ? `ID: ${row.websiteId}` : undefined;
    } else if (params.groupBy === 'placement') {
      key = row.placementId || row.placementName || 'unknown';
      label = row.placementName || `Placement ${key}`;
      secondaryLabel = `${row.websiteName} · ${row.adFormat}`;
      statusTag = row.isHistoricalPopunder ? 'Historical (Popunder Removed)' : 'Active';
    } else if (params.groupBy === 'smartlink') {
      key = row.placementId || row.smartLinkId || row.subId || 'smartlink';
      label = row.smartLinkName || row.placementName || 'SmartLink';
      secondaryLabel = row.subId ? `Sub-ID: ${row.subId}` : row.websiteName;
      statusTag = row.isRewardCenter ? 'Reward Center' : 'SmartLink';
    } else if (params.groupBy === 'sub_id') {
      key = row.subId || 'none';
      label = row.subId || '(No Sub-ID)';
      secondaryLabel = row.placementName;
      statusTag = row.isRewardCenter ? 'Reward Center' : undefined;
    } else if (params.groupBy === 'country') {
      key = row.country || 'Unknown';
      label = row.country || 'Unknown';
      secondaryLabel = undefined;
    }

    const cur = map.get(key) ?? {
      label,
      secondaryLabel,
      statusTag,
      impressions: 0,
      clicks: 0,
      revenue: 0,
    };
    cur.impressions += row.impressions;
    cur.clicks += row.clicks;
    cur.revenue += row.revenue;
    map.set(key, cur);
  }

  return Array.from(map.entries())
    .map(([groupKey, agg]) => ({
      groupKey,
      label: agg.label,
      secondaryLabel: agg.secondaryLabel,
      statusTag: agg.statusTag,
      impressions: agg.impressions,
      clicks: agg.clicks,
      ctr: computeCtr(agg.clicks, agg.impressions),
      cpm: computeCpm(agg.revenue, agg.impressions),
      revenue: roundMoney(agg.revenue),
    }))
    .sort((a, b) =>
      params.groupBy === 'date'
        ? b.groupKey.localeCompare(a.groupKey)
        : b.revenue - a.revenue || b.impressions - a.impressions
    );
}

export function escapeCsvCell(value: unknown): string {
  let str = value === undefined || value === null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatAdsterraReportCsv(params: {
  groupBy: AdsterraGroupBy;
  startDate: string;
  finishDate: string;
  rows: readonly AdsterraGroupedReportRow[];
}): string {
  const header = [
    'Period Start',
    'Period End',
    'Group By',
    'Group Key',
    'Name / Dimension',
    'Details',
    'Status / Tag',
    'Impressions',
    'Clicks',
    'CTR (%)',
    'CPM (USD)',
    'Revenue (USD)',
  ];

  const lines = [header.map(escapeCsvCell).join(',')];
  for (const r of params.rows) {
    lines.push(
      [
        params.startDate,
        params.finishDate,
        params.groupBy,
        r.groupKey,
        r.label,
        r.secondaryLabel ?? '',
        r.statusTag ?? '',
        r.impressions,
        r.clicks,
        r.ctr,
        r.cpm,
        r.revenue.toFixed(4),
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\n');
}

export function getRewardCenterSmartLinkInfo() {
  return {
    smartLinkUrl: REWARD_CENTER_SMARTLINK_URL,
    defaultSubId: 'reward_center_daily_offer',
  };
}

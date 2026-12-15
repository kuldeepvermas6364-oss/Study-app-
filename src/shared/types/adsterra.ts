/**
 * Shared Contracts for VidyaSetu Adsterra Publisher Revenue & Analytics
 * Zero fake data policy: every numeric metric comes strictly from synchronized Adsterra Publisher API v3 responses.
 */

export type AdsterraConnectionStatus = 'connected' | 'not_configured' | 'error';
export type AdsterraTokenSource = 'env_var' | 'sealed_admin_secret' | 'none';

export type AdsterraDatePreset =
  | 'today'
  | 'yesterday'
  | 'last_7_days'
  | 'last_30_days'
  | 'this_month'
  | 'last_month'
  | 'custom';

export type AdsterraGroupBy =
  | 'date'
  | 'website'
  | 'placement'
  | 'smartlink'
  | 'sub_id'
  | 'country';

export type AdsterraChartGranularity = 'daily' | 'weekly' | 'monthly';

export interface AdsterraWebsiteRecord {
  id: string;
  title: string;
  domain: string;
  alias?: string;
  status: string;
}

export interface AdsterraPlacementMetadata {
  id: string;
  name: string;
  alias?: string;
  websiteId: string;
  websiteName: string;
  adFormat: string;
  isSmartLink: boolean;
  isPopunder: boolean;
  status: 'active' | 'historical_inactive';
}

export interface AdsterraStatRow {
  date: string; // YYYY-MM-DD or '' if ungrouped by date
  websiteId: string;
  websiteName: string;
  placementId: string;
  placementName: string;
  adFormat: string;
  isSmartLink: boolean;
  isHistoricalPopunder: boolean;
  smartLinkId: string;
  smartLinkName: string;
  subId: string;
  isRewardCenter: boolean;
  country: string;
  os?: string;
  browser?: string;
  impressions: number;
  clicks: number;
  ctr: number;
  cpm: number;
  revenue: number;
}

export interface AdsterraPlacementAnalytics {
  placementId: string;
  placementName: string;
  websiteId: string;
  websiteName: string;
  adFormat: string;
  isSmartLink: boolean;
  isPopunder: boolean;
  status: 'active' | 'historical_inactive';
  impressions: number;
  clicks: number;
  ctr: number;
  cpm: number;
  revenue: number;
  lastActivityDate: string | null;
}

export interface AdsterraChartPoint {
  key: string;
  label: string;
  revenue: number;
  impressions: number;
  clicks: number;
  ctr: number;
  cpm: number;
}

export interface AdsterraSmartLinkAnalytics {
  id: string;
  name: string;
  websiteId: string;
  websiteName: string;
  placementId: string;
  subId: string;
  isRewardCenter: boolean;
  impressions: number;
  clicks: number;
  ctr: number;
  cpm: number;
  revenue: number;
  lastActivityDate: string | null;
  byDate: AdsterraChartPoint[];
}

export interface AdsterraCountryAnalytics {
  country: string;
  impressions: number;
  clicks: number;
  ctr: number;
  cpm: number;
  revenue: number;
}

export interface AdsterraDimensionMetricRow {
  name: string;
  impressions: number;
  clicks: number;
  ctr: number;
  cpm: number;
  revenue: number;
}

export interface AdsterraDeviceAnalytics {
  supportedByApi: boolean;
  message: string;
  osRows: AdsterraDimensionMetricRow[];
  browserRows: AdsterraDimensionMetricRow[];
}

export interface AdsterraMetricComparison {
  current: number;
  previous: number | null;
  changePercent: number | null;
}

export interface AdsterraKpiOverview {
  hasData: boolean;
  currency: 'USD';
  totalRevenue: number;
  todayRevenue: number;
  yesterdayRevenue: number;
  last7DaysRevenue: number;
  last30DaysRevenue: number;
  thisMonthRevenue: number;
  lastMonthRevenue: number;
  totalImpressions: number;
  totalClicks: number;
  averageCtr: number;
  averageCpm: number;
  todayImpressions: number;
  yesterdayImpressions: number;
  todayClicks: number;
  yesterdayClicks: number;
  comparisons: {
    todayVsYesterday: AdsterraMetricComparison;
    last7VsPrev7: AdsterraMetricComparison;
    last30VsPrev30: AdsterraMetricComparison;
    thisMonthVsLastMonth: AdsterraMetricComparison;
    rangeImpressions: AdsterraMetricComparison;
    rangeClicks: AdsterraMetricComparison;
    rangeCtr: AdsterraMetricComparison;
    rangeCpm: AdsterraMetricComparison;
  };
}

export interface AdsterraGroupedReportRow {
  groupKey: string;
  label: string;
  secondaryLabel?: string;
  impressions: number;
  clicks: number;
  ctr: number;
  cpm: number;
  revenue: number;
  statusTag?: string;
}

export interface AdsterraAppPlacementRegistryItem {
  id: string;
  page: string;
  location: string;
  smartLinkId: string;
  subId: string;
  format: 'SmartLink' | 'Popunder';
  status: 'active' | 'removed';
  triggerPolicy: string;
  lastActivityDate: string | null;
}

export interface AdsterraSyncStatusInfo {
  status: AdsterraConnectionStatus;
  tokenSource: AdsterraTokenSource;
  tokenConfigured: boolean;
  apiBaseUrl: string;
  envVarName: 'ADSTERRA_API_KEY';
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  lastAttemptAt: string | null;
  lastSyncedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  dataDelayNotice: string;
  cachedSnapshotsCount: number;
}

export interface AdsterraDashboardResponse {
  ok: boolean;
  filter: {
    preset: AdsterraDatePreset;
    startDate: string;
    finishDate: string;
    groupBy: AdsterraGroupBy;
  };
  sync: AdsterraSyncStatusInfo;
  kpis: AdsterraKpiOverview;
  charts: {
    daily: AdsterraChartPoint[];
    weekly: AdsterraChartPoint[];
    monthly: AdsterraChartPoint[];
  };
  websites: AdsterraWebsiteRecord[];
  placements: AdsterraPlacementAnalytics[];
  bestPlacement: AdsterraPlacementAnalytics | null;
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
  countries: AdsterraCountryAnalytics[];
  devices: AdsterraDeviceAnalytics;
  groupedReport: AdsterraGroupedReportRow[];
  dailySummaries: AdsterraChartPoint[];
  monthlySummaries: AdsterraChartPoint[];
  appRegistry: AdsterraAppPlacementRegistryItem[];
}

export interface AdsterraAiSnapshot {
  configured: boolean;
  status: AdsterraConnectionStatus;
  lastSyncedAt: string | null;
  lastError: string | null;
  currency: 'USD';
  kpis: AdsterraKpiOverview;
  bestPlacement: AdsterraPlacementAnalytics | null;
  inactivePlacements: AdsterraPlacementAnalytics[];
  activePlacements: AdsterraPlacementAnalytics[];
  rewardCenterSummary: AdsterraDashboardResponse['rewardCenterSummary'];
  topCountries: AdsterraCountryAnalytics[];
}

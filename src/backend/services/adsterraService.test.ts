import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ADSTERRA_ENV_VAR_NAME,
  VIDYASETU_AD_PLACEMENT_REGISTRY,
  computeCpm,
  computeCtr,
  computePercentChange,
  formatAdsterraReportCsv,
  isPopunderFormat,
  isRewardCenterSubId,
  isSmartLinkFormat,
  normalizeAdsterraDomains,
  normalizeAdsterraPlacements,
  normalizeAdsterraStatsRows,
  resolveAdsterraDateRange,
} from '../../shared/domain/adsterra.ts';
import {
  __resetAdsterraServiceForTests,
  getAdsterraDashboardData,
  getAdsterraSnapshotForAi,
  getAdsterraSyncStatus,
  saveAdsterraConfig,
  syncAdsterraData,
  testAdsterraConnection,
} from './adsterraService.ts';
import { toolQueryAdsterraRevenue } from './aiAdminTools.ts';
import { deterministicPlanAdminInstruction } from './aiAdminAgentService.ts';

test('Adsterra pure domain calculations & Popunder guards', () => {
  assert.equal(computeCtr(10, 1000), 1);
  assert.equal(computeCtr(0, 0), 0);
  assert.equal(computeCpm(5, 2000), 2.5);
  assert.equal(computeCpm(0, 0), 0);

  // Percent change only computed when previous data exists and is > 0
  const noPrev = computePercentChange(50, null, false);
  assert.equal(noPrev.changePercent, null);
  const zeroPrev = computePercentChange(50, 0, true);
  assert.equal(zeroPrev.changePercent, null);
  const withPrev = computePercentChange(75, 50, true);
  assert.equal(withPrev.changePercent, 50);

  // Popunder vs SmartLink format detection
  assert.equal(isPopunderFormat('popunder', 'Banner 1'), true);
  assert.equal(isPopunderFormat('Pop-Under', 'Zone A'), true);
  assert.equal(isPopunderFormat('Banner', 'SmartLink 1'), false);

  assert.equal(isSmartLinkFormat('direct_link', 'Offer link'), true);
  assert.equal(isSmartLinkFormat('SmartLink', 'Daily Streak'), true);
  assert.equal(isSmartLinkFormat('Banner', 'Top Leaderboard'), false);

  assert.equal(isRewardCenterSubId('reward_center_daily_offer'), true);
  assert.equal(isRewardCenterSubId('random_user_sub'), false);
});

test('Adsterra date range presets resolve correctly', () => {
  const fixedNow = new Date('2026-12-15T12:00:00Z');
  const todayRange = resolveAdsterraDateRange({ preset: 'today', now: fixedNow });
  assert.equal(todayRange.startDate, '2026-12-15');
  assert.equal(todayRange.finishDate, '2026-12-15');
  assert.equal(todayRange.prevStartDate, '2026-12-14');
  assert.equal(todayRange.prevFinishDate, '2026-12-14');

  const yestRange = resolveAdsterraDateRange({ preset: 'yesterday', now: fixedNow });
  assert.equal(yestRange.startDate, '2026-12-14');
  assert.equal(yestRange.finishDate, '2026-12-14');

  const last7 = resolveAdsterraDateRange({ preset: 'last_7_days', now: fixedNow });
  assert.equal(last7.startDate, '2026-12-09');
  assert.equal(last7.finishDate, '2026-12-15');

  const last30 = resolveAdsterraDateRange({ preset: 'last_30_days', now: fixedNow });
  assert.equal(last30.startDate, '2026-11-16');
  assert.equal(last30.finishDate, '2026-12-15');
});

test('Adsterra CSV report formatting escapes quotes and formula injection safely', () => {
  const csv = formatAdsterraReportCsv({
    groupBy: 'placement',
    startDate: '2026-12-01',
    finishDate: '2026-12-15',
    rows: [
      {
        groupKey: 'pl_01',
        label: '=SUM(A1:A10)', // formula injection check
        secondaryLabel: 'VidyaSetu "Portal"',
        statusTag: 'Active',
        impressions: 1000,
        clicks: 50,
        ctr: 5.0,
        cpm: 2.5,
        revenue: 2.5,
      },
    ],
  });

  assert.ok(csv.includes('Period Start,Period End,Group By'));
  assert.ok(csv.includes("'=SUM(A1:A10)")); // Safe prefix prepended
  assert.ok(csv.includes('"VidyaSetu ""Portal"""'));
});

test('Adsterra domain and placement normalization tags Popunder as removed', () => {
  const domains = normalizeAdsterraDomains([
    { id: 101, title: 'VidyaSetu App', domain: 'vidyasetu.app' },
  ]);
  assert.equal(domains.length, 1);
  assert.equal(domains[0].id, '101');

  const placements = normalizeAdsterraPlacements(
    [
      { id: 'p1', title: 'Reward Center Direct Link', format: 'SmartLink', domain_id: '101' },
      { id: 'p2', title: 'Legacy Popunder Script', format: 'Popunder', domain_id: '101' },
    ],
    domains
  );

  assert.equal(placements[0].isSmartLink, true);
  assert.equal(placements[0].isPopunder, false);
  assert.equal(placements[0].status, 'active');

  assert.equal(placements[1].isPopunder, true);
  assert.equal(placements[1].status, 'historical_inactive');
  assert.equal(placements[1].adFormat, 'Popunder (Removed)');
});

test('Adsterra service handles unconfigured state with ZERO dummy figures', async () => {
  __resetAdsterraServiceForTests();
  const oldKey = process.env.ADSTERRA_API_KEY;
  delete process.env.ADSTERRA_API_KEY;

  try {
    const status = getAdsterraSyncStatus();
    assert.equal(status.status, 'not_configured');
    assert.equal(status.tokenConfigured, false);
    assert.equal(status.envVarName, ADSTERRA_ENV_VAR_NAME);

    // Dashboard returns empty honest zeros, NOT fake data
    const dashboard = await getAdsterraDashboardData({ autoSyncIfStale: false });
    assert.equal(dashboard.kpis.hasData, false);
    assert.equal(dashboard.kpis.totalRevenue, 0);
    assert.equal(dashboard.kpis.totalImpressions, 0);
    assert.equal(dashboard.kpis.totalClicks, 0);
    assert.equal(dashboard.placements.length, 0);

    // Test connection reports not_configured
    const testResult = await testAdsterraConnection();
    assert.equal(testResult.ok, false);
    assert.equal(testResult.status, 'not_configured');
  } finally {
    if (oldKey) process.env.ADSTERRA_API_KEY = oldKey;
  }
});

test('Adsterra service syncs real API responses and computes KPIs', async () => {
  __resetAdsterraServiceForTests();

  // Mock fetch function simulating Adsterra Publisher API v3
  const mockFetch: typeof fetch = async (input, init) => {
    const urlStr = String(input);
    const headers = (init?.headers as Record<string, string>) || {};
    assert.equal(headers['X-API-Key'], 'test_valid_adsterra_token');

    if (urlStr.includes('/domains.json')) {
      return new Response(
        JSON.stringify({
          items: [{ id: 'dom_1', title: 'VidyaSetu Portal', domain: 'vidyasetu.app' }],
        }),
        { status: 200 }
      );
    }

    if (urlStr.includes('/placements.json')) {
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'pl_smart',
              title: 'Daily Reward SmartLink',
              format: 'SmartLink',
              domain_id: 'dom_1',
            },
            {
              id: 'pl_legacy_pop',
              title: 'Old Popunder',
              format: 'Popunder',
              domain_id: 'dom_1',
            },
          ],
        }),
        { status: 200 }
      );
    }

    if (urlStr.includes('/stats.json')) {
      if (urlStr.includes('group_by%5B%5D=date') && !urlStr.includes('placement')) {
        return new Response(
          JSON.stringify({
            items: [
              { date: '2026-12-15', impression: 1200, clicks: 80, revenue: 4.5, money: 4.5 },
              { date: '2026-12-14', impression: 1000, clicks: 60, revenue: 3.2, money: 3.2 },
            ],
          }),
          { status: 200 }
        );
      }
      if (urlStr.includes('placement_sub_id')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                date: '2026-12-15',
                placement_id: 'pl_smart',
                placement_sub_id: 'reward_center_daily_offer',
                impression: 800,
                clicks: 65,
                revenue: 3.8,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (urlStr.includes('country')) {
        return new Response(
          JSON.stringify({
            items: [
              { country: 'India', impression: 2000, clicks: 130, revenue: 7.2 },
              { country: 'United States', impression: 200, clicks: 10, revenue: 0.5 },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              placement_id: 'pl_smart',
              impression: 2000,
              clicks: 130,
              revenue: 7.2,
              date: '2026-12-15',
            },
            {
              placement_id: 'pl_legacy_pop',
              impression: 200,
              clicks: 10,
              revenue: 0.5,
              date: '2026-11-20',
            },
          ],
        }),
        { status: 200 }
      );
    }

    return new Response(JSON.stringify({ error: 'Endpoint not mocked' }), { status: 404 });
  };

  saveAdsterraConfig({ apiKey: 'test_valid_adsterra_token' });

  const testConn = await testAdsterraConnection({ fetchImpl: mockFetch });
  assert.equal(testConn.ok, true);
  assert.equal(testConn.status, 'connected');
  assert.equal(testConn.domainsCount, 1);
  assert.equal(testConn.placementsCount, 2);

  const syncRes = await syncAdsterraData({
    now: new Date('2026-12-15T12:00:00Z'),
    fetchImpl: mockFetch,
  });
  assert.equal(syncRes.ok, true);
  assert.equal(syncRes.sync.status, 'connected');

  const dashboard = await getAdsterraDashboardData({
    preset: 'last_30_days',
    now: new Date('2026-12-15T12:00:00Z'),
    autoSyncIfStale: false,
  });

  assert.equal(dashboard.kpis.hasData, true);
  assert.equal(dashboard.kpis.todayRevenue, 4.5);
  assert.equal(dashboard.kpis.yesterdayRevenue, 3.2);
  assert.equal(dashboard.bestPlacement?.placementId, 'pl_smart');
  assert.equal(dashboard.placements.find((p) => p.placementId === 'pl_legacy_pop')?.status, 'historical_inactive');
  assert.equal(dashboard.rewardCenterSummary.revenue, 3.8);
  assert.equal(dashboard.rewardCenterSummary.clicks, 65);
});

test('Vidya AI Revenue Assistant answers queries from real synced data without hallucinating', async () => {
  const dummyCtx = {
    adminUid: 'admin_test_1',
    adminEmail: 'admin@vidyasetu.app',
    now: new Date('2026-12-15T12:00:00Z'),
  };

  // Test 1: Today's earning query
  const resToday = await toolQueryAdsterraRevenue(dummyCtx, {
    question: 'Aaj kitni earning hui?',
    queryType: 'today',
  });
  assert.equal(resToday.ok, true);
  assert.ok(resToday.message.includes('$4.50 USD'));

  // Test 2: Yesterday's impressions query
  const resYest = await toolQueryAdsterraRevenue(dummyCtx, {
    question: 'Kal kitne impressions aaye?',
    queryType: 'yesterday',
  });
  assert.equal(resYest.ok, true);
  assert.ok(resYest.message.includes('1,000 impressions'));

  // Test 3: Best placement
  const resBest = await toolQueryAdsterraRevenue(dummyCtx, {
    question: 'Sabse zyada revenue kis placement se mila?',
    queryType: 'best_placement',
  });
  assert.equal(resBest.ok, true);
  assert.ok(resBest.message.includes('Daily Reward SmartLink'));

  // Test 4: Reward Center SmartLink
  const resRc = await toolQueryAdsterraRevenue(dummyCtx, {
    question: 'Reward Center SmartLink kitna perform kar raha hai?',
    queryType: 'reward_center',
  });
  assert.equal(resRc.ok, true);
  assert.ok(resRc.message.includes('$3.80 USD'));

  // Test 5: Inactive placements
  const resInactive = await toolQueryAdsterraRevenue(dummyCtx, {
    question: 'Kaun sa placement inactive hai?',
    queryType: 'inactive_placements',
  });
  assert.equal(resInactive.ok, true);
  assert.ok(resInactive.message.includes('Popunder'));

  // Test 6: Deterministic routing catches Hindi questions
  const plan1 = deterministicPlanAdminInstruction('Aaj kitni earning hui?');
  assert.equal(plan1.toolName, 'query_adsterra_revenue');
  assert.equal(plan1.arguments.queryType, 'today');

  const plan2 = deterministicPlanAdminInstruction('Sabse zyada revenue kis placement se mila?');
  assert.equal(plan2.toolName, 'query_adsterra_revenue');
  assert.equal(plan2.arguments.queryType, 'best_placement');
});

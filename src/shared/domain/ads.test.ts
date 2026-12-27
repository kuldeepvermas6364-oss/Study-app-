import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_AD_UNIT_CATALOG,
  BANNER_AD_UNITS,
  DEFAULT_AD_CONTROLS_CONFIG,
  SCRIPT_AD_UNITS,
  buildBannerIframeSrcDoc,
  buildRewardCenterSmartLinkUrl,
  canDisplayAdsOnSurface,
  chunkStudyItemsForAds,
  createDefaultAdControlsConfig,
  isAdUnitAllowed,
  isPopunderUnit,
  normalizeAdControlsConfig,
  resolveViewportTier,
  selectHorizontalBannerForTier,
} from './ads.ts';

test('Preserves all 10 supplied ad units with exact keys, dimensions, and URLs', () => {
  assert.equal(Object.keys(BANNER_AD_UNITS).length, 6);
  assert.equal(Object.keys(SCRIPT_AD_UNITS).length, 4);
  assert.equal(ALL_AD_UNIT_CATALOG.length, 10);

  assert.equal(BANNER_AD_UNITS.banner1.key, 'ea4f0d3fc14bc08fd142afdaa26f91f5');
  assert.equal(BANNER_AD_UNITS.banner1.scriptUrl, 'https://bauval.org/22/ea4f0d3fc14bc08fd142afdaa26f91f5');
  assert.equal(BANNER_AD_UNITS.banner1.width, 728);
  assert.equal(BANNER_AD_UNITS.banner1.height, 90);

  assert.equal(BANNER_AD_UNITS.banner2.key, '54a0efa481158b2b8dc70449a9119615');
  assert.equal(BANNER_AD_UNITS.banner2.scriptUrl, 'https://bauval.org/22/54a0efa481158b2b8dc70449a9119615');
  assert.equal(BANNER_AD_UNITS.banner2.width, 320);
  assert.equal(BANNER_AD_UNITS.banner2.height, 50);

  assert.equal(BANNER_AD_UNITS.banner3.key, 'f4447724d2a57e670a6e2642d9d20df3');
  assert.equal(BANNER_AD_UNITS.banner3.scriptUrl, 'https://bauval.org/22/f4447724d2a57e670a6e2642d9d20df3');
  assert.equal(BANNER_AD_UNITS.banner3.width, 160);
  assert.equal(BANNER_AD_UNITS.banner3.height, 600);

  assert.equal(BANNER_AD_UNITS.banner4.key, 'c16f166f663d72e492f651c241515d64');
  assert.equal(BANNER_AD_UNITS.banner4.scriptUrl, 'https://bauval.org/22/c16f166f663d72e492f651c241515d64');
  assert.equal(BANNER_AD_UNITS.banner4.width, 160);
  assert.equal(BANNER_AD_UNITS.banner4.height, 300);

  assert.equal(BANNER_AD_UNITS.banner5.key, '8186f3ea42480cb80a3fa95ee6e5ca27');
  assert.equal(BANNER_AD_UNITS.banner5.scriptUrl, 'https://bauval.org/22/8186f3ea42480cb80a3fa95ee6e5ca27');
  assert.equal(BANNER_AD_UNITS.banner5.width, 300);
  assert.equal(BANNER_AD_UNITS.banner5.height, 250);

  assert.equal(BANNER_AD_UNITS.banner6.key, 'c8efb06a0f4f03ebd1ad63a7401f4f4b');
  assert.equal(BANNER_AD_UNITS.banner6.scriptUrl, 'https://bauval.org/22/c8efb06a0f4f03ebd1ad63a7401f4f4b');
  assert.equal(BANNER_AD_UNITS.banner6.width, 468);
  assert.equal(BANNER_AD_UNITS.banner6.height, 60);

  assert.equal(SCRIPT_AD_UNITS.script1.src, 'https://abscloud.org/1/42416a4524ae6482b1b5255f43ee6079');
  assert.equal(SCRIPT_AD_UNITS.script2.src, 'https://bauval.org/14/d473b7ff927f46052dc4ec77db74370b');
  assert.equal(SCRIPT_AD_UNITS.script3.src, 'https://araplhn.org/4/73a4e56aa7a8680ad49dc7375168823d');
  assert.equal(SCRIPT_AD_UNITS.script4.src, 'https://bauval.org/21/1aa062814ca0d65039a79a7f1157a9b5');
  assert.equal(SCRIPT_AD_UNITS.script4.containerId, 'container-1aa062814ca0d65039a79a7f1157a9b5');
});

test('canDisplayAdsOnSurface strictly blocks ads on exams, auth screens, PDF modals, and admin views', () => {
  assert.equal(canDisplayAdsOnSurface({ currentView: 'landing' }), true);
  assert.equal(canDisplayAdsOnSurface({ currentView: 'normal', activeSection: 'study_material' }), true);
  assert.equal(canDisplayAdsOnSurface({ currentView: 'admin' }), false);
  assert.equal(canDisplayAdsOnSurface({ currentView: 'admin-login' }), false);
  assert.equal(canDisplayAdsOnSurface({ currentView: 'normal', isExamRunning: true }), false);
  assert.equal(canDisplayAdsOnSurface({ currentView: 'normal', isAuthScreen: true }), false);
  assert.equal(canDisplayAdsOnSurface({ currentView: 'normal', isPdfModalOpen: true }), false);
});

test('Responsive viewport selection chooses exact banner without forcing desktop on mobile', () => {
  assert.equal(resolveViewportTier(375), 'mobile');
  assert.equal(selectHorizontalBannerForTier('mobile').id, 'banner2');
  assert.equal(selectHorizontalBannerForTier('mobile').width, 320);

  assert.equal(resolveViewportTier(768), 'tablet');
  assert.equal(selectHorizontalBannerForTier('tablet').id, 'banner6');
  assert.equal(selectHorizontalBannerForTier('tablet').width, 468);

  assert.equal(resolveViewportTier(1280), 'desktop');
  assert.equal(selectHorizontalBannerForTier('desktop').id, 'banner1');
  assert.equal(selectHorizontalBannerForTier('desktop').width, 728);
});

test('buildBannerIframeSrcDoc generates isolated synchronous atOptions and data-cfasync script per unit', () => {
  const html = buildBannerIframeSrcDoc(BANNER_AD_UNITS.banner5);
  assert.ok(html.includes('"key":"8186f3ea42480cb80a3fa95ee6e5ca27"'));
  assert.ok(html.includes('"width":300'));
  assert.ok(html.includes('"height":250'));
  assert.ok(html.includes('data-cfasync="false" src="https://bauval.org/22/8186f3ea42480cb80a3fa95ee6e5ca27"'));
  assert.ok(!html.includes('ea4f0d3fc14bc08fd142afdaa26f91f5'));
});

test('chunkStudyItemsForAds inserts ad breaks after 9 cards and caps breaks cleanly', () => {
  const items = Array.from({ length: 22 }, (_, i) => i + 1);
  const chunks = chunkStudyItemsForAds(items, 9, 2);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 9);
  assert.equal(chunks[1].length, 9);
  assert.equal(chunks[2].length, 4);
});

test('Admin AdControlsConfig gates master switch, individual 10 units, and placements accurately', () => {
  const cfg = createDefaultAdControlsConfig();
  assert.equal(DEFAULT_AD_CONTROLS_CONFIG.masterEnabled, true);
  assert.equal(isAdUnitAllowed(cfg, 'script1'), true);
  assert.equal(isAdUnitAllowed(cfg, 'banner5', 'homeFeed'), true);
  assert.equal(isPopunderUnit('script1'), true);
  assert.equal(isPopunderUnit('script3'), false);

  // Turning off a single unit blocks only that unit
  const unitOff = normalizeAdControlsConfig({
    units: { script1: false, banner5: false },
  });
  assert.equal(isAdUnitAllowed(unitOff, 'script1'), false);
  assert.equal(isAdUnitAllowed(unitOff, 'script2'), true);
  assert.equal(isAdUnitAllowed(unitOff, 'banner5', 'homeFeed'), false);
  assert.equal(isAdUnitAllowed(unitOff, 'script4', 'homeFeed'), true);

  // Turning off a placement blocks units on that placement while allowing others
  const placementOff = normalizeAdControlsConfig({
    placements: { rewardCenter: false },
  });
  assert.equal(isAdUnitAllowed(placementOff, 'script3', 'rewardCenter'), false);
  assert.equal(isAdUnitAllowed(placementOff, 'script3', 'studyMaterial'), true);

  // Master switch OFF overrides all units & placements
  const masterOff = normalizeAdControlsConfig({ masterEnabled: false });
  assert.equal(isAdUnitAllowed(masterOff, 'script2'), false);
  assert.equal(isAdUnitAllowed(masterOff, 'banner1', 'notesFooter'), false);
  assert.equal(isAdUnitAllowed(masterOff, 'script3', 'rewardCenter'), false);

  const link = buildRewardCenterSmartLinkUrl('reward_center_daily_offer');
  assert.ok(link.startsWith('https://araplhn.org/4/73a4e56aa7a8680ad49dc7375168823d'));
  assert.ok(link.includes('sub_id=reward_center_daily_offer'));
});

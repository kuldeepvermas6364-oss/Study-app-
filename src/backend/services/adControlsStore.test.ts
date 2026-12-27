import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_AD_UNIT_IDS,
  createDefaultAdControlsConfig,
  isAdUnitAllowed,
} from '../../shared/domain/ads.ts';
import { mergeAdControlsPatch } from './adControlsStore.ts';

test('mergeAdControlsPatch toggles individual units, placements, and master switch cleanly', () => {
  const initial = createDefaultAdControlsConfig();
  assert.equal(initial.masterEnabled, true);
  for (const id of ALL_AD_UNIT_IDS) {
    assert.equal(initial.units[id], true);
  }

  // Turn off popunder + mobile banner + rewardCenter
  const step1 = mergeAdControlsPatch(
    initial,
    {
      units: { script1: false, banner2: false },
      placements: { rewardCenter: false },
    },
    'admin_uid_1',
    '2026-12-27T02:00:00Z'
  );

  assert.equal(step1.masterEnabled, true);
  assert.equal(step1.units.script1, false);
  assert.equal(step1.units.banner2, false);
  assert.equal(step1.units.script2, true);
  assert.equal(step1.units.banner5, true);
  assert.equal(step1.placements.rewardCenter, false);
  assert.equal(step1.placements.homeFeed, true);
  assert.equal(step1.updatedByUid, 'admin_uid_1');
  assert.equal(isAdUnitAllowed(step1, 'script1'), false);
  assert.equal(isAdUnitAllowed(step1, 'script3', 'rewardCenter'), false);
  assert.equal(isAdUnitAllowed(step1, 'script3', 'studyMaterial'), true);

  // Master toggle OFF disables all units regardless of per-unit flags
  const step2 = mergeAdControlsPatch(
    step1,
    { masterEnabled: false },
    'admin_uid_1',
    '2026-12-27T02:01:00Z'
  );
  assert.equal(isAdUnitAllowed(step2, 'script2'), false);
  assert.equal(isAdUnitAllowed(step2, 'banner5', 'homeFeed'), false);

  // Re-enabling master preserves previously disabled units
  const step3 = mergeAdControlsPatch(
    step2,
    { masterEnabled: true, units: { script1: true } },
    'admin_uid_1',
    '2026-12-27T02:02:00Z'
  );
  assert.equal(isAdUnitAllowed(step3, 'script1'), true);
  assert.equal(isAdUnitAllowed(step3, 'banner2'), false);
});

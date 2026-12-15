import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  __resetRewardCoinsStoreForTests,
  claimStudentDailyCheckin,
  getStudentRewardsSummary,
  verifyAndCreditRewardedAd,
} from './rewardCoinsStore.ts';
import { DAILY_CHECKIN_COINS, REWARDED_AD_COINS } from '../../shared/domain/rewards.ts';

test('Daily check-in credits coins once per IST calendar day and blocks duplicate/multi-device claims', () => {
  __resetRewardCoinsStoreForTests();
  const day1Morning = Date.UTC(2026, 11, 15, 4, 0, 0); // 09:30 IST Dec 15

  const first = claimStudentDailyCheckin('student-uid-1', day1Morning);
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.summary.coinBalance, DAILY_CHECKIN_COINS);
  assert.equal(first.summary.dailyCheckinClaimedToday, true);
  assert.equal(first.summary.dailyCheckinStreakDays, 1);

  // Second request / second device on same IST day must be rejected
  const duplicate = claimStudentDailyCheckin('student-uid-1', day1Morning + 60_000);
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.summary.coinBalance, DAILY_CHECKIN_COINS);

  // Next IST day (after 18:30 UTC) resets and increments streak to 2
  const day2Ist = Date.UTC(2026, 11, 15, 19, 0, 0); // 00:30 IST Dec 16
  const secondDay = claimStudentDailyCheckin('student-uid-1', day2Ist);
  assert.equal(secondDay.ok, true);
  assert.equal(secondDay.summary.coinBalance, DAILY_CHECKIN_COINS * 2);
  assert.equal(secondDay.summary.dailyCheckinStreakDays, 2);
});

test('Rewarded ad verification rejects when provider is not configured and validates HMAC + replay protection when enabled', () => {
  __resetRewardCoinsStoreForTests();
  delete process.env.REWARDED_AD_PROVIDER_ENABLED;
  delete process.env.REWARDED_AD_SIGNING_SECRET;

  const summary = getStudentRewardsSummary('student-uid-2');
  assert.equal(summary.rewardedAdsAvailable, false);

  const rejectedUnconfigured = verifyAndCreditRewardedAd('student-uid-2', {
    rewardToken: 'fake-token',
    signature: 'fake-sig',
    provider: 'test-sdk',
  });
  assert.equal(rejectedUnconfigured.ok, false);
  assert.equal(rejectedUnconfigured.statusCode, 403);
  assert.equal(rejectedUnconfigured.summary.coinBalance, 0);

  // Enable verified provider with HMAC secret
  process.env.REWARDED_AD_PROVIDER_ENABLED = 'true';
  process.env.REWARDED_AD_SIGNING_SECRET = 'test-secret-key';
  try {
    const forged = verifyAndCreditRewardedAd('student-uid-2', {
      rewardToken: 'tok-123',
      signature: 'bad-signature',
      provider: 'ima-sdk',
    });
    assert.equal(forged.ok, false);
    assert.equal(forged.statusCode, 403);

    const validSig = crypto
      .createHmac('sha256', 'test-secret-key')
      .update('student-uid-2:tok-123:ima-sdk')
      .digest('hex');

    const valid = verifyAndCreditRewardedAd('student-uid-2', {
      rewardToken: 'tok-123',
      signature: validSig,
      provider: 'ima-sdk',
    });
    assert.equal(valid.ok, true);
    assert.equal(valid.statusCode, 201);
    assert.equal(valid.summary.coinBalance, REWARDED_AD_COINS);

    // Replay with exact same token must be rejected
    const replay = verifyAndCreditRewardedAd('student-uid-2', {
      rewardToken: 'tok-123',
      signature: validSig,
      provider: 'ima-sdk',
    });
    assert.equal(replay.ok, false);
    assert.equal(replay.statusCode, 409);
    assert.equal(replay.summary.coinBalance, REWARDED_AD_COINS);
  } finally {
    delete process.env.REWARDED_AD_PROVIDER_ENABLED;
    delete process.env.REWARDED_AD_SIGNING_SECRET;
  }
});

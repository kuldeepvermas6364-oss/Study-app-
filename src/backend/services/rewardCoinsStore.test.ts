import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import {
  __resetRewardCoinsStoreForTests,
  claimClickToEarnAd,
  claimStudentDailyCheckin,
  getStudentRewardsSummary,
  issueClickToEarnAdSession,
  verifyAndCreditRewardedAd,
} from './rewardCoinsStore.ts';
import {
  CLICK_TO_EARN_AD_COINS,
  DAILY_CHECKIN_COINS,
  DAILY_CLICK_TO_EARN_AD_CAP,
  REWARDED_AD_COINS,
} from '../../shared/domain/rewards.ts';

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

test('Click-to-Earn credits +3 coins per verified ad view, enforces 5s view wait, replay block, and daily cap', () => {
  __resetRewardCoinsStoreForTests();
  const baseTime = Date.UTC(2026, 11, 20, 6, 0, 0);

  const session = issueClickToEarnAdSession('student-click-1', baseTime);
  assert.equal(session.ok, true);
  assert.ok(session.adSessionToken);
  assert.equal(session.coinsPerAd, CLICK_TO_EARN_AD_COINS);

  // Claiming too fast (< 5s) must fail cleanly
  const tooFast = claimClickToEarnAd(
    'student-click-1',
    { adSessionToken: session.adSessionToken! },
    baseTime + 1000
  );
  assert.equal(tooFast.ok, false);
  assert.equal(tooFast.statusCode, 400);
  assert.equal(tooFast.summary.coinBalance, 0);

  // Claiming after >= 5s credits exactly +3 coins
  const credited = claimClickToEarnAd(
    'student-click-1',
    { adSessionToken: session.adSessionToken! },
    baseTime + 5200
  );
  assert.equal(credited.ok, true);
  assert.equal(credited.statusCode, 201);
  assert.equal(credited.summary.coinBalance, 3);
  assert.equal(credited.summary.clickToEarnClaimedToday, 1);

  // Replay of same session token must be rejected
  const replay = claimClickToEarnAd(
    'student-click-1',
    { adSessionToken: session.adSessionToken! },
    baseTime + 8000
  );
  assert.equal(replay.ok, false);
  assert.equal(replay.statusCode, 409);
  assert.equal(replay.summary.coinBalance, 3);

  // Another student cannot claim someone else's token
  const wrongUser = claimClickToEarnAd(
    'student-other',
    { adSessionToken: session.adSessionToken! },
    baseTime + 6000
  );
  assert.equal(wrongUser.ok, false);
  assert.equal(wrongUser.statusCode, 403);

  // Daily cap stops after DAILY_CLICK_TO_EARN_AD_CAP ads
  for (let i = 1; i < DAILY_CLICK_TO_EARN_AD_CAP; i += 1) {
    const t = baseTime + i * 20_000;
    const s = issueClickToEarnAdSession('student-click-1', t);
    assert.equal(s.ok, true);
    const c = claimClickToEarnAd('student-click-1', { adSessionToken: s.adSessionToken! }, t + 6000);
    assert.equal(c.ok, true);
  }

  const afterCapSession = issueClickToEarnAdSession('student-click-1', baseTime + 500_000);
  assert.equal(afterCapSession.ok, false);
  assert.equal(afterCapSession.statusCode, 429);
  assert.equal(afterCapSession.summary.coinBalance, DAILY_CLICK_TO_EARN_AD_CAP * CLICK_TO_EARN_AD_COINS);
});

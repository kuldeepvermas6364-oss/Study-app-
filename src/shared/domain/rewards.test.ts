import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DAILY_CHECKIN_COINS,
  REWARDED_AD_COINS,
  canClaimDailyCheckin,
  computeCheckinStreak,
  countRewardedAdsForIstDate,
  getIstDateKey,
  getNextIstResetInfo,
  getPreviousIstDateKey,
} from './rewards.ts';

test('getIstDateKey rolls over accurately at 18:30 UTC (00:00 IST)', () => {
  // 2026-12-15 18:29:59 UTC -> 2026-12-15 23:59:59 IST
  const beforeIstMidnight = Date.UTC(2026, 11, 15, 18, 29, 59);
  assert.equal(getIstDateKey(beforeIstMidnight), '2026-12-15');

  // 2026-12-15 18:30:00 UTC -> 2026-12-16 00:00:00 IST
  const atIstMidnight = Date.UTC(2026, 11, 15, 18, 30, 0);
  assert.equal(getIstDateKey(atIstMidnight), '2026-12-16');
});

test('getNextIstResetInfo computes exact time until 12:00 AM IST', () => {
  // 2026-12-15 17:30:00 UTC -> 23:00:00 IST -> 1h 0m until 12:00 AM IST
  const now = Date.UTC(2026, 11, 15, 17, 30, 0);
  const reset = getNextIstResetInfo(now);
  assert.equal(reset.currentIstDateKey, '2026-12-15');
  assert.equal(reset.nextIstDateKey, '2026-12-16');
  assert.equal(reset.msUntilReset, 3600_000);
  assert.equal(reset.countdownLabel, '1h 0m until 12:00 AM IST');
});

test('computeCheckinStreak counts consecutive IST check-in dates accurately', () => {
  assert.equal(getPreviousIstDateKey('2026-12-01'), '2026-11-30');
  assert.equal(computeCheckinStreak(['2026-12-13', '2026-12-14', '2026-12-15'], '2026-12-15'), 3);
  assert.equal(computeCheckinStreak(['2026-12-12', '2026-12-14'], '2026-12-15'), 1);
  assert.equal(computeCheckinStreak(['2026-12-12'], '2026-12-15'), 0);
});

test('canClaimDailyCheckin prevents duplicate claims on same IST date', () => {
  const ts = Date.UTC(2026, 11, 15, 10, 0, 0); // 15:30 IST on 2026-12-15
  assert.equal(canClaimDailyCheckin([], ts).eligible, true);
  assert.equal(canClaimDailyCheckin(['2026-12-15'], ts).eligible, false);
  assert.equal(canClaimDailyCheckin(['2026-12-14'], ts).eligible, true);
});

test('countRewardedAdsForIstDate counts rewarded ad completions per IST day', () => {
  const txs = [
    {
      id: 'tx1',
      studentId: 'stu-1',
      source: 'daily_checkin' as const,
      coins: DAILY_CHECKIN_COINS,
      istDateKey: '2026-12-15',
      description: 'Daily Check-In',
      idempotencyKey: 'checkin:2026-12-15',
      createdAt: '2026-12-15T10:00:00.000Z',
    },
    {
      id: 'tx2',
      studentId: 'stu-1',
      source: 'rewarded_ad' as const,
      coins: REWARDED_AD_COINS,
      istDateKey: '2026-12-15',
      description: 'Verified Rewarded Video',
      idempotencyKey: 'ad:1',
      createdAt: '2026-12-15T11:00:00.000Z',
    },
  ];
  assert.equal(countRewardedAdsForIstDate(txs, '2026-12-15'), 1);
  assert.equal(countRewardedAdsForIstDate(txs, '2026-12-16'), 0);
});

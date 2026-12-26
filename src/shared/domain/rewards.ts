/**
 * Pure Domain Logic for VidyaSetu Daily Redeem Coins & Verified Rewarded Ads
 * Timezone policy: Asia/Kolkata (IST, UTC+05:30).
 */

export const REWARD_TIMEZONE = 'Asia/Kolkata';
export const DAILY_CHECKIN_COINS = 10;
export const REWARDED_AD_COINS = 15;
export const DAILY_REWARDED_AD_CAP = 5;
export const CLICK_TO_EARN_AD_COINS = 3;
export const DAILY_CLICK_TO_EARN_AD_CAP = 15;
export const CLICK_TO_EARN_MIN_VIEW_SECONDS = 5;

export type RewardTransactionSource = 'daily_checkin' | 'rewarded_ad' | 'click_to_earn_ad';

export interface RewardTransactionRecord {
  id: string;
  studentId: string;
  source: RewardTransactionSource;
  coins: number;
  istDateKey: string;
  description: string;
  verificationProvider?: string;
  idempotencyKey: string;
  createdAt: string;
}

export interface IstResetInfo {
  currentIstDateKey: string;
  nextIstDateKey: string;
  nextResetUtcIso: string;
  msUntilReset: number;
  countdownLabel: string;
}

export interface StudentRewardsSummary {
  studentId: string;
  coinBalance: number;
  totalCoinsEarned: number;
  currentIstDateKey: string;
  dailyCheckinClaimedToday: boolean;
  dailyCheckinStreakDays: number;
  dailyCheckinCoins: number;
  rewardedAdsClaimedToday: number;
  dailyRewardedAdCap: number;
  rewardedAdCoinsPerView: number;
  rewardedAdsAvailable: boolean;
  rewardedAdsUnavailableReason: string;
  clickToEarnClaimedToday: number;
  dailyClickToEarnCap: number;
  clickToEarnCoinsPerAd: number;
  nextEligibleResetIso: string;
  countdownLabel: string;
  recentTransactions: RewardTransactionRecord[];
}

const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30 (fixed, India has no DST)

/**
 * Returns YYYY-MM-DD in Asia/Kolkata (IST).
 */
export function getIstDateKey(dateOrMs: Date | number = Date.now()): string {
  const ms = typeof dateOrMs === 'number' ? dateOrMs : dateOrMs.getTime();
  const istShifted = new Date(ms + IST_OFFSET_MS);
  const year = istShifted.getUTCFullYear();
  const month = String(istShifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(istShifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Computes previous IST calendar date key (YYYY-MM-DD) for streak evaluation.
 */
export function getPreviousIstDateKey(istDateKey: string): string {
  const [yStr, mStr, dStr] = istDateKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    return getIstDateKey(Date.now() - 86400_000);
  }
  const utcDayMidnight = Date.UTC(y, m - 1, d);
  const prevUtcDayMidnight = utcDayMidnight - 86400_000;
  const prevDate = new Date(prevUtcDayMidnight);
  const py = prevDate.getUTCFullYear();
  const pm = String(prevDate.getUTCMonth() + 1).padStart(2, '0');
  const pd = String(prevDate.getUTCDate()).padStart(2, '0');
  return `${py}-${pm}-${pd}`;
}

/**
 * Computes exact next IST midnight reset timestamp and countdown label.
 */
export function getNextIstResetInfo(nowMs: number = Date.now()): IstResetInfo {
  const currentIstDateKey = getIstDateKey(nowMs);
  const istShifted = new Date(nowMs + IST_OFFSET_MS);
  const nextMidnightUtc =
    Date.UTC(istShifted.getUTCFullYear(), istShifted.getUTCMonth(), istShifted.getUTCDate() + 1, 0, 0, 0, 0) -
    IST_OFFSET_MS;

  const msUntilReset = Math.max(0, nextMidnightUtc - nowMs);
  const totalMinutes = Math.ceil(msUntilReset / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const nextIstDateKey = getIstDateKey(nextMidnightUtc);

  return {
    currentIstDateKey,
    nextIstDateKey,
    nextResetUtcIso: new Date(nextMidnightUtc).toISOString(),
    msUntilReset,
    countdownLabel: `${hours}h ${mins}m until 12:00 AM IST`,
  };
}

/**
 * Evaluates consecutive IST daily check-in streak ending today or yesterday.
 */
export function computeCheckinStreak(claimedDateKeys: readonly string[], currentIstDateKey: string): number {
  const uniqueDates = new Set(claimedDateKeys);
  let cursor = uniqueDates.has(currentIstDateKey)
    ? currentIstDateKey
    : getPreviousIstDateKey(currentIstDateKey);

  if (!uniqueDates.has(cursor)) {
    return 0;
  }

  let streak = 0;
  while (uniqueDates.has(cursor)) {
    streak += 1;
    cursor = getPreviousIstDateKey(cursor);
  }
  return streak;
}

export function canClaimDailyCheckin(claimedDateKeys: readonly string[], nowMs: number = Date.now()): {
  eligible: boolean;
  istDateKey: string;
} {
  const istDateKey = getIstDateKey(nowMs);
  return {
    eligible: !claimedDateKeys.includes(istDateKey),
    istDateKey,
  };
}

export function countRewardedAdsForIstDate(
  transactions: readonly RewardTransactionRecord[],
  istDateKey: string
): number {
  return transactions.filter((t) => t.source === 'rewarded_ad' && t.istDateKey === istDateKey).length;
}

export function countClickToEarnAdsForIstDate(
  transactions: readonly RewardTransactionRecord[],
  istDateKey: string
): number {
  return transactions.filter((t) => t.source === 'click_to_earn_ad' && t.istDateKey === istDateKey)
    .length;
}

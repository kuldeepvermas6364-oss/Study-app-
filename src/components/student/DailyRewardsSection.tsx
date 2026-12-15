/**
 * DailyRewardsSection Component
 * Implements VidyaSetu Daily Redeem Coins (IST timezone reset),
 * Daily Login Check-In, Verified Rewarded Video card, Daily Progress, and Reward History.
 */

import { CalendarCheck2, Clock, Coins, ExternalLink, Flame, Gift, History } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import { claimStudentDailyCheckin, fetchStudentRewards } from '../../services/apiClient.ts';
import { buildRewardCenterSmartLinkUrl } from '../../shared/domain/ads.ts';
import type { StudentRewardsSummary } from '../../shared/domain/rewards.ts';
import { RewardedAd } from '../ads/RewardedAd.tsx';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

interface DailyRewardsSectionProps {
  highContrast: boolean;
  onAnnounce?: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
}

export function DailyRewardsSection({ highContrast, onAnnounce }: DailyRewardsSectionProps) {
  const { user, getFreshToken } = useAuth();
  const [summary, setSummary] = useState<StudentRewardsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadRewards = useCallback(async () => {
    if (!user) return;
    const token = await getFreshToken().catch(() => null);
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchStudentRewards(token);
      setSummary(res.rewards);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load rewards balance.');
    } finally {
      setLoading(false);
    }
  }, [user, getFreshToken]);

  useEffect(() => {
    void loadRewards();
  }, [loadRewards]);

  const handleDailyCheckin = async () => {
    const token = await getFreshToken().catch(() => null);
    if (!token) {
      setError('Please sign in to claim your daily check-in reward.');
      return;
    }
    setClaiming(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await claimStudentDailyCheckin(token);
      setSummary(res.rewards);
      setFeedback(res.message);
      onAnnounce?.(res.message, 'navigation');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to claim daily check-in.';
      setError(msg);
      // Reload fresh state in case another tab/device claimed already
      void loadRewards();
    } finally {
      setClaiming(false);
    }
  };

  if (!user) {
    return null;
  }

  const dailyActionsCompleted =
    (summary?.dailyCheckinClaimedToday ? 1 : 0) + (summary?.rewardedAdsClaimedToday ?? 0);
  const dailyActionsTarget = 1 + (summary?.rewardedAdsAvailable ? summary.dailyRewardedAdCap : 0);
  const progressPercent =
    dailyActionsTarget > 0 ? Math.min(100, Math.round((dailyActionsCompleted / dailyActionsTarget) * 100)) : 0;

  return (
    <div className="space-y-5" role="tabpanel" aria-label="Daily Redeem Coins and Rewards">
      {/* Coin Balance Header */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 flex items-center justify-center text-amber-700 dark:text-amber-300 shrink-0">
              <Coins className="w-6 h-6" aria-hidden="true" />
            </div>
            <div>
              <p className="text-xs font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
                VidyaSetu Wallet · IST ({summary?.currentIstDateKey ?? 'Asia/Kolkata'})
              </p>
              <h3 className="font-display text-2xl font-extrabold text-slate-900 dark:text-slate-50 tabular-nums">
                {loading && !summary ? '...' : `${summary?.coinBalance ?? 0} Coins`}
              </h3>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 block">Check-In Streak</span>
              <span className="font-display font-bold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1 tabular-nums">
                <Flame className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" aria-hidden="true" />
                {summary?.dailyCheckinStreakDays ?? 0} day(s)
              </span>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 px-3.5 py-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 block">Lifetime Earned</span>
              <span className="font-display font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {summary?.totalCoinsEarned ?? 0} Coins
              </span>
            </div>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 p-3 text-xs text-emerald-800 dark:text-emerald-200 font-medium"
          >
            {feedback}
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-800 dark:text-red-200"
          >
            {error}
          </div>
        )}

        {/* Daily Check-In Card */}
        <div className="rounded-2xl border border-blue-200 dark:border-blue-800/80 bg-blue-50/60 dark:bg-blue-950/20 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CalendarCheck2 className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Daily Login Check-In (+{summary?.dailyCheckinCoins ?? 10} Coins)
              </h4>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {summary?.dailyCheckinClaimedToday
                ? 'Today’s daily check-in coin reward has already been credited to your account.'
                : 'Claim once per calendar day (resets daily at 12:00 AM IST · Asia/Kolkata).'}
            </p>
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Next IST Reset: {summary?.countdownLabel ?? '12:00 AM IST'}</span>
            </p>
          </div>

          <Button
            variant={summary?.dailyCheckinClaimedToday ? 'secondary' : 'primary'}
            disabled={claiming || loading || Boolean(summary?.dailyCheckinClaimedToday)}
            onClick={() => void handleDailyCheckin()}
          >
            <Gift className="w-4 h-4" aria-hidden="true" />
            <span>
              {claiming
                ? 'Claiming...'
                : summary?.dailyCheckinClaimedToday
                ? 'Claimed Today (IST)'
                : `Claim +${summary?.dailyCheckinCoins ?? 10} Coins`}
            </span>
          </Button>
        </div>

        {/* Watch Ad & Earn Coins Card */}
        <RewardedAd
          rewardedAdsAvailable={Boolean(summary?.rewardedAdsAvailable)}
          unavailableReason={
            summary?.rewardedAdsUnavailableReason ??
            'Rewarded video provider verification is currently not configured.'
          }
          claimedToday={summary?.rewardedAdsClaimedToday ?? 0}
          dailyCap={summary?.dailyRewardedAdCap ?? 5}
          coinsPerView={summary?.rewardedAdCoinsPerView ?? 15}
        />

        {/* Designated Reward Center SmartLink (User-Click Only) */}
        <div
          data-vidya-smartlink-placement="reward_center_daily_offer"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="space-y-1 min-w-0">
            <span className="inline-block text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Sponsored · Reward Center SmartLink
            </span>
            <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Explore Partner Study &amp; Scholarship Offers
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Optional partner link inside Reward Center. Opens only when you explicitly click below.
            </p>
          </div>
          <a
            href={buildRewardCenterSmartLinkUrl('reward_center_daily_offer')}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="min-h-11 px-4 py-2 rounded-xl border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-2 shrink-0 transition-colors"
          >
            <span>Open Partner Offer</span>
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
          </a>
        </div>

        {/* Daily Progress Bar */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Daily Reward Progress (IST)
            </span>
            <span className="font-mono text-slate-600 dark:text-slate-300 tabular-nums">
              {dailyActionsCompleted} / {dailyActionsTarget} completed
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Daily reward progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPercent}
            className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
          >
            <div
              className="h-full bg-amber-500 dark:bg-amber-400 transition-all"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      </SurfacePanel>

      {/* Reward Transaction History */}
      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h4 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <History className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>Reward History</span>
          </h4>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {(summary?.recentTransactions ?? []).length} record(s)
          </span>
        </div>

        {(summary?.recentTransactions ?? []).length === 0 ? (
          <p className="text-xs text-slate-600 dark:text-slate-300 py-3">
            No coin rewards claimed yet. Claim your first Daily Check-In reward above!
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {(summary?.recentTransactions ?? []).map((tx) => (
              <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {tx.description}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {tx.istDateKey} IST · {new Date(tx.createdAt).toLocaleString()}
                  </p>
                </div>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0 tabular-nums">
                  +{tx.coins} Coins
                </span>
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}

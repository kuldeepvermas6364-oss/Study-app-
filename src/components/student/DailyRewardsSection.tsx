/**
 * DailyRewardsSection Component
 * Implements VidyaSetu Daily Redeem Coins (IST timezone reset),
 * Daily Login Check-In, Click-to-Earn Ads (+3 Coins / Ad View),
 * Optional Verified Rewarded Video card, Daily Progress, and Reward History.
 */

import {
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Coins,
  ExternalLink,
  Flame,
  Gift,
  History,
  MousePointerClick,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  claimStudentClickToEarnAd,
  claimStudentDailyCheckin,
  fetchStudentRewards,
  startStudentClickToEarnAd,
} from '../../services/apiClient.ts';
import { buildRewardCenterSmartLinkUrl } from '../../shared/domain/ads.ts';
import {
  CLICK_TO_EARN_AD_COINS,
  CLICK_TO_EARN_MIN_VIEW_SECONDS,
  DAILY_CLICK_TO_EARN_AD_CAP,
  type StudentRewardsSummary,
} from '../../shared/domain/rewards.ts';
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

  // Click-to-Earn Ad (+3 Coins) state
  const [adSessionToken, setAdSessionToken] = useState<string | null>(null);
  const [adCountdownSec, setAdCountdownSec] = useState(0);
  const [startingClickAd, setStartingClickAd] = useState(false);
  const [claimingClickAd, setClaimingClickAd] = useState(false);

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

  const handleClaimClickToEarnAd = useCallback(
    async (explicitToken?: string) => {
      const sessionTok = explicitToken ?? adSessionToken;
      if (!sessionTok || claimingClickAd) return;
      const authToken = await getFreshToken().catch(() => null);
      if (!authToken) {
        setError('Please sign in to claim Click-to-Earn coins.');
        return;
      }
      setClaimingClickAd(true);
      setError(null);
      try {
        const res = await claimStudentClickToEarnAd(authToken, sessionTok);
        setSummary(res.rewards);
        setAdSessionToken(null);
        setAdCountdownSec(0);
        setFeedback(res.message);
        onAnnounce?.(res.message, 'navigation');
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to claim +3 ad coins.';
        setError(msg);
      } finally {
        setClaimingClickAd(false);
      }
    },
    [adSessionToken, claimingClickAd, getFreshToken, onAnnounce]
  );

  useEffect(() => {
    if (!adSessionToken || adCountdownSec <= 0) return;
    const timer = window.setInterval(() => {
      setAdCountdownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [adSessionToken, adCountdownSec]);

  useEffect(() => {
    if (adSessionToken && adCountdownSec === 0 && !claimingClickAd) {
      void handleClaimClickToEarnAd(adSessionToken);
    }
  }, [adSessionToken, adCountdownSec, claimingClickAd, handleClaimClickToEarnAd]);

  const handleStartClickToEarnAd = async () => {
    if (startingClickAd || claimingClickAd) return;
    const authToken = await getFreshToken().catch(() => null);
    if (!authToken) {
      setError('Please sign in to earn coins from ads.');
      return;
    }
    setStartingClickAd(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await startStudentClickToEarnAd(authToken);
      setSummary(res.rewards);
      setAdSessionToken(res.adSessionToken);
      setAdCountdownSec(res.minViewSeconds || CLICK_TO_EARN_MIN_VIEW_SECONDS);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to start Click-to-Earn ad session.');
    } finally {
      setStartingClickAd(false);
    }
  };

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

  const clickClaimedToday = summary?.clickToEarnClaimedToday ?? 0;
  const clickCap = summary?.dailyClickToEarnCap ?? DAILY_CLICK_TO_EARN_AD_CAP;
  const clickCoinsPerAd = summary?.clickToEarnCoinsPerAd ?? CLICK_TO_EARN_AD_COINS;
  const clickCapReached = clickClaimedToday >= clickCap;

  const dailyActionsCompleted =
    (summary?.dailyCheckinClaimedToday ? 1 : 0) +
    clickClaimedToday +
    (summary?.rewardedAdsClaimedToday ?? 0);
  const dailyActionsTarget =
    1 + clickCap + (summary?.rewardedAdsAvailable ? summary.dailyRewardedAdCap : 0);
  const progressPercent =
    dailyActionsTarget > 0
      ? Math.min(100, Math.round((dailyActionsCompleted / dailyActionsTarget) * 100))
      : 0;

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

        {/* Click to Earn Ads Card (+3 Coins per Ad View) */}
        <div
          data-vidya-smartlink-placement="reward_center_click_earn"
          className="rounded-2xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/60 dark:bg-amber-950/20 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <MousePointerClick
                  className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0"
                  aria-hidden="true"
                />
                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Click to Earn · +{clickCoinsPerAd} Coins per Ad View
                </h4>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-amber-200/80 dark:bg-amber-900/60 text-amber-900 dark:text-amber-200">
                  +{clickCoinsPerAd} Coins
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Sponsored ad link kholkar {CLICK_TO_EARN_MIN_VIEW_SECONDS} seconds dekhein — har ad par seedha{' '}
                <strong>+{clickCoinsPerAd} Coins</strong> aapke wallet mein judenge ({clickClaimedToday}/{clickCap} today).
              </p>
            </div>

            {!adSessionToken ? (
              clickCapReached ? (
                <Button variant="secondary" disabled>
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>Daily Cap ({clickCap}/{clickCap})</span>
                </Button>
              ) : (
                <a
                  href={buildRewardCenterSmartLinkUrl('reward_center_click_earn')}
                  target="_blank"
                  rel="noopener noreferrer sponsored"
                  onClick={() => void handleStartClickToEarnAd()}
                  className="min-h-11 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center gap-2 shrink-0 shadow-sm transition-colors"
                >
                  <MousePointerClick className="w-4 h-4" aria-hidden="true" />
                  <span>{startingClickAd ? 'Opening Ad...' : `Click Ad & Earn +${clickCoinsPerAd} Coins`}</span>
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )
            ) : (
              <Button
                variant="primary"
                disabled={adCountdownSec > 0 || claimingClickAd}
                onClick={() => void handleClaimClickToEarnAd()}
              >
                <Coins className="w-4 h-4" aria-hidden="true" />
                <span>
                  {claimingClickAd
                    ? 'Crediting +3 Coins...'
                    : adCountdownSec > 0
                    ? `Verifying Ad (${adCountdownSec}s)...`
                    : `Claim +${clickCoinsPerAd} Coins Now`}
                </span>
              </Button>
            )}
          </div>

          {adSessionToken && (
            <div className="rounded-xl border border-amber-300/80 dark:border-amber-700 bg-white/80 dark:bg-slate-900/70 px-3 py-2 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-700 dark:text-slate-200 font-medium">
                {adCountdownSec > 0
                  ? `Ad view verify ho raha hai... ${adCountdownSec}s mein +${clickCoinsPerAd} coins credit ho jayenge.`
                  : claimingClickAd
                  ? `Wallet mein +${clickCoinsPerAd} coins add ho rahe hain...`
                  : `Ad verified! Agar auto-credit na hua ho to "Claim +${clickCoinsPerAd} Coins Now" par tap karein.`}
              </span>
              <span className="font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums shrink-0">
                {adCountdownSec > 0 ? `${adCountdownSec}s` : 'Ready'}
              </span>
            </div>
          )}
        </div>

        {/* Optional Rewarded Video Ad Card (shown when configured or collapsed info) */}
        {summary?.rewardedAdsAvailable && (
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
        )}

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
            No coin rewards claimed yet. Claim your Daily Check-In or use Click to Earn (+3 Coins) above!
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

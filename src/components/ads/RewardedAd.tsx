/**
 * RewardedAd Component
 * Strict Verification Policy:
 * - NEVER fakes rewarded video completions.
 * - NEVER treats display banners, popunders, social overlays, or direct links as rewarded video ads.
 * - Remains disabled/unavailable until a genuine rewarded video provider & server verification callback are configured.
 */

import { PlayCircle, ShieldAlert } from 'lucide-react';
import { Button } from '../design-system/Button.tsx';

interface RewardedAdProps {
  rewardedAdsAvailable: boolean;
  unavailableReason: string;
  claimedToday: number;
  dailyCap: number;
  coinsPerView: number;
  busy?: boolean;
  onStartVerifiedRewardedAd?: () => void;
}

export function RewardedAd({
  rewardedAdsAvailable,
  unavailableReason,
  claimedToday,
  dailyCap,
  coinsPerView,
  busy = false,
  onStartVerifiedRewardedAd,
}: RewardedAdProps) {
  const reachedDailyCap = claimedToday >= dailyCap;
  const canLaunch = rewardedAdsAvailable && !reachedDailyCap && !busy;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <PlayCircle className="w-4 h-4 text-indigo-700 dark:text-indigo-400" aria-hidden="true" />
            <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Watch Ad &amp; Earn Coins
            </h4>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Earn +{coinsPerView} coins per verified rewarded video completion ({claimedToday}/{dailyCap} claimed today).
          </p>
        </div>

        <Button
          variant={canLaunch ? 'primary' : 'secondary'}
          disabled={!canLaunch}
          onClick={onStartVerifiedRewardedAd}
        >
          <PlayCircle className="w-4 h-4" aria-hidden="true" />
          <span>
            {reachedDailyCap
              ? 'Daily Video Cap Reached'
              : rewardedAdsAvailable
              ? busy
                ? 'Verifying...'
                : 'Watch Rewarded Video'
              : 'Unavailable (Setup Pending)'}
          </span>
        </Button>
      </div>

      {!rewardedAdsAvailable && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-3 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold">Verified Rewarded Video Provider Not Configured</p>
            <p className="text-[11px] leading-relaxed">{unavailableReason}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * AdManager central export hub and responsive ad placement components
 * for Home, Explore, Study Material, and Sidebar sections.
 */

import { BannerAdWidget } from './BannerAdWidget.tsx';
import { ScriptAdWidget } from './ScriptAdWidget.tsx';

export { BannerAdWidget, ScriptAdWidget };

export function HomeFeedAdSlot() {
  return (
    <div className="space-y-4 my-6">
      <div className="block sm:hidden">
        <BannerAdWidget bannerId="banner2" label="Sponsored Banner (320×50)" />
      </div>
      <div className="hidden sm:block lg:hidden">
        <BannerAdWidget bannerId="banner6" label="Sponsored Banner (468×60)" />
      </div>
      <div className="hidden lg:block">
        <BannerAdWidget bannerId="banner1" label="Sponsored Banner (728×90)" />
      </div>
      <ScriptAdWidget scriptId="script1" label="Featured Sponsored Insight" />
      <BannerAdWidget bannerId="banner5" label="Study Resource Partner (300×250)" />
    </div>
  );
}

export function ExplorePageAdSlot() {
  return (
    <div className="space-y-4 my-6">
      <BannerAdWidget bannerId="banner5" label="Explore Sponsor (300×250)" />
      <ScriptAdWidget scriptId="script2" label="Sponsored Discovery Feed" />
    </div>
  );
}

export function StudyContentAdSlot() {
  return (
    <div className="my-6 space-y-4 border-t border-b border-slate-200 dark:border-slate-800 py-4">
      <BannerAdWidget bannerId="banner5" label="Study Resource Banner (300×250)" />
      <ScriptAdWidget scriptId="script4" label="Partner Educational Tool" />
    </div>
  );
}

export function DesktopSidebarAdSlot() {
  return (
    <div className="hidden xl:flex flex-col gap-4 w-72 shrink-0">
      <div className="sticky top-20 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-xs">
          <span className="text-[10px] font-mono text-slate-400 block mb-2 uppercase tracking-wider">
            Sponsored Sidebar
          </span>
          <BannerAdWidget bannerId="banner4" label="Vertical Ad (160×300)" />
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-xs">
          <BannerAdWidget bannerId="banner3" label="Tall Sidebar (160×600)" />
        </div>
      </div>
    </div>
  );
}

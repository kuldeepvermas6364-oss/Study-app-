import { Lock, Menu, X } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { getRoutePath, isPlainLeftClick, type SeoRouteKey } from '../../shared/domain/seo.ts';
import type { TextScaleOption, ThemeMode } from '../../shared/types/accessibility.ts';
import { ThemeAndTextControls } from '../design-system/ThemeAndTextControls.tsx';

export type AppViewRoute =
  | 'landing'
  | 'normal'
  | 'search'
  | 'pyq'
  | 'seo-landing'
  | 'about'
  | 'contact'
  | 'privacy-policy'
  | 'disclaimer'
  | 'audio'
  | 'admin-login'
  | 'admin';

interface TopBarProps {
  currentView: AppViewRoute;
  isVerifiedAdmin?: boolean;
  onNavigate: (view: AppViewRoute) => void;
  theme: ThemeMode;
  textScale: TextScaleOption;
  highContrastBorders: boolean;
  onThemeChange: (next: ThemeMode) => void;
  onTextScaleChange: (next: TextScaleOption) => void;
  onToggleHighContrast: () => void;
}

export function TopBar({
  currentView,
  isVerifiedAdmin,
  onNavigate,
  theme,
  textScale,
  highContrastBorders,
  onThemeChange,
  onTextScaleChange,
  onToggleHighContrast,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const navItems: Array<{ id: SeoRouteKey; label: string; isActiveCheck: (v: AppViewRoute) => boolean }> = [
    { id: 'landing', label: 'Overview', isActiveCheck: (v) => v === 'landing' },
    { id: 'normal', label: 'Study Hub', isActiveCheck: (v) => v === 'normal' },
    { id: 'pyq', label: 'PYQ Bank', isActiveCheck: (v) => v === 'pyq' || v === 'seo-landing' },
    { id: 'search', label: 'Smart Search', isActiveCheck: (v) => v === 'search' },
  ];

  const handleLinkClick = (event: MouseEvent<HTMLAnchorElement>, view: AppViewRoute) => {
    if (!isPlainLeftClick(event)) return;
    event.preventDefault();
    setMenuOpen(false);
    onNavigate(view);
  };

  const modeSwitchTarget: AppViewRoute = currentView === 'normal' ? 'search' : 'normal';
  const modeSwitchLabel = currentView === 'normal' ? 'Search PYQs' : 'Open Study Hub';
  const modeSwitchClass =
    currentView === 'normal'
      ? 'bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-400 dark:text-slate-950 dark:hover:bg-teal-300'
      : 'bg-blue-700 text-white hover:bg-blue-800 dark:bg-blue-400 dark:text-slate-950 dark:hover:bg-blue-300';

  return (
    <header className="bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 relative z-30">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand wordmark */}
        <a
          href={getRoutePath('landing')}
          onClick={(e) => handleLinkClick(e, 'landing')}
          className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
        >
          VidyaSetu
        </a>

        {/* Zone 2: Concise single-line crawlable navigation links (Zero public admin login links) */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
          {navItems.map((item) => {
            const isActive = item.isActiveCheck(currentView);
            return (
              <a
                key={item.label}
                href={getRoutePath(item.id)}
                onClick={(e) => handleLinkClick(e, item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-2 border-b-2 transition-colors cursor-pointer ${
                  isActive
                    ? 'border-blue-700 text-blue-700 dark:border-blue-400 dark:text-blue-400'
                    : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Mode switch CTA + Main Hamburger Navigation Menu (desktop & mobile) */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden sm:block">
            <a
              href={getRoutePath(modeSwitchTarget)}
              onClick={(e) => handleLinkClick(e, modeSwitchTarget)}
              className={`inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2.5 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 ${modeSwitchClass}`}
            >
              {modeSwitchLabel}
            </a>
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls="primary-hamburger-menu"
            aria-label={menuOpen ? 'Close main navigation menu' : 'Open main navigation menu'}
            className="inline-flex items-center justify-center w-11 h-11 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {menuOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Main Hamburger Navigation Menu (accessible on all viewports) */}
      {menuOpen && (
        <nav
          id="primary-hamburger-menu"
          aria-label="Main hamburger menu"
          className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 sm:px-6 lg:px-8 py-4 shadow-xl space-y-4 md:absolute md:right-4 md:top-full md:w-80 md:rounded-xl md:border md:border-slate-200 md:dark:border-slate-800"
        >
          <div className="space-y-1.5">
            {navItems.map((item) => {
              const isActive = item.isActiveCheck(currentView);
              return (
                <a
                  key={item.label}
                  href={getRoutePath(item.id)}
                  onClick={(e) => handleLinkClick(e, item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full text-left min-h-11 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer flex items-center gap-2 ${
                    isActive
                      ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 font-semibold'
                      : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <span>{item.label}</span>
                </a>
              );
            })}
            <a
              href={getRoutePath('about')}
              onClick={(e) => handleLinkClick(e, 'about')}
              className="w-full text-left min-h-11 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer flex items-center gap-2 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800"
            >
              <span>About VidyaSetu</span>
            </a>
            <a
              href={getRoutePath('contact')}
              onClick={(e) => handleLinkClick(e, 'contact')}
              className="w-full text-left min-h-11 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer flex items-center gap-2 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800"
            >
              <span>Contact Us</span>
            </a>
            {isVerifiedAdmin && (
              <a
                href={getRoutePath('admin')}
                rel="nofollow"
                onClick={(e) => handleLinkClick(e, 'admin')}
                className={`w-full text-left min-h-11 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer flex items-center gap-2 ${
                  currentView === 'admin'
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950 font-semibold'
                    : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800'
                }`}
              >
                <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Admin Panel</span>
              </a>
            )}
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
            <ThemeAndTextControls
              variant="menu"
              theme={theme}
              textScale={textScale}
              highContrastBorders={highContrastBorders}
              onThemeChange={onThemeChange}
              onTextScaleChange={onTextScaleChange}
              onToggleHighContrast={onToggleHighContrast}
            />
          </div>
        </nav>
      )}
    </header>
  );
}

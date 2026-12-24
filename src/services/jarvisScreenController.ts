/**
 * Client-Side JARVIS Live Screen Controller & DOM Automation Engine
 *
 * Inspects visible interactive controls on screen for context-aware planning and
 * safely executes non-destructive AI screen actions (theme, font size, high contrast,
 * smooth scroll, data refresh, AI tab switches, filter selection, React form filling,
 * and verified control clicks) with visual target highlighting.
 */

import { isUnsafeClickTarget } from '../shared/domain/jarvisScreenActions.ts';
import type { AiScreenAction, AiScreenContext } from '../shared/types/aiAdmin.ts';

function isElementVisible(el: HTMLElement): boolean {
  if (!el || el.offsetParent === null) {
    const style = window.getComputedStyle(el);
    if (style.position !== 'fixed' && style.position !== 'sticky') return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getAccessibleLabelForControl(el: HTMLElement): string {
  const aria = el.getAttribute('aria-label');
  if (aria && aria.trim()) return aria.trim();
  const title = el.getAttribute('title');
  if (title && title.trim()) return title.trim();
  const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  return text.slice(0, 80);
}

function getAccessibleLabelForInput(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
  const aria = el.getAttribute('aria-label');
  if (aria && aria.trim()) return aria.trim();
  if (el.id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
    if (lbl?.textContent?.trim()) return lbl.textContent.trim().slice(0, 60);
  }
  const wrappingLabel = el.closest('label');
  if (wrappingLabel?.textContent?.trim()) {
    return wrappingLabel.textContent.replace(/\s+/g, ' ').trim().slice(0, 60);
  }
  const placeholder = el.getAttribute('placeholder');
  if (placeholder && placeholder.trim()) return placeholder.trim().slice(0, 60);
  return (el.getAttribute('name') || el.tagName.toLowerCase()).slice(0, 60);
}

export function collectJarvisScreenContext(meta: {
  activeModule?: string;
  activeModuleLabel?: string;
  currentView?: 'landing' | 'normal' | 'audio' | 'admin' | 'admin-login';
  theme?: 'light' | 'dark';
  textScale?: 'standard' | 'large' | 'xlarge';
  highContrast?: boolean;
}): AiScreenContext {
  if (typeof document === 'undefined') {
    return meta;
  }

  const root =
    document.getElementById('admin-workspace-content') ||
    document.getElementById('main-content') ||
    document.body;

  const controlsSet = new Set<string>();
  const buttons = root.querySelectorAll<HTMLElement>('button, [role="tab"]');
  for (const btn of buttons) {
    if (btn.closest('[data-jarvis-hud="true"]')) continue;
    if ((btn as HTMLButtonElement).disabled) continue;
    if (!isElementVisible(btn)) continue;
    const label = getAccessibleLabelForControl(btn);
    if (label && label.length >= 2 && !isUnsafeClickTarget(label)) {
      controlsSet.add(label);
    }
    if (controlsSet.size >= 24) break;
  }

  const inputsSet = new Set<string>();
  const fields = root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    'input:not([type="hidden"]):not([type="file"]), textarea, select'
  );
  for (const field of fields) {
    if (field.closest('[data-jarvis-hud="true"]')) continue;
    if (field.disabled) continue;
    if (!isElementVisible(field)) continue;
    const label = getAccessibleLabelForInput(field);
    if (label && label.length >= 2) {
      inputsSet.add(label);
    }
    if (inputsSet.size >= 14) break;
  }

  return {
    ...meta,
    visibleControls: Array.from(controlsSet),
    visibleInputs: Array.from(inputsSet),
  };
}

function flashTargetHighlight(el: HTMLElement): void {
  try {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('jarvis-target-highlight');
    setTimeout(() => {
      el.classList.remove('jarvis-target-highlight');
    }, 1600);
  } catch {
    // Ignore highlight errors cleanly
  }
}

function setReactNativeValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  nextValue: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function findMatchingField(
  targetHint: string,
  preferSelect = false
): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null {
  const root =
    document.getElementById('admin-workspace-content') ||
    document.getElementById('main-content') ||
    document.body;
  const needle = targetHint.toLowerCase().trim();
  const selector = preferSelect
    ? 'select, input:not([type="hidden"]):not([type="file"])'
    : 'input:not([type="hidden"]):not([type="file"]), textarea, select';

  const candidates = Array.from(
    root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector)
  ).filter((el) => !el.closest('[data-jarvis-hud="true"]') && !el.disabled && isElementVisible(el));

  let exactMatch: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null = null;
  let partialMatch: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null = null;

  for (const el of candidates) {
    const label = getAccessibleLabelForInput(el).toLowerCase();
    const combined = `${label} ${(el.getAttribute('placeholder') || '').toLowerCase()} ${(el.getAttribute('name') || '').toLowerCase()}`;
    if (label === needle) {
      exactMatch = el;
      break;
    }
    if (!partialMatch && combined.includes(needle)) {
      partialMatch = el;
    }
  }

  return exactMatch || partialMatch || (needle === 'search' ? candidates.find((c) => c.type === 'search' || getAccessibleLabelForInput(c).toLowerCase().includes('search')) || null : null);
}

export interface ScreenActionExecutionHandlers {
  onSetTheme?: (theme: 'light' | 'dark') => void;
  onSetTextScale?: (scale: 'standard' | 'large' | 'xlarge') => void;
  onToggleHighContrast?: (next?: boolean) => void;
  onRefreshData?: () => Promise<void> | void;
  onSwitchAiTab?: (tabId: string) => void;
}

export async function executeJarvisScreenActions(
  actions: AiScreenAction[] | undefined,
  handlers: ScreenActionExecutionHandlers
): Promise<string[]> {
  if (!actions || actions.length === 0 || typeof document === 'undefined') {
    return [];
  }

  const executedDescriptions: string[] = [];

  for (const action of actions) {
    if (action.delayMs && action.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(action.delayMs!, 1500)));
    }

    if (action.type === 'set_theme') {
      const next = action.value === 'dark' ? 'dark' : 'light';
      handlers.onSetTheme?.(next);
      executedDescriptions.push(next === 'dark' ? 'Dark mode on' : 'Light mode on');
      continue;
    }

    if (action.type === 'set_text_scale') {
      const scale =
        action.value === 'large' || action.value === 'xlarge' ? action.value : 'standard';
      handlers.onSetTextScale?.(scale);
      executedDescriptions.push(`Text size: ${scale}`);
      continue;
    }

    if (action.type === 'toggle_high_contrast') {
      handlers.onToggleHighContrast?.(
        typeof action.value === 'boolean' ? action.value : undefined
      );
      executedDescriptions.push('High contrast updated');
      continue;
    }

    if (action.type === 'scroll') {
      const dir = action.direction || 'down';
      if (dir === 'top') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (dir === 'bottom') {
        window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
      } else {
        const delta = Math.round(window.innerHeight * 0.65);
        window.scrollBy({ top: dir === 'up' ? -delta : delta, behavior: 'smooth' });
      }
      executedDescriptions.push(`Scrolled ${dir}`);
      continue;
    }

    if (action.type === 'refresh_data') {
      await handlers.onRefreshData?.();
      executedDescriptions.push('Data refreshed');
      continue;
    }

    if (action.type === 'switch_ai_tab' && typeof action.value === 'string') {
      handlers.onSwitchAiTab?.(action.value);
      executedDescriptions.push(`Switched AI tab: ${action.value}`);
      continue;
    }

    if (action.type === 'apply_filter' && action.target && action.value !== undefined) {
      const field = findMatchingField(action.target, true);
      if (field instanceof HTMLSelectElement) {
        const valNeedle = String(action.value).toLowerCase();
        const opt = Array.from(field.options).find(
          (o) =>
            o.value.toLowerCase() === valNeedle ||
            o.text.toLowerCase().includes(valNeedle)
        );
        if (opt) {
          setReactNativeValue(field, opt.value);
          flashTargetHighlight(field);
          executedDescriptions.push(`Applied filter: ${opt.text}`);
        }
      } else if (field) {
        setReactNativeValue(field, String(action.value));
        flashTargetHighlight(field);
        executedDescriptions.push(`Applied filter: ${String(action.value)}`);
      }
      continue;
    }

    if (action.type === 'fill_field' && action.target && action.value !== undefined) {
      const field = findMatchingField(action.target, false);
      if (field) {
        if (field instanceof HTMLSelectElement) {
          const valNeedle = String(action.value).toLowerCase();
          const opt = Array.from(field.options).find(
            (o) =>
              o.value.toLowerCase() === valNeedle ||
              o.text.toLowerCase().includes(valNeedle)
          );
          if (opt) {
            setReactNativeValue(field, opt.value);
            flashTargetHighlight(field);
            executedDescriptions.push(`Selected ${opt.text}`);
          }
        } else {
          setReactNativeValue(field, String(action.value));
          flashTargetHighlight(field);
          executedDescriptions.push(`Filled ${action.target}`);
        }
      }
      continue;
    }

    if (action.type === 'click_control' && action.target && !isUnsafeClickTarget(action.target)) {
      const root =
        document.getElementById('admin-workspace-content') ||
        document.getElementById('main-content') ||
        document.body;
      const needle = action.target.toLowerCase().trim();
      const buttons = Array.from(
        root.querySelectorAll<HTMLElement>('button, [role="tab"]')
      ).filter(
        (b) =>
          !b.closest('[data-jarvis-hud="true"]') &&
          !(b as HTMLButtonElement).disabled &&
          isElementVisible(b)
      );
      const exact = buttons.find((b) => getAccessibleLabelForControl(b).toLowerCase() === needle);
      const partial = buttons.find((b) => getAccessibleLabelForControl(b).toLowerCase().includes(needle));
      const match = exact || partial;
      if (match && !isUnsafeClickTarget(getAccessibleLabelForControl(match))) {
        flashTargetHighlight(match);
        match.click();
        executedDescriptions.push(`Clicked "${getAccessibleLabelForControl(match)}"`);
      }
    }
  }

  return executedDescriptions;
}

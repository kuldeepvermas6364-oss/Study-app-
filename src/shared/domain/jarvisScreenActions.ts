/**
 * Pure JARVIS On-Screen Action Planner & Safety Validator
 *
 * Parses English, Hindi, and Hinglish screen-manipulation commands
 * (theme, text scale, high contrast, scroll, refresh, Personal AI sub-tabs,
 * form field filling, filter selection, and safe non-destructive button clicks)
 * and sanitizes any LLM-proposed `uiActions` before sending to the browser.
 */

import type {
  AiScreenAction,
  AiScreenActionType,
  AiScreenContext,
} from '../types/aiAdmin.ts';

const BLOCKED_CLICK_TERMS = [
  'delete',
  'remove',
  'revoke',
  'erase',
  'purge',
  'drop',
  'suspend',
  'sign out',
  'logout',
  'hatao',
  'mitao',
  'destroy',
];

const ALLOWED_ACTION_TYPES = new Set<AiScreenActionType>([
  'set_theme',
  'set_text_scale',
  'toggle_high_contrast',
  'scroll',
  'refresh_data',
  'switch_ai_tab',
  'apply_filter',
  'fill_field',
  'click_control',
]);

export function isUnsafeClickTarget(targetLabel?: string): boolean {
  if (!targetLabel) return true;
  const lower = targetLabel.toLowerCase();
  return BLOCKED_CLICK_TERMS.some((term) => lower.includes(term));
}

export function sanitizeAiScreenActions(rawActions: unknown): AiScreenAction[] {
  if (!Array.isArray(rawActions)) return [];
  const clean: AiScreenAction[] = [];

  for (let i = 0; i < Math.min(rawActions.length, 6); i += 1) {
    const entry = rawActions[i];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const type = typeof obj.type === 'string' ? (obj.type.trim() as AiScreenActionType) : null;
    if (!type || !ALLOWED_ACTION_TYPES.has(type)) continue;

    const target = typeof obj.target === 'string' ? obj.target.trim().slice(0, 120) : undefined;
    if (type === 'click_control' && isUnsafeClickTarget(target)) {
      continue;
    }

    const direction =
      obj.direction === 'up' ||
      obj.direction === 'down' ||
      obj.direction === 'top' ||
      obj.direction === 'bottom'
        ? obj.direction
        : undefined;

    const value =
      typeof obj.value === 'string' ||
      typeof obj.value === 'number' ||
      typeof obj.value === 'boolean'
        ? obj.value
        : undefined;

    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 100)
        : `Screen Action (${type})`;

    clean.push({
      id: `uiact-${i + 1}`,
      type,
      label,
      value,
      target,
      direction,
      delayMs: typeof obj.delayMs === 'number' && obj.delayMs >= 0 ? Math.min(obj.delayMs, 2000) : undefined,
    });
  }

  return clean;
}

export function parseDeterministicScreenActions(
  instruction: string,
  screenContext?: AiScreenContext
): {
  actions: AiScreenAction[];
  replyText: string;
  spokenText: string;
} | null {
  const lower = instruction.toLowerCase().trim();
  if (!lower) return null;
  const actions: AiScreenAction[] = [];
  const spokenParts: string[] = [];

  // 1. Dark / Light Theme switching
  if (/\b(dark\s*mode|night\s*mode|kala\s*theme|andhera)\b/i.test(lower)) {
    const turnOff = /\b(off|band|disable|hatao|light)\b/i.test(lower);
    const value = turnOff ? 'light' : 'dark';
    actions.push({
      id: 'ui-theme',
      type: 'set_theme',
      label: value === 'dark' ? 'Enable Dark Mode' : 'Enable Light Mode',
      value,
    });
    spokenParts.push(value === 'dark' ? 'Dark mode on kar diya hai' : 'Light mode on kar diya hai');
  } else if (/\b(light\s*mode|day\s*mode|safed\s*theme)\b/i.test(lower)) {
    actions.push({
      id: 'ui-theme',
      type: 'set_theme',
      label: 'Enable Light Mode',
      value: 'light',
    });
    spokenParts.push('Light mode lagaa diya hai');
  } else if (/\b(toggle\s*theme|theme\s*change|theme\s*badlo)\b/i.test(lower)) {
    const nextTheme = screenContext?.theme === 'dark' ? 'light' : 'dark';
    actions.push({
      id: 'ui-theme',
      type: 'set_theme',
      label: `Switch to ${nextTheme} mode`,
      value: nextTheme,
    });
    spokenParts.push(`Theme ${nextTheme} mode mein badal diya hai`);
  }

  // 2. High Contrast Borders
  if (/\b(high\s*contrast|contrast\s*borders?|contrast\s*(on|off|toggle|badhao|band|chalu))\b/i.test(lower)) {
    const explicitOff = /\b(off|band|disable)\b/i.test(lower);
    const nextVal = explicitOff ? false : !screenContext?.highContrast;
    actions.push({
      id: 'ui-contrast',
      type: 'toggle_high_contrast',
      label: nextVal ? 'Turn On High Contrast' : 'Turn Off High Contrast',
      value: nextVal,
    });
    spokenParts.push(nextVal ? 'High contrast mode on ho gaya' : 'High contrast mode off ho gaya');
  }

  // 3. Font / Text Size
  if (/\b(font|text\s*size|letters?|akshar)\b/i.test(lower) && /\b(bada|large|bigger|increase|badhao|xlarge|extra|chhota|small|normal|standard|reset|kam)\b/i.test(lower)) {
    const nextScale: 'standard' | 'large' | 'xlarge' = /\b(xlarge|extra|bahut\s*bada|sabse\s*bada)\b/i.test(lower)
      ? 'xlarge'
      : /\b(chhota|small|normal|standard|reset|kam)\b/i.test(lower)
      ? 'standard'
      : 'large';
    actions.push({
      id: 'ui-scale',
      type: 'set_text_scale',
      label: `Set Text Size: ${nextScale}`,
      value: nextScale,
    });
    spokenParts.push(`Text size ${nextScale} par set kar diya hai`);
  }

  // 4. Scrolling on screen
  if (/\b(scroll|upar\s*(le\s*jao|karo)|niche\s*(le\s*jao|karo|aao)|bottom\s*par|top\s*par)\b/i.test(lower)) {
    let direction: 'up' | 'down' | 'top' | 'bottom' = 'down';
    if (/\b(top|sabse\s*upar|shuru)\b/i.test(lower)) direction = 'top';
    else if (/\b(bottom|end|sabse\s*niche|aakhir)\b/i.test(lower)) direction = 'bottom';
    else if (/\b(up|upar)\b/i.test(lower)) direction = 'up';
    actions.push({
      id: 'ui-scroll',
      type: 'scroll',
      label: `Scroll ${direction}`,
      direction,
    });
    spokenParts.push(`Screen ko ${direction === 'up' || direction === 'top' ? 'upar' : 'niche'} scroll kar diya hai`);
  }

  // 5. Screen / Data Refresh
  if (/\b(refresh|reload|sync\s*screen|data\s*update|naye\s*data\s*lao|dobara\s*load)\b/i.test(lower)) {
    actions.push({
      id: 'ui-refresh',
      type: 'refresh_data',
      label: 'Refresh Workspace Data',
    });
    spokenParts.push('Screen aur saara live data refresh kar diya hai');
  }

  // 6. Switch tabs inside Personal Admin AI Workspace
  const aiTabMatches: Array<{ tab: string; label: string; re: RegExp }> = [
    { tab: 'command', label: 'Command Center', re: /\b(command\s*(tab|center)|chat\s*tab)\b/i },
    { tab: 'scheduler', label: 'Schedule & Calendar', re: /\b(scheduler|schedule\s*tab|calendar\s*tab)\b/i },
    { tab: 'tasks', label: 'Approvals & Tasks', re: /\b(tasks?\s*tab|approvals?\s*tab|pending\s*tab)\b/i },
    { tab: 'voice_ai', label: 'Voice & AI Brain', re: /\b(voice\s*(tab|settings)|ai\s*brain\s*tab|model\s*settings)\b/i },
    { tab: 'memory', label: 'Memory & Sessions', re: /\b(memory\s*tab|sessions?\s*tab)\b/i },
    { tab: 'knowledge', label: 'App Knowledge & Tools', re: /\b(knowledge\s*tab|tools?\s*catalog|tools?\s*tab)\b/i },
    { tab: 'diagnostics', label: 'System Diagnostics', re: /\b(diagnostics?\s*tab|errors?\s*tab)\b/i },
    { tab: 'audit', label: 'Revisions & Audit Logs', re: /\b(revisions?\s*tab|audit\s*tab|rollback\s*tab)\b/i },
    { tab: 'controls', label: 'Owner Controls', re: /\b(owner\s*controls?|controls?\s*tab)\b/i },
  ];
  for (const m of aiTabMatches) {
    if (m.re.test(lower)) {
      actions.push({
        id: `ui-tab-${m.tab}`,
        type: 'switch_ai_tab',
        label: `Open ${m.label} Tab`,
        value: m.tab,
      });
      spokenParts.push(`${m.label} tab khol diya hai`);
      break;
    }
  }

  // 7. Fill a specific visible form field if requested (e.g., "title mein Electrostatics bharo", "search mein Physics likho")
  const fillPatterns = [
    /(?:field|box|input|search|title|description|message|name|code)\s+(?:mein|me|in|to|=)\s+["']?([^"'\n,]{2,80})["']?(?:\s+(?:bharo|likho|daalo|set karo|fill karo|type karo))?/i,
    /["']([^"'\n]{2,80})["']\s+(?:in|mein|me)\s+(?:the\s+)?(search|title|name|description|message|code|chapter|subject|topic)\b/i,
  ];
  for (const fp of fillPatterns) {
    const m = instruction.match(fp);
    if (m) {
      const hasNamedTargetSecond = fp === fillPatterns[1];
      const fieldTarget = (
        hasNamedTargetSecond
          ? m[2]
          : instruction.match(/\b(search|title|description|message|name|code|chapter|subject|topic)\b/i)?.[1] || 'search'
      ).toLowerCase();
      const rawVal = m[1]?.trim() || '';
      const val = rawVal
        .replace(/\s+(?:bharo|likho|daalo|dalo|set\s*karo|fill\s*karo|type\s*karo|enter\s*karo|karo)\s*$/i, '')
        .trim();
      if (val) {
        actions.push({
          id: 'ui-fill',
          type: 'fill_field',
          label: `Fill ${fieldTarget}: "${val}"`,
          target: fieldTarget,
          value: val,
        });
        spokenParts.push(`${fieldTarget} box mein "${val}" bhar diya hai`);
        break;
      }
    }
  }

  // 8. Click a safe visible button/control on the active screen
  if (/\b(button|click|dabao|press|tap)\b/i.test(lower) && screenContext?.visibleControls?.length) {
    const normalizedControls = screenContext.visibleControls.filter((c) => !isUnsafeClickTarget(c));
    const matchedControl = normalizedControls.find((ctrlLabel) => {
      const cleanCtrl = ctrlLabel.toLowerCase().trim();
      if (cleanCtrl.length < 3) return false;
      return lower.includes(cleanCtrl);
    });
    if (matchedControl) {
      actions.push({
        id: 'ui-click',
        type: 'click_control',
        label: `Click "${matchedControl}"`,
        target: matchedControl,
      });
      spokenParts.push(`"${matchedControl}" button click kar diya hai`);
    }
  }

  if (actions.length === 0) return null;
  const summary = `Ji Sir, screen par action complete ho gaya: ${spokenParts.join(', ')}.`;
  return {
    actions,
    replyText: summary,
    spokenText: summary,
  };
}

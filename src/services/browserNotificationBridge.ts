/**
 * Client-Side Browser Notification, PWA Push Subscription & Audio-Safe Alert Bridge (Prompt 13)
 *
 * Rules:
 * - Never auto-request permission on page load.
 * - Never prompt repeatedly after `denied`.
 * - Never interrupt active Audio Mode lessons or Quiet Hours.
 */

import { evaluateAudioSafeNotificationDelivery } from '../shared/domain/notifications.ts';
import type { AccessibilityPreferences } from '../shared/types/accessibility.ts';
import type {
  NotificationCategory,
  NotificationPriority,
  PushSubscriptionInput,
  StudentNotificationPreferences,
} from '../shared/types/notifications.ts';

export type BrowserNotificationPermissionState = NotificationPermission | 'unsupported';

const LOCAL_NOTIF_PREFS_KEY = 'vidyasetu_notification_prefs_v1';

export function getBrowserNotificationPermission(): BrowserNotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermissionExplicitly(): Promise<BrowserNotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'denied') {
    // Respect denied status; never re-trigger browser permission dialog
    return 'denied';
  }
  if (Notification.permission === 'granted') {
    return 'granted';
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function loadStoredNotificationPrefs(): StudentNotificationPreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_NOTIF_PREFS_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StudentNotificationPreferences;
  } catch {
    return null;
  }
}

export function saveStoredNotificationPrefs(prefs: StudentNotificationPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_NOTIF_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore quota errors
  }
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function subscribeBrowserToPush(
  vapidPublicKey: string
): Promise<{ ok: boolean; error?: string; subscription?: PushSubscriptionInput }> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window)
  ) {
    return { ok: false, error: 'Push messaging is not supported in this browser.' };
  }
  if (getBrowserNotificationPermission() !== 'granted') {
    return { ok: false, error: 'Browser notification permission is not granted yet.' };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    const existing = await reg.pushManager.getSubscription();
    const sub =
      existing ||
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      }));
    const json = sub.toJSON();
    if (!json.endpoint) {
      return { ok: false, error: 'Push service did not return an endpoint.' };
    }
    return {
      ok: true,
      subscription: {
        endpoint: json.endpoint,
        keys: {
          p256dh: json.keys?.p256dh,
          auth: json.keys?.auth,
        },
        userAgent: navigator.userAgent,
      },
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to register browser push subscription.',
    };
  }
}

export async function dispatchAudioSafeBrowserNotification(params: {
  id: string;
  title: string;
  body: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  isEssentialSecurity?: boolean;
  inAudioMode: boolean;
  isAudioPlaying: boolean;
  accessibilityPrefs: AccessibilityPreferences;
  notificationPrefs: StudentNotificationPreferences;
  url?: string;
}): Promise<{ dispatched: boolean; reason: string }> {
  const decision = evaluateAudioSafeNotificationDelivery({
    category: params.category,
    priority: params.priority,
    isEssentialSecurity: params.isEssentialSecurity,
    inAudioMode: params.inAudioMode,
    isAudioPlaying: params.isAudioPlaying,
    accessibilityPrefs: params.accessibilityPrefs,
    notificationPrefs: params.notificationPrefs,
  });

  if (!decision.allowVisualNotification || decision.deferPopupDuringLesson) {
    return { dispatched: false, reason: decision.reason };
  }
  if (getBrowserNotificationPermission() !== 'granted') {
    return { dispatched: false, reason: 'Browser notification permission not granted.' };
  }

  const targetUrl = params.url || '/?notifSection=notifications';
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && 'showNotification' in reg) {
        await reg.showNotification(params.title, {
          body: params.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: `vidyasetu-${params.id}`,
          silent: !decision.allowSoundOrChime,
          data: {
            url: targetUrl,
            notificationId: params.id,
            section: 'notifications',
          },
        });
        return { dispatched: true, reason: 'Delivered via PWA Service Worker.' };
      }
    }

    const notif = new Notification(params.title, {
      body: params.body,
      tag: `vidyasetu-${params.id}`,
      silent: !decision.allowSoundOrChime,
    });
    notif.onclick = () => {
      window.focus();
    };
    return { dispatched: true, reason: 'Delivered via Notification API.' };
  } catch (err: unknown) {
    return {
      dispatched: false,
      reason: err instanceof Error ? err.message : 'Notification dispatch failed.',
    };
  }
}

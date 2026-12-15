/**
 * Client-Side Google Picker Loader & Selector
 *
 * Uses https://apis.google.com/js/api.js with the active in-memory OAuth access
 * token and window.location.ancestorOrigins origin fallback (no developer key).
 */

import { getWorkspaceAccessToken } from './workspaceAuthBridge.ts';

export interface GooglePickerPickedFile {
  id: string;
  name: string;
  mimeType: string;
  url: string;
  iconUrl?: string;
}

interface GapiNamespace {
  load: (apiName: string, opts: { callback: () => void; onerror?: () => void }) => void;
}

interface GooglePickerGlobal {
  picker: {
    Action: { PICKED: string; CANCEL: string };
    ViewId: { DOCS: string; DOCS_IMAGES_AND_VIDEOS: string };
    PickerBuilder: new () => {
      addView: (viewId: string) => unknown;
      setOAuthToken: (token: string) => unknown;
      setOrigin: (origin: string) => unknown;
      setTitle: (title: string) => unknown;
      setCallback: (cb: (data: { action: string; docs?: Array<Record<string, unknown>> }) => void) => unknown;
      build: () => { setVisible: (visible: boolean) => void };
    };
  };
}

let scriptPromise: Promise<void> | null = null;
let pickerReady = false;

function loadGoogleApiScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google Picker requires a browser environment.'));
  }
  const win = window as unknown as { gapi?: GapiNamespace };
  if (win.gapi) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://apis.google.com/js/api.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google API script.')), {
        once: true,
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://apis.google.com/js/api.js';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Google Picker script from apis.google.com.'));
    document.head.appendChild(script);
  });

  return scriptPromise;
}

async function ensurePickerLoaded(): Promise<GooglePickerGlobal> {
  await loadGoogleApiScript();
  const win = window as unknown as { gapi?: GapiNamespace; google?: GooglePickerGlobal };
  if (!win.gapi) {
    throw new Error('Google API loader (gapi) is unavailable.');
  }

  if (!pickerReady || !win.google?.picker) {
    await new Promise<void>((resolve, reject) => {
      win.gapi!.load('picker', {
        callback: () => {
          pickerReady = true;
          resolve();
        },
        onerror: () => reject(new Error('Failed to initialize Google Picker module.')),
      });
    });
  }

  if (!win.google?.picker) {
    throw new Error('Google Picker API failed to initialize.');
  }
  return win.google;
}

export async function openGoogleDrivePicker(
  title = 'Select Study Material from Google Drive'
): Promise<GooglePickerPickedFile[] | null> {
  const token = getWorkspaceAccessToken();
  if (!token) {
    throw new Error(
      'Google Workspace OAuth session is required. Connect Workspace OAuth in Admin Panel -> Integration Center first.'
    );
  }

  const googleGlobal = await ensurePickerLoaded();
  const origin =
    (window.location.ancestorOrigins && window.location.ancestorOrigins[0]) ||
    window.location.origin;

  return new Promise<GooglePickerPickedFile[] | null>((resolve) => {
    const builder = new googleGlobal.picker.PickerBuilder();
    builder.addView(googleGlobal.picker.ViewId.DOCS);
    builder.addView(googleGlobal.picker.ViewId.DOCS_IMAGES_AND_VIDEOS);
    builder.setOAuthToken(token);
    builder.setOrigin(origin);
    builder.setTitle(title);
    builder.setCallback((data) => {
      if (data.action === googleGlobal.picker.Action.PICKED && Array.isArray(data.docs)) {
        const mapped: GooglePickerPickedFile[] = data.docs.map((d) => ({
          id: String(d.id || ''),
          name: String(d.name || 'Drive File'),
          mimeType: String(d.mimeType || 'application/octet-stream'),
          url: String(d.url || (d.id ? `https://drive.google.com/file/d/${String(d.id)}/view` : '')),
          iconUrl: typeof d.iconUrl === 'string' ? d.iconUrl : undefined,
        }));
        resolve(mapped);
      } else if (data.action === googleGlobal.picker.Action.CANCEL) {
        resolve(null);
      }
    });

    const picker = builder.build();
    picker.setVisible(true);
  });
}

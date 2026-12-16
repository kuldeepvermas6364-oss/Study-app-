/**
 * In-Memory Google Workspace OAuth Bridge (Project: gen-lang-client-0136602547)
 *
 * SECURITY:
 * - Access tokens are kept STRICTLY in JavaScript RAM (never written to localStorage,
 *   sessionStorage, IndexedDB, cookies, or logs).
 * - Reuses the primary Firebase App/Auth instance initialized in src/firebase.ts.
 */

import {
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
} from 'firebase/auth';
import { CONFIGURED_WORKSPACE_SCOPES } from '../config/workspaceOAuthConfig.ts';
import { auth } from '../firebase.ts';

export interface InMemoryWorkspaceSession {
  accessToken: string;
  accountEmail: string;
  expiresAtMs: number;
  requestedScopes: string[];
}

let memorySession: InMemoryWorkspaceSession | null = null;
const listeners = new Set<(session: InMemoryWorkspaceSession | null) => void>();

function notifyListeners() {
  for (const cb of listeners) {
    try {
      cb(memorySession);
    } catch {
      // Ignore subscriber errors
    }
  }
}

onAuthStateChanged(auth, (firebaseUser) => {
  if (!firebaseUser && memorySession) {
    memorySession = null;
    notifyListeners();
  }
});

export function getWorkspaceSessionInfo(): InMemoryWorkspaceSession | null {
  if (!memorySession) return null;
  if (memorySession.expiresAtMs <= Date.now()) {
    memorySession = null;
    notifyListeners();
    return null;
  }
  return memorySession;
}

export function getWorkspaceAccessToken(): string | null {
  return getWorkspaceSessionInfo()?.accessToken ?? null;
}

export function subscribeWorkspaceSession(
  listener: (session: InMemoryWorkspaceSession | null) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function connectWorkspaceOAuth(
  scopes: readonly string[] = CONFIGURED_WORKSPACE_SCOPES,
  loginHintEmail?: string
): Promise<InMemoryWorkspaceSession> {
  const provider = new GoogleAuthProvider();
  for (const s of scopes) {
    provider.addScope(s);
  }
  const effectiveHint = loginHintEmail || auth.currentUser?.email || undefined;
  provider.setCustomParameters({
    include_granted_scopes: 'true',
    prompt: 'consent',
    ...(effectiveHint ? { login_hint: effectiveHint } : {}),
  });

  const currentUser = auth.currentUser;
  const hasGoogleProvider = Boolean(
    currentUser?.providerData.some((p) => p.providerId === 'google.com')
  );

  let result;
  try {
    if (currentUser && hasGoogleProvider) {
      try {
        result = await reauthenticateWithPopup(currentUser, provider);
      } catch (err: unknown) {
        const code =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code)
            : '';
        if (code === 'auth/user-mismatch') {
          result = await signInWithPopup(auth, provider);
        } else {
          throw err;
        }
      }
    } else {
      result = await signInWithPopup(auth, provider);
    }
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Google OAuth popup was blocked by your browser. Allow popups for this site and click Authorize again.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Google OAuth consent window was closed before completing authorization.');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        'This domain is not authorized in Firebase Authentication. Verify firebase-applet-config.json matches this applet.'
      );
    }
    throw err;
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error(
      'Google OAuth sign-in did not return an access token. Please allow popups and grant the requested permissions.'
    );
  }

  memorySession = {
    accessToken,
    accountEmail: result.user.email || effectiveHint || 'Verified Google Account',
    expiresAtMs: Date.now() + 55 * 60 * 1000,
    requestedScopes: [...scopes],
  };
  notifyListeners();
  return memorySession;
}

export async function disconnectWorkspaceOAuth(): Promise<void> {
  memorySession = null;
  notifyListeners();
}

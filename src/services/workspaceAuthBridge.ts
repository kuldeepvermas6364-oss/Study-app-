/**
 * In-Memory Google Workspace OAuth Bridge (Secondary App: gen-lang-client-0758294167)
 *
 * SECURITY:
 * - Access tokens are kept STRICTLY in JavaScript RAM (never written to localStorage,
 *   sessionStorage, IndexedDB, cookies, or logs).
 * - Existing Firebase Auth & Firestore remain untouched on the primary project.
 */

import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import {
  CONFIGURED_WORKSPACE_SCOPES,
  WORKSPACE_OAUTH_CONFIG,
} from '../config/workspaceOAuthConfig.ts';

const WORKSPACE_APP_NAME = 'vidyasetu-workspace-oauth';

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

function getWorkspaceFirebaseAuth(): Auth {
  let app: FirebaseApp;
  const existing = getApps().find((a) => a.name === WORKSPACE_APP_NAME);
  if (existing) {
    app = getApp(WORKSPACE_APP_NAME);
  } else {
    app = initializeApp(
      {
        apiKey: WORKSPACE_OAUTH_CONFIG.apiKey,
        authDomain: WORKSPACE_OAUTH_CONFIG.authDomain,
        projectId: WORKSPACE_OAUTH_CONFIG.projectId,
        storageBucket: WORKSPACE_OAUTH_CONFIG.storageBucket,
        messagingSenderId: WORKSPACE_OAUTH_CONFIG.messagingSenderId,
        appId: WORKSPACE_OAUTH_CONFIG.appId,
      },
      WORKSPACE_APP_NAME
    );
  }
  return getAuth(app);
}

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
  const workspaceAuth = getWorkspaceFirebaseAuth();
  const provider = new GoogleAuthProvider();
  for (const s of scopes) {
    provider.addScope(s);
  }
  provider.setCustomParameters({
    include_granted_scopes: 'true',
    prompt: 'consent',
    ...(loginHintEmail ? { login_hint: loginHintEmail } : {}),
  });

  const result = await signInWithPopup(workspaceAuth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken;
  if (!accessToken) {
    throw new Error(
      'Google OAuth sign-in did not return an access token. Please allow popups and grant the requested permissions.'
    );
  }

  memorySession = {
    accessToken,
    accountEmail: result.user.email || loginHintEmail || 'Verified Google Account',
    expiresAtMs: Date.now() + 55 * 60 * 1000,
    requestedScopes: [...scopes],
  };
  notifyListeners();
  return memorySession;
}

export async function disconnectWorkspaceOAuth(): Promise<void> {
  memorySession = null;
  notifyListeners();
  try {
    const existing = getApps().find((a) => a.name === WORKSPACE_APP_NAME);
    if (existing) {
      await signOut(getAuth(existing));
    }
  } catch {
    // Non-fatal
  }
}

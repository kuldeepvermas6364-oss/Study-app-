import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { auth, googleProvider } from '../firebase.ts';
import {
  fetchAdminSession,
  fetchStudentProfile,
  updateStudentProfile,
} from '../services/apiClient.ts';
import { disconnectWorkspaceOAuth } from '../services/workspaceAuthBridge.ts';
import type {
  AdminUserProfile,
  ClassLevel,
  LearningMode,
} from '../shared/types/academic.ts';
import type { ExtendedStudentProfile } from '../shared/types/student.ts';

export function formatFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method). You can use Google Sign-In immediately or enable Email/Password in Firebase Console.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in or reset your password.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials or use Reset Password.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing.';
    default:
      return err instanceof Error ? err.message : 'Authentication failed. Please try again.';
  }
}

export interface StudentRegistrationPayload {
  fullName: string;
  email: string;
  password: string;
  classLevel: ClassLevel;
  boardId: string;
  streamId: string;
  preferredMode: LearningMode;
}

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  authBusy: boolean;
  idToken: string | null;
  adminProfile: AdminUserProfile | null;
  adminChecked: boolean;
  adminError: string | null;
  studentProfile: ExtendedStudentProfile | null;
  studentError: string | null;
  signInWithGoogle: (intent?: 'admin' | 'student') => Promise<void>;
  loginWithEmail: (email: string, password: string, intent?: 'admin' | 'student') => Promise<void>;
  registerStudentWithEmail: (payload: StudentRegistrationPayload) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  logout: () => Promise<void>;
  getFreshToken: () => Promise<string | null>;
  refreshAdminSession: () => Promise<void>;
  refreshStudentProfile: () => Promise<void>;
  setStudentProfile: (profile: ExtendedStudentProfile | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const NON_ADMIN_HINT_PREFIX = 'vidyasetu_nonadmin_';
const ADMIN_HINT_PREFIX = 'vidyasetu_admin_hint_';
const NON_ADMIN_HINT_TTL_MS = 12 * 60 * 60 * 1000;
const BOOTSTRAP_ADMIN_EMAIL = 'did78994@gmail.com';

function readNonAdminHintFresh(uid: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.localStorage.getItem(`${NON_ADMIN_HINT_PREFIX}${uid}`);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < NON_ADMIN_HINT_TTL_MS;
  } catch {
    return false;
  }
}

function readAdminHint(uid: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(`${ADMIN_HINT_PREFIX}${uid}`) === '1';
  } catch {
    return false;
  }
}

function writeAdminRoleHint(uid: string, isAdmin: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (isAdmin) {
      window.localStorage.setItem(`${ADMIN_HINT_PREFIX}${uid}`, '1');
      window.localStorage.removeItem(`${NON_ADMIN_HINT_PREFIX}${uid}`);
    } else {
      window.localStorage.removeItem(`${ADMIN_HINT_PREFIX}${uid}`);
      window.localStorage.setItem(`${NON_ADMIN_HINT_PREFIX}${uid}`, String(Date.now()));
    }
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [adminProfile, setAdminProfile] = useState<AdminUserProfile | null>(null);
  const [adminChecked, setAdminChecked] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [studentProfile, setStudentProfile] = useState<ExtendedStudentProfile | null>(null);
  const [studentError, setStudentError] = useState<string | null>(null);

  const checkAdminRole = useCallback(
    async (
      token: string,
      options?: { uid?: string; email?: string | null; force?: boolean }
    ) => {
      const uid = options?.uid;
      const email = options?.email?.toLowerCase() ?? '';
      const isBootstrapAdmin = email === BOOTSTRAP_ADMIN_EMAIL;
      const shouldSkipPassiveCheck =
        !options?.force &&
        !isBootstrapAdmin &&
        uid &&
        !readAdminHint(uid) &&
        readNonAdminHintFresh(uid);

      if (shouldSkipPassiveCheck) {
        setAdminProfile(null);
        setAdminError(null);
        setAdminChecked(true);
        return;
      }

      try {
        const res = await fetchAdminSession(token);
        setAdminProfile(res.admin);
        setAdminError(null);
        if (uid) writeAdminRoleHint(uid, true);
      } catch (err: unknown) {
        setAdminProfile(null);
        const msg =
          err instanceof Error
            ? err.message
            : 'This account is not authorized as an administrator.';
        setAdminError(msg);
        if (uid && !msg.toLowerCase().includes('network') && !msg.toLowerCase().includes('failed to fetch')) {
          writeAdminRoleHint(uid, false);
        }
      } finally {
        setAdminChecked(true);
      }
    },
    []
  );

  const loadStudentProfile = useCallback(async (token: string) => {
    try {
      const res = await fetchStudentProfile(token);
      setStudentProfile(res.profile);
      setStudentError(null);
    } catch (err: unknown) {
      setStudentProfile(null);
      setStudentError(
        err instanceof Error ? err.message : 'Unable to load student account profile.'
      );
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setIdToken(null);
        setAdminProfile(null);
        setAdminChecked(true);
        setAdminError(null);
        setStudentProfile(null);
        setStudentError(null);
        setAuthReady(true);
        return;
      }

      try {
        const token = await nextUser.getIdToken();
        setIdToken(token);
        setAuthReady(true);
        await Promise.all([
          checkAdminRole(token, { uid: nextUser.uid, email: nextUser.email }),
          loadStudentProfile(token),
        ]);
      } catch {
        setIdToken(null);
        setAuthReady(true);
      }
    });

    return () => unsubscribe();
  }, [checkAdminRole, loadStudentProfile]);

  const getFreshToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    const token = await auth.currentUser.getIdToken();
    setIdToken(token);
    return token;
  }, []);

  const refreshAdminSession = useCallback(async () => {
    const token = await getFreshToken();
    if (!token) {
      setAdminProfile(null);
      setAdminChecked(true);
      return;
    }
    await checkAdminRole(token, {
      uid: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      force: true,
    });
  }, [checkAdminRole, getFreshToken]);

  const refreshStudentProfile = useCallback(async () => {
    const token = await getFreshToken();
    if (!token) {
      setStudentProfile(null);
      return;
    }
    await loadStudentProfile(token);
  }, [getFreshToken, loadStudentProfile]);

  const signInWithGoogle = useCallback(
    async (intent: 'admin' | 'student' = 'student') => {
      setAuthBusy(true);
      try {
        const cred = await signInWithPopup(auth, googleProvider);
        const token = await cred.user.getIdToken();
        setIdToken(token);
        if (intent === 'admin') {
          await checkAdminRole(token, {
            uid: cred.user.uid,
            email: cred.user.email,
            force: true,
          });
        } else {
          await loadStudentProfile(token);
        }
      } catch (err: unknown) {
        throw new Error(formatFirebaseAuthError(err));
      } finally {
        setAuthBusy(false);
      }
    },
    [checkAdminRole, loadStudentProfile]
  );

  const loginWithEmail = useCallback(
    async (email: string, password: string, intent: 'admin' | 'student' = 'student') => {
      setAuthBusy(true);
      try {
        const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
        const token = await cred.user.getIdToken();
        setIdToken(token);
        if (intent === 'admin') {
          await checkAdminRole(token, {
            uid: cred.user.uid,
            email: cred.user.email,
            force: true,
          });
        } else {
          await loadStudentProfile(token);
        }
      } catch (err: unknown) {
        throw new Error(formatFirebaseAuthError(err));
      } finally {
        setAuthBusy(false);
      }
    },
    [checkAdminRole, loadStudentProfile]
  );

  const registerStudentWithEmail = useCallback(
    async (payload: StudentRegistrationPayload) => {
      setAuthBusy(true);
      try {
        const cred = await createUserWithEmailAndPassword(
          auth,
          payload.email.trim(),
          payload.password
        );
        if (payload.fullName.trim()) {
          await updateProfile(cred.user, { displayName: payload.fullName.trim() });
        }
        await sendEmailVerification(cred.user).catch(() => {});
        const token = await cred.user.getIdToken(true);
        setIdToken(token);
        const saved = await updateStudentProfile(token, {
          fullName: payload.fullName.trim(),
          classLevel: payload.classLevel,
          boardId: payload.boardId,
          streamId: payload.streamId,
          preferredMode: payload.preferredMode,
        });
        setStudentProfile(saved.profile);
        setStudentError(null);
      } catch (err: unknown) {
        throw new Error(formatFirebaseAuthError(err));
      } finally {
        setAuthBusy(false);
      }
    },
    []
  );

  const sendPasswordReset = useCallback(async (email: string) => {
    setAuthBusy(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (err: unknown) {
      throw new Error(formatFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) {
      throw new Error('Sign in first to verify your email address.');
    }
    try {
      await sendEmailVerification(auth.currentUser);
    } catch (err: unknown) {
      throw new Error(formatFirebaseAuthError(err));
    }
  }, []);

  const logout = useCallback(async () => {
    setAuthBusy(true);
    try {
      await disconnectWorkspaceOAuth().catch(() => {});
      await signOut(auth);
      setIdToken(null);
      setAdminProfile(null);
      setAdminError(null);
      setStudentProfile(null);
      setStudentError(null);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      user,
      authReady,
      authBusy,
      idToken,
      adminProfile,
      adminChecked,
      adminError,
      studentProfile,
      studentError,
      signInWithGoogle,
      loginWithEmail,
      registerStudentWithEmail,
      sendPasswordReset,
      resendVerificationEmail,
      logout,
      getFreshToken,
      refreshAdminSession,
      refreshStudentProfile,
      setStudentProfile,
    }),
    [
      user,
      authReady,
      authBusy,
      idToken,
      adminProfile,
      adminChecked,
      adminError,
      studentProfile,
      studentError,
      signInWithGoogle,
      loginWithEmail,
      registerStudentWithEmail,
      sendPasswordReset,
      resendVerificationEmail,
      logout,
      getFreshToken,
      refreshAdminSession,
      refreshStudentProfile,
    ]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}

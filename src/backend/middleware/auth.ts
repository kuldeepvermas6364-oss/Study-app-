/**
 * Server-Side Authentication & Admin Authorization Middleware
 * Verifies Firebase ID tokens cryptographically and enforces admin/student RBAC on the server.
 */

import type { NextFunction, Request, Response } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { normalizeAdminRole } from '../../shared/domain/rbac.ts';
import type { AdminRole, AdminUserProfile } from '../../shared/types/academic.ts';
import type { UserProfile } from '../../shared/types/auth.ts';
import { firestoreGetDocument, getFirebaseConfig } from '../services/firestoreRest.ts';
import {
  recordCacheHit,
  registerServerCacheClearer,
  runSingleFlight,
} from '../services/quotaTracker.ts';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'did78994@gmail.com';

const GOOGLE_SECURETOKEN_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  )
);

let jwksResolverForTests: Parameters<typeof jwtVerify>[1] | null = null;

export function setFirebaseJwksResolverForTests(
  jwks: Parameters<typeof jwtVerify>[1] | null
): void {
  jwksResolverForTests = jwks;
}

const ADMIN_ROLE_CACHE_TTL_MS = 5 * 60 * 1000;
const adminRoleCache = new Map<
  string,
  { role: AdminRole | null; profile: AdminUserProfile | null; cachedAt: number }
>();

registerServerCacheClearer(() => {
  adminRoleCache.clear();
}, ['auth']);

export function getCachedAdminProfileRecord(uid: string): AdminUserProfile | null | undefined {
  const entry = adminRoleCache.get(uid);
  if (!entry || Date.now() - entry.cachedAt >= ADMIN_ROLE_CACHE_TTL_MS) return undefined;
  return entry.profile;
}

export function setCachedAdminProfileRecord(uid: string, profile: AdminUserProfile | null): void {
  const role =
    profile && profile.status === 'active' ? normalizeAdminRole(profile.role) : null;
  adminRoleCache.set(uid, { role, profile, cachedAt: Date.now() });
}

export function invalidateAdminRoleCache(uid?: string): void {
  if (uid) {
    adminRoleCache.delete(uid);
  } else {
    adminRoleCache.clear();
  }
}

export interface VerifiedTokenIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  photoUrl?: string | null;
  bearerToken: string;
}

export interface AuthenticatedAdminContext extends VerifiedTokenIdentity {
  role: AdminRole;
}

export interface AuthenticatedRequest extends Request {
  authUser?: UserProfile | null;
  verifiedIdentity?: VerifiedTokenIdentity;
  adminContext?: AuthenticatedAdminContext;
}

export function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  const match = headerValue.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export async function verifyFirebaseIdToken(
  token: string,
  jwksOverride?: Parameters<typeof jwtVerify>[1]
): Promise<VerifiedTokenIdentity> {
  const cfg = getFirebaseConfig();
  if (!cfg) {
    throw new Error('Firebase project configuration is missing.');
  }

  const keyResolver = jwksOverride ?? jwksResolverForTests ?? GOOGLE_SECURETOKEN_JWKS;
  const { payload } = await jwtVerify(token, keyResolver as never, {
    issuer: `https://securetoken.google.com/${cfg.projectId}`,
    audience: cfg.projectId,
  });

  const uid = typeof payload.sub === 'string' ? payload.sub : '';
  const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
  const emailVerified = payload.email_verified === true;
  const fullName =
    typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim()
      : email.split('@')[0] || 'User';
  const photoUrl =
    typeof payload.picture === 'string' && /^https?:\/\//i.test(payload.picture)
      ? payload.picture
      : null;

  if (!uid || !email) {
    throw new Error('Token missing subject or email claim.');
  }

  return { uid, email, emailVerified, fullName, photoUrl, bearerToken: token };
}

export async function resolveAdminRole(
  identity: VerifiedTokenIdentity
): Promise<AdminRole | null> {
  if (!identity.emailVerified) return null;

  if (identity.email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return 'super_admin';
  }

  const now = Date.now();
  const cached = adminRoleCache.get(identity.uid);
  if (cached && now - cached.cachedAt < ADMIN_ROLE_CACHE_TTL_MS) {
    recordCacheHit('admins', 1);
    return cached.role;
  }

  return runSingleFlight(`adminrole:${identity.uid}`, async () => {
    const inside = adminRoleCache.get(identity.uid);
    if (inside && Date.now() - inside.cachedAt < ADMIN_ROLE_CACHE_TTL_MS) {
      return inside.role;
    }
    try {
      const record = await firestoreGetDocument<AdminUserProfile>(
        'admins',
        identity.uid,
        identity.bearerToken
      );
      const role =
        record && record.status === 'active' ? normalizeAdminRole(record.role) : null;
      adminRoleCache.set(identity.uid, {
        role,
        profile: record ?? null,
        cachedAt: Date.now(),
      });
      return role;
    } catch {
      return null;
    }
  });
}

export async function requireStudentAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({
      error: 'Authentication required',
      code: 'AUTH_TOKEN_MISSING',
      message: 'Sign in with a student account to access this endpoint.',
    });
    return;
  }

  try {
    const identity = await verifyFirebaseIdToken(token);
    req.verifiedIdentity = identity;
    next();
  } catch {
    res.status(401).json({
      error: 'Invalid or expired authentication token',
      code: 'AUTH_TOKEN_INVALID',
      message: 'Your session token is invalid or expired. Please sign in again.',
    });
  }
}

export async function requireVerifiedAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({
      error: 'Authentication required',
      code: 'AUTH_TOKEN_MISSING',
      message: 'Sign in with a verified account to access this endpoint.',
    });
    return;
  }

  try {
    const identity = await verifyFirebaseIdToken(token);
    if (!identity.emailVerified) {
      res.status(403).json({
        error: 'Verified email required',
        code: 'EMAIL_NOT_VERIFIED',
        message: 'A verified email account is required.',
      });
      return;
    }
    req.verifiedIdentity = identity;
    next();
  } catch {
    res.status(401).json({
      error: 'Invalid or expired authentication token',
      code: 'AUTH_TOKEN_INVALID',
      message: 'Your session token is invalid or expired. Please sign in again.',
    });
  }
}

export async function requireAdminAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const token = extractBearerToken(req.headers.authorization);
  if (!token) {
    res.status(401).json({
      error: 'Authentication required',
      code: 'AUTH_TOKEN_MISSING',
      message: 'Administrative endpoints require a verified server-issued Bearer token.',
    });
    return;
  }

  try {
    const identity = await verifyFirebaseIdToken(token);
    if (!identity.emailVerified) {
      res.status(403).json({
        error: 'Verified email required',
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Administrative access requires a verified Google/Email account.',
      });
      return;
    }

    const role = await resolveAdminRole(identity);
    if (!role) {
      res.status(403).json({
        error: 'Administrator authorization required',
        code: 'ADMIN_ACCESS_DENIED',
        message:
          'Student accounts and non-administrator users cannot access Admin APIs.',
      });
      return;
    }

    req.verifiedIdentity = identity;
    req.adminContext = { ...identity, role };
    next();
  } catch {
    res.status(401).json({
      error: 'Invalid or expired authentication token',
      code: 'AUTH_TOKEN_INVALID',
      message: 'Unable to verify administrator session token. Please sign in again.',
    });
  }
}

export function requireAdminPermission(
  checkFn: (role: AdminRole) => boolean,
  denialMessage = 'Your administrator role does not have permission for this action.'
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const role = req.adminContext?.role;
    if (!role || !checkFn(role)) {
      res.status(403).json({
        error: 'Insufficient administrator permissions',
        code: 'ADMIN_ROLE_FORBIDDEN',
        message: denialMessage,
      });
      return;
    }
    next();
  };
}

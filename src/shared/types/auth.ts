/**
 * Shared Authentication & Role-Based Access Control (RBAC) Types
 * Reusable across Web Frontend, Node/Vercel Backend, and Future Android App.
 */

export type UserRole = 'student' | 'admin' | 'content_reviewer';

export type PermissionAction =
  | 'curriculum:read'
  | 'curriculum:write'
  | 'curriculum:publish'
  | 'pyq:verify'
  | 'students:read'
  | 'students:manage'
  | 'settings:manage'
  | 'reports:read';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  preferredMode: 'normal' | 'audio';
  boardId: string | null;
  classLevel: 10 | 12 | null;
  streamId: string | null;
  createdAt: string;
}

export interface AuthSession {
  authenticated: boolean;
  user: UserProfile | null;
  providerConfigured: boolean;
}

export interface AuthServiceStatus {
  provider: string;
  connected: boolean;
  passwordHashingAlgorithm: 'scrypt' | 'argon2id';
  rbacEnforcedServerSide: boolean;
}

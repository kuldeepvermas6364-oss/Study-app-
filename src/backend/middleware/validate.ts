/**
 * Input Validation & Safe Error Utilities
 */

import { isAllowedClassLevel } from '../../shared/domain/curriculum.ts';
import type { ClassLevel } from '../../shared/types/academic.ts';

export function parseClassLevelParam(raw: unknown): ClassLevel | null {
  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) return null;
  return isAllowedClassLevel(parsed) ? parsed : null;
}

export function sanitizeIdParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{2,64}$/.test(trimmed)) return null;
  return trimmed;
}

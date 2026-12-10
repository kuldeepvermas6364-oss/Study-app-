/**
 * Role-Based Access Control (RBAC) Matrix & Server-Side Test Grading
 * Enforces permissions across Super Admin, Admin, Content Manager, and Reviewer roles.
 */

import type { AdminRole, TestQuestion } from '../types/academic.ts';

export const ALLOWED_ADMIN_ROLES: readonly AdminRole[] = [
  'super_admin',
  'admin',
  'content_manager',
  'content_admin',
  'reviewer',
];

export function normalizeAdminRole(role: string | undefined | null): AdminRole | null {
  if (!role) return null;
  if (role === 'super_admin' || role === 'admin' || role === 'content_manager' || role === 'content_admin' || role === 'reviewer') {
    return role;
  }
  return null;
}

export function canManageAdmins(role: AdminRole): boolean {
  return role === 'super_admin';
}

export function canManageAppSettings(role: AdminRole): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function canManageStudents(role: AdminRole): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function canWriteCurriculumAndContent(role: AdminRole): boolean {
  return (
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'content_manager' ||
    role === 'content_admin'
  );
}

export function canDeleteRecords(role: AdminRole): boolean {
  return (
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'content_manager' ||
    role === 'content_admin'
  );
}

export function canVerifyContent(role: AdminRole): boolean {
  return role === 'super_admin' || role === 'admin' || role === 'reviewer';
}

export function canPublishContent(role: AdminRole): boolean {
  return (
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'content_manager' ||
    role === 'content_admin'
  );
}

export interface GradedQuestionResult {
  questionId: string;
  selectedOptionIndex: number;
  correctOptionIndex: number;
  isCorrect: boolean;
  marksAwarded: number;
  maxMarks: number;
  explanation: string;
}

export interface GradedTestSummary {
  score: number;
  totalMarks: number;
  percentage: number;
  results: GradedQuestionResult[];
}

/**
 * Computes test score strictly on the server from authoritative TestQuestion records.
 */
export function gradeTestAttempt(
  questions: TestQuestion[],
  submittedAnswers: number[]
): GradedTestSummary {
  let score = 0;
  let totalMarks = 0;

  const sorted = [...questions].sort((a, b) => a.orderIndex - b.orderIndex);
  const results: GradedQuestionResult[] = sorted.map((q, idx) => {
    const selected = Number.isInteger(submittedAnswers[idx]) ? submittedAnswers[idx] : -1;
    const correctIdx = typeof q.correctOptionIndex === 'number' ? q.correctOptionIndex : 0;
    const isCorrect = selected === correctIdx;
    const maxMarks = Math.max(1, Number(q.marks) || 1);
    const marksAwarded = isCorrect ? maxMarks : 0;

    score += marksAwarded;
    totalMarks += maxMarks;

    return {
      questionId: q.id,
      selectedOptionIndex: selected,
      correctOptionIndex: correctIdx,
      isCorrect,
      marksAwarded,
      maxMarks,
      explanation: q.explanation || '',
    };
  });

  const percentage = totalMarks > 0 ? Math.round((score / totalMarks) * 100) : 0;
  return { score, totalMarks, percentage, results };
}

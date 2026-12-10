import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canDeleteRecords,
  canManageAdmins,
  canManageAppSettings,
  canManageStudents,
  canPublishContent,
  canVerifyContent,
  canWriteCurriculumAndContent,
  gradeTestAttempt,
  normalizeAdminRole,
} from './rbac.ts';
import { buildSecureStoragePath, validateUploadBuffer } from './uploadSecurity.ts';
import type { TestQuestion } from '../types/academic.ts';

test('normalizes 4 admin roles plus legacy content_admin alias cleanly', () => {
  assert.equal(normalizeAdminRole('super_admin'), 'super_admin');
  assert.equal(normalizeAdminRole('admin'), 'admin');
  assert.equal(normalizeAdminRole('content_manager'), 'content_manager');
  assert.equal(normalizeAdminRole('content_admin'), 'content_admin');
  assert.equal(normalizeAdminRole('reviewer'), 'reviewer');
  assert.equal(normalizeAdminRole('student'), null);
  assert.equal(normalizeAdminRole(''), null);
});

test('enforces strict 4-role RBAC permission matrix', () => {
  // Super Admin
  assert.equal(canManageAdmins('super_admin'), true);
  assert.equal(canManageAppSettings('super_admin'), true);
  assert.equal(canManageStudents('super_admin'), true);
  assert.equal(canWriteCurriculumAndContent('super_admin'), true);
  assert.equal(canPublishContent('super_admin'), true);
  assert.equal(canVerifyContent('super_admin'), true);

  // Admin
  assert.equal(canManageAdmins('admin'), false);
  assert.equal(canManageAppSettings('admin'), true);
  assert.equal(canManageStudents('admin'), true);
  assert.equal(canWriteCurriculumAndContent('admin'), true);
  assert.equal(canPublishContent('admin'), true);
  assert.equal(canVerifyContent('admin'), true);

  // Content Manager
  assert.equal(canManageAdmins('content_manager'), false);
  assert.equal(canManageAppSettings('content_manager'), false);
  assert.equal(canManageStudents('content_manager'), false);
  assert.equal(canWriteCurriculumAndContent('content_manager'), true);
  assert.equal(canDeleteRecords('content_manager'), true);
  assert.equal(canPublishContent('content_manager'), true);
  assert.equal(canVerifyContent('content_manager'), false);

  // Reviewer
  assert.equal(canManageAdmins('reviewer'), false);
  assert.equal(canManageAppSettings('reviewer'), false);
  assert.equal(canManageStudents('reviewer'), false);
  assert.equal(canWriteCurriculumAndContent('reviewer'), false);
  assert.equal(canDeleteRecords('reviewer'), false);
  assert.equal(canPublishContent('reviewer'), false);
  assert.equal(canVerifyContent('reviewer'), true);
});

test('grades practice test attempts strictly by ordered authoritative questions', () => {
  const questions: TestQuestion[] = [
    {
      id: 'q2',
      testId: 'tst_1',
      orderIndex: 2,
      questionText: 'SI unit of electric flux?',
      options: ['N m^2 / C', 'N / C', 'J / C', 'Volt'],
      correctOptionIndex: 0,
      explanation: 'Electric flux = E * A = (N/C) * m^2.',
      marks: 2,
      status: 'published',
    },
    {
      id: 'q1',
      testId: 'tst_1',
      orderIndex: 1,
      questionText: 'Value of k in SI vacuum?',
      options: ['9e9', '9e8', '8.85e-12'],
      correctOptionIndex: 0,
      explanation: '1/(4*pi*eps0) ≈ 9 x 10^9.',
      marks: 3,
      status: 'published',
    },
  ];

  // Submitted in order [q1_answer, q2_answer]
  const summary = gradeTestAttempt(questions, [0, 1]);
  assert.equal(summary.totalMarks, 5);
  assert.equal(summary.score, 3);
  assert.equal(summary.percentage, 60);
  assert.equal(summary.results[0].questionId, 'q1');
  assert.equal(summary.results[0].isCorrect, true);
  assert.equal(summary.results[1].questionId, 'q2');
  assert.equal(summary.results[1].isCorrect, false);
  assert.equal(summary.results[1].correctOptionIndex, 0);
});

test('validates image magic bytes and generates structured storage paths', () => {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const validImg = validateUploadBuffer({
    kind: 'image',
    fileName: 'circuit diagram!!.png',
    mimeType: 'image/png',
    bytes: pngBytes,
  });
  assert.equal(validImg.valid, true);
  const path = buildSecureStoragePath('image', 'ast_123', validImg.sanitizedFileName!);
  assert.ok(path.startsWith('uploads/image/'));
  assert.ok(path.includes('ast_123-circuit_diagram__.png'));

  const badImg = validateUploadBuffer({
    kind: 'image',
    fileName: 'fake.png',
    mimeType: 'image/png',
    bytes: new TextEncoder().encode('not-a-png'),
  });
  assert.equal(badImg.valid, false);
});

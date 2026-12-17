import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALLOWED_ADMIN_ROLES,
  canDeleteRecords,
  canManageAdmins,
  canManageAppSettings,
  canManageStudents,
  canPublishContent,
  canVerifyContent,
  canWriteCurriculumAndContent,
  getVideoPermissionsForRole,
  gradeTestAttempt,
  normalizeAdminRole,
} from './rbac.ts';
import { buildSecureStoragePath, validateUploadBuffer } from './uploadSecurity.ts';
import type { TestQuestion } from '../types/academic.ts';

test('normalizes all 8 admin roles cleanly and rejects non-admin roles', () => {
  for (const role of ALLOWED_ADMIN_ROLES) {
    assert.equal(normalizeAdminRole(role), role);
  }
  assert.equal(normalizeAdminRole('video_manager'), 'video_manager');
  assert.equal(normalizeAdminRole('editor'), 'editor');
  assert.equal(normalizeAdminRole('viewer'), 'viewer');
  assert.equal(normalizeAdminRole('student'), null);
  assert.equal(normalizeAdminRole(''), null);
  assert.equal(normalizeAdminRole(undefined), null);
});

test('enforces strict 8-role RBAC matrix including Video & Media granular permissions', () => {
  // Super Admin
  assert.equal(canManageAdmins('super_admin'), true);
  assert.equal(canManageAppSettings('super_admin'), true);
  assert.equal(canManageStudents('super_admin'), true);
  assert.equal(canWriteCurriculumAndContent('super_admin'), true);
  assert.equal(canPublishContent('super_admin'), true);
  assert.equal(canVerifyContent('super_admin'), true);
  const superVid = getVideoPermissionsForRole('super_admin');
  assert.equal(superVid.uploadVideos, true);
  assert.equal(superVid.deleteVideos, true);
  assert.equal(superVid.configureQuality, true);
  assert.equal(superVid.manageStorage, true);
  assert.equal(superVid.manageSystemSettings, true);
  assert.equal(superVid.viewAuditLogs, true);

  // Admin
  assert.equal(canManageAdmins('admin'), false);
  assert.equal(canManageAppSettings('admin'), true);
  assert.equal(canManageStudents('admin'), true);
  const adminVid = getVideoPermissionsForRole('admin');
  assert.equal(adminVid.manageStorage, true);
  assert.equal(adminVid.manageSystemSettings, true);
  assert.equal(adminVid.configureQuality, true);
  assert.equal(adminVid.publishVideos, true);

  // Content Manager & legacy alias
  assert.equal(canManageAdmins('content_manager'), false);
  assert.equal(canManageAppSettings('content_manager'), false);
  assert.equal(canWriteCurriculumAndContent('content_manager'), true);
  assert.equal(canDeleteRecords('content_manager'), true);
  assert.equal(canPublishContent('content_manager'), true);
  assert.equal(canVerifyContent('content_manager'), false);
  const cmVid = getVideoPermissionsForRole('content_manager');
  assert.equal(cmVid.uploadVideos, true);
  assert.equal(cmVid.publishVideos, true);
  assert.equal(cmVid.deleteVideos, true);
  assert.equal(cmVid.manageStorage, false);
  assert.equal(cmVid.manageSystemSettings, false);

  // Video Manager
  const vmVid = getVideoPermissionsForRole('video_manager');
  assert.equal(vmVid.uploadVideos, true);
  assert.equal(vmVid.editVideos, true);
  assert.equal(vmVid.replaceVideos, true);
  assert.equal(vmVid.publishVideos, true);
  assert.equal(vmVid.deleteVideos, true);
  assert.equal(vmVid.manageProcessingJobs, true);
  assert.equal(vmVid.configureQuality, true);
  assert.equal(vmVid.manageStorage, false);
  assert.equal(vmVid.manageSystemSettings, false);
  assert.equal(vmVid.viewAuditLogs, true);

  // Editor: upload, edit metadata, playlists, images, subtitles ONLY (no publish/replace/delete/settings)
  const edVid = getVideoPermissionsForRole('editor');
  assert.equal(edVid.uploadVideos, true);
  assert.equal(edVid.editVideos, true);
  assert.equal(edVid.managePlaylists, true);
  assert.equal(edVid.manageImages, true);
  assert.equal(edVid.manageSubtitles, true);
  assert.equal(edVid.replaceVideos, false);
  assert.equal(edVid.publishVideos, false);
  assert.equal(edVid.deleteVideos, false);
  assert.equal(edVid.manageProcessingJobs, false);
  assert.equal(edVid.configureQuality, false);
  assert.equal(edVid.manageStorage, false);
  assert.equal(edVid.manageSystemSettings, false);

  // Reviewer
  assert.equal(canVerifyContent('reviewer'), true);
  const revVid = getVideoPermissionsForRole('reviewer');
  assert.equal(revVid.uploadVideos, false);
  assert.equal(revVid.editVideos, false);
  assert.equal(revVid.publishVideos, false);
  assert.equal(revVid.viewAnalytics, true);
  assert.equal(revVid.viewAuditLogs, true);

  // Viewer: read-only analytics + audit logs
  const viewVid = getVideoPermissionsForRole('viewer');
  assert.equal(viewVid.uploadVideos, false);
  assert.equal(viewVid.editVideos, false);
  assert.equal(viewVid.replaceVideos, false);
  assert.equal(viewVid.publishVideos, false);
  assert.equal(viewVid.deleteVideos, false);
  assert.equal(viewVid.managePlaylists, false);
  assert.equal(viewVid.manageImages, false);
  assert.equal(viewVid.manageSubtitles, false);
  assert.equal(viewVid.manageProcessingJobs, false);
  assert.equal(viewVid.configureQuality, false);
  assert.equal(viewVid.manageStorage, false);
  assert.equal(viewVid.manageSystemSettings, false);
  assert.equal(viewVid.viewAnalytics, true);
  assert.equal(viewVid.viewAuditLogs, true);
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

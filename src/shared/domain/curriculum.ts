/**
 * Pure Academic Curriculum Domain Logic
 * Enforces Class 10 & Class 12 constraints, configurable board/stream structure,
 * and strict PYQ repetition separation.
 */

import type {
  AcademicStream,
  ClassLevel,
  EducationBoard,
  PyqQuestion,
  PyqRepetitionCategory,
  RepeatedQuestionCluster,
} from '../types/academic.ts';

export const ALLOWED_CLASS_LEVELS: readonly ClassLevel[] = [10, 12] as const;

export const CONFIGURED_BOARDS_SHELL: readonly EducationBoard[] = [
  {
    id: 'board-cbse',
    code: 'CBSE',
    name: 'Central Board of Secondary Education',
    region: 'National (India)',
    isDefaultConfigured: true,
    status: 'published',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'board-up',
    code: 'UPMSP',
    name: 'UP Board (Uttar Pradesh Madhyamik Shiksha Parishad)',
    region: 'Uttar Pradesh',
    isDefaultConfigured: true,
    status: 'published',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'board-bihar',
    code: 'BSEB',
    name: 'Bihar Board (Bihar School Examination Board)',
    region: 'Bihar',
    isDefaultConfigured: true,
    status: 'published',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'board-mp',
    code: 'MPBSE',
    name: 'MP Board (Madhya Pradesh Board of Secondary Education)',
    region: 'Madhya Pradesh',
    isDefaultConfigured: true,
    status: 'published',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function isAllowedClassLevel(value: number): value is ClassLevel {
  return value === 10 || value === 12;
}

export function getStreamsForClassAndBoard(
  boardId: string,
  classLevel: ClassLevel
): AcademicStream[] {
  if (classLevel === 10) {
    return [
      {
        id: `${boardId}-10-general`,
        name: 'All Class 10 Board Subjects',
        slug: 'class-10-general',
        classLevel: 10,
        boardId,
        description: 'Board-configured Class 10 core languages, mathematics, science, social science, and electives.',
        status: 'published',
      },
      {
        id: `${boardId}-10-vocational`,
        name: 'Skill & Board-Specific Categories',
        slug: 'class-10-vocational',
        classLevel: 10,
        boardId,
        description: 'Additional board-recognized vocational, music, and regional subject categories.',
        status: 'published',
      },
    ];
  }

  return [
    {
      id: `${boardId}-12-science`,
      name: 'Science',
      slug: 'science',
      classLevel: 12,
      boardId,
      description: 'Physics, Chemistry, Mathematics, Biology, Computer Science, and board-configured Science electives.',
      status: 'published',
    },
    {
      id: `${boardId}-12-arts`,
      name: 'Arts / Humanities',
      slug: 'arts-humanities',
      classLevel: 12,
      boardId,
      description: 'History, Political Science, Geography, Economics, Sociology, Psychology, Languages, and Humanities.',
      status: 'published',
    },
    {
      id: `${boardId}-12-commerce`,
      name: 'Commerce',
      slug: 'commerce',
      classLevel: 12,
      boardId,
      description: 'Accountancy, Business Studies, Economics, Applied Mathematics, and Commerce electives.',
      status: 'published',
    },
    {
      id: `${boardId}-12-music`,
      name: 'Music',
      slug: 'music',
      classLevel: 12,
      boardId,
      description: 'Hindustani Vocal, Instrumental, Percussion, and Fine Arts board categories.',
      status: 'published',
    },
    {
      id: `${boardId}-12-other`,
      name: 'Board-Specific Categories',
      slug: 'board-specific',
      classLevel: 12,
      boardId,
      description: 'Additional stream categories added dynamically through the Admin Panel.',
      status: 'published',
    },
  ];
}

/**
 * Validates that a repeated question cluster strictly belongs to ONE category
 * (exact_repeat vs similar_wording vs repeated_concept) and only counts verified PYQs.
 */
export function buildVerifiedRepetitionCluster(params: {
  id: string;
  subjectId: string;
  category: PyqRepetitionCategory;
  canonicalConceptTitle: string;
  questions: PyqQuestion[];
  adminVerified: boolean;
  reviewerNotes?: string;
}): RepeatedQuestionCluster {
  const verifiedQuestions = params.questions.filter(
    (q) => q.verificationStatus === 'verified' && q.subjectId === params.subjectId
  );

  const uniqueYears = Array.from(
    new Set(verifiedQuestions.map((q) => q.examYear))
  ).sort((a, b) => a - b);

  return {
    id: params.id,
    subjectId: params.subjectId,
    category: params.category,
    canonicalConceptTitle: params.canonicalConceptTitle.trim(),
    appearanceCount: verifiedQuestions.length,
    examYears: uniqueYears,
    linkedPyqIds: verifiedQuestions.map((q) => q.id),
    adminVerified: params.adminVerified,
    reviewerNotes: params.reviewerNotes?.trim() ?? '',
  };
}

export function formatCurriculumBreadcrumb(params: {
  boardName: string;
  classLevel: ClassLevel;
  streamName: string;
  subjectName?: string | null;
  chapterTitle?: string | null;
}): string {
  const parts = [params.boardName, `Class ${params.classLevel}`, params.streamName];
  if (params.subjectName) parts.push(params.subjectName);
  if (params.chapterTitle) parts.push(params.chapterTitle);
  return parts.join(' / ');
}

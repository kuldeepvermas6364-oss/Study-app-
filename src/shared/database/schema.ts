/**
 * Persistent Database Architecture Definition
 * Synchronized with firebase-blueprint.json & Firestore security rules.
 */

export interface DatabaseColumnSpec {
  name: string;
  type: string;
  nullable: boolean;
  constraints?: string;
  description: string;
}

export interface DatabaseTableSpec {
  tableName: string;
  domain: 'identity' | 'curriculum' | 'content' | 'pyq_engine' | 'assessments' | 'progress' | 'audit';
  purpose: string;
  columns: DatabaseColumnSpec[];
  indexes: string[];
}

export const DATABASE_ARCHITECTURE_BLUEPRINT: DatabaseTableSpec[] = [
  {
    tableName: 'admins',
    domain: 'identity',
    purpose: 'Authorized administrator accounts with granular role-based permissions.',
    columns: [
      { name: 'uid', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Firebase Auth UID' },
      { name: 'email', type: 'string', nullable: false, constraints: 'UNIQUE', description: 'Verified administrator email' },
      { name: 'fullName', type: 'string', nullable: false, description: 'Display name' },
      { name: 'role', type: 'string', nullable: false, description: 'super_admin | admin | content_manager | reviewer' },
      { name: 'status', type: 'string', nullable: false, description: 'active | suspended' },
    ],
    indexes: ['idx_admins_email'],
  },
  {
    tableName: 'boards',
    domain: 'curriculum',
    purpose: 'Configurable education boards (UP Board, CBSE, Bihar Board, MP Board, and admin-added boards).',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Board ID' },
      { name: 'code', type: 'string', nullable: false, constraints: 'UNIQUE', description: 'Short board code' },
      { name: 'name', type: 'string', nullable: false, description: 'Full board title' },
      { name: 'region', type: 'string', nullable: false, description: 'Jurisdiction' },
      { name: 'availableClasses', type: 'array', nullable: false, description: 'Subset of [10, 12]' },
      { name: 'isActive', type: 'boolean', nullable: false, description: 'Active flag' },
      { name: 'status', type: 'string', nullable: false, description: 'draft | review | verified | published | archived' },
    ],
    indexes: ['idx_boards_code', 'idx_boards_status'],
  },
  {
    tableName: 'classes',
    domain: 'curriculum',
    purpose: 'Board-scoped activation strictly for Class 10 and Class 12.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Class config ID' },
      { name: 'boardId', type: 'string', nullable: false, constraints: 'REFERENCES boards(id)', description: 'Parent board' },
      { name: 'classLevel', type: 'number', nullable: false, constraints: 'IN (10, 12)', description: 'Strictly 10 or 12' },
      { name: 'isActive', type: 'boolean', nullable: false, description: 'Active toggle' },
      { name: 'status', type: 'string', nullable: false, description: 'Publish workflow state' },
    ],
    indexes: ['idx_classes_board_level'],
  },
  {
    tableName: 'streams',
    domain: 'curriculum',
    purpose: 'Academic streams and categories strictly scoped to Class 10 or Class 12.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Stream ID' },
      { name: 'boardId', type: 'string', nullable: false, constraints: 'REFERENCES boards(id)', description: 'Parent education board' },
      { name: 'classLevel', type: 'number', nullable: false, constraints: 'IN (10, 12)', description: 'Strictly 10 or 12' },
      { name: 'name', type: 'string', nullable: false, description: 'Science, Arts / Humanities, Commerce, Music, or custom' },
      { name: 'slug', type: 'string', nullable: false, description: 'Normalized slug' },
      { name: 'status', type: 'string', nullable: false, description: 'Publish workflow state' },
    ],
    indexes: ['idx_streams_board_class'],
  },
  {
    tableName: 'subjects',
    domain: 'curriculum',
    purpose: 'Dynamic subjects organized under Board -> Class -> Stream.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Subject ID' },
      { name: 'boardId', type: 'string', nullable: false, constraints: 'REFERENCES boards(id)', description: 'Parent board' },
      { name: 'classLevel', type: 'number', nullable: false, constraints: 'IN (10, 12)', description: 'Class 10 or 12' },
      { name: 'streamId', type: 'string', nullable: false, constraints: 'REFERENCES streams(id)', description: 'Parent stream' },
      { name: 'code', type: 'string', nullable: false, description: 'Subject code' },
      { name: 'name', type: 'string', nullable: false, description: 'Subject name' },
      { name: 'iconAssetId', type: 'string', nullable: false, description: 'Validated subject icon asset ID' },
      { name: 'status', type: 'string', nullable: false, description: 'Publish workflow state' },
    ],
    indexes: ['idx_subjects_hierarchy'],
  },
  {
    tableName: 'chapters',
    domain: 'curriculum',
    purpose: 'Ordered chapters inside each subject with learning objectives.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Chapter ID' },
      { name: 'subjectId', type: 'string', nullable: false, constraints: 'REFERENCES subjects(id)', description: 'Parent subject' },
      { name: 'chapterNumber', type: 'number', nullable: false, description: 'Sequential chapter number' },
      { name: 'title', type: 'string', nullable: false, description: 'Chapter title' },
      { name: 'learningObjectives', type: 'array', nullable: false, description: 'Structured learning objectives' },
      { name: 'status', type: 'string', nullable: false, description: 'Publish workflow state' },
    ],
    indexes: ['idx_chapters_subject_order'],
  },
  {
    tableName: 'topics',
    domain: 'curriculum',
    purpose: 'Ordered topics inside each chapter.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Topic ID' },
      { name: 'chapterId', type: 'string', nullable: false, constraints: 'REFERENCES chapters(id)', description: 'Parent chapter' },
      { name: 'orderIndex', type: 'number', nullable: false, description: 'Display and audio sequence order' },
      { name: 'title', type: 'string', nullable: false, description: 'Topic title' },
      { name: 'status', type: 'string', nullable: false, description: 'Publish workflow state' },
    ],
    indexes: ['idx_topics_chapter_order'],
  },
  {
    tableName: 'notes',
    domain: 'content',
    purpose: 'Structured study notes, PDFs, and DOCX lessons linked to chapters, topics, and audio.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Note ID' },
      { name: 'chapterId', type: 'string', nullable: false, constraints: 'REFERENCES chapters(id)', description: 'Parent chapter' },
      { name: 'topicId', type: 'string', nullable: false, description: 'Linked topic' },
      { name: 'contentType', type: 'string', nullable: false, description: 'text_lesson | pdf_note | docx_note | mixed' },
      { name: 'language', type: 'string', nullable: false, description: 'Lesson language' },
      { name: 'status', type: 'string', nullable: false, description: 'Publish workflow state' },
    ],
    indexes: ['idx_notes_chapter_topic'],
  },
  {
    tableName: 'pyqs',
    domain: 'pyq_engine',
    purpose: 'Previous year questions with verification gate preventing auto-publish of OCR/imported drafts.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'PYQ ID' },
      { name: 'subjectId', type: 'string', nullable: false, constraints: 'REFERENCES subjects(id)', description: 'Subject' },
      { name: 'chapterId', type: 'string', nullable: false, constraints: 'REFERENCES chapters(id)', description: 'Chapter' },
      { name: 'examYear', type: 'number', nullable: false, description: 'Exam year' },
      { name: 'questionFormat', type: 'string', nullable: false, description: 'mcq | short_answer | long_answer | numerical | descriptive | other' },
      { name: 'verificationStatus', type: 'string', nullable: false, description: 'pending_review | verified | rejected' },
      { name: 'status', type: 'string', nullable: false, description: 'Publish state' },
    ],
    indexes: ['idx_pyq_subject_year', 'idx_pyq_verification'],
  },
  {
    tableName: 'question_papers',
    domain: 'pyq_engine',
    purpose: 'Uploaded official previous year question paper PDFs with preview and verification status.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Paper ID' },
      { name: 'subjectId', type: 'string', nullable: false, constraints: 'REFERENCES subjects(id)', description: 'Subject' },
      { name: 'examYear', type: 'number', nullable: false, description: 'Exam year' },
      { name: 'pdfAssetId', type: 'string', nullable: false, description: 'Validated PDF asset ID' },
      { name: 'verificationStatus', type: 'string', nullable: false, description: 'pending_review | verified | rejected' },
      { name: 'status', type: 'string', nullable: false, description: 'Publish state' },
    ],
    indexes: ['idx_papers_subject_year'],
  },
  {
    tableName: 'repeated_questions',
    domain: 'pyq_engine',
    purpose: 'Verified clusters separating exact repeats, similar wording, and repeated concepts.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Cluster ID' },
      { name: 'subjectId', type: 'string', nullable: false, constraints: 'REFERENCES subjects(id)', description: 'Subject' },
      { name: 'category', type: 'string', nullable: false, description: 'exact_repeat | similar_wording | repeated_concept' },
      { name: 'appearanceCount', type: 'number', nullable: false, description: 'Count strictly from linked verified PYQs' },
      { name: 'verificationStatus', type: 'string', nullable: false, description: 'pending_review | verified | rejected' },
    ],
    indexes: ['idx_repeat_subject_category'],
  },
  {
    tableName: 'audio_content',
    domain: 'content',
    purpose: 'Uploaded audio lessons and transcripts compatible with the single coordinated audio player.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Audio ID' },
      { name: 'chapterId', type: 'string', nullable: false, constraints: 'REFERENCES chapters(id)', description: 'Chapter' },
      { name: 'languageCode', type: 'string', nullable: false, description: 'e.g., en-IN, hi-IN' },
      { name: 'audioAssetId', type: 'string', nullable: false, description: 'Validated audio upload ID' },
      { name: 'transcriptText', type: 'string', nullable: false, description: 'Accessible transcript' },
      { name: 'status', type: 'string', nullable: false, description: 'Publish state' },
    ],
    indexes: ['idx_audio_chapter_lang'],
  },
  {
    tableName: 'tests',
    domain: 'assessments',
    purpose: 'Chapter and subject practice quizzes and timed mock assessments shared across Normal & Audio modes.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Test ID' },
      { name: 'subjectId', type: 'string', nullable: false, constraints: 'REFERENCES subjects(id)', description: 'Subject' },
      { name: 'chapterId', type: 'string', nullable: false, description: 'Optional chapter filter' },
      { name: 'title', type: 'string', nullable: false, description: 'Test title' },
      { name: 'durationMinutes', type: 'number', nullable: false, description: 'Duration in minutes' },
      { name: 'status', type: 'string', nullable: false, description: 'Publish state' },
    ],
    indexes: ['idx_tests_subject_status'],
  },
  {
    tableName: 'test_questions',
    domain: 'assessments',
    purpose: 'Ordered multiple-choice questions and explanations linked to a test.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Question ID' },
      { name: 'testId', type: 'string', nullable: false, constraints: 'REFERENCES tests(id)', description: 'Parent test' },
      { name: 'orderIndex', type: 'number', nullable: false, description: 'Sequence index' },
      { name: 'questionText', type: 'string', nullable: false, description: 'Question prompt' },
      { name: 'marks', type: 'number', nullable: false, description: 'Question marks' },
    ],
    indexes: ['idx_test_questions_test'],
  },
  {
    tableName: 'test_attempts',
    domain: 'assessments',
    purpose: 'Server-graded student test attempts and scores synchronized across devices.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Attempt ID' },
      { name: 'testId', type: 'string', nullable: false, constraints: 'REFERENCES tests(id)', description: 'Attempted test' },
      { name: 'studentId', type: 'string', nullable: false, constraints: 'REFERENCES students(uid)', description: 'Student UID' },
      { name: 'score', type: 'number', nullable: false, description: 'Server-calculated score' },
      { name: 'percentage', type: 'number', nullable: false, description: 'Score percentage' },
    ],
    indexes: ['idx_attempts_student_test'],
  },
  {
    tableName: 'students',
    domain: 'identity',
    purpose: 'Unified student account profiles without password or secret credential exposure.',
    columns: [
      { name: 'uid', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Firebase Auth UID' },
      { name: 'fullName', type: 'string', nullable: false, description: 'Display name' },
      { name: 'email', type: 'string', nullable: false, description: 'Account email' },
      { name: 'preferredMode', type: 'string', nullable: false, description: 'normal | audio' },
      { name: 'classLevel', type: 'number', nullable: false, description: '10 or 12' },
      { name: 'accountStatus', type: 'string', nullable: false, description: 'active | suspended' },
    ],
    indexes: ['idx_students_status'],
  },
  {
    tableName: 'student_progress',
    domain: 'progress',
    purpose: 'Unified chapter completion counts and audio resume timestamps.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Progress ID' },
      { name: 'studentId', type: 'string', nullable: false, constraints: 'REFERENCES students(uid)', description: 'Student UID' },
      { name: 'chapterId', type: 'string', nullable: false, description: 'Chapter ID' },
      { name: 'audioPositionSeconds', type: 'number', nullable: false, description: 'Resume position' },
    ],
    indexes: ['idx_progress_student'],
  },
  {
    tableName: 'bookmarks',
    domain: 'progress',
    purpose: 'Student bookmarks for notes, PYQs, question papers, and audio lessons.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Bookmark ID' },
      { name: 'studentId', type: 'string', nullable: false, constraints: 'REFERENCES students(uid)', description: 'Student UID' },
      { name: 'resourceType', type: 'string', nullable: false, description: 'note | pyq | paper | audio' },
      { name: 'resourceId', type: 'string', nullable: false, description: 'Bookmarked document ID' },
    ],
    indexes: ['idx_bookmarks_student'],
  },
  {
    tableName: 'study_plans',
    domain: 'progress',
    purpose: 'Personal student study schedule targets synced across Normal and Audio modes.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Plan item ID' },
      { name: 'studentId', type: 'string', nullable: false, constraints: 'REFERENCES students(uid)', description: 'Student UID' },
      { name: 'title', type: 'string', nullable: false, description: 'Study goal' },
      { name: 'targetDate', type: 'string', nullable: false, description: 'Target date ISO string' },
      { name: 'completed', type: 'boolean', nullable: false, description: 'Completion state' },
    ],
    indexes: ['idx_study_plans_student'],
  },
  {
    tableName: 'uploaded_assets',
    domain: 'content',
    purpose: 'Metadata and storage paths for uploaded PDFs, DOCX, audio, and images (no binaries in curriculum docs).',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Asset ID' },
      { name: 'kind', type: 'string', nullable: false, description: 'pdf | docx | audio | icon | image' },
      { name: 'storagePath', type: 'string', nullable: false, description: 'Deterministic object storage path' },
      { name: 'byteSize', type: 'number', nullable: false, description: 'Validated byte size' },
      { name: 'status', type: 'string', nullable: false, description: 'draft | published | archived' },
    ],
    indexes: ['idx_assets_kind_status'],
  },
  {
    tableName: 'app_settings',
    domain: 'audit',
    purpose: 'Global platform configuration flags controlled by authorized administrators.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Settings document ID' },
      { name: 'pyqLookbackYears', type: 'number', nullable: false, description: 'PYQ lookback window' },
      { name: 'maxUploadMegabytes', type: 'number', nullable: false, description: 'Upload limit MB' },
    ],
    indexes: [],
  },
  {
    tableName: 'admin_activity_logs',
    domain: 'audit',
    purpose: 'Immutable append-only audit trail for administrative mutations and status transitions.',
    columns: [
      { name: 'id', type: 'string', nullable: false, constraints: 'PRIMARY KEY', description: 'Log ID' },
      { name: 'actorUid', type: 'string', nullable: false, description: 'Admin UID' },
      { name: 'actorEmail', type: 'string', nullable: false, description: 'Admin email' },
      { name: 'action', type: 'string', nullable: false, description: 'Action performed' },
      { name: 'resourceType', type: 'string', nullable: false, description: 'Affected collection' },
      { name: 'resourceId', type: 'string', nullable: false, description: 'Affected record ID' },
      { name: 'createdAt', type: 'timestamp', nullable: false, description: 'Server timestamp' },
    ],
    indexes: ['idx_audit_created_at'],
  },
];

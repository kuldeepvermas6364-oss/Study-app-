import { ArrowDown, ArrowUp, Edit2, Eye, ImageIcon, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  createAdminBoard,
  createAdminChapter,
  createAdminClassConfig,
  createAdminStream,
  createAdminSubject,
  createAdminTopic,
  deleteAdminBoard,
  deleteAdminChapter,
  deleteAdminStream,
  deleteAdminSubject,
  deleteAdminTopic,
  reorderAdminChapters,
  transitionAdminPublishingStatus,
  updateAdminBoard,
  updateAdminChapter,
  updateAdminClassConfig,
  updateAdminStream,
  updateAdminSubject,
  updateAdminTopic,
  uploadAdminAsset,
  type EnrichedTopic,
} from '../../services/apiClient.ts';
import { ALLOWED_PUBLISH_STATUSES } from '../../shared/domain/adminValidation.ts';
import type {
  AcademicClass,
  AcademicStream,
  Chapter,
  ClassLevel,
  EducationBoard,
  PublishStatus,
  Subject,
} from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { AssetPreviewModal, DeleteConfirmBar, StatusTag } from './AdminSharedUi.tsx';

export interface CurriculumDataBundle {
  boards: Array<EducationBoard & { streamCount?: number; subjectCount?: number }>;
  classes: Array<AcademicClass & { classLevel: ClassLevel }>;
  streams: AcademicStream[];
  subjects: Subject[];
  chapters: Chapter[];
  topics: EnrichedTopic[];
}

interface ManagerBaseProps {
  highContrast: boolean;
  token: string;
  data: CurriculumDataBundle;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}

const INPUT_CLASS =
  'w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100';

// ---------------------------------------------------------------------------
// 1. Board Manager
// ---------------------------------------------------------------------------

export function BoardManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ManagerBaseProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [region, setRegion] = useState('');
  const [description, setDescription] = useState('');
  const [has10, setHas10] = useState(true);
  const [has12, setHas12] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [status, setStatus] = useState<PublishStatus>('draft');
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setCode('');
    setName('');
    setRegion('');
    setDescription('');
    setHas10(true);
    setHas12(true);
    setIsActive(true);
    setStatus('draft');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const availableClasses: ClassLevel[] = [];
    if (has10) availableClasses.push(10);
    if (has12) availableClasses.push(12);
    setBusy(true);
    try {
      const payload = { code, name, region, description, availableClasses, isActive, status };
      if (editingId) {
        await updateAdminBoard(token, editingId, payload);
        onFeedback(`Updated board ${code.toUpperCase()}.`);
      } else {
        await createAdminBoard(token, payload);
        onFeedback(`Created board ${code.toUpperCase()}.`);
      }
      resetForm();
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save board.', true);
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (b: EducationBoard) => {
    setEditingId(b.id);
    setCode(b.code);
    setName(b.name);
    setRegion(b.region);
    setDescription(b.description ?? '');
    setHas10((b.availableClasses ?? [10, 12]).includes(10));
    setHas12((b.availableClasses ?? [10, 12]).includes(12));
    setIsActive(b.isActive !== false);
    setStatus(b.status);
  };

  const handleQuickPublish = async (b: EducationBoard) => {
    setBusy(true);
    try {
      const next = b.status === 'published' ? 'draft' : 'published';
      await transitionAdminPublishingStatus(token, 'boards', b.id, next);
      onFeedback(`Board ${b.code} set to ${next}.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to update board status.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setBusy(true);
    try {
      await deleteAdminBoard(token, id);
      setDeleteId(null);
      onFeedback('Board safely deleted.');
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to delete board.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            {editingId ? 'Edit Education Board' : 'Add Education Board'}
          </h2>
          {editingId && (
            <Button variant="secondary" onClick={resetForm}>
              Cancel Edit
            </Button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="board-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Board Code *
            </label>
            <input
              id="board-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g. CBSE, UPMSP, RBSE"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="board-region" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Region / Scope *
            </label>
            <input
              id="board-region"
              required
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              placeholder="e.g. National, Uttar Pradesh"
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="board-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Full Board Name *
            </label>
            <input
              id="board-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Central Board of Secondary Education"
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="board-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Description
            </label>
            <input
              id="board-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Curriculum scope and board details"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Available Classes (Class 10 &amp; 12 Only)
            </span>
            <div className="flex items-center gap-4 min-h-11">
              <label className="inline-flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={has10}
                  onChange={(e) => setHas10(e.target.checked)}
                  className="w-4 h-4"
                />
                <span>Class 10</span>
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={has12}
                  onChange={(e) => setHas12(e.target.checked)}
                  className="w-4 h-4"
                />
                <span>Class 12</span>
              </label>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="board-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Publish Status
              </label>
              <select
                id="board-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as PublishStatus)}
                className={INPUT_CLASS}
              >
                {ALLOWED_PUBLISH_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Activation
              </span>
              <label className="flex items-center gap-2 min-h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="w-4 h-4"
                />
                <span>Active</span>
              </label>
            </div>
          </div>

          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" disabled={busy}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Saving...' : editingId ? 'Update Board' : 'Add Education Board'}</span>
            </Button>
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Configured Boards ({data.boards.length})
        </h3>
        {data.boards.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No boards saved in Firestore yet. Add a board above or use Initialize Default Boards in Dashboard Overview.
          </p>
        ) : (
          <div className="space-y-3">
            {data.boards.map((b) => (
              <div
                key={b.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-bold text-slate-900 dark:text-slate-100">
                        {b.code} — {b.name}
                      </span>
                      <StatusTag status={b.status} />
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {b.isActive !== false ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Region: {b.region} · Classes:{' '}
                      {(b.availableClasses ?? [10, 12]).map((c) => `Class ${c}`).join(', ')} · Streams:{' '}
                      {b.streamCount ?? 0} · Subjects: {b.subjectCount ?? 0}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" onClick={() => void handleQuickPublish(b)} disabled={busy}>
                      {b.status === 'published' ? 'Unpublish' : 'Publish'}
                    </Button>
                    <Button variant="secondary" onClick={() => startEdit(b)} aria-label={`Edit ${b.code}`}>
                      <Edit2 className="w-4 h-4" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setDeleteId(b.id)}
                      aria-label={`Delete ${b.code}`}
                    >
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                {deleteId === b.id && (
                  <DeleteConfirmBar
                    itemLabel={`${b.code} (${b.name})`}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={() => void handleConfirmDelete(b.id)}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 2. Class Manager (Strictly Class 10 & Class 12)
// ---------------------------------------------------------------------------

export function ClassManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ManagerBaseProps) {
  const [boardId, setBoardId] = useState(data.boards[0]?.id ?? '');
  const [classLevel, setClassLevel] = useState<ClassLevel>(10);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  const selectedBoardId = boardId || data.boards[0]?.id || '';

  const handleAddClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedBoardId) {
      onFeedback('Create or initialize an education board first.', true);
      return;
    }
    setBusy(true);
    try {
      await createAdminClassConfig(token, {
        boardId: selectedBoardId,
        classLevel,
        description: description || `Class ${classLevel} academic configuration`,
        isActive: true,
        status: 'published',
      });
      setDescription('');
      onFeedback(`Configured Class ${classLevel}.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to add class configuration.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (cls: AcademicClass & { classLevel: ClassLevel }) => {
    setBusy(true);
    try {
      await updateAdminClassConfig(token, cls.id, {
        isActive: cls.isActive === false,
        status: cls.isActive === false ? 'published' : 'draft',
      });
      onFeedback(`Updated ${cls.label} status.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to update class.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            Class Configuration (Strictly Class 10 &amp; Class 12)
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Platform policy enforces strictly two academic levels: Class 10 and Class 12.
          </p>
        </div>

        <form onSubmit={(e) => void handleAddClass(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div className="space-y-1">
            <label htmlFor="cls-board" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Board
            </label>
            <select
              id="cls-board"
              value={selectedBoardId}
              onChange={(e) => setBoardId(e.target.value)}
              className={INPUT_CLASS}
            >
              {data.boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="cls-level" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Class Level (10 or 12 only)
            </label>
            <select
              id="cls-level"
              value={classLevel}
              onChange={(e) => setClassLevel(Number(e.target.value) === 12 ? 12 : 10)}
              className={INPUT_CLASS}
            >
              <option value={10}>Class 10</option>
              <option value={12}>Class 12</option>
            </select>
          </div>

          <Button type="submit" variant="primary" disabled={busy || data.boards.length === 0}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Configure Class</span>
          </Button>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Active Board Class Configurations ({data.classes.length})
        </h3>
        {data.classes.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No class configurations recorded yet.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.classes.map((cls) => {
              const board = data.boards.find((b) => b.id === cls.boardId);
              return (
                <div
                  key={cls.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {board?.code ?? cls.boardId} · {cls.label}
                      </span>
                      <StatusTag status={cls.status} />
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {cls.isActive !== false ? 'Enabled for students' : 'Deactivated'}
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => void handleToggle(cls)} disabled={busy}>
                    {cls.isActive !== false ? 'Deactivate' : 'Activate'}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 3. Stream Manager
// ---------------------------------------------------------------------------

export function StreamManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ManagerBaseProps) {
  const [boardId, setBoardId] = useState(data.boards[0]?.id ?? '');
  const [classLevel, setClassLevel] = useState<ClassLevel>(12);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<PublishStatus>('published');
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const activeBoardId = boardId || data.boards[0]?.id || '';

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setSlug('');
    setDescription('');
    setStatus('published');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = { boardId: activeBoardId, classLevel, name, slug, description, status };
      if (editingId) {
        await updateAdminStream(token, editingId, payload);
        onFeedback(`Updated stream "${name}".`);
      } else {
        await createAdminStream(token, payload);
        onFeedback(`Created stream "${name}" for Class ${classLevel}.`);
      }
      resetForm();
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save stream.', true);
    } finally {
      setBusy(false);
    }
  };

  const visibleStreams = data.streams.filter(
    (s) => (!activeBoardId || s.boardId === activeBoardId) && Number(s.classLevel) === classLevel
  );

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            {editingId ? 'Edit Academic Stream' : 'Add Stream / Subject Category'}
          </h2>
          {editingId && (
            <Button variant="secondary" onClick={resetForm}>
              Cancel Edit
            </Button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label htmlFor="st-board" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Education Board *
            </label>
            <select
              id="st-board"
              value={activeBoardId}
              onChange={(e) => setBoardId(e.target.value)}
              className={INPUT_CLASS}
            >
              {data.boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="st-class" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Class (10 or 12) *
            </label>
            <select
              id="st-class"
              value={classLevel}
              onChange={(e) => setClassLevel(Number(e.target.value) === 12 ? 12 : 10)}
              className={INPUT_CLASS}
            >
              <option value={10}>Class 10</option>
              <option value={12}>Class 12 (Science, Arts/Humanities, Commerce, Music, Custom)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="st-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Stream Name *
            </label>
            <input
              id="st-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={classLevel === 12 ? 'e.g. Science, Arts / Humanities, Music' : 'e.g. Core & Languages'}
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="st-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Status
            </label>
            <select
              id="st-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as PublishStatus)}
              className={INPUT_CLASS}
            >
              {ALLOWED_PUBLISH_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="st-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Description
            </label>
            <input
              id="st-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Applicable subjects and board rules for this stream"
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" disabled={busy || !activeBoardId}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Saving...' : editingId ? 'Update Stream' : 'Add Stream'}</span>
            </Button>
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Streams for Class {classLevel} ({visibleStreams.length})
        </h3>
        {visibleStreams.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No streams found for the selected board and Class {classLevel}.
          </p>
        ) : (
          <div className="space-y-2.5">
            {visibleStreams.map((s) => (
              <div
                key={s.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {s.name}
                      </span>
                      <StatusTag status={s.status} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{s.description}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditingId(s.id);
                        setBoardId(s.boardId);
                        setClassLevel(s.classLevel);
                        setName(s.name);
                        setSlug(s.slug);
                        setDescription(s.description);
                        setStatus(s.status);
                      }}
                    >
                      <Edit2 className="w-4 h-4" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    <Button variant="secondary" onClick={() => setDeleteId(s.id)} aria-label={`Delete ${s.name}`}>
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {deleteId === s.id && (
                  <DeleteConfirmBar
                    itemLabel={s.name}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminStream(token, s.id);
                        setDeleteId(null);
                        onFeedback(`Deleted stream ${s.name}.`);
                        await onRefresh();
                      } catch (err: unknown) {
                        onFeedback(err instanceof Error ? err.message : 'Unable to delete stream.', true);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 4. Subject Manager (with Subject Icon Upload)
// ---------------------------------------------------------------------------

export function SubjectManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ManagerBaseProps) {
  const [boardId, setBoardId] = useState(data.boards[0]?.id ?? '');
  const [classLevel, setClassLevel] = useState<ClassLevel>(12);
  const [streamId, setStreamId] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [medium, setMedium] = useState('English');
  const [description, setDescription] = useState('');
  const [iconAssetId, setIconAssetId] = useState('');
  const [status, setStatus] = useState<PublishStatus>('published');
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [iconProgress, setIconProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [previewAsset, setPreviewAsset] = useState<{ id: string; title: string } | null>(null);

  const activeBoardId = boardId || data.boards[0]?.id || '';
  const availableStreams = data.streams.filter(
    (s) => s.boardId === activeBoardId && Number(s.classLevel) === classLevel
  );
  const activeStreamId =
    availableStreams.some((s) => s.id === streamId) ? streamId : availableStreams[0]?.id ?? '';

  const resetForm = () => {
    setEditingId(null);
    setCode('');
    setName('');
    setMedium('English');
    setDescription('');
    setIconAssetId('');
    setStatus('published');
  };

  const handleIconFile = async (file: File | null) => {
    if (!file) return;
    setUploadingIcon(true);
    setIconProgress(5);
    try {
      const res = await uploadAdminAsset(token, 'icon', file, {
        onProgress: (pct) => setIconProgress(pct),
      });
      setIconAssetId(res.assetId);
      onFeedback(`Uploaded subject icon "${res.fileName}".`);
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Icon upload failed.', true);
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        boardId: activeBoardId,
        classLevel,
        streamId: activeStreamId,
        code,
        name,
        medium,
        description,
        iconAssetId,
        status,
      };
      if (editingId) {
        await updateAdminSubject(token, editingId, payload);
        onFeedback(`Updated subject ${name}.`);
      } else {
        await createAdminSubject(token, payload);
        onFeedback(`Created subject ${name}.`);
      }
      resetForm();
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save subject.', true);
    } finally {
      setBusy(false);
    }
  };

  const filteredSubjects = data.subjects.filter(
    (s) =>
      (!activeBoardId || s.boardId === activeBoardId) &&
      Number(s.classLevel) === classLevel &&
      (!activeStreamId || s.streamId === activeStreamId)
  );

  return (
    <div className="space-y-6">
      {previewAsset && (
        <AssetPreviewModal
          assetId={previewAsset.id}
          title={previewAsset.title}
          kind="icon"
          token={token}
          onClose={() => setPreviewAsset(null)}
        />
      )}

      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            {editingId ? 'Edit Subject' : 'Add Dynamic Subject'}
          </h2>
          {editingId && (
            <Button variant="secondary" onClick={resetForm}>
              Cancel Edit
            </Button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-1">
            <label htmlFor="sub-board" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Board *
            </label>
            <select
              id="sub-board"
              value={activeBoardId}
              onChange={(e) => setBoardId(e.target.value)}
              className={INPUT_CLASS}
            >
              {data.boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="sub-class" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Class *
            </label>
            <select
              id="sub-class"
              value={classLevel}
              onChange={(e) => setClassLevel(Number(e.target.value) === 12 ? 12 : 10)}
              className={INPUT_CLASS}
            >
              <option value={10}>Class 10</option>
              <option value={12}>Class 12</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="sub-stream" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Stream *
            </label>
            <select
              id="sub-stream"
              value={activeStreamId}
              onChange={(e) => setStreamId(e.target.value)}
              className={INPUT_CLASS}
            >
              {availableStreams.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="sub-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Subject Code *
            </label>
            <input
              id="sub-code"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g. PHY-12, HIN-10"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="sub-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Subject Name *
            </label>
            <input
              id="sub-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Physics, Hindustani Music"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="sub-medium" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Language Medium
            </label>
            <input
              id="sub-medium"
              value={medium}
              onChange={(e) => setMedium(e.target.value)}
              placeholder="English / Hindi / Bilingual"
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="sub-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Description
            </label>
            <input
              id="sub-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Accessible subject overview"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="sub-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Status
            </label>
            <select
              id="sub-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as PublishStatus)}
              className={INPUT_CLASS}
            >
              {ALLOWED_PUBLISH_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3">
              <label
                htmlFor="sub-icon-file"
                className="inline-flex items-center gap-2 min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4" aria-hidden="true" />
                <span>{uploadingIcon ? `Uploading Icon (${iconProgress}%)` : 'Upload Subject Icon (PNG/SVG/WEBP)'}</span>
                <input
                  id="sub-icon-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={(e) => void handleIconFile(e.target.files?.[0] ?? null)}
                  className="sr-only"
                />
              </label>
              {iconAssetId && (
                <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                  Icon attached ({iconAssetId})
                </span>
              )}
            </div>

            <Button type="submit" variant="primary" disabled={busy || uploadingIcon || !activeStreamId}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Saving...' : editingId ? 'Update Subject' : 'Create Subject'}</span>
            </Button>
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Subjects ({filteredSubjects.length})
        </h3>
        {filteredSubjects.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No subjects configured for this board, class, and stream yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {filteredSubjects.map((s) => (
              <div
                key={s.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {s.code} — {s.name}
                      </span>
                      <StatusTag status={s.status} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Medium: {s.medium} · Chapters: {s.chapterCount ?? 0}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {s.iconAssetId && (
                      <Button
                        variant="secondary"
                        onClick={() => setPreviewAsset({ id: s.iconAssetId!, title: `${s.name} Icon` })}
                      >
                        <Eye className="w-4 h-4" aria-hidden="true" />
                        <span>Icon</span>
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditingId(s.id);
                        setBoardId(s.boardId);
                        setClassLevel(s.classLevel);
                        setStreamId(s.streamId);
                        setCode(s.code);
                        setName(s.name);
                        setMedium(s.medium);
                        setDescription(s.description ?? '');
                        setIconAssetId(s.iconAssetId ?? '');
                        setStatus(s.status);
                      }}
                    >
                      <Edit2 className="w-4 h-4" aria-hidden="true" />
                      <span>Edit</span>
                    </Button>
                    <Button variant="secondary" onClick={() => setDeleteId(s.id)} aria-label={`Delete ${s.name}`}>
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {deleteId === s.id && (
                  <DeleteConfirmBar
                    itemLabel={s.name}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminSubject(token, s.id);
                        setDeleteId(null);
                        onFeedback(`Deleted subject ${s.name}.`);
                        await onRefresh();
                      } catch (err: unknown) {
                        onFeedback(err instanceof Error ? err.message : 'Unable to delete subject.', true);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 5. Chapter Manager (with Reordering)
// ---------------------------------------------------------------------------

export function ChapterManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ManagerBaseProps) {
  const [subjectId, setSubjectId] = useState(data.subjects[0]?.id ?? '');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [chapterNumber, setChapterNumber] = useState(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [objectivesText, setObjectivesText] = useState('');
  const [status, setStatus] = useState<PublishStatus>('published');
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const activeSubject =
    data.subjects.find((s) => s.id === subjectId) ?? data.subjects[0] ?? null;

  const subjectChapters = data.chapters
    .filter((c) => activeSubject && c.subjectId === activeSubject.id)
    .sort((a, b) => a.chapterNumber - b.chapterNumber);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeSubject) {
      onFeedback('Create a subject first.', true);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterNumber,
        title,
        description,
        learningObjectives: objectivesText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean),
        status,
      };
      if (editingId) {
        await updateAdminChapter(token, editingId, payload);
        onFeedback(`Updated Chapter ${chapterNumber}.`);
      } else {
        await createAdminChapter(token, payload);
        onFeedback(`Added Chapter ${chapterNumber}: ${title}.`);
      }
      setEditingId(null);
      setTitle('');
      setDescription('');
      setObjectivesText('');
      setChapterNumber(subjectChapters.length + 2);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save chapter.', true);
    } finally {
      setBusy(false);
    }
  };

  const moveChapter = async (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= subjectChapters.length) return;
    const reordered = [...subjectChapters];
    const [item] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, item);
    setBusy(true);
    try {
      await reorderAdminChapters(
        token,
        reordered.map((c) => c.id)
      );
      onFeedback('Chapter sequence updated.');
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to reorder chapters.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            {editingId ? 'Edit Chapter' : 'Add & Order Chapters'}
          </h2>
          {editingId && (
            <Button
              variant="secondary"
              onClick={() => {
                setEditingId(null);
                setTitle('');
                setDescription('');
              }}
            >
              Cancel Edit
            </Button>
          )}
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="ch-subject" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Subject *
            </label>
            <select
              id="ch-subject"
              value={activeSubject?.id ?? ''}
              onChange={(e) => setSubjectId(e.target.value)}
              className={INPUT_CLASS}
            >
              {data.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  Class {s.classLevel} · {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="ch-num" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Chapter Number *
            </label>
            <input
              id="ch-num"
              type="number"
              min={1}
              max={500}
              required
              value={chapterNumber}
              onChange={(e) => setChapterNumber(Number(e.target.value))}
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="ch-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Chapter Title *
            </label>
            <input
              id="ch-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Electric Charges and Fields"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="ch-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Status
            </label>
            <select
              id="ch-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as PublishStatus)}
              className={INPUT_CLASS}
            >
              {ALLOWED_PUBLISH_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3 space-y-1">
            <label htmlFor="ch-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Accessible Summary / Description
            </label>
            <input
              id="ch-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Clear summary read aloud by screen readers"
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-3 space-y-1">
            <label htmlFor="ch-obj" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Learning Objectives (one per line)
            </label>
            <textarea
              id="ch-obj"
              rows={2}
              value={objectivesText}
              onChange={(e) => setObjectivesText(e.target.value)}
              placeholder="Understand Coulomb's law&#10;Calculate electric flux"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="sm:col-span-3">
            <Button type="submit" variant="primary" disabled={busy || !activeSubject}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Saving...' : editingId ? 'Update Chapter' : 'Add Chapter'}</span>
            </Button>
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Chapters in {activeSubject?.name ?? 'Subject'} ({subjectChapters.length})
        </h3>
        {subjectChapters.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No chapters added for this subject yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {subjectChapters.map((c, idx) => (
              <div
                key={c.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-blue-700 dark:text-blue-400">
                        Ch {c.chapterNumber}
                      </span>
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {c.title}
                      </span>
                      <StatusTag status={c.status} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {c.description || c.summary}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="secondary"
                      disabled={busy || idx === 0}
                      onClick={() => void moveChapter(idx, -1)}
                      aria-label={`Move Chapter ${c.chapterNumber} up`}
                    >
                      <ArrowUp className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="secondary"
                      disabled={busy || idx === subjectChapters.length - 1}
                      onClick={() => void moveChapter(idx, 1)}
                      aria-label={`Move Chapter ${c.chapterNumber} down`}
                    >
                      <ArrowDown className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditingId(c.id);
                        setSubjectId(c.subjectId);
                        setChapterNumber(c.chapterNumber);
                        setTitle(c.title);
                        setDescription(c.description ?? c.summary ?? '');
                        setObjectivesText((c.learningObjectives ?? []).join('\n'));
                        setStatus(c.status);
                      }}
                    >
                      <Edit2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button variant="secondary" onClick={() => setDeleteId(c.id)} aria-label={`Delete ${c.title}`}>
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {deleteId === c.id && (
                  <DeleteConfirmBar
                    itemLabel={`Chapter ${c.chapterNumber}: ${c.title}`}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminChapter(token, c.id);
                        setDeleteId(null);
                        onFeedback(`Deleted Chapter ${c.chapterNumber}.`);
                        await onRefresh();
                      } catch (err: unknown) {
                        onFeedback(err instanceof Error ? err.message : 'Unable to delete chapter.', true);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 6. Topic Manager
// ---------------------------------------------------------------------------

export function TopicManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: ManagerBaseProps) {
  const [chapterId, setChapterId] = useState(data.chapters[0]?.id ?? '');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [orderIndex, setOrderIndex] = useState(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<PublishStatus>('published');
  const [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const activeChapter =
    data.chapters.find((c) => c.id === chapterId) ?? data.chapters[0] ?? null;

  const chapterTopics = data.topics
    .filter((t) => activeChapter && t.chapterId === activeChapter.id)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeChapter) {
      onFeedback('Create a chapter first.', true);
      return;
    }
    setBusy(true);
    try {
      const payload = {
        subjectId: activeChapter.subjectId,
        chapterId: activeChapter.id,
        orderIndex,
        title,
        description,
        status,
      };
      if (editingId) {
        await updateAdminTopic(token, editingId, payload);
        onFeedback(`Updated topic "${title}".`);
      } else {
        await createAdminTopic(token, payload);
        onFeedback(`Added topic "${title}".`);
      }
      setEditingId(null);
      setTitle('');
      setDescription('');
      setOrderIndex(chapterTopics.length + 2);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save topic.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
          {editingId ? 'Edit Topic' : 'Add Chapter Topic'}
        </h2>
        <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="top-ch" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Chapter *
            </label>
            <select
              id="top-ch"
              value={activeChapter?.id ?? ''}
              onChange={(e) => setChapterId(e.target.value)}
              className={INPUT_CLASS}
            >
              {data.chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  Ch {c.chapterNumber}: {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="top-order" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Topic Order *
            </label>
            <input
              id="top-order"
              type="number"
              min={1}
              max={500}
              required
              value={orderIndex}
              onChange={(e) => setOrderIndex(Number(e.target.value))}
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="top-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Topic Title *
            </label>
            <input
              id="top-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Gauss's Law Applications"
              className={INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="top-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Status
            </label>
            <select
              id="top-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as PublishStatus)}
              className={INPUT_CLASS}
            >
              {ALLOWED_PUBLISH_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-3 space-y-1">
            <label htmlFor="top-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Topic Summary
            </label>
            <input
              id="top-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Topic focus for notes, PYQs, and audio lessons"
              className={INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-3">
            <Button type="submit" variant="primary" disabled={busy || !activeChapter}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Saving...' : editingId ? 'Update Topic' : 'Add Topic'}</span>
            </Button>
          </div>
        </form>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Topics in {activeChapter?.title ?? 'Chapter'} ({chapterTopics.length})
        </h3>
        {chapterTopics.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No topics created under this chapter yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {chapterTopics.map((t) => (
              <div
                key={t.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-blue-700 dark:text-blue-400">
                        #{t.orderIndex}
                      </span>
                      <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {t.title}
                      </span>
                      <StatusTag status={t.status} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Notes: {t.notesCount ?? 0} · PYQs: {t.pyqCount ?? 0} · Audio Lessons: {t.audioCount ?? 0}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setEditingId(t.id);
                        setChapterId(t.chapterId);
                        setOrderIndex(t.orderIndex);
                        setTitle(t.title);
                        setDescription(t.description ?? '');
                        setStatus(t.status);
                      }}
                    >
                      <Edit2 className="w-4 h-4" aria-hidden="true" />
                    </Button>
                    <Button variant="secondary" onClick={() => setDeleteId(t.id)} aria-label={`Delete ${t.title}`}>
                      <Trash2 className="w-4 h-4 text-red-600" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                {deleteId === t.id && (
                  <DeleteConfirmBar
                    itemLabel={t.title}
                    busy={busy}
                    onCancel={() => setDeleteId(null)}
                    onConfirm={async () => {
                      setBusy(true);
                      try {
                        await deleteAdminTopic(token, t.id);
                        setDeleteId(null);
                        onFeedback(`Deleted topic ${t.title}.`);
                        await onRefresh();
                      } catch (err: unknown) {
                        onFeedback(err instanceof Error ? err.message : 'Unable to delete topic.', true);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}

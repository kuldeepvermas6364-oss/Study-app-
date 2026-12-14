import { AlertTriangle, FolderPlus, Layers, Plus } from 'lucide-react';
import { useState } from 'react';
import {
  createAdminChapter,
  createAdminSubject,
  initDefaultBoards,
} from '../../services/apiClient.ts';
import type { Chapter, ClassLevel, Subject } from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import type { ContentDataBundle } from './AdminContentManagers.tsx';

const QUICK_INPUT_CLASS =
  'w-full min-h-11 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100';

export function QuickCurriculumSetup({
  token,
  data,
  onRefresh,
  onFeedback,
  mode = 'chapter',
  defaultBoardId,
  defaultClassLevel,
  defaultStreamId,
  defaultSubjectId,
  itemLabel = 'material',
  onSubjectCreated,
  onChapterCreated,
  onClose,
}: {
  token: string;
  data: ContentDataBundle;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
  mode?: 'chapter' | 'subject_only';
  defaultBoardId?: string;
  defaultClassLevel?: ClassLevel;
  defaultStreamId?: string;
  defaultSubjectId?: string;
  itemLabel?: string;
  onSubjectCreated?: (subject: Subject) => void;
  onChapterCreated?: (chapter: Chapter) => void;
  onClose?: () => void;
}) {
  const [boardId, setBoardId] = useState(defaultBoardId ?? data.boards[0]?.id ?? '');
  const [classLevel, setClassLevel] = useState<ClassLevel>(defaultClassLevel ?? 12);
  const [streamId, setStreamId] = useState(defaultStreamId ?? '');
  const [subjectId, setSubjectId] = useState(defaultSubjectId ?? '');

  const [subjectCode, setSubjectCode] = useState('');
  const [subjectName, setSubjectName] = useState('');

  const activeBoardId = boardId || defaultBoardId || data.boards[0]?.id || '';
  const availableStreams = data.streams.filter(
    (st) => (!activeBoardId || st.boardId === activeBoardId) && Number(st.classLevel) === Number(classLevel)
  );
  const activeStreamId =
    availableStreams.find((st) => st.id === streamId)?.id ??
    availableStreams.find((st) => st.id === defaultStreamId)?.id ??
    availableStreams[0]?.id ??
    '';

  const activeSubject =
    data.subjects.find((s) => s.id === subjectId) ??
    data.subjects.find((s) => s.id === defaultSubjectId) ??
    data.subjects[0] ??
    null;

  const existingSubjectChapters = data.chapters.filter(
    (c) => activeSubject && c.subjectId === activeSubject.id
  );
  const [chapterNumber, setChapterNumber] = useState(() => existingSubjectChapters.length + 1);
  const [chapterTitle, setChapterTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const handleInitBoards = async () => {
    setBusy(true);
    try {
      const res = await initDefaultBoards(token);
      onFeedback(
        `Initialized ${res.createdBoards} boards and ${res.createdStreams} streams. Now add a Subject and Chapter below.`
      );
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to initialize default boards.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSubject = async () => {
    if (!activeBoardId || !activeStreamId) {
      onFeedback('Select a Board and Stream first.', true);
      return;
    }
    if (subjectCode.trim().length < 2 || subjectName.trim().length < 2) {
      onFeedback('Enter both Subject Code (e.g. PHY-12) and Subject Name (e.g. Physics).', true);
      return;
    }
    setBusy(true);
    try {
      const res = await createAdminSubject(token, {
        boardId: activeBoardId,
        classLevel,
        streamId: activeStreamId,
        code: subjectCode.trim().toUpperCase(),
        name: subjectName.trim(),
        medium: 'English',
        description: `${subjectName.trim()} for Class ${classLevel}`,
        iconAssetId: '',
        status: 'published',
      });
      setSubjectCode('');
      setSubjectName('');
      setSubjectId(res.subject.id);
      setChapterNumber(1);
      await onRefresh();
      onSubjectCreated?.(res.subject);
      onFeedback(
        mode === 'subject_only'
          ? `Created & published subject "${res.subject.name}". You can now save your ${itemLabel}.`
          : `Created & published subject "${res.subject.name}". Now create Chapter 1 below to save & publish.`
      );
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to create subject.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateChapter = async () => {
    if (!activeSubject) {
      onFeedback('Create a Subject first.', true);
      return;
    }
    if (chapterTitle.trim().length < 2) {
      onFeedback('Enter a Chapter Title (at least 2 characters, e.g. Chapter 2).', true);
      return;
    }
    setBusy(true);
    try {
      const res = await createAdminChapter(token, {
        boardId: activeSubject.boardId,
        classLevel: activeSubject.classLevel,
        streamId: activeSubject.streamId,
        subjectId: activeSubject.id,
        chapterNumber: Math.max(1, Math.round(Number(chapterNumber) || 1)),
        title: chapterTitle.trim(),
        description: '',
        learningObjectives: [],
        status: 'published',
      });
      setChapterTitle('');
      setChapterNumber((n) => n + 1);
      await onRefresh();
      onChapterCreated?.(res.chapter);
      onFeedback(
        `Created & published Chapter ${res.chapter.chapterNumber}: "${res.chapter.title}". Click Save & Publish below!`
      );
      onClose?.();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to create chapter.', true);
    } finally {
      setBusy(false);
    }
  };

  const needsBoardOrStream = data.boards.length === 0 || data.streams.length === 0;
  const needsSubject = !needsBoardOrStream && data.subjects.length === 0;

  return (
    <div
      role="region"
      aria-label="Quick Chapter and Subject Setup"
      className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/35 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-100">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="font-semibold">
              {needsBoardOrStream
                ? 'Curriculum Boards & Streams are not initialized yet'
                : needsSubject
                ? `Create a Subject right here (your uploaded ${itemLabel} stays safe)`
                : mode === 'subject_only'
                ? 'Quick-Create Subject'
                : `Quick-Create Chapter right here (your uploaded ${itemLabel} stays attached)`}
            </p>
            <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90">
              Every study material must belong to a published {mode === 'subject_only' ? 'Subject' : 'Subject & Chapter'} so students can find it cleanly.
            </p>
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium text-amber-900 dark:text-amber-200 underline cursor-pointer"
          >
            Close
          </button>
        )}
      </div>

      {needsBoardOrStream ? (
        <Button type="button" variant="primary" disabled={busy} onClick={() => void handleInitBoards()}>
          <Layers className="w-4 h-4" aria-hidden="true" />
          <span>{busy ? 'Initializing...' : 'Initialize Default Boards & Streams'}</span>
        </Button>
      ) : needsSubject || (mode === 'subject_only' && !activeSubject) ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
          <div className="space-y-1">
            <label htmlFor="quick-sub-board" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Board *
            </label>
            <select
              id="quick-sub-board"
              value={activeBoardId}
              onChange={(e) => {
                setBoardId(e.target.value);
                setStreamId('');
              }}
              className={QUICK_INPUT_CLASS}
            >
              {data.boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="quick-sub-class" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Class *
            </label>
            <select
              id="quick-sub-class"
              value={classLevel}
              onChange={(e) => {
                setClassLevel(Number(e.target.value) === 10 ? 10 : 12);
                setStreamId('');
              }}
              className={QUICK_INPUT_CLASS}
            >
              <option value={10}>Class 10</option>
              <option value={12}>Class 12</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="quick-sub-stream" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Stream *
            </label>
            <select
              id="quick-sub-stream"
              value={activeStreamId}
              onChange={(e) => setStreamId(e.target.value)}
              className={QUICK_INPUT_CLASS}
            >
              {availableStreams.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="quick-sub-code" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Subject Code *
            </label>
            <input
              id="quick-sub-code"
              value={subjectCode}
              onChange={(e) => setSubjectCode(e.target.value)}
              placeholder="e.g. PHY-12 or HIN-10"
              className={QUICK_INPUT_CLASS}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="quick-sub-name" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Subject Name *
            </label>
            <input
              id="quick-sub-name"
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder="e.g. Physics or Hindi"
              className={QUICK_INPUT_CLASS}
            />
          </div>

          <div className="flex items-end">
            <Button
              type="button"
              variant="primary"
              disabled={busy || !activeStreamId}
              onClick={() => void handleCreateSubject()}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Creating...' : 'Create Subject'}</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="quick-ch-subject" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Subject *
            </label>
            <select
              id="quick-ch-subject"
              value={activeSubject?.id ?? ''}
              onChange={(e) => {
                setSubjectId(e.target.value);
                const count = data.chapters.filter((c) => c.subjectId === e.target.value).length;
                setChapterNumber(count + 1);
              }}
              className={QUICK_INPUT_CLASS}
            >
              {data.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  Class {s.classLevel} · {s.code} — {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="quick-ch-num" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Chapter # *
            </label>
            <input
              id="quick-ch-num"
              type="number"
              min={1}
              max={500}
              value={chapterNumber}
              onChange={(e) => setChapterNumber(Math.max(1, Number(e.target.value) || 1))}
              className={QUICK_INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label htmlFor="quick-ch-title" className="block text-[11px] font-medium text-slate-700 dark:text-slate-300">
              Chapter Title *
            </label>
            <input
              id="quick-ch-title"
              value={chapterTitle}
              onChange={(e) => setChapterTitle(e.target.value)}
              placeholder="e.g. Chapter 2"
              className={QUICK_INPUT_CLASS}
            />
          </div>

          <div className="sm:col-span-2 flex items-end">
            <Button
              type="button"
              variant="primary"
              disabled={busy || !activeSubject}
              onClick={() => void handleCreateChapter()}
            >
              <FolderPlus className="w-4 h-4" aria-hidden="true" />
              <span>{busy ? 'Creating Chapter...' : 'Create & Select Chapter'}</span>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

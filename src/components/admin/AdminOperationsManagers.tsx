import { CheckCircle2, Search, ShieldBan, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  fetchAdminStudentAggregateReport,
  transitionAdminPublishingStatus,
  updateAdminStudentStatus,
  type EnrichedStudentRecord,
} from '../../services/apiClient.ts';
import type { AdminActivityLog, PublishStatus, VerificationStatus } from '../../shared/types/academic.ts';
import type { AdminAggregateStudentReport } from '../../shared/types/student.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import type { ContentDataBundle } from './AdminContentManagers.tsx';
import { StatusTag, VerificationTag } from './AdminSharedUi.tsx';

// ---------------------------------------------------------------------------
// 12. Unified Content Publishing Workflow
// ---------------------------------------------------------------------------

interface PublishableRow {
  resourceType: string;
  id: string;
  title: string;
  status: PublishStatus;
  verificationStatus?: VerificationStatus;
  verificationRequired: boolean;
}

export function PublishingWorkflowManager({
  highContrast,
  token,
  data,
  onRefresh,
  onFeedback,
}: {
  highContrast: boolean;
  token: string;
  data: ContentDataBundle;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const [filterStatus, setFilterStatus] = useState<'all' | PublishStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const items: PublishableRow[] = [
    ...data.boards.map((b) => ({
      resourceType: 'boards',
      id: b.id,
      title: `Board: ${b.code} — ${b.name}`,
      status: b.status,
      verificationRequired: false,
    })),
    ...data.subjects.map((s) => ({
      resourceType: 'subjects',
      id: s.id,
      title: `Subject (Class ${s.classLevel}): ${s.code} — ${s.name}`,
      status: s.status,
      verificationRequired: false,
    })),
    ...data.chapters.map((c) => ({
      resourceType: 'chapters',
      id: c.id,
      title: `Chapter ${c.chapterNumber}: ${c.title}`,
      status: c.status,
      verificationRequired: false,
    })),
    ...data.notes.map((n) => ({
      resourceType: 'notes',
      id: n.id,
      title: `Note: ${n.title}`,
      status: n.status,
      verificationRequired: false,
    })),
    ...data.pdfDocuments.map((doc) => ({
      resourceType: 'pdf_documents',
      id: doc.id,
      title: `PDF Library: ${doc.title}`,
      status: doc.status,
      verificationStatus: doc.verificationStatus,
      verificationRequired: true,
    })),
    ...data.pyqs.map((q) => ({
      resourceType: 'pyqs',
      id: q.id,
      title: `PYQ (${q.examYear}): ${q.questionText.slice(0, 72)}`,
      status: q.status ?? 'draft',
      verificationStatus: q.verificationStatus,
      verificationRequired: true,
    })),
    ...data.papers.map((p) => ({
      resourceType: 'question_papers',
      id: p.id,
      title: `Paper (${p.examYear}): ${p.title}`,
      status: p.status,
      verificationStatus: p.verificationStatus,
      verificationRequired: true,
    })),
    ...data.clusters.map((cl) => ({
      resourceType: 'repeated_questions',
      id: cl.id,
      title: `Repeat Cluster: ${cl.canonicalConceptTitle}`,
      status: cl.status ?? 'draft',
      verificationStatus: cl.verificationStatus,
      verificationRequired: true,
    })),
    ...data.audioLessons.map((a) => ({
      resourceType: 'audio_content',
      id: a.id,
      title: `Audio: ${a.title}`,
      status: a.status,
      verificationRequired: false,
    })),
  ];

  const visible = items.filter((item) =>
    filterStatus === 'all' ? true : item.status === filterStatus
  );

  const transition = async (
    item: PublishableRow,
    nextStatus: PublishStatus,
    nextVerification?: VerificationStatus
  ) => {
    setBusyId(item.id);
    try {
      await transitionAdminPublishingStatus(
        token,
        item.resourceType,
        item.id,
        nextStatus,
        nextVerification
      );
      onFeedback(`Updated "${item.title}" to ${nextStatus}.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Status update failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            Unified Content Publishing Workflow
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Manage Draft, Review, Verified, Published, and Archived states across all materials.
            PYQs, Question Papers, and Repeated Clusters cannot be published until Verified.
          </p>
        </div>

        <div role="group" aria-label="Filter publishing queue by status" className="flex flex-wrap gap-2">
          {(['all', 'draft', 'review', 'verified', 'published', 'archived'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              aria-pressed={filterStatus === st}
              className={`min-h-11 px-3.5 py-2 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                filterStatus === st
                  ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                  : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </SurfacePanel>

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Publishing Queue ({visible.length})
        </h3>
        {visible.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No records match the selected publishing state.
          </p>
        ) : (
          <div className="space-y-2.5">
            {visible.map((item) => {
              const canPublish =
                !item.verificationRequired || item.verificationStatus === 'verified';
              return (
                <div
                  key={`${item.resourceType}-${item.id}`}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusTag status={item.status} />
                      {item.verificationRequired && (
                        <VerificationTag status={item.verificationStatus} />
                      )}
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {item.resourceType}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {item.title}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {item.verificationRequired && item.verificationStatus !== 'verified' && (
                      <Button
                        variant="secondary"
                        disabled={busyId === item.id}
                        onClick={() => void transition(item, 'verified', 'verified')}
                      >
                        <CheckCircle2 className="w-4 h-4 text-teal-600" aria-hidden="true" />
                        <span>Verify</span>
                      </Button>
                    )}
                    {item.status !== 'published' ? (
                      <Button
                        variant="primary"
                        disabled={busyId === item.id || !canPublish}
                        onClick={() =>
                          void transition(item, 'published', item.verificationStatus)
                        }
                      >
                        Publish
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        disabled={busyId === item.id}
                        onClick={() =>
                          void transition(item, 'archived', item.verificationStatus)
                        }
                      >
                        Archive
                      </Button>
                    )}
                  </div>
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
// 13. Student Management (Zero Credentials / Passwords Exposed)
// ---------------------------------------------------------------------------

export function StudentManager({
  highContrast,
  token,
  students,
  onRefresh,
  onFeedback,
}: {
  highContrast: boolean;
  token: string;
  students: EnrichedStudentRecord[];
  onRefresh: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}) {
  const [search, setSearch] = useState('');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [aggregateReport, setAggregateReport] = useState<AdminAggregateStudentReport | null>(null);

  useEffect(() => {
    let active = true;
    fetchAdminStudentAggregateReport(token)
      .then((res) => {
        if (active) setAggregateReport(res.report);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token, students.length]);

  const filtered = students.filter((st) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      st.fullName.toLowerCase().includes(q) ||
      st.email.toLowerCase().includes(q) ||
      `class ${st.classLevel}`.includes(q)
    );
  });

  const toggleStatus = async (st: EnrichedStudentRecord) => {
    setBusyUid(st.uid);
    try {
      const next = st.accountStatus === 'active' ? 'suspended' : 'active';
      await updateAdminStudentStatus(token, st.uid, next);
      onFeedback(`Student account ${st.email} set to ${next}.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to update student status.', true);
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <div className="space-y-6">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
            Student Accounts &amp; Unified Progress
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Manage Class 10 and Class 12 student accounts shared across Normal and Audio modes.
            Authentication tokens and credentials are never stored or exposed.
          </p>
        </div>

        <div className="relative max-w-md">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="admin-student-search" className="sr-only">
            Search students
          </label>
          <input
            id="admin-student-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by student name, email, or class..."
            className="w-full min-h-11 pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100"
          />
        </div>
      </SurfacePanel>

      {aggregateReport && (
        <SurfacePanel highContrast={highContrast} className="space-y-4">
          <div className="space-y-1">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              Aggregate Student Progress &amp; Mode Summary
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Computed strictly from registered accounts, test attempts, and students who permit aggregate activity visibility.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <p className="text-slate-500 dark:text-slate-400">Active / Suspended</p>
              <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {aggregateReport.activeStudentsCount} / {aggregateReport.suspendedStudentsCount}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Class 10: {aggregateReport.class10StudentsCount} · Class 12: {aggregateReport.class12StudentsCount}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <p className="text-slate-500 dark:text-slate-400">Mode Preference</p>
              <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {aggregateReport.normalPreferredCount} / {aggregateReport.audioPreferredCount}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Normal vs Audio preferred
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <p className="text-slate-500 dark:text-slate-400">Test Attempts &amp; Avg %</p>
              <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {aggregateReport.totalTestAttempts} attempts
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {aggregateReport.averageTestPercentage !== null
                  ? `Mean Score: ${aggregateReport.averageTestPercentage}%`
                  : 'Mean Score: Unavailable'}
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <p className="text-slate-500 dark:text-slate-400">Activity &amp; Materials</p>
              <p className="font-display text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {aggregateReport.totalLearningHistoryEvents} events
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Normal: {aggregateReport.normalModeEventsCount} · Audio: {aggregateReport.audioModeEventsCount}
              </p>
            </div>
          </div>
        </SurfacePanel>
      )}

      <SurfacePanel highContrast={highContrast} className="space-y-3">
        <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Registered Students ({filtered.length})
        </h3>
        {filtered.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            No real student sign-ins recorded yet. Students appear here once they sign in via the Student Profile workspace.
          </p>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((st) => (
              <div
                key={st.uid}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {st.fullName}
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-mono ${
                        st.accountStatus === 'active'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
                          : 'bg-red-50 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
                      }`}
                    >
                      {st.accountStatus}
                    </span>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      Class {st.classLevel} · {st.preferredMode} mode
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{st.email}</p>
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    Progress: {st.progressSummary.chaptersTracked} chapters ·{' '}
                    {st.progressSummary.completedNotesCount} notes ·{' '}
                    {st.progressSummary.completedPyqCount} PYQs
                  </p>
                </div>

                <Button
                  variant="secondary"
                  disabled={busyUid === st.uid}
                  onClick={() => void toggleStatus(st)}
                >
                  {st.accountStatus === 'active' ? (
                    <>
                      <ShieldBan className="w-4 h-4 text-red-600" aria-hidden="true" />
                      <span>Suspend</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                      <span>Reactivate</span>
                    </>
                  )}
                </Button>
              </div>
            ))}
          </div>
        )}
      </SurfacePanel>
    </div>
  );
}

// ---------------------------------------------------------------------------
// 14. Immutable Admin Activity Audit Logs
// ---------------------------------------------------------------------------

export function AuditLogsManager({
  highContrast,
  logs,
}: {
  highContrast: boolean;
  logs: AdminActivityLog[];
}) {
  return (
    <SurfacePanel highContrast={highContrast} className="space-y-4">
      <div className="space-y-1">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
          Immutable Admin Activity Logs
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          Every create, update, delete, upload, and publishing transition is permanently logged in Firestore.
        </p>
      </div>

      {logs.length === 0 ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          No audit logs recorded yet.
        </p>
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {logs.map((log) => (
            <div key={log.id} className="py-3 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                    {log.action}
                  </span>
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    {log.resourceType}/{log.resourceId}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  {log.createdAt ? new Date(log.createdAt).toLocaleString() : 'Recorded'}
                </span>
              </div>
              <p className="text-sm text-slate-800 dark:text-slate-200">{log.summary}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Actor: {log.actorEmail}
              </p>
            </div>
          ))}
        </div>
      )}
    </SurfacePanel>
  );
}

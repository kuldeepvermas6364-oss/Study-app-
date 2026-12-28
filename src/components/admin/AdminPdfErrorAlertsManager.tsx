import {
  AlertTriangle,
  CheckCircle2,
  FileWarning,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  deleteAdminPdfErrorAlert,
  fetchAdminPdfErrorAlerts,
  fixAdminPdfErrorAlert,
  resolveAdminPdfErrorAlert,
  syncPublishedLinkedAssets,
  uploadAdminAsset,
  type PdfErrorAlert,
  type PdfErrorSummary,
} from '../../services/apiClient.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import { DeleteConfirmBar } from './AdminSharedUi.tsx';

const CODE_BADGE_MAP: Record<string, { label: string; className: string }> = {
  ASSET_NOT_FOUND: {
    label: 'File Missing (404)',
    className: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
  },
  CHUNKS_MISSING: {
    label: 'Chunks Missing',
    className: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
  },
  DRAFT_OR_RESTRICTED: {
    label: 'Draft / Locked (403)',
    className: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  },
  CLOUDINARY_PDF_BLOCKED: {
    label: 'Cloudinary Blocked (401)',
    className: 'bg-orange-100 text-orange-900 border-orange-300 dark:bg-orange-950/60 dark:text-orange-300 dark:border-orange-800',
  },
  UPSTREAM_STORAGE_ERROR: {
    label: 'Storage Error',
    className: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
  },
  RENDER_OR_CORRUPT_ERROR: {
    label: 'Corrupt / Unreadable',
    className: 'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  },
  NETWORK_ERROR: {
    label: 'Network Error',
    className: 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
  },
};

const SOURCE_LABEL_MAP: Record<string, string> = {
  question_paper: 'Question Paper',
  pdf_document: 'Study PDF',
  note: 'Study Note',
  uploaded_asset: 'File Storage Asset',
  unknown: 'PDF File',
};

export function AdminPdfErrorAlertsManager({
  highContrast,
  token,
  onRefreshAll,
  onFeedback,
  onCountChange,
}: {
  highContrast: boolean;
  token: string;
  onRefreshAll: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
  onCountChange?: (openCount: number) => void;
}) {
  const [alerts, setAlerts] = useState<PdfErrorAlert[]>([]);
  const [summary, setSummary] = useState<PdfErrorSummary>({
    openCount: 0,
    resolvedCount: 0,
    totalHits: 0,
    lastScanAt: null,
  });
  const [filter, setFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [replaceProgress, setReplaceProgress] = useState<Record<string, number>>({});

  const loadAlerts = useCallback(
    async (opts?: { scan?: boolean }) => {
      if (!token) return;
      if (opts?.scan) setScanning(true);
      else setLoading(true);
      try {
        const res = await fetchAdminPdfErrorAlerts(token, { status: filter, scan: opts?.scan });
        setAlerts(res.alerts);
        setSummary(res.summary);
        onCountChange?.(res.summary.openCount);
        if (opts?.scan && res.scan) {
          onFeedback(
            res.scan.issuesFound > 0
              ? `Health Scan complete: ${res.scan.scannedCount} PDF check kiye, ${res.scan.issuesFound} problem mili!`
              : `Health Scan complete: Sabhi ${res.scan.scannedCount} linked PDFs healthy hain!`
          );
        }
      } catch (err: unknown) {
        onFeedback(
          err instanceof Error ? err.message : 'PDF error alerts load nahi ho sake.',
          true
        );
      } finally {
        setLoading(false);
        setScanning(false);
      }
    },
    [token, filter, onFeedback, onCountChange]
  );

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  const handleBulkSyncDrafts = async () => {
    if (!token) return;
    setSyncingAll(true);
    try {
      const res = await syncPublishedLinkedAssets(token);
      onFeedback(`Synced ${res.syncedCount} / ${res.checkedCount} published PDF assets.`);
      await loadAlerts({ scan: false });
      await onRefreshAll();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Bulk sync failed.', true);
    } finally {
      setSyncingAll(false);
    }
  };

  const handlePublishFix = async (alert: PdfErrorAlert) => {
    setBusyId(alert.id);
    try {
      const res = await fixAdminPdfErrorAlert(token, alert.id, { action: 'publish_sync' });
      onFeedback(res.message);
      await loadAlerts();
      await onRefreshAll();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Publish sync failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleReplacePdf = async (alert: PdfErrorAlert, file: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      onFeedback('Kripya sirf valid .pdf file select karein.', true);
      return;
    }
    setBusyId(alert.id);
    setReplaceProgress((prev) => ({ ...prev, [alert.id]: 5 }));
    try {
      const uploaded = await uploadAdminAsset(token, 'pdf', file, {
        title: alert.title || file.name.replace(/\.pdf$/i, ''),
        status: 'published',
        boardId: alert.boardId,
        classLevel: alert.classLevel === 10 || alert.classLevel === 12 ? alert.classLevel : undefined,
        subjectId: alert.subjectId,
        studyCategory: alert.sourceType === 'question_paper' ? 'pyq' : undefined,
        onProgress: (pct) => {
          setReplaceProgress((prev) => ({ ...prev, [alert.id]: pct }));
        },
      });
      const res = await fixAdminPdfErrorAlert(token, alert.id, {
        action: 'replace_asset',
        newAssetId: uploaded.assetId,
        newFileName: uploaded.fileName,
      });
      onFeedback(res.message);
      await loadAlerts();
      await onRefreshAll();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Replace PDF failed.', true);
    } finally {
      setBusyId(null);
      setReplaceProgress((prev) => {
        const next = { ...prev };
        delete next[alert.id];
        return next;
      });
    }
  };

  const handleDeleteBrokenRecord = async (alert: PdfErrorAlert) => {
    setBusyId(alert.id);
    try {
      const res = await fixAdminPdfErrorAlert(token, alert.id, { action: 'delete_record' });
      onFeedback(res.message);
      setDeleteConfirmId(null);
      await loadAlerts();
      await onRefreshAll();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Delete failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleResolve = async (alert: PdfErrorAlert) => {
    setBusyId(alert.id);
    try {
      await resolveAdminPdfErrorAlert(token, alert.id);
      onFeedback(`Alert resolved: ${alert.title || alert.assetId}`);
      await loadAlerts();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Resolve failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemoveAlert = async (alert: PdfErrorAlert) => {
    setBusyId(alert.id);
    try {
      await deleteAdminPdfErrorAlert(token, alert.id);
      onFeedback('Alert dismissed.');
      await loadAlerts();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Dismiss failed.', true);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <FileWarning className="w-5 h-5 text-red-600 dark:text-red-400" aria-hidden="true" />
              <span>PDF Error Alerts &amp; Repair Center</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Jo bhi PDF student ke phone par nahi khulti, uska exact reason yahan turant notification ban kar aata hai. Yahin se use <strong>Replace</strong>, <strong>Publish/Sync</strong> ya <strong>Delete</strong> kar sakte hain.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              disabled={scanning || loading}
              onClick={() => void loadAlerts({ scan: true })}
            >
              <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{scanning ? 'Scanning...' : 'Scan All PDFs'}</span>
            </Button>
            <Button
              variant="secondary"
              disabled={syncingAll}
              onClick={() => void handleBulkSyncDrafts()}
            >
              <Wrench className={`w-4 h-4 ${syncingAll ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{syncingAll ? 'Syncing...' : 'Publish All Linked PDFs'}</span>
            </Button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-1">
          <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3">
            <p className="text-[11px] font-medium text-red-700 dark:text-red-300">Open Errors</p>
            <p className="font-display text-xl sm:text-2xl font-bold tabular-nums text-red-900 dark:text-red-200">
              {summary.openCount}
            </p>
          </div>
          <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3">
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">Total Fails</p>
            <p className="font-display text-xl sm:text-2xl font-bold tabular-nums text-amber-900 dark:text-amber-200">
              {summary.totalHits}
            </p>
          </div>
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">Resolved</p>
            <p className="font-display text-xl sm:text-2xl font-bold tabular-nums text-emerald-900 dark:text-emerald-200">
              {summary.resolvedCount}
            </p>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-3">
          <div className="flex items-center gap-1.5">
            {(['open', 'resolved', 'all'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`min-h-9 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  filter === tab
                    ? 'bg-blue-700 text-white dark:bg-blue-500 dark:text-slate-950'
                    : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {tab === 'open'
                  ? `Open (${summary.openCount})`
                  : tab === 'resolved'
                  ? `Resolved (${summary.resolvedCount})`
                  : 'All Alerts'}
              </button>
            ))}
          </div>
          {summary.lastScanAt && (
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              Last scan: {new Date(summary.lastScanAt).toLocaleString()}
            </span>
          )}
        </div>
      </SurfacePanel>

      {/* Alert List */}
      {loading && alerts.length === 0 ? (
        <SurfacePanel highContrast={highContrast}>
          <p className="text-sm text-slate-600 dark:text-slate-300">Loading PDF error alerts...</p>
        </SurfacePanel>
      ) : alerts.length === 0 ? (
        <SurfacePanel highContrast={highContrast} className="text-center py-8 space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" aria-hidden="true" />
          <p className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            {filter === 'open' ? 'Koi open PDF error nahi hai!' : 'Is filter mein koi alert nahi hai.'}
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            &ldquo;Scan All PDFs&rdquo; dabakar Firestore ke saare Question Papers aur Study PDFs ek saath check karein.
          </p>
        </SurfacePanel>
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => {
            const badge = CODE_BADGE_MAP[alert.code] ?? {
              label: alert.code,
              className: 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
            };
            const isBusy = busyId === alert.id;
            const uploadPct = replaceProgress[alert.id];

            return (
              <SurfacePanel
                key={alert.id}
                highContrast={highContrast}
                className="space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${badge.className}`}
                      >
                        <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                        {badge.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                        {SOURCE_LABEL_MAP[alert.sourceType] ?? 'PDF File'}
                      </span>
                      {alert.hitCount > 1 && (
                        <span className="px-2 py-0.5 rounded-md bg-red-50 dark:bg-red-950/40 text-[11px] font-mono font-semibold text-red-700 dark:text-red-300">
                          {alert.hitCount}× failed
                        </span>
                      )}
                      {alert.status === 'resolved' && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/50 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                          Resolved
                        </span>
                      )}
                    </div>

                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 break-words">
                      {alert.title || alert.fileName || `Asset: ${alert.assetId}`}
                    </h3>

                    <p className="text-xs text-red-700 dark:text-red-300 font-medium">
                      Reason: {alert.message}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{alert.fixHint}</span>
                    </p>

                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                      <span>Asset: {alert.assetId}</span>
                      {alert.recordId && <span>Record: {alert.recordId}</span>}
                      <span>Last seen: {new Date(alert.lastSeenAt).toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                {typeof uploadPct === 'number' && (
                  <div className="space-y-1">
                    <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all"
                        style={{ width: `${uploadPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-blue-700 dark:text-blue-300 font-medium">
                      Uploading replacement PDF… {uploadPct}%
                    </p>
                  </div>
                )}

                {deleteConfirmId === alert.id ? (
                  <DeleteConfirmBar
                    itemLabel={`"${alert.title || alert.assetId}" aur uska broken database record`}
                    busy={isBusy}
                    onCancel={() => setDeleteConfirmId(null)}
                    onConfirm={() => void handleDeleteBrokenRecord(alert)}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                    {/* Direct Replace PDF uploader */}
                    <label
                      className={`inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer transition-colors ${
                        isBusy ? 'opacity-60 pointer-events-none' : ''
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Replace PDF</span>
                      <input
                        type="file"
                        accept="application/pdf,.pdf"
                        className="sr-only"
                        disabled={isBusy}
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          void handleReplacePdf(alert, file);
                          e.target.value = '';
                        }}
                      />
                    </label>

                    {alert.code === 'DRAFT_OR_RESTRICTED' && (
                      <Button
                        variant="secondary"
                        disabled={isBusy}
                        onClick={() => void handlePublishFix(alert)}
                      >
                        <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Publish &amp; Sync</span>
                      </Button>
                    )}

                    <Button
                      variant="secondary"
                      disabled={isBusy}
                      onClick={() => setDeleteConfirmId(alert.id)}
                      className="text-red-700 dark:text-red-300 border-red-200 dark:border-red-900"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Delete Broken PDF</span>
                    </Button>

                    {alert.status === 'open' ? (
                      <Button
                        variant="secondary"
                        disabled={isBusy}
                        onClick={() => void handleResolve(alert)}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Mark Resolved</span>
                      </Button>
                    ) : (
                      <Button
                        variant="secondary"
                        disabled={isBusy}
                        onClick={() => void handleRemoveAlert(alert)}
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Dismiss</span>
                      </Button>
                    )}
                  </div>
                )}
              </SurfacePanel>
            );
          })}
        </div>
      )}
    </div>
  );
}

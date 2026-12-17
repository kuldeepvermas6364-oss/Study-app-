import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  RefreshCw,
  Save,
  Settings2,
  Shield,
  ShieldAlert,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ALLOWED_ADMIN_ROLES, getVideoPermissionsForRole } from '../../../shared/domain/rbac.ts';
import type { AdminRole } from '../../../shared/types/academic.ts';
import type {
  AdminOverviewPermissionsPayload,
  CloudinaryInfrastructureSnapshot,
  PlaybackSpeedOption,
  VideoAuditAction,
  VideoAuditLogRecord,
  VideoQualityConfig,
  VideoQualityLabel,
  VideoSystemHealthSnapshot,
  VideoSystemSettings,
} from '../../../shared/types/video.ts';
import {
  fetchAdminVideoAuditLogs,
  fetchAdminVideoHealth,
  formatBytesCompact,
  saveAdminVideoSystemSettings,
  testAdminVideoHealth,
  VIDEO_ACCESS_LEVEL_LABELS,
} from '../../../services/videoApi.ts';
import { Button } from '../../design-system/Button.tsx';

const ALL_RENDITIONS: Array<Exclude<VideoQualityLabel, 'auto'>> = [
  '144p',
  '240p',
  '360p',
  '480p',
  '720p',
  '1080p',
  '1440p',
  '2160p',
];

const ALL_SPEEDS: PlaybackSpeedOption[] = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
const ALL_FORMATS: Array<'mp4' | 'webm' | 'mov' | 'mkv'> = ['mp4', 'webm', 'mov', 'mkv'];

interface VideoSystemSettingsPanelProps {
  token: string;
  systemSettings: VideoSystemSettings;
  qualityConfig: VideoQualityConfig;
  infrastructure: CloudinaryInfrastructureSnapshot;
  initialHealth?: VideoSystemHealthSnapshot;
  permissions: AdminOverviewPermissionsPayload;
  localTrackedBytes: number;
  onRefresh: () => void;
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function VideoSystemSettingsPanel({
  token,
  systemSettings,
  infrastructure: initialInfra,
  initialHealth,
  permissions,
  localTrackedBytes,
  onRefresh,
  onFeedback,
}: VideoSystemSettingsPanelProps) {
  const [subView, setSubView] = useState<'settings' | 'health' | 'audit' | 'rbac'>('settings');
  const [activeCategory, setActiveCategory] = useState<
    | 'general_upload'
    | 'storage_processing'
    | 'quality_streaming'
    | 'player_thumbnails_subtitles'
    | 'access_publishing_analytics'
  >('general_upload');

  const [draft, setDraft] = useState<VideoSystemSettings>(systemSettings);
  const [saving, setSaving] = useState(false);

  const [infra, setInfra] = useState<CloudinaryInfrastructureSnapshot>(initialInfra);
  const [health, setHealth] = useState<VideoSystemHealthSnapshot | undefined>(initialHealth);
  const [testingHealth, setTestingHealth] = useState(false);

  const [auditLogs, setAuditLogs] = useState<VideoAuditLogRecord[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditResultFilter, setAuditResultFilter] = useState<'' | 'success' | 'rejected' | 'failed'>('');
  const [auditActionFilter, setAuditActionFilter] = useState<'' | VideoAuditAction>('');
  const [auditSearch, setAuditSearch] = useState('');

  useEffect(() => {
    setDraft(systemSettings);
  }, [systemSettings]);

  useEffect(() => {
    setInfra(initialInfra);
  }, [initialInfra]);

  useEffect(() => {
    if (initialHealth) setHealth(initialHealth);
  }, [initialHealth]);

  const loadHealth = useCallback(async () => {
    try {
      const res = await fetchAdminVideoHealth(token);
      setInfra(res.infrastructure);
      setHealth(res.health);
    } catch {
      // Keep snapshot
    }
  }, [token]);

  const loadAuditLogs = useCallback(async () => {
    if (!permissions.viewAuditLogs) return;
    setAuditLoading(true);
    try {
      const res = await fetchAdminVideoAuditLogs(token, {
        result: auditResultFilter || undefined,
        action: auditActionFilter || undefined,
        search: auditSearch || undefined,
        limit: 150,
      });
      setAuditLogs(res.logs);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to load video audit logs.', true);
    } finally {
      setAuditLoading(false);
    }
  }, [auditActionFilter, auditResultFilter, auditSearch, onFeedback, permissions.viewAuditLogs, token]);

  useEffect(() => {
    if (subView === 'health') void loadHealth();
    if (subView === 'audit') void loadAuditLogs();
  }, [loadAuditLogs, loadHealth, subView]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const patch: Partial<VideoSystemSettings> = {};
      if (permissions.manageSystemSettings) {
        patch.general = draft.general;
        patch.upload = draft.upload;
        patch.streaming = draft.streaming;
        patch.access = draft.access;
        patch.publishing = draft.publishing;
        patch.analytics = draft.analytics;
      }
      if (permissions.manageStorage) {
        patch.storage = draft.storage;
      }
      if (permissions.configureQuality || permissions.manageSystemSettings) {
        patch.processing = draft.processing;
        patch.quality = draft.quality;
        patch.player = draft.player;
        patch.thumbnails = draft.thumbnails;
        patch.subtitles = draft.subtitles;
      }
      await saveAdminVideoSystemSettings(token, patch);
      onFeedback('Video System Settings saved cleanly.');
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save video system settings.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleRunLiveHealthCheck = async () => {
    setTestingHealth(true);
    try {
      const res = await testAdminVideoHealth(token);
      setInfra(res.infrastructure);
      setHealth(res.health);
      onFeedback(
        res.infrastructure.connected
          ? `Cloudinary connected (${res.infrastructure.cloudName}). Health score: ${res.health.performance.deliveryHealthScore}/100.`
          : `Health test completed: ${res.infrastructure.message}`
      );
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Live health test failed.', true);
    } finally {
      setTestingHealth(false);
    }
  };

  const canSaveAnySetting =
    permissions.manageSystemSettings || permissions.manageStorage || permissions.configureQuality;
  const globalDisabled = !permissions.manageSystemSettings;
  const storageDisabled = !permissions.manageStorage;
  const qualityDisabled = !(permissions.configureQuality || permissions.manageSystemSettings);

  return (
    <div className="space-y-4">
      {/* Section Header Tabs */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'settings', label: 'System Settings (16.1–16.12)', icon: Settings2 },
            { id: 'health', label: 'Performance & Integration Health', icon: Activity },
            ...(permissions.viewAuditLogs
              ? [{ id: 'audit', label: 'Security & Audit Logs', icon: ClipboardList }]
              : []),
            { id: 'rbac', label: 'Role Permissions Matrix', icon: Shield },
          ].map((item) => {
            const Icon = item.icon;
            const active = subView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubView(item.id as typeof subView)}
                className={`min-h-9 px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <span className="text-xs text-slate-600 dark:text-slate-400">
          Your Role: <strong className="font-mono text-slate-900 dark:text-slate-100">{permissions.role}</strong>
        </span>
      </div>

      {/* 1. SETTINGS (16.1 - 16.12) */}
      {subView === 'settings' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'general_upload', label: 'General & Upload' },
                { id: 'storage_processing', label: 'Storage & Processing' },
                { id: 'quality_streaming', label: 'Quality & Streaming' },
                { id: 'player_thumbnails_subtitles', label: 'Player, Thumbnails & Captions' },
                { id: 'access_publishing_analytics', label: 'Access, Publishing & Analytics' },
              ].map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id as typeof activeCategory)}
                  className={`min-h-8 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    activeCategory === cat.id
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {canSaveAnySetting && (
              <Button variant="primary" size="sm" disabled={saving} onClick={() => void handleSave()}>
                <Save className="w-3.5 h-3.5 mr-1.5" />
                {saving ? 'Saving Settings...' : 'Save Settings'}
              </Button>
            )}
          </div>

          {!canSaveAnySetting && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              Your administrator role ({permissions.role}) has read-only access to Video System Settings.
            </div>
          )}

          {/* Category 1: 16.1 General + 16.2 Upload */}
          {activeCategory === 'general_upload' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
              <section className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  General Video System Settings (16.1)
                </h3>

                <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <span>Enable Video &amp; Media Subsystem</span>
                  <input
                    type="checkbox"
                    disabled={globalDisabled}
                    checked={draft.general.videoSystemEnabled}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        general: { ...d.general, videoSystemEnabled: e.target.checked },
                      }))
                    }
                  />
                </label>

                <label className="block">
                  <span className="font-semibold">Default New Video Visibility</span>
                  <select
                    disabled={globalDisabled}
                    value={draft.general.defaultVisibility}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        general: { ...d.general, defaultVisibility: e.target.value as VideoSystemSettings['general']['defaultVisibility'] },
                        access: { ...d.access, defaultNewVideoVisibility: e.target.value as VideoSystemSettings['access']['defaultNewVideoVisibility'] },
                      }))
                    }
                    className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {Object.entries(VIDEO_ACCESS_LEVEL_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="font-semibold">Safe Deletion Policy</span>
                  <select
                    disabled={globalDisabled}
                    value={draft.general.deletionPolicy}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        general: { ...d.general, deletionPolicy: e.target.value as 'archive_first' | 'delete_with_cleanup' },
                      }))
                    }
                    className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="archive_first">Archive First (Recommended Safety Gate)</option>
                    <option value="delete_with_cleanup">Permanent Delete with Reference Cleanup</option>
                  </select>
                </label>

                <label className="block">
                  <span className="font-semibold">Default Subtitle Behavior</span>
                  <select
                    disabled={globalDisabled}
                    value={draft.general.defaultSubtitleBehavior}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        general: {
                          ...d.general,
                          defaultSubtitleBehavior: e.target.value as 'off' | 'default_language' | 'auto_preferred',
                        },
                      }))
                    }
                    className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="off">Off by default</option>
                    <option value="default_language">Use System Default Language</option>
                    <option value="auto_preferred">Auto-enable Matching Lesson Language</option>
                  </select>
                </label>

                <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <span>Autoplay Videos Automatically on Lesson Open</span>
                  <input
                    type="checkbox"
                    disabled={globalDisabled}
                    checked={draft.general.defaultAutoplay}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        general: { ...d.general, defaultAutoplay: e.target.checked },
                      }))
                    }
                  />
                </label>
              </section>

              <section className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Upload Settings &amp; Limits (16.2)
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-semibold">Max Upload Size (MB)</span>
                    <input
                      type="number"
                      min={1}
                      max={4096}
                      disabled={globalDisabled}
                      value={draft.upload.maxUploadSizeMb}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          upload: { ...d.upload, maxUploadSizeMb: Math.max(1, Number(e.target.value) || 500) },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold">Max Concurrent Uploads/Admin</span>
                    <input
                      type="number"
                      min={1}
                      max={10}
                      disabled={globalDisabled}
                      value={draft.upload.maxConcurrentUploadsPerAdmin}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          upload: {
                            ...d.upload,
                            maxConcurrentUploadsPerAdmin: Math.max(1, Math.min(10, Number(e.target.value) || 3)),
                          },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                </div>

                <div>
                  <p className="font-semibold mb-1.5">Allowed Video Formats</p>
                  <div className="flex flex-wrap gap-2">
                    {ALL_FORMATS.map((fmt) => {
                      const active = draft.upload.allowedFormats.includes(fmt);
                      return (
                        <label
                          key={fmt}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            disabled={globalDisabled}
                            checked={active}
                            onChange={(e) => {
                              const next = e.target.checked
                                ? [...draft.upload.allowedFormats, fmt]
                                : draft.upload.allowedFormats.filter((x) => x !== fmt);
                              setDraft((d) => ({
                                ...d,
                                upload: { ...d.upload, allowedFormats: next.length ? next : ['mp4'] },
                              }));
                            }}
                          />
                          <span className="uppercase font-mono">{fmt}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <span>Enable Multi-File Batch Video Uploads</span>
                  <input
                    type="checkbox"
                    disabled={globalDisabled}
                    checked={draft.upload.allowMultiUpload}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        upload: { ...d.upload, allowMultiUpload: e.target.checked },
                      }))
                    }
                  />
                </label>

                <div>
                  <p className="font-semibold mb-1.5">Permitted Upload Roles</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ALLOWED_ADMIN_ROLES.filter((r) => r !== 'viewer' && r !== 'reviewer' && r !== 'content_admin').map((r) => (
                      <label key={r} className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={globalDisabled}
                          checked={draft.upload.allowedUploadRoles.includes(r)}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? Array.from(new Set([...draft.upload.allowedUploadRoles, r]))
                              : draft.upload.allowedUploadRoles.filter((x) => x !== r);
                            setDraft((d) => ({
                              ...d,
                              upload: { ...d.upload, allowedUploadRoles: next.length ? next : ['super_admin'] },
                            }));
                          }}
                        />
                        <span className="font-mono">{r}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* Category 2: 16.3 Storage + 16.4 Processing */}
          {activeCategory === 'storage_processing' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
              <section className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Storage &amp; Cloud Provider Settings (16.3)
                </h3>

                <label className="block">
                  <span className="font-semibold">Primary Media Storage Provider</span>
                  <select
                    disabled={storageDisabled}
                    value={draft.storage.primaryProvider}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        storage: {
                          ...d.storage,
                          primaryProvider: e.target.value as 'cloudinary' | 'firestore_chunked',
                        },
                      }))
                    }
                    className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="cloudinary">Cloudinary Media Storage (Recommended if configured)</option>
                    <option value="firestore_chunked">Firestore Chunked Backup Storage (Inline)</option>
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-semibold">Cloudinary Folder Prefix</span>
                    <input
                      type="text"
                      disabled={storageDisabled}
                      value={draft.storage.cloudinaryFolderPrefix}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          storage: { ...d.storage, cloudinaryFolderPrefix: e.target.value },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold">Storage Usage Alert (%)</span>
                    <input
                      type="number"
                      min={50}
                      max={99}
                      disabled={storageDisabled}
                      value={draft.storage.storageAlertThresholdPercent}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          storage: {
                            ...d.storage,
                            storageAlertThresholdPercent: Math.max(50, Math.min(99, Number(e.target.value) || 85)),
                          },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                </div>

                <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <span>Auto-clean Unused Media Assets on Permanent Deletion</span>
                  <input
                    type="checkbox"
                    disabled={storageDisabled}
                    checked={draft.storage.cleanupUnusedMediaOnDelete}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        storage: { ...d.storage, cleanupUnusedMediaOnDelete: e.target.checked },
                      }))
                    }
                  />
                </label>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 space-y-1 tabular-nums">
                  <p className="font-semibold">
                    Live Tracked Media Usage: {formatBytesCompact(localTrackedBytes)}
                  </p>
                  <p className="text-slate-600 dark:text-slate-400">
                    Cloudinary: {infra.connected ? `Connected (${infra.cloudName})` : infra.message}
                  </p>
                </div>
              </section>

              <section className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Processing Pipeline Settings (16.4)
                </h3>

                <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <span>Auto-start Processing Pipeline After Registration</span>
                  <input
                    type="checkbox"
                    disabled={qualityDisabled}
                    checked={draft.processing.autoStartOnUpload}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        processing: { ...d.processing, autoStartOnUpload: e.target.checked },
                      }))
                    }
                  />
                </label>

                <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <span>Auto-generate Thumbnail Frames When Custom Thumbnail Absent</span>
                  <input
                    type="checkbox"
                    disabled={qualityDisabled}
                    checked={draft.processing.autoGenerateThumbnails}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        processing: { ...d.processing, autoGenerateThumbnails: e.target.checked },
                      }))
                    }
                  />
                </label>

                <div>
                  <p className="font-semibold mb-1.5">Target Rendition Ladder (Never Upscales Source)</p>
                  <div className="grid grid-cols-4 gap-1.5">
                    {ALL_RENDITIONS.map((q) => {
                      const active = draft.processing.targetRenditions.includes(q);
                      return (
                        <button
                          key={q}
                          type="button"
                          disabled={qualityDisabled}
                          onClick={() => {
                            const next = active
                              ? draft.processing.targetRenditions.filter((x) => x !== q)
                              : [...draft.processing.targetRenditions, q];
                            setDraft((d) => ({
                              ...d,
                              processing: {
                                ...d.processing,
                                targetRenditions: next.length ? next : ['360p'],
                              },
                            }));
                          }}
                          className={`min-h-8 rounded-lg font-semibold border ${
                            active
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {q}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-semibold">Max Retry Attempts (1–5)</span>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      disabled={qualityDisabled}
                      value={draft.processing.retryMaxAttempts}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          processing: {
                            ...d.processing,
                            retryMaxAttempts: Math.max(1, Math.min(5, Number(e.target.value) || 3)),
                          },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold">Alert When Failed Jobs ≥</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      disabled={qualityDisabled}
                      value={draft.processing.alertOnFailureCountThreshold}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          processing: {
                            ...d.processing,
                            alertOnFailureCountThreshold: Math.max(1, Number(e.target.value) || 3),
                          },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                </div>
              </section>
            </div>
          )}

          {/* Category 3: 16.5 Quality + 16.6 Streaming */}
          {activeCategory === 'quality_streaming' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
              <section className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Quality &amp; Adaptive Policy (16.5)
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-semibold">Default Quality Policy</span>
                    <select
                      disabled={qualityDisabled}
                      value={draft.quality.defaultQualityPolicy}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          quality: { ...d.quality, defaultQualityPolicy: e.target.value as VideoQualityLabel },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="auto">Auto (Network &amp; Screen Adaptive)</option>
                      {ALL_RENDITIONS.filter((q) => ['360p', '480p', '720p', '1080p'].includes(q)).map((q) => (
                        <option key={q} value={q}>Prefer {q}</option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-semibold">Max Processing Ceiling</span>
                    <select
                      disabled={qualityDisabled}
                      value={draft.quality.maxProcessingResolution}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          quality: {
                            ...d.quality,
                            maxProcessingResolution: e.target.value as '720p' | '1080p' | '1440p' | '2160p',
                          },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="720p">720p</option>
                      <option value="1080p">1080p</option>
                      <option value="1440p">1440p</option>
                      <option value="2160p">2160p (4K)</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-semibold">Mobile Quality Ceiling</span>
                    <select
                      disabled={qualityDisabled}
                      value={draft.quality.mobileQualityCeiling}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          quality: {
                            ...d.quality,
                            mobileQualityCeiling: e.target.value as '360p' | '480p' | '720p' | '1080p',
                          },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="360p">360p (Save Data)</option>
                      <option value="480p">480p (Balanced)</option>
                      <option value="720p">720p (HD Mobile)</option>
                      <option value="1080p">1080p (Full HD)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-semibold">Low-Bandwidth Policy</span>
                    <select
                      disabled={qualityDisabled}
                      value={draft.quality.lowBandwidthPolicy}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          quality: {
                            ...d.quality,
                            lowBandwidthPolicy: e.target.value as 'downgrade_auto' | 'cap_360p' | 'cap_480p',
                          },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="downgrade_auto">Auto-Downgrade on Stalls</option>
                      <option value="cap_360p">Hard Cap 360p on Slow Networks</option>
                      <option value="cap_480p">Hard Cap 480p on Slow Networks</option>
                    </select>
                  </label>
                </div>

                {[
                  ['adaptiveStreamingEnabled', 'Enable Adaptive Bitrate / Quality Switching'] as const,
                  ['allowManualQualitySelection', 'Allow Student Manual Quality Selector'] as const,
                  ['rememberStudentPreferences', 'Remember Student Quality & Speed Preferences'] as const,
                ].map(([field, lbl]) => (
                  <label
                    key={field}
                    className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 cursor-pointer"
                  >
                    <span>{lbl}</span>
                    <input
                      type="checkbox"
                      disabled={qualityDisabled}
                      checked={draft.quality[field]}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          quality: { ...d.quality, [field]: e.target.checked },
                        }))
                      }
                    />
                  </label>
                ))}
              </section>

              <section className="space-y-3 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Streaming &amp; Security Delivery (16.6)
                </h3>

                <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <span>Require HMAC-Signed URLs (?st=...) for Protected Videos</span>
                  <input
                    type="checkbox"
                    disabled={globalDisabled}
                    checked={draft.streaming.requireSignedUrlsForRestricted}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        streaming: { ...d.streaming, requireSignedUrlsForRestricted: e.target.checked },
                      }))
                    }
                  />
                </label>

                <label className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 cursor-pointer">
                  <span>Enable HLS Adaptive Delivery Manifests (When Cloudinary Connected)</span>
                  <input
                    type="checkbox"
                    disabled={globalDisabled}
                    checked={draft.streaming.hlsEnabled}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        streaming: { ...d.streaming, hlsEnabled: e.target.checked },
                      }))
                    }
                  />
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="font-semibold">Signed URL Expiry (Seconds)</span>
                    <input
                      type="number"
                      min={60}
                      max={86400}
                      disabled={globalDisabled}
                      value={draft.streaming.signedStreamTokenTtlSeconds}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          streaming: {
                            ...d.streaming,
                            signedStreamTokenTtlSeconds: Math.max(60, Number(e.target.value) || 900),
                          },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold">HTML5 Preload Policy</span>
                    <select
                      disabled={globalDisabled}
                      value={draft.streaming.preloadMode}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          streaming: { ...d.streaming, preloadMode: e.target.value as 'none' | 'metadata' | 'auto' },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="metadata">metadata (Recommended)</option>
                      <option value="none">none (Minimum Bandwidth)</option>
                      <option value="auto">auto (Pre-buffer)</option>
                    </select>
                  </label>
                </div>

                <label className="block">
                  <span className="font-semibold">Network Recovery Retry Attempts (0–6)</span>
                  <input
                    type="number"
                    min={0}
                    max={6}
                    disabled={globalDisabled}
                    value={draft.streaming.retryNetworkAttempts}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        streaming: {
                          ...d.streaming,
                          retryNetworkAttempts: Math.max(0, Math.min(6, Number(e.target.value) || 3)),
                        },
                      }))
                    }
                    className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>
              </section>
            </div>
          )}

          {/* Category 4: 16.7 Player + 16.8 Thumbnails + 16.9 Subtitles */}
          {activeCategory === 'player_thumbnails_subtitles' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              <section className="space-y-2.5 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Player Controls (16.7)
                </h3>
                <label className="block">
                  <span className="font-semibold">Default Layout</span>
                  <select
                    disabled={qualityDisabled}
                    value={draft.player.defaultLayout}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        player: { ...d.player, defaultLayout: e.target.value as 'standard' | 'theater' },
                      }))
                    }
                    className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="standard">Standard</option>
                    <option value="theater">Theater</option>
                  </select>
                </label>

                <label className="block">
                  <span className="font-semibold">Controls Auto-Hide (ms)</span>
                  <input
                    type="number"
                    min={1000}
                    max={15000}
                    step={500}
                    disabled={qualityDisabled}
                    value={draft.player.autoHideControlsMs}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        player: { ...d.player, autoHideControlsMs: Math.max(1000, Number(e.target.value) || 3000) },
                      }))
                    }
                    className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>

                <div>
                  <p className="font-semibold mb-1">Allowed Playback Speeds</p>
                  <div className="flex flex-wrap gap-1.5">
                    {ALL_SPEEDS.map((sp) => {
                      const on = draft.player.allowedPlaybackSpeeds.includes(sp);
                      return (
                        <button
                          key={sp}
                          type="button"
                          disabled={qualityDisabled}
                          onClick={() => {
                            const next = on
                              ? draft.player.allowedPlaybackSpeeds.filter((x) => x !== sp)
                              : [...draft.player.allowedPlaybackSpeeds, sp].sort((a, b) => a - b);
                            setDraft((d) => ({
                              ...d,
                              player: { ...d.player, allowedPlaybackSpeeds: next.length ? next : [1] },
                            }));
                          }}
                          className={`px-2 py-1 rounded border text-[11px] font-semibold ${
                            on
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {sp}x
                        </button>
                      );
                    })}
                  </div>
                </div>

                {[
                  ['enableFullscreen', 'Enable Fullscreen Mode'] as const,
                  ['enablePictureInPicture', 'Enable Picture-in-Picture (Where Supported)'] as const,
                  ['enableKeyboardShortcuts', 'Enable Desktop Keyboard Shortcuts'] as const,
                  ['enableTouchGestures', 'Enable Mobile Double-Tap Seek Gestures'] as const,
                  ['autoplayNextInPlaylist', 'Autoplay Next Lesson in Playlist'] as const,
                ].map(([field, lbl]) => (
                  <label key={field} className="flex items-center justify-between py-1 cursor-pointer">
                    <span>{lbl}</span>
                    <input
                      type="checkbox"
                      disabled={qualityDisabled}
                      checked={draft.player[field]}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          player: { ...d.player, [field]: e.target.checked },
                        }))
                      }
                    />
                  </label>
                ))}
              </section>

              <section className="space-y-2.5 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Thumbnails (16.8)
                </h3>
                <label className="block">
                  <span className="font-semibold">Aspect Ratio</span>
                  <select
                    disabled={qualityDisabled}
                    value={draft.thumbnails.defaultAspectRatio}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        thumbnails: { ...d.thumbnails, defaultAspectRatio: e.target.value as '16:9' | '4:3' },
                      }))
                    }
                    className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="16:9">16:9 Widescreen</option>
                    <option value="4:3">4:3 Standard</option>
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="font-semibold">Width (px)</span>
                    <input
                      type="number"
                      disabled={qualityDisabled}
                      value={draft.thumbnails.targetWidthPx}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          thumbnails: { ...d.thumbnails, targetWidthPx: Number(e.target.value) || 1280 },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold">Height (px)</span>
                    <input
                      type="number"
                      disabled={qualityDisabled}
                      value={draft.thumbnails.targetHeightPx}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          thumbnails: { ...d.thumbnails, targetHeightPx: Number(e.target.value) || 720 },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                </div>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>Auto-generate from Video Frame</span>
                  <input
                    type="checkbox"
                    disabled={qualityDisabled}
                    checked={draft.thumbnails.autoGenerateFromFrame}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        thumbnails: { ...d.thumbnails, autoGenerateFromFrame: e.target.checked },
                      }))
                    }
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>Allow Thumbnail Replacement</span>
                  <input
                    type="checkbox"
                    disabled={qualityDisabled}
                    checked={draft.thumbnails.allowThumbnailReplacement}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        thumbnails: { ...d.thumbnails, allowThumbnailReplacement: e.target.checked },
                      }))
                    }
                  />
                </label>
              </section>

              <section className="space-y-2.5 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Subtitles &amp; Captions (16.9)
                </h3>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>Enable Subtitles Subsystem</span>
                  <input
                    type="checkbox"
                    disabled={qualityDisabled}
                    checked={draft.subtitles.subtitlesEnabled}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        subtitles: { ...d.subtitles, subtitlesEnabled: e.target.checked },
                      }))
                    }
                  />
                </label>
                <label className="block">
                  <span className="font-semibold">Default Caption Language</span>
                  <select
                    disabled={qualityDisabled}
                    value={draft.subtitles.defaultLanguageCode}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        subtitles: { ...d.subtitles, defaultLanguageCode: e.target.value },
                      }))
                    }
                    className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="en">English (en)</option>
                    <option value="hi">Hindi (hi)</option>
                  </select>
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>Enable Captions by Default</span>
                  <input
                    type="checkbox"
                    disabled={qualityDisabled}
                    checked={draft.subtitles.enableCaptionsByDefault}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        subtitles: { ...d.subtitles, enableCaptionsByDefault: e.target.checked },
                      }))
                    }
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>Allow Editor Role to Upload Captions</span>
                  <input
                    type="checkbox"
                    disabled={qualityDisabled}
                    checked={draft.subtitles.allowEditorSubtitleUpload}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        subtitles: { ...d.subtitles, allowEditorSubtitleUpload: e.target.checked },
                      }))
                    }
                  />
                </label>
                <div className="flex items-center gap-3 pt-1">
                  {(['vtt', 'srt'] as const).map((fmt) => (
                    <label key={fmt} className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={qualityDisabled}
                        checked={draft.subtitles.supportedFormats.includes(fmt)}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? Array.from(new Set([...draft.subtitles.supportedFormats, fmt]))
                            : draft.subtitles.supportedFormats.filter((x) => x !== fmt);
                          setDraft((d) => ({
                            ...d,
                            subtitles: { ...d.subtitles, supportedFormats: next.length ? next : ['vtt'] },
                          }));
                        }}
                      />
                      <span className="uppercase font-mono">.{fmt}</span>
                    </label>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* Category 5: 16.10 Access + 16.11 Publishing + 16.12 Analytics */}
          {activeCategory === 'access_publishing_analytics' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
              <section className="space-y-2.5 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Access Control (16.10)
                </h3>
                {[
                  ['allowPublicCatalogBrowsing', 'Allow Guest Catalog Browsing (Public Videos Only)'] as const,
                  ['enforceStudentOnlyForProtected', 'Require Signed-In Session for Protected Lessons'] as const,
                  ['enforceClassRestrictions', 'Enforce Class 10 / Class 12 Restrictions'] as const,
                  ['enforceStreamRestrictions', 'Enforce Academic Stream Restrictions'] as const,
                  ['enforceSubjectRestrictions', 'Enforce Subject Restrictions'] as const,
                ].map(([field, lbl]) => (
                  <label key={field} className="flex items-center justify-between py-1 cursor-pointer">
                    <span>{lbl}</span>
                    <input
                      type="checkbox"
                      disabled={globalDisabled}
                      checked={draft.access[field]}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          access: { ...d.access, [field]: e.target.checked },
                        }))
                      }
                    />
                  </label>
                ))}
              </section>

              <section className="space-y-2.5 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Publishing Workflow (16.11)
                </h3>
                {[
                  ['requireReviewBeforePublish', 'Require "Ready for Review" Stage Before Publish'] as const,
                  ['allowScheduledPublishingIst', 'Allow IST Scheduled Publishing'] as const,
                  ['showUpcomingCountdownToStudents', 'Show Scheduled Countdown Preview'] as const,
                ].map(([field, lbl]) => (
                  <label key={field} className="flex items-center justify-between py-1 cursor-pointer">
                    <span>{lbl}</span>
                    <input
                      type="checkbox"
                      disabled={globalDisabled}
                      checked={draft.publishing[field]}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          publishing: { ...d.publishing, [field]: e.target.checked },
                        }))
                      }
                    />
                  </label>
                ))}
              </section>

              <section className="space-y-2.5 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Analytics &amp; Telemetry (16.12)
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="font-semibold">View Dedupe (mins)</span>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      disabled={globalDisabled}
                      value={draft.analytics.viewDedupeWindowMinutes}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          analytics: { ...d.analytics, viewDedupeWindowMinutes: Math.max(1, Number(e.target.value) || 30) },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold">Completion (%)</span>
                    <input
                      type="number"
                      min={50}
                      max={100}
                      disabled={globalDisabled}
                      value={draft.analytics.completionThresholdPercent}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          analytics: {
                            ...d.analytics,
                            completionThresholdPercent: Math.max(50, Math.min(100, Number(e.target.value) || 92)),
                          },
                        }))
                      }
                      className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </label>
                </div>
                <label className="block">
                  <span className="font-semibold">Watch Heartbeat Interval (Seconds)</span>
                  <input
                    type="number"
                    min={5}
                    max={120}
                    disabled={globalDisabled}
                    value={draft.analytics.watchHeartbeatIntervalSeconds}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        analytics: {
                          ...d.analytics,
                          watchHeartbeatIntervalSeconds: Math.max(5, Math.min(120, Number(e.target.value) || 10)),
                        },
                      }))
                    }
                    className="mt-1 w-full min-h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </label>
                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span>Track Quality Switches &amp; Buffering</span>
                  <input
                    type="checkbox"
                    disabled={globalDisabled}
                    checked={draft.analytics.trackQualityAndBuffering}
                    onChange={(e) =>
                      setDraft((d) => ({
                        ...d,
                        analytics: { ...d.analytics, trackQualityAndBuffering: e.target.checked },
                      }))
                    }
                  />
                </label>
              </section>
            </div>
          )}
        </div>
      )}

      {/* 2. PERFORMANCE & INTEGRATION HEALTH (16.13 - 16.14) */}
      {subView === 'health' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Performance Monitoring &amp; Integration Verification (16.13 &amp; 16.14)
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Real runtime verification across Cloudinary CDN, video processing, captions, IST scheduler, and signed playback URLs.
                </p>
              </div>
              <Button
                variant="primary"
                size="sm"
                disabled={testingHealth}
                onClick={() => void handleRunLiveHealthCheck()}
              >
                <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${testingHealth ? 'animate-spin' : ''}`} />
                {testingHealth ? 'Running Live Test...' : 'Test Connection & Verify All'}
              </Button>
            </div>

            {health && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                {[
                  ['Health Score', `${health.performance.deliveryHealthScore}/100`],
                  ['Playback Errors', health.performance.totalPlaybackErrors],
                  ['Buffering Events', health.performance.totalBufferingEvents],
                  ['Processing Failures', health.performance.processingFailuresCount],
                  ['Active Upload Sessions', health.performance.activeUploadSessions],
                  [
                    'Avg Processing Time',
                    health.performance.avgJobDurationMs !== null
                      ? `${health.performance.avgJobDurationMs} ms`
                      : 'N/A',
                  ],
                ].map(([k, v]) => (
                  <div key={String(k)} className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                    <p className="text-slate-500 dark:text-slate-400">{k}</p>
                    <p className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                      {v}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                    <th className="p-3 font-semibold">Service / Component</th>
                    <th className="p-3 font-semibold">Status</th>
                    <th className="p-3 font-semibold">Live Diagnostic Detail</th>
                    <th className="p-3 font-semibold">Usage / Rate</th>
                    <th className="p-3 font-semibold">Last Verified</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(health?.services ?? []).map((svc) => (
                    <tr key={svc.id}>
                      <td className="p-3 font-semibold text-slate-900 dark:text-slate-100">
                        {svc.serviceName}
                      </td>
                      <td className="p-3">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold ${
                            svc.status === 'healthy'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : svc.status === 'unconfigured'
                              ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                              : svc.status === 'degraded'
                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                              : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {svc.status === 'healthy' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <AlertCircle className="w-3 h-3" />
                          )}
                          {svc.status}
                        </span>
                      </td>
                      <td className="p-3 text-slate-700 dark:text-slate-300">{svc.message}</td>
                      <td className="p-3 text-slate-600 dark:text-slate-400 tabular-nums">
                        {svc.usageSummary || '—'}
                      </td>
                      <td className="p-3 text-slate-500 tabular-nums">
                        {new Date(svc.lastCheckedAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. AUDIT LOGS VIEWER (15.6) */}
      {subView === 'audit' && permissions.viewAuditLogs && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Video Security &amp; Operations Audit Logs (15.6)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Tamper-safe trail of uploads, edits, publish transitions, deletions, settings changes, webhooks, and rejected permission checks. Secrets and tokens are automatically redacted.
              </p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void loadAuditLogs()} disabled={auditLoading}>
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${auditLoading ? 'animate-spin' : ''}`} />
              Refresh Logs
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <input
              type="search"
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter by email, summary, or ID..."
              className="min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={auditResultFilter}
              onChange={(e) => setAuditResultFilter(e.target.value as typeof auditResultFilter)}
              className="min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Results</option>
              <option value="success">Success</option>
              <option value="rejected">Rejected (403/Validation)</option>
              <option value="failed">Failed</option>
            </select>
            <select
              value={auditActionFilter}
              onChange={(e) => setAuditActionFilter(e.target.value as typeof auditActionFilter)}
              className="min-h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Actions</option>
              <option value="permission_denied">Permission Denied</option>
              <option value="video_uploaded">Video Uploaded</option>
              <option value="video_edited">Video Edited</option>
              <option value="video_published">Video Published</option>
              <option value="video_deleted">Video Deleted</option>
              <option value="system_settings_changed">System Settings Changed</option>
              <option value="storage_settings_changed">Storage Settings Changed</option>
            </select>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl max-h-[460px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="p-2.5 font-semibold">Timestamp</th>
                  <th className="p-2.5 font-semibold">Actor &amp; Role</th>
                  <th className="p-2.5 font-semibold">Action</th>
                  <th className="p-2.5 font-semibold">Result</th>
                  <th className="p-2.5 font-semibold">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-slate-500">
                      No matching audit records recorded yet.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="p-2.5 tabular-nums text-slate-500 whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleString()}
                      </td>
                      <td className="p-2.5 whitespace-nowrap">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {log.adminEmail}
                        </span>{' '}
                        <span className="font-mono text-[10px] text-slate-500">({log.role})</span>
                      </td>
                      <td className="p-2.5 font-mono text-[11px]">{log.action}</td>
                      <td className="p-2.5">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            log.result === 'success'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {log.result}
                        </span>
                      </td>
                      <td className="p-2.5 text-slate-700 dark:text-slate-300">{log.summary}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. ROLE PERMISSIONS MATRIX (15.1) */}
      {subView === 'rbac' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Video &amp; Media RBAC Permissions Matrix (15.1)
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Server routes and Admin controls strictly enforce these role boundaries.
          </p>
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800">
                  <th className="p-2.5 font-semibold">Role</th>
                  <th className="p-2.5 font-semibold">Upload</th>
                  <th className="p-2.5 font-semibold">Edit</th>
                  <th className="p-2.5 font-semibold">Replace</th>
                  <th className="p-2.5 font-semibold">Publish</th>
                  <th className="p-2.5 font-semibold">Delete</th>
                  <th className="p-2.5 font-semibold">Playlists/Img</th>
                  <th className="p-2.5 font-semibold">Quality</th>
                  <th className="p-2.5 font-semibold">Storage/Settings</th>
                  <th className="p-2.5 font-semibold">Analytics/Logs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(ALLOWED_ADMIN_ROLES.filter((r) => r !== 'content_admin') as AdminRole[]).map((role) => {
                  const m = getVideoPermissionsForRole(role);
                  const yn = (ok: boolean) => (ok ? 'Yes' : '—');
                  return (
                    <tr key={role} className={role === permissions.role ? 'bg-blue-50/50 dark:bg-blue-950/30' : ''}>
                      <td className="p-2.5 font-mono font-bold text-slate-900 dark:text-slate-100">{role}</td>
                      <td className="p-2.5">{yn(m.uploadVideos)}</td>
                      <td className="p-2.5">{yn(m.editVideos)}</td>
                      <td className="p-2.5">{yn(m.replaceVideos)}</td>
                      <td className="p-2.5">{yn(m.publishVideos)}</td>
                      <td className="p-2.5">{yn(m.deleteVideos)}</td>
                      <td className="p-2.5">{yn(m.managePlaylists && m.manageImages)}</td>
                      <td className="p-2.5">{yn(m.configureQuality)}</td>
                      <td className="p-2.5">{yn(m.manageStorage || m.manageSystemSettings)}</td>
                      <td className="p-2.5">{m.viewAuditLogs ? 'Full' : 'Analytics'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

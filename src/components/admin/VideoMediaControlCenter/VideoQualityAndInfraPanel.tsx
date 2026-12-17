import { AlertCircle, CheckCircle2, Cloud, Save, Settings2, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import type {
  CloudinaryInfrastructureSnapshot,
  VideoQualityConfig,
  VideoQualityLabel,
} from '../../../shared/types/video.ts';
import { formatBytesCompact, saveAdminVideoQualityConfig } from '../../../services/videoApi.ts';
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

interface VideoQualityAndInfraPanelProps {
  token: string;
  qualityConfig: VideoQualityConfig;
  infrastructure: CloudinaryInfrastructureSnapshot;
  localTrackedBytes: number;
  onRefresh: () => void;
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function VideoQualityAndInfraPanel({
  token,
  qualityConfig,
  infrastructure,
  localTrackedBytes,
  onRefresh,
  onFeedback,
}: VideoQualityAndInfraPanelProps) {
  const [cfg, setCfg] = useState<VideoQualityConfig>(qualityConfig);
  const [saving, setSaving] = useState(false);

  const toggleRendition = (q: Exclude<VideoQualityLabel, 'auto'>) => {
    setCfg((prev) => {
      const exists = prev.targetRenditions.includes(q);
      const next = exists
        ? prev.targetRenditions.filter((x) => x !== q)
        : [...prev.targetRenditions, q];
      return { ...prev, targetRenditions: next.length ? next : ['360p'] };
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await saveAdminVideoQualityConfig(token, cfg);
      onFeedback('Video quality & adaptive streaming policy updated.');
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save quality settings.', true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Real Media Storage & Cloudinary Delivery Status */}
      <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
              <Cloud className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Media Storage & CDN Delivery
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Real-time Cloudinary & backup chunk inspection
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-md border ${
              infrastructure.connected
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            }`}
          >
            {infrastructure.connected ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5" />
            )}
            {infrastructure.connected
              ? 'Cloudinary Connected'
              : infrastructure.configured
              ? 'Connection Failed'
              : 'Unconfigured'}
          </span>
        </div>

        <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-lg">
          {infrastructure.message}
        </p>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
            <p className="text-slate-500 dark:text-slate-400">Cloud / Plan</p>
            <p className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
              {infrastructure.cloudName || 'Not Configured'}
              {infrastructure.planName ? ` · ${infrastructure.planName}` : ''}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
            <p className="text-slate-500 dark:text-slate-400">Tracked Media Size</p>
            <p className="font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {formatBytesCompact(localTrackedBytes)}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
            <p className="text-slate-500 dark:text-slate-400">Cloud Storage Usage</p>
            <p className="font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {infrastructure.storageUsedBytes !== null
                ? `${formatBytesCompact(infrastructure.storageUsedBytes)}${
                    infrastructure.storageLimitBytes
                      ? ` / ${formatBytesCompact(infrastructure.storageLimitBytes)}`
                      : ''
                  }`
                : 'N/A'}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50">
            <p className="text-slate-500 dark:text-slate-400">Cloud Bandwidth</p>
            <p className="font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
              {infrastructure.bandwidthUsedBytes !== null
                ? `${formatBytesCompact(infrastructure.bandwidthUsedBytes)}${
                    infrastructure.bandwidthLimitBytes
                      ? ` / ${formatBytesCompact(infrastructure.bandwidthLimitBytes)}`
                      : ''
                  }`
                : 'N/A'}
            </p>
          </div>
        </div>

        <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1 border-t border-slate-100 dark:border-slate-800 pt-3">
          <p>
            <strong>Adaptive HLS/DASH:</strong>{' '}
            {infrastructure.adaptiveStreamingSupported ? 'Enabled via Cloudinary CDN' : 'Direct Range MP4 fallback'}
          </p>
          <p>
            <strong>Signed Webhook Endpoint:</strong> <code>/api/admin/videos/cloudinary/webhook</code>
          </p>
        </div>
      </div>

      {/* Admin Video Quality Settings */}
      <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Settings2 className="w-5 h-5 text-blue-600" />
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Video Quality & Streaming Configuration
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Controls transcoding targets, adaptive playback, and authentic resolution ceilings.
            </p>
          </div>
        </div>

        <div className="flex items-start gap-2 text-xs text-blue-900 dark:text-blue-200 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-lg p-3">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            <strong>Zero-Upscale Integrity Guarantee:</strong> VidyaSetu never generates or advertises 1080p/720p labels for lower-resolution source uploads. Renditions are capped at the source video height and the max cap below.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="block">
            <span className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Default Student Quality Policy
            </span>
            <select
              value={cfg.defaultQualityPolicy}
              onChange={(e) =>
                setCfg((p) => ({
                  ...p,
                  defaultQualityPolicy: e.target.value as VideoQualityLabel,
                }))
              }
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="auto">Auto (Recommended Adaptive)</option>
              {ALL_RENDITIONS.map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Maximum Processing Resolution
            </span>
            <select
              value={cfg.maxProcessingResolution}
              onChange={(e) =>
                setCfg((p) => ({
                  ...p,
                  maxProcessingResolution: e.target.value as VideoQualityConfig['maxProcessingResolution'],
                }))
              }
              className="w-full min-h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="720p">720p HD</option>
              <option value="1080p">1080p Full HD</option>
              <option value="1440p">1440p QHD</option>
              <option value="2160p">2160p 4K</option>
            </select>
          </label>
        </div>

        <div>
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
            Allowed Generation Renditions
          </span>
          <div className="flex flex-wrap gap-2">
            {ALL_RENDITIONS.map((q) => {
              const checked = cfg.targetRenditions.includes(q);
              return (
                <button
                  key={q}
                  type="button"
                  onClick={() => toggleRendition(q)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    checked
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2">
          {(
            [
              ['adaptiveStreamingEnabled', 'Enable Adaptive Quality Switching (ABR)'],
              ['allowManualQualitySelection', 'Allow Student Manual Quality Selector'],
              ['autoGenerateThumbnails', 'Auto-Generate Video Frame Thumbnails'],
              ['rememberStudentPreferences', 'Remember Student Quality & Speed'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg[key]}
                onChange={(e) => setCfg((p) => ({ ...p, [key]: e.target.checked }))}
                className="w-4 h-4 rounded"
              />
              <span className="font-medium text-slate-700 dark:text-slate-300">{label}</span>
            </label>
          ))}
        </div>

        <div className="pt-2">
          <Button variant="primary" onClick={() => void handleSave()} disabled={saving}>
            <Save className="w-4 h-4 mr-1.5" />
            {saving ? 'Saving Policy...' : 'Save Quality Settings'}
          </Button>
        </div>
      </div>
    </div>
  );
}

import { CheckCircle2, Clock, Cpu, RefreshCw, XCircle } from 'lucide-react';
import type { VideoProcessingJobRecord } from '../../../shared/types/video.ts';
import {
  cancelAdminProcessingJob,
  retryAdminProcessingJob,
} from '../../../services/videoApi.ts';
import { Button } from '../../design-system/Button.tsx';

interface VideoProcessingJobsPanelProps {
  token: string;
  jobs: VideoProcessingJobRecord[];
  onRefresh: () => void;
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function VideoProcessingJobsPanel({
  token,
  jobs,
  onRefresh,
  onFeedback,
}: VideoProcessingJobsPanelProps) {
  const handleRetry = async (jobId: string) => {
    try {
      await retryAdminProcessingJob(token, jobId);
      onFeedback('Processing job retried cleanly.');
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Retry failed.', true);
    }
  };

  const handleCancel = async (jobId: string) => {
    try {
      await cancelAdminProcessingJob(token, jobId);
      onFeedback('Processing job cancelled.');
      onRefresh();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Cancel failed.', true);
    }
  };

  return (
    <div className="space-y-4">
      {jobs.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
          <Cpu className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            No processing jobs recorded yet
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            Every video upload runs validation, thumbnail creation, and authentic rendition compilation with full stage logs here.
          </p>
        </div>
      ) : (
        jobs.map((job) => (
          <div
            key={job.id}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {job.videoTitle}
                  </h4>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-semibold ${
                      job.state === 'ready'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : job.state === 'failed'
                        ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                        : 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    }`}
                  >
                    {job.state}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                  Provider: {job.provider} · Started: {new Date(job.startedAt).toLocaleString()} ·{' '}
                  {job.durationMs !== undefined ? `${job.durationMs} ms` : 'In progress'} · Retries:{' '}
                  {job.retryCount}
                  {job.webhookVerified ? ' · Webhook Verified' : ''}
                </p>
                {job.outputRenditions.length > 0 && (
                  <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">
                    Renditions: <strong>{job.outputRenditions.join(', ')}</strong> · Thumbnail:{' '}
                    {job.thumbnailGenerated ? 'Generated' : 'Manual / Pending'}
                  </p>
                )}
                {job.errorMessage && (
                  <p className="text-xs text-red-600 dark:text-red-400 mt-1 font-medium">
                    {job.errorMessage}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {job.state === 'failed' && (
                  <Button variant="primary" size="sm" onClick={() => void handleRetry(job.id)}>
                    <RefreshCw className="w-3.5 h-3.5 mr-1" />
                    Retry Job
                  </Button>
                )}
                {job.state !== 'ready' && job.state !== 'failed' && (
                  <Button variant="secondary" size="sm" onClick={() => void handleCancel(job.id)}>
                    Cancel
                  </Button>
                )}
              </div>
            </div>

            {/* Pipeline Stage Stepper */}
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {job.stages.map((st) => (
                <div
                  key={st.stage}
                  className={`rounded-lg p-2 border text-[11px] ${
                    st.status === 'completed'
                      ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20'
                      : st.status === 'failed'
                      ? 'border-red-200 dark:border-red-900 bg-red-50/60 dark:bg-red-950/20'
                      : st.status === 'active'
                      ? 'border-blue-300 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-950/20'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 opacity-75'
                  }`}
                >
                  <div className="flex items-center gap-1 font-semibold capitalize">
                    {st.status === 'completed' ? (
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                    ) : st.status === 'failed' ? (
                      <XCircle className="w-3 h-3 text-red-600 shrink-0" />
                    ) : (
                      <Clock className="w-3 h-3 text-slate-500 shrink-0" />
                    )}
                    <span className="truncate">{st.stage.replace(/_/g, ' ')}</span>
                  </div>
                  {st.detail && (
                    <p className="text-[10px] text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                      {st.detail}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

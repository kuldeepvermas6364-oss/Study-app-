/**
 * Personal Owner Control Panel for Vidya AI Admin Manager
 * Manages Personal Admin Access, Emergency Pause/Resume, Immediate Revocation,
 * IST Working Hours, Approval Policies, and Granular Module Permissions.
 */

import { Lock, Pause, Play, RotateCcw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type {
  AiAdminApprovalPolicies,
  AiAdminConfig,
  AiAdminPermissionKey,
  AiAutonomyMode,
} from '../../shared/types/aiAdmin.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

interface AiAdminOwnerControlsProps {
  highContrast: boolean;
  config: AiAdminConfig;
  canConfigure: boolean;
  busy: boolean;
  onUpdateConfig: (patch: Partial<AiAdminConfig>) => Promise<void>;
  onControlAction: (action: 'pause' | 'resume' | 'revoke' | 'restore') => Promise<void>;
}

const PERMISSION_LABELS: Array<{ key: AiAdminPermissionKey; label: string; hint: string }> = [
  { key: 'readDashboard', label: 'Read Dashboard & Analytics', hint: 'Allow AI to inspect real Admin Panel counts and queues.' },
  { key: 'manageMaterials', label: 'Manage Study Materials', hint: 'Analyze uploads, check duplicates, and create draft notes/PDFs.' },
  { key: 'organizeCurriculum', label: 'Organize Classes & Chapters', hint: 'Assign Class 10/12, subject, chapter, and topic metadata.' },
  { key: 'scheduleContent', label: 'Schedule Content Publication', hint: 'Create sequential IST publishing calendars.' },
  { key: 'publishApprovedContent', label: 'Publish Approved Content', hint: 'Publish content once explicit admin approval is granted.' },
  { key: 'manageNotifications', label: 'Manage Notifications', hint: 'Draft, preview, and schedule student notices (with approval gate).' },
  { key: 'editContent', label: 'Edit Drafts & Revisions', hint: 'Improve formatting/titles while storing immutable rollback snapshots.' },
  { key: 'generateReports', label: 'Generate Admin Reports', hint: 'Compile daily intelligence reports and coverage summaries.' },
  { key: 'viewAuditLogs', label: 'View Audit Trail', hint: 'Inspect historical AI & admin actions.' },
  { key: 'manageTasks', label: 'Run Workflows & Tasks', hint: 'Execute autonomous checklists and retry failed jobs.' },
];

const POLICY_LABELS: Array<{ key: keyof AiAdminApprovalPolicies; label: string; hint: string }> = [
  {
    key: 'requireApprovalForPublish',
    label: 'Require Admin Approval Before Publishing',
    hint: 'Recommended ON — content never goes live to students without explicit confirmation.',
  },
  {
    key: 'requireApprovalForNotifications',
    label: 'Require Admin Approval Before Sending Notifications',
    hint: 'Recommended ON — every student notification shows a preview and awaits approval.',
  },
  {
    key: 'requireApprovalForContentEdits',
    label: 'Require Admin Approval for Content Edits',
    hint: 'AI saves a revision snapshot and asks approval before modifying existing materials.',
  },
  {
    key: 'allowAutoScheduleApproved',
    label: 'Allow Automatic IST Scheduling Queueing',
    hint: 'Permit AI to place already-verified drafts into the IST publication calendar.',
  },
  {
    key: 'allowAutoDraftOrganize',
    label: 'Allow Automatic Draft Classification & Tagging',
    hint: 'Low-risk metadata detection, tagging, and duplicate scans run automatically.',
  },
];

export function AiAdminOwnerControls({
  highContrast,
  config,
  canConfigure,
  busy,
  onUpdateConfig,
  onControlAction,
}: AiAdminOwnerControlsProps) {
  const [startIst, setStartIst] = useState(config.workingHoursStartIst);
  const [endIst, setEndIst] = useState(config.workingHoursEndIst);

  const isRevoked = Boolean(config.revokedAt);

  return (
    <div className="space-y-4">
      {!canConfigure && (
        <SurfacePanel highContrast={highContrast} className="border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 p-3 text-xs flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
          <span>
            Read-only view: Only the Platform Owner / Admin with Settings permission can modify Vidya AI Admin permissions or emergency switches.
          </span>
        </SurfacePanel>
      )}

      {/* Top Master Emergency Switchbar */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <span>Personal Admin Access &amp; Emergency Controls</span>
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Vidya AI uses its own authorized administrative identity. Admin passwords, API keys, and auth tokens are never shared with AI models.
            </p>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-mono">
            <span
              className={`px-2 py-1 rounded border font-semibold ${
                isRevoked
                  ? 'border-red-300 text-red-800 bg-red-50 dark:border-red-800 dark:text-red-300 dark:bg-red-950/40'
                  : config.paused
                  ? 'border-amber-300 text-amber-800 bg-amber-50 dark:border-amber-800 dark:text-amber-300 dark:bg-amber-950/40'
                  : config.enabled
                  ? 'border-emerald-300 text-emerald-800 bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:bg-emerald-950/40'
                  : 'border-slate-300 text-slate-700 bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:bg-slate-800'
              }`}
            >
              {isRevoked
                ? 'REVOKED'
                : config.paused
                ? 'PAUSED'
                : config.enabled
                ? 'ACTIVE'
                : 'DISABLED'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant={config.enabled ? 'secondary' : 'primary'}
            disabled={!canConfigure || busy || isRevoked}
            onClick={() => void onUpdateConfig({ enabled: !config.enabled })}
          >
            {config.enabled ? 'Disable AI Admin' : 'Enable AI Admin'}
          </Button>

          {!config.paused ? (
            <Button
              variant="secondary"
              disabled={!canConfigure || busy || isRevoked}
              onClick={() => void onControlAction('pause')}
            >
              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Pause All Automations</span>
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={!canConfigure || busy || isRevoked}
              onClick={() => void onControlAction('resume')}
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Resume Automations</span>
            </Button>
          )}

          {!isRevoked ? (
            <Button
              variant="secondary"
              disabled={!canConfigure || busy}
              onClick={() => void onControlAction('revoke')}
              className="border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Revoke Access Immediately</span>
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={!canConfigure || busy}
              onClick={() => void onControlAction('restore')}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Restore AI Access</span>
            </Button>
          )}
        </div>
      </SurfacePanel>

      {/* Autonomy Mode Selector */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div>
          <h4 className="text-sm font-bold">Execution Autonomy Mode</h4>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Decide whether VIDYA AI executes day-to-day actions immediately or asks for review first. Mode 3 security blocks stay locked in every mode.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
          {(
            [
              {
                id: 'full_auto',
                title: 'Full Auto (Default)',
                desc: 'Videos, Notes, Tests, Curriculum, Alerts & safe settings run immediately with Undo snapshot. Delete & security stay blocked.',
              },
              {
                id: 'balanced_approval',
                title: 'Balanced Approval',
                desc: 'Follows the granular approval checkboxes below for publishing, edits, and student alerts.',
              },
              {
                id: 'strict_review',
                title: 'Strict Review',
                desc: 'Every non-read change creates an approval card before touching live data.',
              },
            ] as Array<{ id: AiAutonomyMode; title: string; desc: string }>
          ).map((mode) => {
            const selected = (config.autonomyMode ?? 'full_auto') === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                disabled={!canConfigure || busy}
                onClick={() => void onUpdateConfig({ autonomyMode: mode.id })}
                className={`p-3 rounded-lg border text-left space-y-1 transition-colors cursor-pointer ${
                  selected
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                }`}
              >
                <div className="font-bold text-slate-900 dark:text-slate-100">{mode.title}</div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {mode.desc}
                </p>
              </button>
            );
          })}
        </div>
      </SurfacePanel>

      {/* IST Working Hours Policy */}
      <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold">Working Hours Window (Asia/Kolkata · IST)</h4>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Optionally restrict background scheduler execution to specific IST hours.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              disabled={!canConfigure || busy}
              checked={config.workingHoursEnabled}
              onChange={(e) => void onUpdateConfig({ workingHoursEnabled: e.target.checked })}
            />
            <span>Enforce IST Hours</span>
          </label>
        </div>

        <div className="flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label htmlFor="ist-start-input" className="block font-semibold mb-1">
              Start Time (IST)
            </label>
            <input
              id="ist-start-input"
              type="time"
              value={startIst}
              disabled={!canConfigure || busy}
              onChange={(e) => setStartIst(e.target.value)}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
            />
          </div>
          <div>
            <label htmlFor="ist-end-input" className="block font-semibold mb-1">
              End Time (IST)
            </label>
            <input
              id="ist-end-input"
              type="time"
              value={endIst}
              disabled={!canConfigure || busy}
              onChange={(e) => setEndIst(e.target.value)}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
            />
          </div>
          <Button
            variant="secondary"
            disabled={!canConfigure || busy}
            onClick={() =>
              void onUpdateConfig({
                workingHoursStartIst: startIst,
                workingHoursEndIst: endIst,
              })
            }
          >
            Save IST Window
          </Button>
        </div>
      </SurfacePanel>

      {/* Granular Permissions Matrix + Approval Policies */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
          <h4 className="text-sm font-bold">Granular AI Admin Permissions</h4>
          <div className="space-y-2.5">
            {PERMISSION_LABELS.map((item) => (
              <label
                key={item.key}
                className="flex items-start justify-between gap-3 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer text-xs"
              >
                <div>
                  <div className="font-semibold">{item.label}</div>
                  <div className="text-slate-600 dark:text-slate-400">{item.hint}</div>
                </div>
                <input
                  type="checkbox"
                  className="mt-0.5"
                  disabled={!canConfigure || busy}
                  checked={Boolean(config.permissions[item.key])}
                  onChange={(e) =>
                    void onUpdateConfig({
                      permissions: {
                        ...config.permissions,
                        [item.key]: e.target.checked,
                      },
                    })
                  }
                />
              </label>
            ))}
          </div>
        </SurfacePanel>

        <div className="space-y-4">
          <SurfacePanel highContrast={highContrast} className="p-4 space-y-3">
            <h4 className="text-sm font-bold">3-Mode Approval Policies</h4>
            <div className="space-y-2.5">
              {POLICY_LABELS.map((pol) => (
                <label
                  key={pol.key}
                  className="flex items-start justify-between gap-3 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer text-xs"
                >
                  <div>
                    <div className="font-semibold">{pol.label}</div>
                    <div className="text-slate-600 dark:text-slate-400">{pol.hint}</div>
                  </div>
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    disabled={!canConfigure || busy}
                    checked={Boolean(config.approvalPolicies[pol.key])}
                    onChange={(e) =>
                      void onUpdateConfig({
                        approvalPolicies: {
                          ...config.approvalPolicies,
                          [pol.key]: e.target.checked,
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </SurfacePanel>

          <SurfacePanel highContrast={highContrast} className="p-4 space-y-2 border-red-200 dark:border-red-900">
            <h4 className="text-sm font-bold text-red-700 dark:text-red-400">
              Mode 3 — Strictly Restricted (Always Blocked for AI)
            </h4>
            <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1 list-disc pl-4">
              <li>Permanent deletion of published curriculum or databases</li>
              <li>Changing admin roles, team permissions, or owner privileges</li>
              <li>Modifying authentication, Firestore security rules, or API secrets</li>
              <li>Exporting or viewing confidential student PII</li>
              <li>Executing irreversible bulk destructive database actions</li>
            </ul>
          </SurfacePanel>
        </div>
      </div>
    </div>
  );
}

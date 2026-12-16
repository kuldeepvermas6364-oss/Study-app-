/**
 * Integration Detail Inspection & Action Runner Drawer
 * Displays honest health, scope grants, non-secret config, module RBAC toggles,
 * sealed write-only config updates, confirmation-gated external actions,
 * Google Drive Picker launch, and Google Maps Exam Center Locator.
 */

import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FolderSearch,
  KeyRound,
  Layers,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  disconnectIntegrationApi,
  executeIntegrationActionApi,
  testIntegrationConnectionApi,
  updateIntegrationConfigApi,
  updateIntegrationPermissionsApi,
} from '../../../services/apiClient.ts';
import { openGoogleDrivePicker, type GooglePickerPickedFile } from '../../../services/googlePickerService.ts';
import { VIDYA_MODULES_LIST } from '../../../shared/domain/integrations.ts';
import type {
  IntegrationActivityLogEntry,
  IntegrationViewModel,
  VidyaModuleId,
} from '../../../shared/types/integrations.ts';
import { Button } from '../../design-system/Button.tsx';
import {
  IntegrationIcon,
  getConnectionStatusMeta,
  getHealthStatusMeta,
} from './IntegrationIcons.tsx';
import { MapsExamCenterLocator } from './MapsExamCenterLocator.tsx';

interface IntegrationDetailDrawerProps {
  token: string;
  integration: IntegrationViewModel;
  logs: IntegrationActivityLogEntry[];
  canEdit: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void>;
  onConnectWorkspace: () => Promise<void>;
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function IntegrationDetailDrawer({
  token,
  integration,
  logs,
  canEdit,
  onClose,
  onRefresh,
  onConnectWorkspace,
  onFeedback,
}: IntegrationDetailDrawerProps) {
  const { definition: def, config } = integration;
  const connMeta = getConnectionStatusMeta(integration.connectionStatus);
  const healthMeta = getHealthStatusMeta(integration.healthStatus);

  const [busy, setBusy] = useState(false);
  const [actionResult, setActionResult] = useState<{
    ok: boolean;
    message: string;
    data?: unknown;
  } | null>(null);

  // Explicit confirmation state for mutating external calls
  const [pendingAction, setPendingAction] = useState<{
    actionId: string;
    label: string;
    description: string;
  } | null>(null);
  const [confirmEmailTo, setConfirmEmailTo] = useState('did78994@gmail.com');
  const [confirmTitleInput, setConfirmTitleInput] = useState(`VidyaSetu ${def.shortName} Update`);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  // Non-secret config + write-only secret input
  const [customResourceId, setCustomResourceId] = useState(config.customSettings.resourceId || '');
  const [customWorkspaceNote, setCustomWorkspaceNote] = useState(config.customSettings.workspaceNote || '');
  const [secretInput, setSecretInput] = useState('');

  // Picker state
  const [pickedFiles, setPickedFiles] = useState<GooglePickerPickedFile[] | null>(null);

  const integrationLogs = logs.filter((l) => l.integrationId === def.id).slice(0, 12);

  const handleToggleGlobal = async () => {
    if (!canEdit) return;
    setBusy(true);
    try {
      await updateIntegrationConfigApi(token, def.id, { enabled: !config.enabled });
      onFeedback(`${def.name} ${!config.enabled ? 'enabled' : 'disabled'} centrally.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to toggle integration.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleModule = async (modId: VidyaModuleId) => {
    if (!canEdit) return;
    setBusy(true);
    try {
      const nextVal = !config.allowedModules[modId];
      await updateIntegrationPermissionsApi(token, def.id, { [modId]: nextVal });
      onFeedback(`${def.shortName} access for ${modId} ${nextVal ? 'allowed' : 'blocked'}.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to update module permission.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setBusy(true);
    try {
      await updateIntegrationConfigApi(token, def.id, {
        customSettings: {
          resourceId: customResourceId.trim(),
          workspaceNote: customWorkspaceNote.trim(),
        },
        ...(secretInput.trim() ? { secretFields: { credentialValue: secretInput.trim() } } : {}),
      });
      setSecretInput('');
      onFeedback(`Saved configuration for ${def.name}. Any secret field was sealed server-side.`);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Unable to save configuration.', true);
    } finally {
      setBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setBusy(true);
    setActionResult(null);
    try {
      const res = await testIntegrationConnectionApi(token, def.id);
      setActionResult({ ok: res.ok, message: res.message, data: res.data });
      onFeedback(res.message, !res.ok);
      await onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Connection test failed.';
      setActionResult({ ok: false, message: msg });
      onFeedback(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const runAction = async (actionId: string, confirmed: boolean) => {
    setBusy(true);
    setActionResult(null);
    try {
      const input: Record<string, unknown> = {};
      if (actionId === 'send_test_email') {
        input.to = confirmEmailTo.trim();
        input.subject = confirmTitleInput.trim() || 'VidyaSetu Admin Notification';
        input.body = 'Verified administrative communication sent via VidyaSetu Integration Center.';
      } else {
        input.folderName = confirmTitleInput.trim();
        input.title = confirmTitleInput.trim();
        input.summary = confirmTitleInput.trim();
      }

      const res = await executeIntegrationActionApi(token, def.id, {
        moduleId: 'admin_panel',
        actionId,
        confirmed,
        input,
      });
      setActionResult({ ok: res.ok, message: res.message, data: res.data });
      onFeedback(res.message, !res.ok);
      setPendingAction(null);
      await onRefresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Action execution failed.';
      setActionResult({ ok: false, message: msg });
      onFeedback(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleAuthorizeWorkspaceInDrawer = async () => {
    setBusy(true);
    setActionResult(null);
    try {
      await onConnectWorkspace();
      setActionResult({
        ok: true,
        message: 'Google Workspace OAuth authorized for this session.',
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Google Workspace OAuth authorization failed.';
      setActionResult({ ok: false, message: msg });
      onFeedback(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleLaunchPicker = async () => {
    setBusy(true);
    try {
      const picked = await openGoogleDrivePicker();
      if (picked && picked.length > 0) {
        setPickedFiles(picked);
        onFeedback(`Selected ${picked.length} Drive file(s) via Google Picker.`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Picker failed.';
      setActionResult({ ok: false, message: msg });
      onFeedback(msg, true);
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    if (!canEdit) return;
    setBusy(true);
    try {
      const res = await disconnectIntegrationApi(token, def.id);
      setConfirmDisconnect(false);
      onFeedback(res.message);
      await onRefresh();
    } catch (err: unknown) {
      onFeedback(err instanceof Error ? err.message : 'Failed to disconnect.', true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${def.name} integration control panel`}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl h-full overflow-y-auto bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-5 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-center text-blue-700 dark:text-blue-400 shrink-0">
              <IntegrationIcon id={def.id} className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
                  {def.name}
                </h2>
                <span className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${connMeta.classes}`}>
                  {connMeta.label}
                </span>
                <span className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${healthMeta.textColor}`}>
                  <span className={`w-2 h-2 rounded-full ${healthMeta.dotColor}`} />
                  {healthMeta.label}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">{def.description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${def.name} details`}
            className="min-h-10 min-w-10 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-900 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Live Telemetry & Enable Toggle */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 bg-slate-50/60 dark:bg-slate-900/40">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {integration.healthMessage}
              </div>
              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Endpoint: {def.apiEndpointHost}
                {config.lastTestedAt ? ` · Last tested: ${new Date(config.lastTestedAt).toLocaleString()}` : ''}
                {typeof config.lastLatencyMs === 'number' ? ` · ${config.lastLatencyMs}ms` : ''}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => void handleTestConnection()}>
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Test Connection</span>
              </Button>
              {canEdit && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleGlobal()}
                  className={`min-h-10 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                    config.enabled
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {config.enabled ? 'Enabled Globally' : 'Disabled (Click to Enable)'}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <span className="text-slate-500 block text-[11px]">Calls (7d)</span>
              <span className="font-display font-bold tabular-nums text-base">
                {integration.executionCountLast7Days}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Total Success</span>
              <span className="font-display font-bold tabular-nums text-base">
                {integration.executionCountTotal}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Errors (7d)</span>
              <span className="font-display font-bold tabular-nums text-base text-red-600 dark:text-red-400">
                {integration.errorCountLast7Days}
              </span>
            </div>
          </div>
        </div>

        {/* Scopes & Authorization */}
        {def.requiredScopes.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <span>OAuth Scopes ({integration.authorizedScopes.length}/{def.requiredScopes.length})</span>
              </h3>
              {integration.missingScopes.length > 0 && def.authType === 'oauth_workspace' && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void handleAuthorizeWorkspaceInDrawer()}
                >
                  {busy ? 'Authorizing...' : 'Authorize Workspace Scopes'}
                </Button>
              )}
            </div>
            <div className="space-y-1.5">
              {def.requiredScopes.map((scope) => {
                const granted = integration.authorizedScopes.includes(scope);
                return (
                  <div
                    key={scope}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-[11px] font-mono"
                  >
                    <span className="truncate">{scope}</span>
                    <span
                      className={`shrink-0 font-sans font-semibold ${
                        granted ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {granted ? 'Granted' : 'Needs Auth'}
                    </span>
                  </div>
                );
              })}
            </div>
            {def.deploymentNotes && (
              <p className="text-[11px] text-slate-600 dark:text-slate-400">{def.deploymentNotes}</p>
            )}
          </div>
        )}

        {/* Google Maps Live Locator OR Google Drive Picker Widget */}
        {def.id === 'google_maps' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
              Interactive Exam Center &amp; Board Office Locator
            </h3>
            <MapsExamCenterLocator token={token} />
          </div>
        )}

        {(def.id === 'google_picker' || def.id === 'google_drive') && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  Interactive Google Drive Picker
                </h3>
                <p className="text-[11px] text-slate-500">
                  Select Drive PDFs/Docs safely using your active in-memory Workspace session.
                </p>
              </div>
              <Button variant="secondary" disabled={busy} onClick={() => void handleLaunchPicker()}>
                <FolderSearch className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Launch Picker</span>
              </Button>
            </div>
            {pickedFiles && pickedFiles.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {pickedFiles.map((f) => (
                  <div
                    key={f.id}
                    className="p-2 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{f.name}</div>
                      <div className="font-mono text-[10px] text-slate-500 truncate">{f.mimeType}</div>
                    </div>
                    <a
                      href={f.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-700 dark:text-blue-400 hover:underline shrink-0 font-semibold"
                    >
                      Open
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Action Runner + Explicit Confirmation Dialog */}
        {def.availableActions.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <span>Live Integration Actions</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {def.availableActions.map((act) => (
                <button
                  key={act.actionId}
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    if (act.mutating) {
                      setPendingAction(act);
                    } else {
                      void runAction(act.actionId, false);
                    }
                  }}
                  className="text-left p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 cursor-pointer space-y-0.5"
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center justify-between gap-1">
                    <span>{act.label}</span>
                    {act.mutating && (
                      <span className="text-[10px] font-mono text-amber-700 dark:text-amber-400">
                        Confirms
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{act.description}</p>
                </button>
              ))}
            </div>

            {pendingAction && (
              <div className="p-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 space-y-2.5 text-xs">
                <div className="font-bold text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Confirm External Action: {pendingAction.label}</span>
                </div>
                <p className="text-amber-900 dark:text-amber-200">{pendingAction.description}</p>
                {pendingAction.actionId === 'send_test_email' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="email"
                      value={confirmEmailTo}
                      onChange={(e) => setConfirmEmailTo(e.target.value)}
                      placeholder="Recipient email"
                      aria-label="Recipient email address"
                      className="px-2.5 py-1.5 rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900"
                    />
                    <input
                      type="text"
                      value={confirmTitleInput}
                      onChange={(e) => setConfirmTitleInput(e.target.value)}
                      placeholder="Email subject"
                      aria-label="Email subject"
                      className="px-2.5 py-1.5 rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                ) : (
                  <input
                    type="text"
                    value={confirmTitleInput}
                    onChange={(e) => setConfirmTitleInput(e.target.value)}
                    placeholder="Title / Summary for external item"
                    aria-label="External action title"
                    className="w-full px-2.5 py-1.5 rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900"
                  />
                )}
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    disabled={busy}
                    onClick={() => void runAction(pendingAction.actionId, true)}
                  >
                    Confirm &amp; Execute
                  </Button>
                  <Button variant="secondary" disabled={busy} onClick={() => setPendingAction(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            )}

            {actionResult && (
              <div
                className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                  actionResult.ok
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30'
                    : 'border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30'
                }`}
              >
                <div className="font-semibold flex items-center gap-1.5">
                  {actionResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                  )}
                  <span>{actionResult.message}</span>
                </div>
                {actionResult.data !== undefined && (
                  <pre className="p-2 rounded bg-white/80 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 overflow-x-auto text-[11px] font-mono max-h-40">
                    {JSON.stringify(actionResult.data, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        )}

        {/* Where It Is Used */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>Where It Is Used in VidyaSetu</span>
          </h3>
          <div className="space-y-1.5">
            {def.moduleUsages.map((u) => (
              <div
                key={`${def.id}-${u.moduleId}`}
                className="flex items-start justify-between gap-2 text-xs p-2 rounded-lg border border-slate-100 dark:border-slate-800/80"
              >
                <div>
                  <span className="font-bold text-slate-900 dark:text-slate-100">{u.moduleLabel}:</span>{' '}
                  <span className="text-slate-600 dark:text-slate-300">{u.purpose}</span>
                </div>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 shrink-0">
                  {u.readOrWrite}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Module-Level Permissions */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>Module-Level Permissions (Backend Enforced)</span>
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {VIDYA_MODULES_LIST.map((mod) => {
              const allowed = Boolean(config.allowedModules[mod.id]);
              return (
                <label
                  key={mod.id}
                  className={`flex items-center justify-between gap-2 p-2 rounded-lg border text-xs ${
                    canEdit ? 'cursor-pointer' : 'opacity-75'
                  } ${
                    allowed
                      ? 'border-blue-200 bg-blue-50/60 dark:border-blue-900 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <span className="font-medium truncate">{mod.label}</span>
                  <input
                    type="checkbox"
                    checked={allowed}
                    disabled={!canEdit || busy}
                    onChange={() => void handleToggleModule(mod.id)}
                  />
                </label>
              );
            })}
          </div>
        </div>

        {/* Non-Secret Config & Sealed Optional Credentials */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>Configuration &amp; Write-Only Credential Seal</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {integration.nonSecretConfigSummary.map((row) => (
              <div
                key={row.label}
                className="p-2 rounded border border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2"
              >
                <span className="text-slate-500">{row.label}</span>
                <span className="font-mono font-semibold truncate">{row.value}</span>
              </div>
            ))}
          </div>

          {canEdit && (
            <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={customResourceId}
                  onChange={(e) => setCustomResourceId(e.target.value)}
                  placeholder="Default Resource / Folder / Sheet / Calendar ID"
                  aria-label="Default non-secret resource ID"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <input
                  type="text"
                  value={customWorkspaceNote}
                  onChange={(e) => setCustomWorkspaceNote(e.target.value)}
                  placeholder="Admin note (non-secret)"
                  aria-label="Admin configuration note"
                  className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  placeholder={
                    config.hasEncryptedSecretConfig
                      ? `Sealed credential active (${config.secretHint}) — enter new to replace`
                      : 'Optional write-only credential (AES-256-GCM sealed server-side)'
                  }
                  aria-label="Write-only encrypted credential"
                  className="flex-1 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <Button type="submit" variant="primary" disabled={busy}>
                  Save Config
                </Button>
              </div>
            </form>
          )}
        </div>

        {/* Recent Integration Activity */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>Recent Redacted Activity ({integrationLogs.length})</span>
          </h3>
          {integrationLogs.length === 0 ? (
            <p className="text-xs text-slate-500">No logged calls for {def.name} yet.</p>
          ) : (
            <div className="space-y-1.5 max-h-44 overflow-y-auto text-xs">
              {integrationLogs.map((l) => (
                <div
                  key={l.id}
                  className="p-2 rounded border border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{l.summary}</div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {l.moduleId} · {l.action} · {l.istTimestamp} · {l.latencyMs}ms
                    </div>
                  </div>
                  <span
                    className={`shrink-0 font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      l.outcome === 'success'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                    }`}
                  >
                    {l.outcome}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Disconnect Footer */}
        {canEdit && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            {!confirmDisconnect ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDisconnect(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Disconnect &amp; Clear Sealed Credentials</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-red-700 dark:text-red-400 font-semibold">
                  Confirm disconnect?
                </span>
                <Button variant="secondary" disabled={busy} onClick={() => void handleDisconnect()}>
                  Confirm Disconnect
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => setConfirmDisconnect(false)}>
                  Cancel
                </Button>
              </div>
            )}
            <Button variant="secondary" onClick={onClose}>
              Done
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Admin Ad Controls Manager Component
 * Provides complete live admin control over all 10 publisher ad units,
 * master global ad switch, and placement area toggles with instant persistence.
 */

import {
  CheckCircle2,
  Globe,
  Layers,
  Power,
  RefreshCw,
  ShieldAlert,
  Sliders,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Tv,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { fetchAdminAdControls, updateAdminAdControls } from '../../services/apiClient.ts';
import {
  ALL_AD_PLACEMENT_KEYS,
  ALL_AD_UNIT_CATALOG,
  AD_PLACEMENT_LABELS,
  createDefaultAdControlsConfig,
  normalizeAdControlsConfig,
  type AdControlsConfig,
  type AdPlacementAreaKey,
  type AdUnitId,
} from '../../shared/domain/ads.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';

interface AdminAdControlsManagerProps {
  highContrast: boolean;
  token: string;
  onFeedback: (msg: string, isError?: boolean) => void;
}

export function AdminAdControlsManager({
  highContrast,
  token,
  onFeedback,
}: AdminAdControlsManagerProps) {
  const [config, setConfig] = useState<AdControlsConfig>(() => createDefaultAdControlsConfig());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadConfig = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetchAdminAdControls(token);
      setConfig(normalizeAdControlsConfig(res));
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to load ad controls configuration.', true);
    } finally {
      setLoading(false);
    }
  }, [token, onFeedback]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleToggleMaster = async () => {
    if (saving) return;
    const nextMaster = !config.masterEnabled;
    setSaving(true);
    try {
      const res = await updateAdminAdControls(token, { masterEnabled: nextMaster });
      setConfig(normalizeAdControlsConfig(res.config));
      onFeedback(res.message || `Master Ads turned ${nextMaster ? 'ON' : 'OFF'}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update master ad switch.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleUnit = async (unitId: AdUnitId) => {
    if (saving) return;
    const currentVal = config.units[unitId] ?? true;
    const nextUnits = { ...config.units, [unitId]: !currentVal };
    setSaving(true);
    try {
      const res = await updateAdminAdControls(token, { units: nextUnits });
      setConfig(normalizeAdControlsConfig(res.config));
      onFeedback(`Ad unit ${unitId} turned ${!currentVal ? 'ON' : 'OFF'}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update ad unit toggle.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePlacement = async (placementKey: AdPlacementAreaKey) => {
    if (saving) return;
    const currentVal = config.placements[placementKey] ?? true;
    const nextPlacements = { ...config.placements, [placementKey]: !currentVal };
    setSaving(true);
    try {
      const res = await updateAdminAdControls(token, { placements: nextPlacements });
      setConfig(normalizeAdControlsConfig(res.config));
      onFeedback(`Placement ${placementKey} turned ${!currentVal ? 'ON' : 'OFF'}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to update placement toggle.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleBulkSetMasterUnits = async (enable: boolean) => {
    if (saving) return;
    const unitsPayload: Partial<Record<AdUnitId, boolean>> = {};
    for (const item of ALL_AD_UNIT_CATALOG) {
      unitsPayload[item.id] = enable;
    }
    setSaving(true);
    try {
      const res = await updateAdminAdControls(token, { units: unitsPayload });
      setConfig(normalizeAdControlsConfig(res.config));
      onFeedback(`All 10 ad units turned ${enable ? 'ON' : 'OFF'}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Failed to bulk update units.', true);
    } finally {
      setSaving(false);
    }
  };

  const activeUnitsCount = Object.values(config.units).filter(Boolean).length;
  const activePlacementsCount = Object.values(config.placements).filter(Boolean).length;

  return (
    <div className="space-y-6">
      {/* Header Banner & Master Switch */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950 flex items-center justify-center text-blue-700 dark:text-blue-400">
                <Sliders className="w-5 h-5" aria-hidden="true" />
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                Live Ad Visibility &amp; Controls Hub
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Control all 10 Adsterra publisher ad units and placement areas instantly from the Admin Panel. Changes sync in real time across the entire student application.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={loading || saving}
              onClick={() => void loadConfig()}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh Status</span>
            </Button>
          </div>
        </div>

        {/* Master Global Switch Card */}
        <div
          className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-4 ${
            config.masterEnabled
              ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30'
              : 'border-rose-300 bg-rose-50/60 dark:border-rose-800 dark:bg-rose-950/30'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-white shadow-sm ${
                config.masterEnabled ? 'bg-emerald-600' : 'bg-rose-600'
              }`}
            >
              <Power className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100">
                  Master Global Advertising Switch
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase font-extrabold ${
                    config.masterEnabled
                      ? 'bg-emerald-200 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-200'
                      : 'bg-rose-200 text-rose-900 dark:bg-rose-900 dark:text-rose-200'
                  }`}
                >
                  {config.masterEnabled ? 'Master ON' : 'Master OFF (All Ads Suppressed)'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {config.masterEnabled
                  ? `Active Units: ${activeUnitsCount}/10 · Active Placements: ${activePlacementsCount}/7`
                  : 'Master switch is currently OFF. All advertisements across the app are fully paused.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleToggleMaster()}
              className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-50 text-white dark:text-slate-900 text-xs font-bold inline-flex items-center gap-2 shadow-sm hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50"
            >
              {config.masterEnabled ? (
                <>
                  <ToggleRight className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                  <span>Turn Master Ads OFF</span>
                </>
              ) : (
                <>
                  <ToggleLeft className="w-5 h-5 text-rose-400" aria-hidden="true" />
                  <span>Turn Master Ads ON</span>
                </>
              )}
            </button>
          </div>
        </div>
      </SurfacePanel>

      {/* 10 Ad Units Individual Control Grid */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Tv className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Publisher Ad Units Control ({activeUnitsCount}/10 Enabled)</span>
            </h3>
            <p className="text-xs text-slate-500">
              Individual ON/OFF switches for all 10 ad units supplied by the publisher.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="secondary" disabled={saving} onClick={() => void handleBulkSetMasterUnits(true)}>
              Enable All 10
            </Button>
            <Button variant="secondary" disabled={saving} onClick={() => void handleBulkSetMasterUnits(false)}>
              Disable All 10
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {ALL_AD_UNIT_CATALOG.map((unit) => {
            const isEnabled = Boolean(config.units[unit.id]);
            return (
              <div
                key={unit.id}
                className={`p-4 rounded-2xl border transition-all space-y-3 ${
                  isEnabled && config.masterEnabled
                    ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-slate-200/60 dark:border-slate-800/60 bg-slate-50/70 dark:bg-slate-950/40 opacity-75'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-blue-700 dark:text-blue-400">
                        {unit.id.toUpperCase()}
                      </span>
                      <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {unit.title}
                      </h4>
                    </div>
                    <p className="text-[11px] font-mono text-slate-500">
                      {unit.formatLabel} · {unit.dimensions}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleToggleUnit(unit.id)}
                    aria-label={`Toggle ${unit.title}`}
                    className="shrink-0 cursor-pointer p-1 text-blue-600 dark:text-blue-400 hover:opacity-80 transition-opacity"
                  >
                    {isEnabled ? (
                      <ToggleRight className="w-8 h-8 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <ToggleLeft className="w-8 h-8 text-slate-400" aria-hidden="true" />
                    )}
                  </button>
                </div>

                <div className="space-y-1 text-xs text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2">
                  <div className="font-mono text-[11px] truncate">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Host:</span> {unit.hostLabel}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Placement:</span> {unit.placementSummary}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </SurfacePanel>

      {/* Placement Area Control Grid */}
      <SurfacePanel highContrast={highContrast} className="space-y-4">
        <div className="space-y-0.5">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>App Placement Area Controls ({activePlacementsCount}/7 Enabled)</span>
          </h3>
          <p className="text-xs text-slate-500">
            Control where ads are permitted to render across the student application.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {ALL_AD_PLACEMENT_KEYS.map((key) => {
            const info = AD_PLACEMENT_LABELS[key];
            const isEnabled = Boolean(config.placements[key]);
            return (
              <div
                key={key}
                className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-4 ${
                  isEnabled && config.masterEnabled
                    ? 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-slate-200/60 dark:border-slate-800/60 bg-slate-50/70 dark:bg-slate-950/40 opacity-75'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {info.label}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {info.description}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleTogglePlacement(key)}
                  aria-label={`Toggle ${info.label}`}
                  className="shrink-0 cursor-pointer p-1"
                >
                  {isEnabled ? (
                    <ToggleRight className="w-8 h-8 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <ToggleLeft className="w-8 h-8 text-slate-400" aria-hidden="true" />
                  )}
                </button>
              </div>
            );
          })}
        </div>

        <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 flex items-start gap-2.5">
          <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            <span className="font-semibold block">Safety Enforcement Note:</span>
            <span>
              Exams, Authentication screens, PDF Reader modal overlays, and Admin Panel views are automatically protected and override all placement settings for student safety.
            </span>
          </div>
        </div>
      </SurfacePanel>
    </div>
  );
}

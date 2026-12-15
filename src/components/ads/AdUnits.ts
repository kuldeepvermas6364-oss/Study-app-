/**
 * Central Ad Unit definitions re-exported from pure domain registry.
 * Preserves all 10 ad units (4 script units, 6 banner units) verbatim.
 */

export {
  BANNER_AD_UNITS,
  BANNER_AD_UNITS as BANNER_ADS,
  SCRIPT_AD_UNITS,
  SCRIPT_AD_UNITS as SCRIPT_ADS,
  type BannerAdDefinition,
  type BannerAdDefinition as BannerAdConfig,
  type BannerUnitId,
  type ScriptAdDefinition,
  type ScriptAdDefinition as ScriptAdConfig,
  type ScriptUnitId,
} from '../../shared/domain/ads.ts';

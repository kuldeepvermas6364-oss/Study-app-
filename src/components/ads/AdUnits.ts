/**
 * Central Ad Unit definitions as requested in Master Prompt.
 * Includes all 10 ad units (4 script units, 6 banner units with keys & dimensions).
 */

export interface BannerAdConfig {
  id: string;
  name: string;
  width: number;
  height: number;
  key: string;
}

export const BANNER_ADS: Record<string, BannerAdConfig> = {
  banner1: {
    id: 'banner1',
    name: 'Banner 1',
    width: 728,
    height: 90,
    key: 'ea4f0d3fc14bc08fd142afdaa26f91f5',
  },
  banner2: {
    id: 'banner2',
    name: 'Banner 2',
    width: 320,
    height: 50,
    key: '54a0efa481158b2b8dc70449a9119615',
  },
  banner3: {
    id: 'banner3',
    name: 'Banner 3',
    width: 160,
    height: 600,
    key: 'f4447724d2a57e670a6e2642d9d20df3',
  },
  banner4: {
    id: 'banner4',
    name: 'Banner 4',
    width: 160,
    height: 300,
    key: 'c16f166f663d72e492f651c241515d64',
  },
  banner5: {
    id: 'banner5',
    name: 'Banner 5',
    width: 300,
    height: 250,
    key: '8186f3ea42480cb80a3fa95ee6e5ca27',
  },
  banner6: {
    id: 'banner6',
    name: 'Banner 6',
    width: 468,
    height: 60,
    key: 'c8efb06a0f4f03ebd1ad63a7401f4f4b',
  },
};

export interface ScriptAdConfig {
  id: string;
  name: string;
  src: string;
  containerId?: string;
  isLink?: boolean;
}

export const SCRIPT_ADS: Record<string, ScriptAdConfig> = {
  script1: {
    id: 'script1',
    name: 'Ad Unit 1',
    src: 'https://abscloud.org/1/42416a4524ae6482b1b5255f43ee6079',
  },
  script2: {
    id: 'script2',
    name: 'Ad Unit 2',
    src: 'https://bauval.org/14/d473b7ff927f46052dc4ec77db74370b',
  },
  script3: {
    id: 'script3',
    name: 'Ad Unit 3',
    src: 'https://araplhn.org/4/73a4e56aa7a8680ad49dc7375168823d',
    isLink: true,
  },
  script4: {
    id: 'script4',
    name: 'Ad Unit 4',
    src: 'https://bauval.org/21/1aa062814ca0d65039a79a7f1157a9b5',
    containerId: 'container-1aa062814ca0d65039a79a7f1157a9b5',
  },
};

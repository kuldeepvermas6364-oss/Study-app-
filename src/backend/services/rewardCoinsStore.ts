/**
 * Server-Side Daily Redeem Coins & Verified Rewarded Ad Store
 *
 * Strictly isolates coin balances, IST daily check-in claims, and reward transactions
 * by verified Firebase Auth UID without modifying frozen Firestore security rules.
 */

import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createSafeId } from '../../shared/domain/adminValidation.ts';
import {
  CLICK_TO_EARN_AD_COINS,
  CLICK_TO_EARN_MIN_VIEW_SECONDS,
  DAILY_CHECKIN_COINS,
  DAILY_CLICK_TO_EARN_AD_CAP,
  DAILY_REWARDED_AD_CAP,
  REWARDED_AD_COINS,
  canClaimDailyCheckin,
  computeCheckinStreak,
  countClickToEarnAdsForIstDate,
  countRewardedAdsForIstDate,
  getIstDateKey,
  getNextIstResetInfo,
  type RewardTransactionRecord,
  type StudentRewardsSummary,
} from '../../shared/domain/rewards.ts';
import {
  firestoreCommitDocument,
  firestoreDeleteDocument,
  firestoreGetDocument,
  getFirebaseConfig,
} from './firestoreRest.ts';
import { recordCacheHit, runSingleFlight } from './quotaTracker.ts';

interface StudentRewardWallet {
  uid: string;
  coinBalance: number;
  totalCoinsEarned: number;
  claimedIstDates: string[];
  usedIdempotencyKeys: string[];
  transactions: RewardTransactionRecord[];
  updatedAt: string;
}

interface PersistedRewardStore {
  walletsByUid: Record<string, StudentRewardWallet>;
}

const DEFAULT_STORE_PATH = path.join(os.tmpdir(), 'vidyasetu-reward-coins-store-v1.json');

let activeStorePath = DEFAULT_STORE_PATH;
let loaded = false;

const state: PersistedRewardStore = {
  walletsByUid: {},
};

function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  try {
    if (fs.existsSync(activeStorePath)) {
      const parsed = JSON.parse(
        fs.readFileSync(activeStorePath, 'utf8')
      ) as Partial<PersistedRewardStore>;
      if (parsed.walletsByUid && typeof parsed.walletsByUid === 'object') {
        state.walletsByUid = parsed.walletsByUid;
      }
    }
  } catch {
    // Keep clean in-memory state if temp file is unreadable
  }
}

function flushToDisk() {
  try {
    fs.writeFileSync(activeStorePath, JSON.stringify(state), 'utf8');
  } catch {
    // Ignore read-only serverless environment write failures
  }
}

const REWARD_SYNC_TTL_MS = 2 * 60 * 1000;
const syncedAtByUid = new Map<string, number>();
const existsRemoteByUid = new Map<string, boolean>();

export function __resetRewardCoinsStoreForTests(customPath?: string) {
  activeStorePath =
    customPath ?? path.join(os.tmpdir(), `vidyasetu-reward-test-${Date.now()}-${Math.random()}.json`);
  loaded = true;
  state.walletsByUid = {};
  syncedAtByUid.clear();
  existsRemoteByUid.clear();
}

function getOrCreateWallet(uid: string): StudentRewardWallet {
  ensureLoaded();
  const existing = state.walletsByUid[uid];
  if (existing) return existing;
  const created: StudentRewardWallet = {
    uid,
    coinBalance: 0,
    totalCoinsEarned: 0,
    claimedIstDates: [],
    usedIdempotencyKeys: [],
    transactions: [],
    updatedAt: new Date().toISOString(),
  };
  state.walletsByUid[uid] = created;
  return created;
}

export function getRewardedVideoProviderConfig(): {
  enabled: boolean;
  signingSecret: string;
  reason: string;
} {
  const flag = process.env.REWARDED_AD_PROVIDER_ENABLED === 'true';
  const secret = (process.env.REWARDED_AD_SIGNING_SECRET || '').trim();
  if (!flag || !secret) {
    return {
      enabled: false,
      signingSecret: '',
      reason:
        'None of the current banner/popunder/native ad units provide verifiable rewarded-video completion callbacks. Coins are only awarded when a verified rewarded-video SDK and server secret (REWARDED_AD_PROVIDER_ENABLED + REWARDED_AD_SIGNING_SECRET) are configured.',
    };
  }
  return {
    enabled: true,
    signingSecret: secret,
    reason: '',
  };
}

export function buildRewardSummaryForWallet(
  wallet: StudentRewardWallet,
  nowMs: number = Date.now()
): StudentRewardsSummary {
  const resetInfo = getNextIstResetInfo(nowMs);
  const claimedToday = wallet.claimedIstDates.includes(resetInfo.currentIstDateKey);
  const streakDays = computeCheckinStreak(wallet.claimedIstDates, resetInfo.currentIstDateKey);
  const rewardedAdsToday = countRewardedAdsForIstDate(
    wallet.transactions,
    resetInfo.currentIstDateKey
  );
  const clickToEarnToday = countClickToEarnAdsForIstDate(
    wallet.transactions,
    resetInfo.currentIstDateKey
  );
  const providerCfg = getRewardedVideoProviderConfig();

  return {
    studentId: wallet.uid,
    coinBalance: wallet.coinBalance,
    totalCoinsEarned: wallet.totalCoinsEarned,
    currentIstDateKey: resetInfo.currentIstDateKey,
    dailyCheckinClaimedToday: claimedToday,
    dailyCheckinStreakDays: streakDays,
    dailyCheckinCoins: DAILY_CHECKIN_COINS,
    rewardedAdsClaimedToday: rewardedAdsToday,
    dailyRewardedAdCap: DAILY_REWARDED_AD_CAP,
    rewardedAdCoinsPerView: REWARDED_AD_COINS,
    rewardedAdsAvailable: providerCfg.enabled,
    rewardedAdsUnavailableReason: providerCfg.reason,
    clickToEarnClaimedToday: clickToEarnToday,
    dailyClickToEarnCap: DAILY_CLICK_TO_EARN_AD_CAP,
    clickToEarnCoinsPerAd: CLICK_TO_EARN_AD_COINS,
    nextEligibleResetIso: resetInfo.nextResetUtcIso,
    countdownLabel: resetInfo.countdownLabel,
    recentTransactions: [...wallet.transactions].slice(0, 25),
  };
}

export function getStudentRewardsSummary(
  uid: string,
  nowMs: number = Date.now()
): StudentRewardsSummary {
  const wallet = getOrCreateWallet(uid);
  return buildRewardSummaryForWallet(wallet, nowMs);
}

export function claimStudentDailyCheckin(
  uid: string,
  nowMs: number = Date.now()
): {
  ok: boolean;
  duplicate: boolean;
  message: string;
  transaction?: RewardTransactionRecord;
  summary: StudentRewardsSummary;
} {
  const wallet = getOrCreateWallet(uid);
  const check = canClaimDailyCheckin(wallet.claimedIstDates, nowMs);
  const idempotencyKey = `daily_checkin:${check.istDateKey}`;

  if (!check.eligible || wallet.usedIdempotencyKeys.includes(idempotencyKey)) {
    const summary = buildRewardSummaryForWallet(wallet, nowMs);
    return {
      ok: false,
      duplicate: true,
      message: `Daily check-in already claimed for ${check.istDateKey} (IST). Next claim opens at 12:00 AM IST.`,
      summary,
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  const tx: RewardTransactionRecord = {
    id: createSafeId('rwd', uid.slice(0, 10)),
    studentId: uid,
    source: 'daily_checkin',
    coins: DAILY_CHECKIN_COINS,
    istDateKey: check.istDateKey,
    description: `Daily Study Check-In (${check.istDateKey} IST)`,
    idempotencyKey,
    createdAt: nowIso,
  };

  wallet.claimedIstDates.push(check.istDateKey);
  wallet.usedIdempotencyKeys.push(idempotencyKey);
  wallet.coinBalance += DAILY_CHECKIN_COINS;
  wallet.totalCoinsEarned += DAILY_CHECKIN_COINS;
  wallet.transactions.unshift(tx);
  if (wallet.transactions.length > 200) {
    wallet.transactions = wallet.transactions.slice(0, 200);
  }
  wallet.updatedAt = nowIso;

  flushToDisk();

  return {
    ok: true,
    duplicate: false,
    message: `Credited +${DAILY_CHECKIN_COINS} coins for your daily check-in!`,
    transaction: tx,
    summary: buildRewardSummaryForWallet(wallet, nowMs),
  };
}

export function verifyAndCreditRewardedAd(
  uid: string,
  payload: {
    rewardToken: string;
    signature: string;
    provider: string;
  },
  nowMs: number = Date.now()
): {
  ok: boolean;
  statusCode: number;
  message: string;
  transaction?: RewardTransactionRecord;
  summary: StudentRewardsSummary;
} {
  const wallet = getOrCreateWallet(uid);
  const providerCfg = getRewardedVideoProviderConfig();

  if (!providerCfg.enabled) {
    return {
      ok: false,
      statusCode: 403,
      message: providerCfg.reason,
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const rewardToken = (payload.rewardToken || '').trim();
  const signature = (payload.signature || '').trim();
  const provider = (payload.provider || '').trim();

  if (!rewardToken || !signature || !provider) {
    return {
      ok: false,
      statusCode: 400,
      message: 'Valid rewardToken, signature, and provider are required.',
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const istDateKey = getIstDateKey(nowMs);
  const claimedToday = countRewardedAdsForIstDate(wallet.transactions, istDateKey);
  if (claimedToday >= DAILY_REWARDED_AD_CAP) {
    return {
      ok: false,
      statusCode: 429,
      message: `Daily rewarded video cap (${DAILY_REWARDED_AD_CAP}) reached for ${istDateKey} (IST).`,
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const idempotencyKey = `rewarded_ad:${provider}:${rewardToken}`;
  if (wallet.usedIdempotencyKeys.includes(idempotencyKey)) {
    return {
      ok: false,
      statusCode: 409,
      message: 'This rewarded ad verification receipt has already been redeemed.',
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const expectedSig = crypto
    .createHmac('sha256', providerCfg.signingSecret)
    .update(`${uid}:${rewardToken}:${provider}`)
    .digest('hex');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return {
      ok: false,
      statusCode: 403,
      message: 'Rewarded ad verification signature is invalid.',
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  const tx: RewardTransactionRecord = {
    id: createSafeId('rwdad', uid.slice(0, 10)),
    studentId: uid,
    source: 'rewarded_ad',
    coins: REWARDED_AD_COINS,
    istDateKey,
    description: `Verified Rewarded Video (${provider})`,
    verificationProvider: provider,
    idempotencyKey,
    createdAt: nowIso,
  };

  wallet.usedIdempotencyKeys.push(idempotencyKey);
  wallet.coinBalance += REWARDED_AD_COINS;
  wallet.totalCoinsEarned += REWARDED_AD_COINS;
  wallet.transactions.unshift(tx);
  wallet.updatedAt = nowIso;

  flushToDisk();

  return {
    ok: true,
    statusCode: 201,
    message: `Credited +${REWARDED_AD_COINS} coins from verified rewarded video.`,
    transaction: tx,
    summary: buildRewardSummaryForWallet(wallet, nowMs),
  };
}

let fallbackEphemeralSigningKey: string | null = null;

function getClickAdSigningKey(): string {
  const fromEnv =
    process.env.REWARDED_AD_SIGNING_SECRET?.trim() ||
    process.env.MY_PERSONAL_AI?.trim() ||
    process.env.GROQ_API_KEY?.trim() ||
    process.env.ADSTERRA_API_KEY?.trim() ||
    getFirebaseConfig()?.apiKey;
  if (fromEnv) {
    return crypto.createHash('sha256').update(`vidyasetu-click-ad:${fromEnv}`).digest('hex');
  }
  if (!fallbackEphemeralSigningKey) {
    fallbackEphemeralSigningKey = crypto.randomBytes(32).toString('hex');
  }
  return fallbackEphemeralSigningKey;
}

export function issueClickToEarnAdSession(
  uid: string,
  nowMs: number = Date.now()
): {
  ok: boolean;
  statusCode: number;
  message: string;
  adSessionToken?: string;
  minViewSeconds: number;
  coinsPerAd: number;
  summary: StudentRewardsSummary;
} {
  const wallet = getOrCreateWallet(uid);
  const istDateKey = getIstDateKey(nowMs);
  const claimedToday = countClickToEarnAdsForIstDate(wallet.transactions, istDateKey);

  if (claimedToday >= DAILY_CLICK_TO_EARN_AD_CAP) {
    return {
      ok: false,
      statusCode: 429,
      message: `Daily Click-to-Earn limit (${DAILY_CLICK_TO_EARN_AD_CAP} ads / ${DAILY_CLICK_TO_EARN_AD_CAP * CLICK_TO_EARN_AD_COINS} coins) reached for ${istDateKey} (IST).`,
      minViewSeconds: CLICK_TO_EARN_MIN_VIEW_SECONDS,
      coinsPerAd: CLICK_TO_EARN_AD_COINS,
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = `${uid}:${nonce}:${nowMs}`;
  const sig = crypto.createHmac('sha256', getClickAdSigningKey()).update(payload).digest('hex');

  return {
    ok: true,
    statusCode: 200,
    message: `Ad session started. View ad for ${CLICK_TO_EARN_MIN_VIEW_SECONDS} seconds to earn +${CLICK_TO_EARN_AD_COINS} coins.`,
    adSessionToken: `${nonce}.${nowMs}.${sig}`,
    minViewSeconds: CLICK_TO_EARN_MIN_VIEW_SECONDS,
    coinsPerAd: CLICK_TO_EARN_AD_COINS,
    summary: buildRewardSummaryForWallet(wallet, nowMs),
  };
}

export function claimClickToEarnAd(
  uid: string,
  payload: { adSessionToken: string },
  nowMs: number = Date.now()
): {
  ok: boolean;
  statusCode: number;
  message: string;
  transaction?: RewardTransactionRecord;
  summary: StudentRewardsSummary;
} {
  const wallet = getOrCreateWallet(uid);
  const token = (payload.adSessionToken || '').trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    return {
      ok: false,
      statusCode: 400,
      message: 'Invalid Click-to-Earn ad session token. Please click "Watch Ad & Earn" again.',
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const [nonce, issuedAtStr, providedSig] = parts;
  const issuedAtMs = Number(issuedAtStr);
  if (!nonce || !Number.isFinite(issuedAtMs) || !providedSig) {
    return {
      ok: false,
      statusCode: 400,
      message: 'Malformed Click-to-Earn ad session token.',
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const expectedSig = crypto
    .createHmac('sha256', getClickAdSigningKey())
    .update(`${uid}:${nonce}:${issuedAtMs}`)
    .digest('hex');

  const sigBuf = Buffer.from(providedSig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return {
      ok: false,
      statusCode: 403,
      message: 'Click-to-Earn ad session verification failed.',
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const elapsedMs = nowMs - issuedAtMs;
  if (elapsedMs < (CLICK_TO_EARN_MIN_VIEW_SECONDS - 0.5) * 1000) {
    const remainingSec = Math.max(
      1,
      Math.ceil((CLICK_TO_EARN_MIN_VIEW_SECONDS * 1000 - Math.max(0, elapsedMs)) / 1000)
    );
    return {
      ok: false,
      statusCode: 400,
      message: `Please view the sponsored ad for ${remainingSec}s more before claiming +${CLICK_TO_EARN_AD_COINS} coins.`,
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  if (elapsedMs > 30 * 60_000) {
    return {
      ok: false,
      statusCode: 400,
      message: 'Ad session expired. Please click the ad link again to earn +3 coins.',
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const istDateKey = getIstDateKey(nowMs);
  const claimedToday = countClickToEarnAdsForIstDate(wallet.transactions, istDateKey);
  if (claimedToday >= DAILY_CLICK_TO_EARN_AD_CAP) {
    return {
      ok: false,
      statusCode: 429,
      message: `Daily Click-to-Earn limit (${DAILY_CLICK_TO_EARN_AD_CAP} ads) reached for ${istDateKey} (IST). Come back after 12:00 AM IST!`,
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const idempotencyKey = `click_ad:${nonce}`;
  if (wallet.usedIdempotencyKeys.includes(idempotencyKey)) {
    return {
      ok: false,
      statusCode: 409,
      message: 'This ad view reward has already been claimed.',
      summary: buildRewardSummaryForWallet(wallet, nowMs),
    };
  }

  const nowIso = new Date(nowMs).toISOString();
  const tx: RewardTransactionRecord = {
    id: createSafeId('rwdclk', uid.slice(0, 10)),
    studentId: uid,
    source: 'click_to_earn_ad',
    coins: CLICK_TO_EARN_AD_COINS,
    istDateKey,
    description: `Click to Earn Ad View (+${CLICK_TO_EARN_AD_COINS} Coins)`,
    verificationProvider: 'reward_center_click_ad',
    idempotencyKey,
    createdAt: nowIso,
  };

  wallet.usedIdempotencyKeys.push(idempotencyKey);
  wallet.coinBalance += CLICK_TO_EARN_AD_COINS;
  wallet.totalCoinsEarned += CLICK_TO_EARN_AD_COINS;
  wallet.transactions.unshift(tx);
  if (wallet.transactions.length > 200) {
    wallet.transactions = wallet.transactions.slice(0, 200);
  }
  wallet.updatedAt = nowIso;

  flushToDisk();

  return {
    ok: true,
    statusCode: 201,
    message: `Credited +${CLICK_TO_EARN_AD_COINS} coins for viewing the ad!`,
    transaction: tx,
    summary: buildRewardSummaryForWallet(wallet, nowMs),
  };
}

function canUseFirestoreRewards(bearerToken?: string): bearerToken is string {
  return Boolean(bearerToken && getFirebaseConfig());
}

function normalizeWallet(uid: string, raw?: Partial<StudentRewardWallet> | null): StudentRewardWallet {
  const coinBalance = Math.max(0, Math.round(Number(raw?.coinBalance) || 0));
  const totalCoinsEarned = Math.max(coinBalance, Math.round(Number(raw?.totalCoinsEarned) || coinBalance));
  return {
    uid,
    coinBalance,
    totalCoinsEarned,
    claimedIstDates: Array.isArray(raw?.claimedIstDates)
      ? raw.claimedIstDates.filter((d): d is string => typeof d === 'string').slice(-4000)
      : [],
    usedIdempotencyKeys: Array.isArray(raw?.usedIdempotencyKeys)
      ? raw.usedIdempotencyKeys.filter((k): k is string => typeof k === 'string').slice(-4000)
      : [],
    transactions: Array.isArray(raw?.transactions) ? raw.transactions.slice(0, 200) : [],
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

async function hydrateWalletFromFirestore(
  uid: string,
  bearerToken?: string,
  options?: { force?: boolean }
): Promise<{ wallet: StudentRewardWallet; existsRemote: boolean }> {
  ensureLoaded();
  if (!canUseFirestoreRewards(bearerToken)) {
    return { wallet: getOrCreateWallet(uid), existsRemote: false };
  }
  const syncedAt = syncedAtByUid.get(uid) ?? 0;
  if (!options?.force && syncedAt > 0 && Date.now() - syncedAt < REWARD_SYNC_TTL_MS && existsRemoteByUid.has(uid)) {
    recordCacheHit('student_rewards', 1);
    return {
      wallet: getOrCreateWallet(uid),
      existsRemote: Boolean(existsRemoteByUid.get(uid)),
    };
  }

  return runSingleFlight(`rwd:${uid}`, async () => {
    try {
      const remote = await firestoreGetDocument<StudentRewardWallet>('student_rewards', uid, bearerToken);
      syncedAtByUid.set(uid, Date.now());
      existsRemoteByUid.set(uid, Boolean(remote));
      if (remote) {
        const normalized = normalizeWallet(uid, remote);
        state.walletsByUid[uid] = normalized;
        flushToDisk();
        return { wallet: normalized, existsRemote: true };
      }
    } catch {
      // Fall back to in-memory cache if transient network issue
    }
    return { wallet: getOrCreateWallet(uid), existsRemote: Boolean(existsRemoteByUid.get(uid)) };
  });
}

async function persistWalletToFirestore(
  wallet: StudentRewardWallet,
  existsRemote: boolean,
  bearerToken: string
): Promise<void> {
  const payload: Record<string, unknown> = {
    uid: wallet.uid,
    coinBalance: Math.max(0, Math.round(wallet.coinBalance)),
    totalCoinsEarned: Math.max(Math.round(wallet.coinBalance), Math.round(wallet.totalCoinsEarned)),
    claimedIstDates: wallet.claimedIstDates.slice(-4000),
    usedIdempotencyKeys: wallet.usedIdempotencyKeys.slice(-4000),
    transactions: wallet.transactions.slice(0, 200),
  };
  try {
    await firestoreCommitDocument({
      collectionName: 'student_rewards',
      docId: wallet.uid,
      isCreate: !existsRemote,
      includeUpdatedAtServerTime: true,
      bearerToken,
      data: payload,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('409') || msg.includes('ALREADY_EXISTS') || msg.includes('FAILED_PRECONDITION')) {
      await firestoreCommitDocument({
        collectionName: 'student_rewards',
        docId: wallet.uid,
        isCreate: existsRemote,
        includeUpdatedAtServerTime: true,
        bearerToken,
        data: payload,
      });
    } else {
      throw err;
    }
  }
  existsRemoteByUid.set(wallet.uid, true);
  syncedAtByUid.set(wallet.uid, Date.now());
}

export async function getStudentRewardsSummaryAsync(
  uid: string,
  bearerToken?: string,
  nowMs: number = Date.now()
): Promise<StudentRewardsSummary> {
  const { wallet } = await hydrateWalletFromFirestore(uid, bearerToken);
  return buildRewardSummaryForWallet(wallet, nowMs);
}

export async function claimStudentDailyCheckinAsync(
  uid: string,
  bearerToken?: string,
  nowMs: number = Date.now()
): Promise<ReturnType<typeof claimStudentDailyCheckin>> {
  const { existsRemote } = await hydrateWalletFromFirestore(uid, bearerToken);
  const result = claimStudentDailyCheckin(uid, nowMs);
  if (result.ok && canUseFirestoreRewards(bearerToken)) {
    const wallet = getOrCreateWallet(uid);
    await persistWalletToFirestore(wallet, existsRemote, bearerToken);
  }
  return result;
}

export async function verifyAndCreditRewardedAdAsync(
  uid: string,
  payload: Parameters<typeof verifyAndCreditRewardedAd>[1],
  bearerToken?: string,
  nowMs: number = Date.now()
): Promise<ReturnType<typeof verifyAndCreditRewardedAd>> {
  const { existsRemote } = await hydrateWalletFromFirestore(uid, bearerToken);
  const result = verifyAndCreditRewardedAd(uid, payload, nowMs);
  if (result.ok && canUseFirestoreRewards(bearerToken)) {
    const wallet = getOrCreateWallet(uid);
    await persistWalletToFirestore(wallet, existsRemote, bearerToken);
  }
  return result;
}

export async function issueClickToEarnAdSessionAsync(
  uid: string,
  bearerToken?: string,
  nowMs: number = Date.now()
): Promise<ReturnType<typeof issueClickToEarnAdSession>> {
  await hydrateWalletFromFirestore(uid, bearerToken);
  return issueClickToEarnAdSession(uid, nowMs);
}

export async function claimClickToEarnAdAsync(
  uid: string,
  payload: Parameters<typeof claimClickToEarnAd>[1],
  bearerToken?: string,
  nowMs: number = Date.now()
): Promise<ReturnType<typeof claimClickToEarnAd>> {
  const { existsRemote } = await hydrateWalletFromFirestore(uid, bearerToken);
  const result = claimClickToEarnAd(uid, payload, nowMs);
  if (result.ok && canUseFirestoreRewards(bearerToken)) {
    const wallet = getOrCreateWallet(uid);
    await persistWalletToFirestore(wallet, existsRemote, bearerToken);
  }
  return result;
}

export async function deleteStudentRewardsAsync(
  uid: string,
  bearerToken?: string
): Promise<void> {
  ensureLoaded();
  delete state.walletsByUid[uid];
  syncedAtByUid.delete(uid);
  existsRemoteByUid.delete(uid);
  flushToDisk();
  if (!canUseFirestoreRewards(bearerToken)) return;
  await firestoreDeleteDocument('student_rewards', uid, bearerToken).catch(() => undefined);
}

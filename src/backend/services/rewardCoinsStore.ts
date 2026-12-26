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
  DAILY_CHECKIN_COINS,
  DAILY_REWARDED_AD_CAP,
  REWARDED_AD_COINS,
  canClaimDailyCheckin,
  computeCheckinStreak,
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

export function __resetRewardCoinsStoreForTests(customPath?: string) {
  activeStorePath =
    customPath ?? path.join(os.tmpdir(), `vidyasetu-reward-test-${Date.now()}-${Math.random()}.json`);
  loaded = true;
  state.walletsByUid = {};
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
  bearerToken?: string
): Promise<{ wallet: StudentRewardWallet; existsRemote: boolean }> {
  ensureLoaded();
  if (!canUseFirestoreRewards(bearerToken)) {
    return { wallet: getOrCreateWallet(uid), existsRemote: false };
  }
  try {
    const remote = await firestoreGetDocument<StudentRewardWallet>('student_rewards', uid, bearerToken);
    if (remote) {
      const normalized = normalizeWallet(uid, remote);
      state.walletsByUid[uid] = normalized;
      flushToDisk();
      return { wallet: normalized, existsRemote: true };
    }
  } catch {
    // Fall back to in-memory cache if transient network issue
  }
  return { wallet: getOrCreateWallet(uid), existsRemote: false };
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

export async function deleteStudentRewardsAsync(
  uid: string,
  bearerToken?: string
): Promise<void> {
  ensureLoaded();
  delete state.walletsByUid[uid];
  flushToDisk();
  if (!canUseFirestoreRewards(bearerToken)) return;
  await firestoreDeleteDocument('student_rewards', uid, bearerToken).catch(() => undefined);
}

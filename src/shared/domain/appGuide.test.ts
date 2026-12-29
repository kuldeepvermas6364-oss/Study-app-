import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APP_GUIDE_STEPS,
  APP_GUIDE_STORAGE_KEY,
  APP_GUIDE_WELCOME_PROMPT,
  clampGuideStepIndex,
  getGuideStepById,
  getNextGuideStepIndex,
  getPrevGuideStepIndex,
  hasSeenAppGuide,
  markAppGuideSeen,
  resetAppGuideSeen,
  shouldShowGuideGreeting,
  shouldShowGuideLauncher,
  type StorageLike,
} from './appGuide.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function createThrowingStorage(): StorageLike {
  return {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
    removeItem: () => {
      throw new Error('blocked');
    },
  };
}

test('APP_GUIDE_STEPS provides unique, well-formed feature highlights', () => {
  assert.ok(APP_GUIDE_STEPS.length >= 6);
  const seenIds = new Set<string>();
  for (const step of APP_GUIDE_STEPS) {
    assert.ok(!seenIds.has(step.id), `duplicate step id ${step.id}`);
    seenIds.add(step.id);
    assert.ok(step.tabLabel.trim().length > 0);
    assert.ok(step.title.trim().length > 0);
    assert.ok(step.pitch.trim().length > 0);
    assert.ok(step.spokenText.trim().length > 0);
    assert.ok(step.bestFor.trim().length > 0);
    assert.ok(step.highlights.length >= 2);
    for (const h of step.highlights) {
      assert.ok(h.trim().length > 0);
    }
  }
  assert.ok(APP_GUIDE_WELCOME_PROMPT.title.length > 0);
  assert.ok(APP_GUIDE_WELCOME_PROMPT.primaryCta.length > 0);
});

test('localStorage seen helpers persist and reset safely', () => {
  const storage = createMemoryStorage();
  assert.equal(hasSeenAppGuide(storage), false);

  markAppGuideSeen(storage);
  assert.equal(storage.getItem(APP_GUIDE_STORAGE_KEY), '1');
  assert.equal(hasSeenAppGuide(storage), true);

  resetAppGuideSeen(storage);
  assert.equal(hasSeenAppGuide(storage), false);
});

test('localStorage helpers degrade gracefully when storage throws or is missing', () => {
  const throwing = createThrowingStorage();
  assert.equal(hasSeenAppGuide(throwing), false);
  assert.doesNotThrow(() => markAppGuideSeen(throwing));
  assert.doesNotThrow(() => resetAppGuideSeen(throwing));
  assert.equal(hasSeenAppGuide(null), false);
});

test('shouldShowGuideLauncher hides launcher on admin and active exam screens', () => {
  assert.equal(shouldShowGuideLauncher('landing', false), true);
  assert.equal(shouldShowGuideLauncher('normal', false), true);
  assert.equal(shouldShowGuideLauncher('pyq', false), true);
  assert.equal(shouldShowGuideLauncher('audio', false), true);
  assert.equal(shouldShowGuideLauncher('admin', false), false);
  assert.equal(shouldShowGuideLauncher('admin-login', false), false);
  assert.equal(shouldShowGuideLauncher('normal', true), false);
  assert.equal(shouldShowGuideLauncher('landing', true), false);
});

test('shouldShowGuideGreeting only greets first-time visitors on landing when idle', () => {
  assert.equal(
    shouldShowGuideGreeting({
      currentView: 'landing',
      isExamRunning: false,
      alreadySeen: false,
      dismissedThisSession: false,
      guideOpen: false,
    }),
    true
  );
  assert.equal(
    shouldShowGuideGreeting({
      currentView: 'landing',
      isExamRunning: false,
      alreadySeen: true,
      dismissedThisSession: false,
      guideOpen: false,
    }),
    false
  );
  assert.equal(
    shouldShowGuideGreeting({
      currentView: 'landing',
      isExamRunning: false,
      alreadySeen: false,
      dismissedThisSession: true,
      guideOpen: false,
    }),
    false
  );
  assert.equal(
    shouldShowGuideGreeting({
      currentView: 'landing',
      isExamRunning: false,
      alreadySeen: false,
      dismissedThisSession: false,
      guideOpen: true,
    }),
    false
  );
  assert.equal(
    shouldShowGuideGreeting({
      currentView: 'privacy-policy',
      isExamRunning: false,
      alreadySeen: false,
      dismissedThisSession: false,
      guideOpen: false,
    }),
    false
  );
  assert.equal(
    shouldShowGuideGreeting({
      currentView: 'landing',
      isExamRunning: true,
      alreadySeen: false,
      dismissedThisSession: false,
      guideOpen: false,
    }),
    false
  );
});

test('step index navigation clamps safely within bounds', () => {
  assert.equal(clampGuideStepIndex(-5), 0);
  assert.equal(clampGuideStepIndex(999), APP_GUIDE_STEPS.length - 1);
  assert.equal(clampGuideStepIndex(Number.NaN), 0);
  assert.equal(getPrevGuideStepIndex(0), 0);
  assert.equal(getNextGuideStepIndex(APP_GUIDE_STEPS.length - 1), APP_GUIDE_STEPS.length - 1);
  assert.equal(getNextGuideStepIndex(0), 1);
  assert.equal(getPrevGuideStepIndex(2), 1);
  assert.equal(getGuideStepById('pyq_search')?.action?.kind, 'view');
});

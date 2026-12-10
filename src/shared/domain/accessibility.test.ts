import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampPlaybackSpeed,
  createDefaultAccessibilityPreferences,
  setAudioInterruptionPolicy,
  setAutoNextLesson,
  setQuietLearningMode,
  setReducedMotion,
  setTextScale,
  setThemeMode,
  setTtsEnabled,
  setVoiceNavigationEnabled,
} from './accessibility.ts';

test('turning off built-in voice navigation never disables OS screen reader compatibility', () => {
  const initial = createDefaultAccessibilityPreferences();
  assert.equal(initial.voiceNavigationEnabled, true);
  assert.equal(initial.osScreenReaderCompatibilityActive, true);
  assert.equal(initial.autoNextLesson, false);

  const disabledVoice = setVoiceNavigationEnabled(initial, false);
  assert.equal(disabledVoice.voiceNavigationEnabled, false);
  assert.equal(disabledVoice.osScreenReaderCompatibilityActive, true);
});

test('all accessibility settings update cleanly without mutating OS compatibility', () => {
  const initial = createDefaultAccessibilityPreferences();
  const dark = setThemeMode(initial, 'dark');
  assert.equal(dark.theme, 'dark');

  const large = setTextScale(dark, 'xlarge');
  assert.equal(large.textScale, 'xlarge');

  const reduced = setReducedMotion(large, 'reduce');
  assert.equal(reduced.reducedMotion, 'reduce');

  const noTts = setTtsEnabled(reduced, false);
  assert.equal(noTts.ttsEnabled, false);

  const autoNext = setAutoNextLesson(noTts, true);
  assert.equal(autoNext.autoNextLesson, true);

  const policy = setAudioInterruptionPolicy(autoNext, 'pause_for_voice_command');
  assert.equal(policy.audioInterruptionPolicy, 'pause_for_voice_command');
  assert.equal(policy.osScreenReaderCompatibilityActive, true);

  const quiet = setQuietLearningMode(policy, true);
  assert.equal(quiet.quietLearningMode, true);
  assert.equal(quiet.suppressNonCriticalAnnouncementsDuringAudio, true);
  assert.equal(quiet.osScreenReaderCompatibilityActive, true);

  assert.equal(clampPlaybackSpeed(0.2), 0.75);
  assert.equal(clampPlaybackSpeed(1.48), 1.5);
  assert.equal(clampPlaybackSpeed(3.0), 2);
});


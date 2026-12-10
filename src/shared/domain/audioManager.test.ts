import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialAudioState,
  handleTrackEnded,
  pauseAudio,
  repeatCurrentAudio,
  resumeAudio,
  shouldAllowLiveAnnouncement,
  startAudioTrack,
  stepNextAudio,
  stepPreviousAudio,
  stopAudio,
  stopVoiceCommandListening,
  transitionToVoiceCommandListening,
  type AudioTrackDescriptor,
} from './audioManager.ts';

const SAMPLE_QUEUE: AudioTrackDescriptor[] = [
  {
    id: 'track-1',
    title: 'Accessibility Reading Guide — Page 1',
    subjectLabel: 'Platform Reading Format',
    chapterLabel: 'Orientation',
    topicLabel: 'Headings & Formulas',
    textContent: 'Page one text.',
    estimatedDurationSeconds: 45,
  },
  {
    id: 'track-2',
    title: 'Accessibility Reading Guide — Page 2',
    subjectLabel: 'Platform Reading Format',
    chapterLabel: 'Orientation',
    topicLabel: 'Diagram Descriptions',
    textContent: 'Page two text.',
    estimatedDurationSeconds: 40,
  },
];

test('single coordinated manager switches tracks cleanly without concurrent streams', () => {
  const init = createInitialAudioState({ queue: SAMPLE_QUEUE });
  const playingFirst = startAudioTrack(init, 'track-1');
  assert.equal(playingFirst.status, 'playing');
  assert.equal(playingFirst.activeTrackId, 'track-1');

  const playingSecond = startAudioTrack(playingFirst, 'track-2');
  assert.equal(playingSecond.status, 'playing');
  assert.equal(playingSecond.activeTrackId, 'track-2');
  assert.equal(playingSecond.activeIndex, 1);
  assert.equal(playingSecond.positionSeconds, 0);
});

test('never autoplays next lesson unless autoNextLesson is explicitly enabled', () => {
  const init = createInitialAudioState({ queue: SAMPLE_QUEUE, autoNextLesson: false });
  const playing = startAudioTrack(init, 'track-1');
  const endedWithoutAuto = handleTrackEnded(playing);
  assert.equal(endedWithoutAuto.status, 'stopped');
  assert.equal(endedWithoutAuto.activeTrackId, 'track-1');

  const playingAuto = { ...playing, autoNextLesson: true };
  const endedWithAuto = handleTrackEnded(playingAuto);
  assert.equal(endedWithAuto.status, 'playing');
  assert.equal(endedWithAuto.activeTrackId, 'track-2');
});

test('suppresses non-critical announcements while lesson audio is playing', () => {
  const init = createInitialAudioState({ queue: SAMPLE_QUEUE });
  const playing = startAudioTrack(init, 'track-1');

  assert.equal(shouldAllowLiveAnnouncement(playing, 'navigation'), false);
  assert.equal(shouldAllowLiveAnnouncement(playing, 'playback'), true);
  assert.equal(shouldAllowLiveAnnouncement(playing, 'critical'), true);

  const paused = pauseAudio(playing);
  assert.equal(shouldAllowLiveAnnouncement(paused, 'navigation'), true);
});

test('transitioning to voice command listening pauses active lesson audio cleanly', () => {
  const init = createInitialAudioState({ queue: SAMPLE_QUEUE });
  const playing = { ...startAudioTrack(init, 'track-1'), positionSeconds: 18 };

  const listening = transitionToVoiceCommandListening(playing, true);
  assert.equal(listening.status, 'paused');
  assert.equal(listening.positionSeconds, 18);
  assert.equal(listening.voiceListeningState, 'listening');

  const stoppedListening = stopVoiceCommandListening(listening, true);
  assert.equal(stoppedListening.voiceListeningState, 'standby');

  const resumed = resumeAudio(stoppedListening);
  assert.equal(resumed.status, 'playing');
  assert.equal(resumed.positionSeconds, 18);
});

test('supports repeat, previous, next, and stop controls', () => {
  const init = createInitialAudioState({ queue: SAMPLE_QUEUE });
  const playing = startAudioTrack(init, 'track-1');
  const next = stepNextAudio(playing);
  assert.equal(next.activeTrackId, 'track-2');

  const prev = stepPreviousAudio(next);
  assert.equal(prev.activeTrackId, 'track-1');

  const repeated = repeatCurrentAudio({ ...prev, positionSeconds: 22 });
  assert.equal(repeated.status, 'playing');
  assert.equal(repeated.positionSeconds, 0);

  const stopped = stopAudio(repeated);
  assert.equal(stopped.status, 'stopped');
  assert.equal(stopped.positionSeconds, 0);
});

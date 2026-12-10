import {
  Headphones,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  fetchCurriculumContent,
  fetchPyqRecords,
  type CurriculumContentResponse,
  type PyqRecordsResponse,
} from '../../services/apiClient.ts';
import {
  ALLOWED_PLAYBACK_SPEEDS,
  clampPlaybackSpeed,
  setVoiceNavigationEnabled,
} from '../../shared/domain/accessibility.ts';
import {
  getActiveTrack,
  type AudioTrackDescriptor,
  type CoordinatedAudioState,
} from '../../shared/domain/audioManager.ts';
import {
  parseVoiceCommand,
  SUPPORTED_VOICE_COMMAND_EXAMPLES,
} from '../../shared/domain/voiceCommands.ts';
import type {
  AccessibilityPreferences,
  ParsedVoiceCommand,
  PlaybackSpeed,
  StudentSectionId,
} from '../../shared/types/accessibility.ts';
import type { ClassLevel } from '../../shared/types/academic.ts';
import { Button } from '../design-system/Button.tsx';
import { SurfacePanel } from '../design-system/Card.tsx';
import type { AppViewRoute } from '../layout/TopBar.tsx';
import { NotesReader } from '../student/NotesReader.tsx';
import { PracticeTestsSection } from '../student/PracticeTestsSection.tsx';
import { SettingsPanel } from '../student/SettingsPanel.tsx';
import { StudentProfilePanel } from '../student/StudentProfilePanel.tsx';
import { StudentSectionNav } from '../student/StudentSectionNav.tsx';

interface AudioLearningDashboardProps {
  prefs: AccessibilityPreferences;
  highContrast: boolean;
  selectedClass: ClassLevel;
  selectedBoardId: string;
  selectedStreamId: string;
  activeSection: StudentSectionId;
  audioState: CoordinatedAudioState;
  onSelectClass: (level: ClassLevel) => void;
  onSelectBoard: (boardId: string) => void;
  onSelectStream: (streamId: string) => void;
  onSelectSection: (section: StudentSectionId) => void;
  onUpdatePrefs: (next: AccessibilityPreferences) => void;
  onReplaceQueue: (tracks: AudioTrackDescriptor[]) => void;
  onStartAudio: (id: string, title?: string, text?: string, audioUrl?: string) => void;
  onPauseAudio: () => void;
  onResumeAudio: () => void;
  onStopAudio: () => void;
  onRepeatAudio: () => void;
  onNextAudio: () => void;
  onPreviousAudio: () => void;
  onStartVoiceListening: () => void;
  onStopVoiceListening: () => void;
  onAnnounce: (msg: string, priority?: 'critical' | 'playback' | 'navigation') => void;
  onNavigate: (view: AppViewRoute) => void;
}

export function AudioLearningDashboard({
  prefs,
  highContrast,
  selectedClass,
  selectedBoardId,
  selectedStreamId,
  activeSection,
  audioState,
  onSelectClass,
  onSelectBoard,
  onSelectStream,
  onSelectSection,
  onUpdatePrefs,
  onReplaceQueue,
  onStartAudio,
  onPauseAudio,
  onResumeAudio,
  onStopAudio,
  onRepeatAudio,
  onNextAudio,
  onPreviousAudio,
  onStartVoiceListening,
  onStopVoiceListening,
  onAnnounce,
}: AudioLearningDashboardProps) {
  const [contentState, setContentState] = useState<CurriculumContentResponse | null>(null);
  const [pyqState, setPyqState] = useState<PyqRecordsResponse | null>(null);
  const [commandInput, setCommandInput] = useState('');
  const [lastCommandResult, setLastCommandResult] = useState<ParsedVoiceCommand | null>(null);
  const [micPermissionMessage, setMicPermissionMessage] = useState<string>(
    'Microphone is idle. Listening activates only when you press Start Voice Command Input.'
  );

  useEffect(() => {
    let active = true;
    Promise.all([
      fetchCurriculumContent(selectedBoardId, selectedClass, selectedStreamId),
      fetchPyqRecords(selectedBoardId, selectedClass),
    ])
      .then(([curr, pyq]) => {
        if (!active) return;
        setContentState(curr);
        setPyqState(pyq);

        const dynamicTracks: AudioTrackDescriptor[] = [
          ...curr.audioLessons.map((a) => {
            const sub = curr.subjects.find((s) => s.id === a.subjectId);
            const ch = curr.chapters.find((c) => c.id === a.chapterId);
            return {
              id: a.id,
              title: a.title,
              subjectLabel: sub?.name ?? 'Curriculum Audio',
              chapterLabel: ch ? `Chapter ${ch.chapterNumber}: ${ch.title}` : 'Audio Lesson',
              topicLabel: a.languageCode,
              textContent: a.transcriptText || a.description || a.title,
              audioUrl: a.audioAssetId ? `/api/files/${encodeURIComponent(a.audioAssetId)}` : undefined,
              estimatedDurationSeconds: a.durationSeconds || 90,
            };
          }),
          ...curr.notes
            .filter((n) => Boolean(n.contentMarkdown?.trim()))
            .map((n) => {
              const sub = curr.subjects.find((s) => s.id === n.subjectId);
              const ch = curr.chapters.find((c) => c.id === n.chapterId);
              return {
                id: `note-${n.id}`,
                title: `Note: ${n.title}`,
                subjectLabel: sub?.name ?? 'Study Note',
                chapterLabel: ch ? `Chapter ${ch.chapterNumber}: ${ch.title}` : 'Chapter Note',
                topicLabel: n.language ?? 'English',
                textContent: `${n.title}. ${n.contentMarkdown}`,
                estimatedDurationSeconds: Math.max(
                  30,
                  Math.round(n.contentMarkdown.split(/\s+/).length / 2.2)
                ),
              };
            }),
        ];
        if (dynamicTracks.length > 0) {
          onReplaceQueue(dynamicTracks);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedBoardId, selectedClass, selectedStreamId, onReplaceQueue]);

  const activeTrack = getActiveTrack(audioState);
  const progressPct =
    activeTrack && activeTrack.estimatedDurationSeconds > 0
      ? Math.min(
          100,
          Math.round((audioState.positionSeconds / activeTrack.estimatedDurationSeconds) * 100)
        )
      : 0;

  const handleToggleVoiceNav = () => {
    const nextEnabled = !prefs.voiceNavigationEnabled;
    if (!nextEnabled) {
      onStopVoiceListening();
    }
    onUpdatePrefs(setVoiceNavigationEnabled(prefs, nextEnabled));
    onAnnounce(
      nextEnabled
        ? 'Built-in voice navigation turned ON. OS screen reader compatibility remains active.'
        : 'Built-in voice navigation turned OFF. Android TalkBack and screen reader support remain fully active.',
      'navigation'
    );
  };

  const handleExplicitMicRequest = async () => {
    if (!prefs.voiceNavigationEnabled) return;
    if (audioState.voiceListeningState === 'listening') {
      onStopVoiceListening();
      setMicPermissionMessage('Stopped voice command listening.');
      onAnnounce('Stopped voice command listening.', 'playback');
      return;
    }

    onStartVoiceListening();

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
        setMicPermissionMessage(
          'Microphone permission granted. Voice command input is active—press Stop Listening or submit a command below.'
        );
        onAnnounce('Voice command input active. Educational playback paused cleanly.', 'playback');
      } catch {
        onStopVoiceListening();
        setMicPermissionMessage(
          'Microphone permission was denied or unavailable. Use the accessible keyboard command input below.'
        );
        onAnnounce(
          'Microphone unavailable. Use the keyboard voice command input.',
          'critical'
        );
      }
    } else {
      onStopVoiceListening();
      setMicPermissionMessage(
        'Browser microphone capture is unavailable in this environment. Use the accessible command input below.'
      );
    }
  };

  const executeCommandText = (rawCommand: string) => {
    const parsed = parseVoiceCommand(rawCommand);
    setLastCommandResult(parsed);

    if (parsed.intent === 'OPEN_CLASS' && parsed.targetClassLevel) {
      onSelectClass(parsed.targetClassLevel);
    } else if (parsed.intent === 'OPEN_SECTION' && parsed.targetSection) {
      onSelectSection(parsed.targetSection);
    } else if (parsed.intent === 'STOP_READING') {
      onStopAudio();
    } else if (parsed.intent === 'NEXT_QUESTION') {
      onNextAudio();
    } else if (parsed.intent === 'REPEAT_QUESTION') {
      onRepeatAudio();
    } else if (parsed.intent === 'GO_BACK') {
      onSelectSection('home');
    }

    onStopVoiceListening();
    onAnnounce(parsed.spokenFeedback, 'playback');
  };

  const handleCommandSubmit = (e: FormEvent) => {
    e.preventDefault();
    executeCommandText(commandInput);
    setCommandInput('');
  };

  const handleSpeedChange = (speed: PlaybackSpeed) => {
    const clamped = clampPlaybackSpeed(speed);
    onUpdatePrefs({ ...prefs, readingSpeed: clamped });
    onAnnounce(`Reading speed set to ${clamped}x.`, 'playback');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="space-y-1">
        <p className="text-xs font-mono text-teal-700 dark:text-teal-400">
          Audio Learning Mode · Class {selectedClass} · Distraction-Free Interface
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-slate-50">
          Voice &amp; Audio Learning Workspace
        </h1>
      </div>

      <StudentSectionNav
        activeSection={activeSection}
        onSelectSection={(sec) => {
          onSelectSection(sec);
          onAnnounce(`Opened ${sec} section.`, 'navigation');
        }}
        accentTone="teal"
      />

      {activeSection === 'profile' ? (
        <StudentProfilePanel
          highContrast={highContrast}
          currentMode="audio"
          selectedClass={selectedClass}
          selectedBoardId={selectedBoardId}
          selectedStreamId={selectedStreamId}
          onSyncClass={onSelectClass}
          onSyncBoard={onSelectBoard}
          onSyncStream={onSelectStream}
          onAnnounce={onAnnounce}
        />
      ) : activeSection === 'notes' ? (
        <NotesReader
          highContrast={highContrast}
          ttsEnabled={prefs.ttsEnabled}
          audioStatus={audioState.status}
          activeAudioId={audioState.activeTrackId}
          publishedNotes={contentState?.notes ?? []}
          chapters={contentState?.chapters ?? []}
          subjects={contentState?.subjects ?? []}
          onStartAudio={(id, title, text) => onStartAudio(id, title, text)}
          onPauseAudio={onPauseAudio}
          onStopAudio={onStopAudio}
          onAnnounce={onAnnounce}
        />
      ) : activeSection === 'practice' ? (
        <PracticeTestsSection
          highContrast={highContrast}
          mode="audio"
          ttsEnabled={prefs.ttsEnabled}
          audioStatus={audioState.status}
          tests={contentState?.mockTests ?? []}
          subjects={contentState?.subjects ?? []}
          chapters={contentState?.chapters ?? []}
          topics={contentState?.topics ?? []}
          selectedBoardId={selectedBoardId}
          selectedClass={selectedClass}
          selectedStreamId={selectedStreamId}
          onStartAudio={(id, title, text) => onStartAudio(id, title, text)}
          onPauseAudio={onPauseAudio}
          onStopAudio={onStopAudio}
          onOpenProfile={() => onSelectSection('profile')}
          onAnnounce={onAnnounce}
        />
      ) : activeSection === 'settings' ? (
        <SettingsPanel
          prefs={prefs}
          highContrast={highContrast}
          onUpdatePrefs={onUpdatePrefs}
          onAnnounce={onAnnounce}
        />
      ) : (
        <>
          <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="audio-player-heading" className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="space-y-1">
                <p className="text-xs font-mono text-teal-700 dark:text-teal-400">
                  Single Coordinated Audio Manager · Auto-Next: {prefs.autoNextLesson ? 'ON' : 'OFF'}
                </p>
                <h2 id="audio-player-heading" className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                  {activeTrack?.title ?? 'No Audio Lesson Loaded'}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Subject: {activeTrack?.subjectLabel ?? 'Platform Orientation'} · Chapter:{' '}
                  {activeTrack?.chapterLabel ?? 'Chapter 1'} · Topic:{' '}
                  {activeTrack?.topicLabel ?? 'General'}
                </p>
              </div>
              <Headphones className="w-6 h-6 text-teal-700 dark:text-teal-400 shrink-0" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Audio Playback Status: <strong className="capitalize">{audioState.status}</strong>
                </span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  Reading Progress: {progressPct}% ({audioState.positionSeconds}s /{' '}
                  {activeTrack?.estimatedDurationSeconds ?? 0}s)
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Audio lesson reading progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progressPct}
                className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"
              >
                <div
                  className="h-full bg-teal-700 dark:bg-teal-400 transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <Button variant="secondary" onClick={onPreviousAudio} aria-label="Previous audio item">
                <SkipBack className="w-4 h-4" aria-hidden="true" />
                <span>Previous</span>
              </Button>

              {audioState.status === 'playing' ? (
                <Button variant="audio" onClick={onPauseAudio} aria-label="Pause audio playback">
                  <Pause className="w-4 h-4" aria-hidden="true" />
                  <span>Pause</span>
                </Button>
              ) : audioState.status === 'paused' ? (
                <Button variant="audio" onClick={onResumeAudio} aria-label="Resume audio playback">
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>Resume</span>
                </Button>
              ) : (
                <Button
                  variant="audio"
                  onClick={() =>
                    activeTrack &&
                    onStartAudio(
                      activeTrack.id,
                      activeTrack.title,
                      activeTrack.textContent,
                      activeTrack.audioUrl
                    )
                  }
                  aria-label="Play active audio item"
                >
                  <Play className="w-4 h-4" aria-hidden="true" />
                  <span>Play</span>
                </Button>
              )}

              <Button variant="secondary" onClick={onRepeatAudio} aria-label="Repeat active audio item">
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>Repeat</span>
              </Button>

              <Button variant="secondary" onClick={onStopAudio} aria-label="Stop audio playback">
                <Square className="w-4 h-4" aria-hidden="true" />
                <span>Stop</span>
              </Button>

              <Button variant="secondary" onClick={onNextAudio} aria-label="Next audio item">
                <span>Next</span>
                <SkipForward className="w-4 h-4" aria-hidden="true" />
              </Button>

              <Button variant="secondary" onClick={() => onSelectSection('settings')}>
                <Volume2 className="w-4 h-4" aria-hidden="true" />
                <span>Audio Settings</span>
              </Button>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">Playback Speed</span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {prefs.readingSpeed}x
                </span>
              </div>
              <div role="group" aria-label="Audio playback speed options" className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {ALLOWED_PLAYBACK_SPEEDS.map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => handleSpeedChange(spd)}
                    aria-pressed={prefs.readingSpeed === spd}
                    className={`min-h-11 px-2 py-2 rounded-lg text-xs font-mono tabular-nums cursor-pointer ${
                      prefs.readingSpeed === spd
                        ? 'bg-teal-700 text-white dark:bg-teal-400 dark:text-slate-950 font-semibold'
                        : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          </SurfacePanel>

          {/* Available Audio Tracks & Verified PYQs Queue */}
          {(audioState.queue.length > 0 || (pyqState?.questions.length ?? 0) > 0) && (
            <SurfacePanel highContrast={highContrast} className="space-y-4">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Available Audio Lessons &amp; Notes ({audioState.queue.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {audioState.queue.map((track) => {
                  const selected = audioState.activeTrackId === track.id;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() =>
                        onStartAudio(track.id, track.title, track.textContent, track.audioUrl)
                      }
                      className={`text-left rounded-lg border p-3.5 transition-colors cursor-pointer ${
                        selected
                          ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/40 dark:border-teal-400'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {track.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        {track.subjectLabel} · {track.chapterLabel}
                      </p>
                    </button>
                  );
                })}
              </div>
            </SurfacePanel>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="voice-nav-policy-heading" className="lg:col-span-5 space-y-4">
              <h2
                id="voice-nav-policy-heading"
                className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100"
              >
                Voice Command Control &amp; Screen Reader Safety
              </h2>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Voice command listening never runs silently in the background. Turning off Voice
                Navigation never disables Android TalkBack, VoiceOver, NVDA, or JAWS.
              </p>
              <p className="text-xs font-mono text-slate-700 dark:text-slate-300">
                Voice Nav: {prefs.voiceNavigationEnabled ? 'ON' : 'OFF'} · OS Screen Reader: ACTIVE
              </p>

              <div className="flex flex-col gap-2.5 pt-2">
                <Button
                  variant={prefs.voiceNavigationEnabled ? 'audio' : 'secondary'}
                  onClick={handleToggleVoiceNav}
                  aria-pressed={prefs.voiceNavigationEnabled}
                  fullWidth
                >
                  {prefs.voiceNavigationEnabled ? (
                    <>
                      <Mic className="w-4 h-4" aria-hidden="true" />
                      <span>Voice Navigation: ON</span>
                    </>
                  ) : (
                    <>
                      <MicOff className="w-4 h-4" aria-hidden="true" />
                      <span>Voice Navigation: OFF</span>
                    </>
                  )}
                </Button>

                <Button
                  variant="secondary"
                  disabled={!prefs.voiceNavigationEnabled}
                  onClick={handleExplicitMicRequest}
                  aria-pressed={audioState.voiceListeningState === 'listening'}
                  fullWidth
                >
                  <Mic className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {audioState.voiceListeningState === 'listening'
                      ? 'Stop Voice Command Listening'
                      : 'Start Voice Command Input (Pauses Lesson)'}
                  </span>
                </Button>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-300" role="status">
                {micPermissionMessage}
              </p>
            </SurfacePanel>

            <SurfacePanel highContrast={highContrast} as="section" ariaLabelledBy="voice-commands-heading" className="lg:col-span-7 space-y-5">
              <div className="space-y-1">
                <h2 id="voice-commands-heading" className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Voice &amp; Keyboard Command Console
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Navigate sections, switch between Class 10 and Class 12, or control reading playback.
                </p>
              </div>

              <form onSubmit={handleCommandSubmit} className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <label
                    htmlFor="voice-command-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Voice command input
                  </label>
                  <input
                    id="voice-command-input"
                    type="text"
                    value={commandInput}
                    onChange={(e) => setCommandInput(e.target.value)}
                    placeholder='Try "Open Class 12" or "Open Notes"'
                    disabled={!prefs.voiceNavigationEnabled}
                    className="w-full min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-50"
                  />
                </div>
                <Button type="submit" variant="audio" disabled={!prefs.voiceNavigationEnabled}>
                  Execute Command
                </Button>
              </form>

              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                  Quick Voice Command Intents
                </p>
                <div className="flex flex-wrap gap-2">
                  {SUPPORTED_VOICE_COMMAND_EXAMPLES.map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => executeCommandText(cmd)}
                      className="min-h-11 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                    >
                      &ldquo;{cmd}&rdquo;
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-1">
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  Command Readout
                </p>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {lastCommandResult
                    ? `${lastCommandResult.intent}: ${lastCommandResult.spokenFeedback}`
                    : 'Ready. Enter or select a command to test accessible navigation.'}
                </p>
              </div>
            </SurfacePanel>
          </div>
        </>
      )}
    </div>
  );
}

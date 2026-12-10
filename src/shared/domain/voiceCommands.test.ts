import assert from 'node:assert/strict';
import test from 'node:test';
import { parseVoiceCommand } from './voiceCommands.ts';

test('parses class navigation commands for Class 10 and Class 12', () => {
  const c12 = parseVoiceCommand('Open Class 12.');
  assert.equal(c12.intent, 'OPEN_CLASS');
  assert.equal(c12.targetClassLevel, 12);

  const c10 = parseVoiceCommand('open class 10');
  assert.equal(c10.intent, 'OPEN_CLASS');
  assert.equal(c10.targetClassLevel, 10);

  const c9 = parseVoiceCommand('Open Class 9');
  assert.equal(c9.intent, 'UNKNOWN');
});

test('parses predictable 8-section student navigation commands', () => {
  const notes = parseVoiceCommand('Open Notes');
  assert.equal(notes.intent, 'OPEN_SECTION');
  assert.equal(notes.targetSection, 'notes');

  const pyq = parseVoiceCommand('Go to PYQ');
  assert.equal(pyq.intent, 'OPEN_SECTION');
  assert.equal(pyq.targetSection, 'pyq');

  const settings = parseVoiceCommand('Open Settings');
  assert.equal(settings.intent, 'OPEN_SECTION');
  assert.equal(settings.targetSection, 'settings');
});

test('parses subject, chapter, and PYQ navigation commands', () => {
  const subject = parseVoiceCommand('Open Physics');
  assert.equal(subject.intent, 'OPEN_SUBJECT');
  assert.equal(subject.targetSubjectName, 'Physics');

  const chapter = parseVoiceCommand('Read Chapter 1');
  assert.equal(chapter.intent, 'READ_CHAPTER');
  assert.equal(chapter.targetChapterNumber, 1);

  assert.equal(parseVoiceCommand('Next question').intent, 'NEXT_QUESTION');
  assert.equal(parseVoiceCommand('Repeat this question').intent, 'REPEAT_QUESTION');
  assert.equal(parseVoiceCommand('Read the answer').intent, 'READ_ANSWER');
  assert.equal(parseVoiceCommand('Go back').intent, 'GO_BACK');
  assert.equal(parseVoiceCommand('Stop reading').intent, 'STOP_READING');
});

test('parses all Audio Learning dashboard tabs and context-aware Next/Previous commands', () => {
  const pdfTab = parseVoiceCommand('Open PDF');
  assert.equal(pdfTab.intent, 'OPEN_AUDIO_TAB');
  assert.equal(pdfTab.targetAudioTab, 'pdfs');

  const plannerTab = parseVoiceCommand('Open Study Planner');
  assert.equal(plannerTab.intent, 'OPEN_AUDIO_TAB');
  assert.equal(plannerTab.targetAudioTab, 'planner');

  const bookmarksTab = parseVoiceCommand('Open Bookmarks');
  assert.equal(bookmarksTab.intent, 'OPEN_AUDIO_TAB');
  assert.equal(bookmarksTab.targetAudioTab, 'bookmarks');

  const historyTab = parseVoiceCommand('Open Learning History');
  assert.equal(historyTab.intent, 'OPEN_AUDIO_TAB');
  assert.equal(historyTab.targetAudioTab, 'history');

  assert.equal(parseVoiceCommand('next', 'pdf').intent, 'NEXT_PAGE');
  assert.equal(parseVoiceCommand('previous', 'pdf').intent, 'PREVIOUS_PAGE');
  assert.equal(parseVoiceCommand('next', 'chapters').intent, 'NEXT_CHAPTER');
  assert.equal(parseVoiceCommand('previous', 'chapters').intent, 'PREVIOUS_CHAPTER');
  assert.equal(parseVoiceCommand('next', 'practice').intent, 'NEXT_QUESTION');
});

test('parses playback speed, answer selection, and confirmation-gated actions', () => {
  const faster = parseVoiceCommand('Increase speed');
  assert.equal(faster.intent, 'CHANGE_SPEED');
  assert.equal(faster.speedDelta, 'faster');

  const exactSpeed = parseVoiceCommand('Set speed to 1.5x');
  assert.equal(exactSpeed.intent, 'CHANGE_SPEED');
  assert.equal(exactSpeed.targetSpeed, 1.5);

  const optionB = parseVoiceCommand('Option B', 'practice');
  assert.equal(optionB.intent, 'SELECT_ANSWER');
  assert.equal(optionB.targetOptionIndex, 1);

  const submitGate = parseVoiceCommand('Submit test', 'tests');
  assert.equal(submitGate.intent, 'CONFIRM_ACTION');
  assert.equal(submitGate.requiresConfirmation, true);
  assert.equal(submitGate.pendingActionKey, 'submit_test');

  const deleteGate = parseVoiceCommand('Delete bookmark', 'bookmarks');
  assert.equal(deleteGate.requiresConfirmation, true);
  assert.equal(deleteGate.pendingActionKey, 'delete_saved_item');

  const aiTeacherTab = parseVoiceCommand('Open AI Teacher');
  assert.equal(aiTeacherTab.intent, 'OPEN_SECTION');
  assert.equal(aiTeacherTab.targetSection, 'ai_teacher');
  assert.equal(aiTeacherTab.targetAudioTab, 'ai_teacher');

  const scannerTab = parseVoiceCommand('Open Scanner');
  assert.equal(scannerTab.intent, 'OPEN_SECTION');
  assert.equal(scannerTab.targetSection, 'scanner');
  assert.equal(scannerTab.targetAudioTab, 'scanner');

  const notifTab = parseVoiceCommand('Open Notifications');
  assert.equal(notifTab.intent, 'OPEN_SECTION');
  assert.equal(notifTab.targetSection, 'notifications');
  assert.equal(notifTab.targetAudioTab, 'notifications');

  const examAlertsTab = parseVoiceCommand('Open Exam Alerts');
  assert.equal(examAlertsTab.intent, 'OPEN_SECTION');
  assert.equal(examAlertsTab.targetSection, 'notifications');
  assert.equal(examAlertsTab.targetAudioTab, 'notifications');
});


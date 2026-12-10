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

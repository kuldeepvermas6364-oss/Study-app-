import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clampFloatingPosition,
  clampTimerMinutes,
  formatTimerClock,
  listAnnotatedPages,
  normalizeCropRect,
} from './pdfStudyTools.ts';

test('formatTimerClock formats seconds into zero-padded mm:ss', () => {
  assert.equal(formatTimerClock(1500), '25:00');
  assert.equal(formatTimerClock(65), '01:05');
  assert.equal(formatTimerClock(0), '00:00');
  assert.equal(formatTimerClock(-10), '00:00');
});

test('clampTimerMinutes bounds custom timer values safely', () => {
  assert.equal(clampTimerMinutes(0, 25), 1);
  assert.equal(clampTimerMinutes(240, 25), 180);
  assert.equal(clampTimerMinutes(45.4, 25), 45);
  assert.equal(clampTimerMinutes(Number.NaN, 25), 25);
});

test('clampFloatingPosition keeps draggable mini-timer inside viewport bounds', () => {
  assert.deepEqual(clampFloatingPosition({ x: -50, y: 10 }, 390, 844), { x: 12, y: 64 });
  assert.deepEqual(clampFloatingPosition({ x: 999, y: 999 }, 390, 844), { x: 202, y: 784 });
});

test('normalizeCropRect handles reverse drags and clamps to canvas size', () => {
  assert.deepEqual(normalizeCropRect(200, 180, 40, 60, 300, 400), {
    x: 40,
    y: 60,
    width: 160,
    height: 120,
  });
  assert.deepEqual(normalizeCropRect(-20, -10, 500, 600, 300, 400), {
    x: 0,
    y: 0,
    width: 300,
    height: 400,
  });
});

test('listAnnotatedPages returns non-empty notes sorted by page number', () => {
  const list = listAnnotatedPages({
    7: { pageNumber: 7, text: 'Important formula', updatedAt: '2026-01-01' },
    2: { pageNumber: 2, text: '   ', updatedAt: '2026-01-01' },
    3: { pageNumber: 3, text: 'Check derivation', updatedAt: '2026-01-01' },
  });
  assert.deepEqual(
    list.map((n) => n.pageNumber),
    [3, 7]
  );
});

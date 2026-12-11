import test from 'node:test';
import assert from 'node:assert/strict';
import { daysUntil, getLotCountdown } from './dates.js';

test('lot countdown starts at eight days and keeps a full circular meter', () => {
  const now = new Date(2026, 9, 15, 12);
  const countdown = getLotCountdown({ dueDate: '2026-10-23' }, now);
  assert.equal(countdown.daysRemaining, 8);
  assert.equal(countdown.daysElapsed, 0);
  assert.equal(countdown.progress, 1);
});

test('lot countdown decreases by elapsed calendar days and empties at the due date', () => {
  const now = new Date(2026, 9, 15, 12);
  const countdown = getLotCountdown({ dueDate: '2026-10-18' }, now);
  assert.equal(countdown.daysRemaining, 3);
  assert.equal(countdown.daysElapsed, 5);
  assert.equal(countdown.progress, 3 / 8);
});

test('expired lot countdown remains empty and reports overdue days', () => {
  const now = new Date(2026, 9, 15, 12);
  const countdown = getLotCountdown({ dueDate: '2026-10-12' }, now);
  assert.equal(countdown.daysRemaining, -3);
  assert.equal(countdown.daysElapsed, 8);
  assert.equal(countdown.progress, 0);
  assert.equal(daysUntil('2026-10-15', now), 0);
});

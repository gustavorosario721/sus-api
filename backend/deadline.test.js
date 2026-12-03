import test from 'node:test';
import assert from 'node:assert/strict';
import { createDeadline, deadlineExceededError } from './deadline.js';

test('deadline reports remaining budget and expiry using an injected clock', () => {
  let now = 1000;
  const deadline = createDeadline(500, () => now);
  assert.equal(deadline.remaining(), 500);
  now = 1200;
  assert.equal(deadline.remaining(), 300);
  assert.equal(deadline.expired(), false);
  now = 1500;
  assert.equal(deadline.remaining(), 0);
  assert.equal(deadline.expired(), true);
});

test('invalid budgets collapse to an already-expired deadline', () => {
  const deadline = createDeadline(Number.NaN, () => 0);
  assert.equal(deadline.expired(), true);
});

test('deadline errors are classified as timeouts', () => {
  const error = deadlineExceededError();
  assert.equal(error.code, 'ETIMEDOUT');
  assert.equal(error.deadlineExceeded, true);
});

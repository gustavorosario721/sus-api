import test from 'node:test';
import assert from 'node:assert/strict';
import { requestFailure } from './api.js';
import { CLIENT_REQUEST_TIMEOUT_MS, VERCEL_FUNCTION_MAX_MS } from '../../shared/timeouts.js';

test('a client-side timeout is reported with a stable code and a Portuguese message', () => {
  const error = requestFailure(new DOMException('signal timed out', 'TimeoutError'), { timedOut: true });
  assert.equal(error.code, 'CLIENT_TIMEOUT');
  assert.match(error.message, /demorou/);
  assert.equal(/timed out|aborted/i.test(error.message), false, 'no raw browser text is shown');
});

test('a caller cancellation is passed through unchanged so callers can ignore it', () => {
  const abort = new DOMException('The operation was aborted.', 'AbortError');
  assert.equal(requestFailure(abort, { timedOut: false }), abort);
});

test('the browser waits longer than the longest backend response', () => {
  assert.ok(CLIENT_REQUEST_TIMEOUT_MS > VERCEL_FUNCTION_MAX_MS);
});

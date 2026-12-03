import test from 'node:test';
import assert from 'node:assert/strict';
import { runWithRetry, isRetryableFailure, isRetryableUpstreamFailure } from './retryPolicy.js';
import { createDeadline } from './deadline.js';

const noSleep = async () => {};
const sourceError = status => Object.assign(new Error(`status ${status}`), { response: { status } });

test('succeeds on the first attempt without retrying', async () => {
  let calls = 0;
  const value = await runWithRetry(async () => { calls += 1; return 'ok'; }, { attempts: 3, sleep: noSleep });
  assert.equal(value, 'ok');
  assert.equal(calls, 1);
});

test('total attempts never exceed the configured bound', async () => {
  let calls = 0;
  await assert.rejects(runWithRetry(async () => { calls += 1; throw sourceError(503); }, { attempts: 3, sleep: noSleep }));
  assert.equal(calls, 3);
});

test('non-retryable failures fail immediately', async () => {
  let calls = 0;
  await assert.rejects(runWithRetry(async () => { calls += 1; throw sourceError(401); }, { attempts: 3, sleep: noSleep }));
  assert.equal(calls, 1);
});

test('invalid upstream responses are never retried', async () => {
  let calls = 0;
  const invalid = Object.assign(new Error('x'), { invalidResponse: true, code: 'UPSTREAM_INVALID_RESPONSE' });
  await assert.rejects(runWithRetry(async () => { calls += 1; throw invalid; }, { attempts: 3, sleep: noSleep }));
  assert.equal(calls, 1);
});

test('retries stop when the shared deadline cannot fit another attempt', async () => {
  let now = 0;
  const deadline = createDeadline(4000, () => now);
  let calls = 0;
  await assert.rejects(runWithRetry(async () => {
    calls += 1;
    now += 3000;
    throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' });
  }, { attempts: 5, deadline, sleep: async () => { now += 100; } }));
  assert.equal(calls, 1, 'a second attempt would exceed the remaining budget');
});

test('an exhausted deadline starts no attempt at all', async () => {
  let now = 0;
  const deadline = createDeadline(100, () => now);
  now = 1000;
  let calls = 0;
  await assert.rejects(runWithRetry(async () => { calls += 1; return 'never'; }, { attempts: 2, deadline, sleep: noSleep }), /Prazo/);
  assert.equal(calls, 0);
});

test('backoff sleeps are bounded and respect Retry-After when present', async () => {
  const waits = [];
  let calls = 0;
  const error = Object.assign(new Error('rate'), { response: { status: 429, headers: { 'retry-after': '2' } } });
  await runWithRetry(async () => { calls += 1; if (calls < 3) throw error; return 'ok'; }, {
    attempts: 3, sleep: async ms => { waits.push(ms); }
  });
  assert.deepEqual(waits, [2000, 2000]);
});

test('gateway-origin errors are retried only for transport failures to the gateway', () => {
  assert.equal(isRetryableFailure({ gateway: true, gatewayTransport: true, code: 'ECONNREFUSED' }), true);
  assert.equal(isRetryableFailure({ gateway: true, gatewayTransport: true, timeout: true }), false);
  assert.equal(isRetryableFailure({ gateway: true, response: { status: 429 }, gatewayBody: { code: 'GATEWAY_RATE_LIMITED' } }), false);
  assert.equal(isRetryableFailure({ gateway: true, response: { status: 503 }, gatewayBody: { code: 'GATEWAY_NOT_CONFIGURED' } }), false);
});

test('direct upstream failures follow the transient-error rules', () => {
  assert.equal(isRetryableFailure(sourceError(503)), true);
  assert.equal(isRetryableFailure(sourceError(429)), true);
  assert.equal(isRetryableFailure(sourceError(403)), false);
  assert.equal(isRetryableFailure(sourceError(400)), false);
  assert.equal(isRetryableFailure({ code: 'DATA_GATEWAY_NOT_CONFIGURED' }), false);
  assert.equal(isRetryableFailure({ code: 'ETIMEDOUT', deadlineExceeded: true }), false);
});

test('gateway retries cover upstream transient statuses and network errors only', () => {
  assert.equal(isRetryableUpstreamFailure({ response: { status: 503 } }), true);
  assert.equal(isRetryableUpstreamFailure({ response: { status: 404 } }), false);
  assert.equal(isRetryableUpstreamFailure({ code: 'ECONNRESET' }), true);
  assert.equal(isRetryableUpstreamFailure({ deadlineExceeded: true }), false);
  assert.equal(isRetryableUpstreamFailure({ message: 'maxContentLength size of 20971520 exceeded' }), false, 'oversized payloads do not improve on retry');
});

test('rejects a non-positive attempt count', async () => {
  await assert.rejects(runWithRetry(async () => 'x', { attempts: 0 }), RangeError);
});

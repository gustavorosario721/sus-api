import test from 'node:test';
import assert from 'node:assert/strict';
import * as timeouts from '../shared/timeouts.js';

test('timeout hierarchy is strictly ordered for the Render backend', () => {
  assert.ok(timeouts.MIN_ATTEMPT_MS < timeouts.GATEWAY_CALL_MAX_MS);
  assert.ok(timeouts.GATEWAY_CALL_MAX_MS <= timeouts.BACKEND_REQUEST_BUDGET_MS);
  assert.ok(timeouts.BACKEND_REQUEST_BUDGET_MS < timeouts.CLIENT_REQUEST_TIMEOUT_MS);
});

test('the gateway budget margin leaves the gateway enough room to fail before its caller', () => {
  assert.ok(timeouts.GATEWAY_BUDGET_MARGIN_MS > 0);
  assert.ok(timeouts.GATEWAY_BUDGET_MAX_MS <= timeouts.BACKEND_REQUEST_BUDGET_MS);
});

test('upstream attempt bounds are ordered and within the backend budget', () => {
  assert.ok(timeouts.UPSTREAM_ATTEMPT_MIN_MS <= timeouts.UPSTREAM_ATTEMPT_DEFAULT_MS);
  assert.ok(timeouts.UPSTREAM_ATTEMPT_DEFAULT_MS <= timeouts.UPSTREAM_ATTEMPT_MAX_MS);
  assert.ok(timeouts.UPSTREAM_ATTEMPT_MAX_MS < timeouts.BACKEND_REQUEST_BUDGET_MS);
  assert.equal(timeouts.DENGUE_YEAR_QUERY_TIMEOUT_MS, 40000);
  assert.ok(timeouts.DENGUE_YEAR_QUERY_TIMEOUT_MS < timeouts.BACKEND_REQUEST_BUDGET_MS);
});
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as timeouts from '../shared/timeouts.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('the backend budget matches the Vercel function limit declared in vercel.json', () => {
  const config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  const declared = config.functions?.['api/**/*.js']?.maxDuration;
  // vercel.json declares seconds; the shared constant is milliseconds.
  assert.equal(declared * 1000, timeouts.VERCEL_FUNCTION_MAX_MS, 'shared constant must mirror vercel.json');
});

test('timeout hierarchy is strictly ordered', () => {
  assert.ok(timeouts.MIN_ATTEMPT_MS < timeouts.GATEWAY_CALL_MAX_MS);
  assert.ok(timeouts.GATEWAY_CALL_MAX_MS <= timeouts.BACKEND_REQUEST_BUDGET_MS);
  assert.ok(timeouts.BACKEND_REQUEST_BUDGET_MS < timeouts.VERCEL_FUNCTION_MAX_MS);
  assert.ok(timeouts.VERCEL_FUNCTION_MAX_MS < timeouts.CLIENT_REQUEST_TIMEOUT_MS);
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

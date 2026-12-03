import test from 'node:test';
import assert from 'node:assert/strict';
import { boundedConfigInteger, rateLimitSettings, exposesErrorDetail } from './runtimeConfig.js';

test('a missing, empty, or non-numeric config value falls back instead of becoming NaN', () => {
  assert.equal(boundedConfigInteger(undefined, 90, 1, 10000), 90);
  assert.equal(boundedConfigInteger('', 90, 1, 10000), 90);
  assert.equal(boundedConfigInteger('   ', 90, 1, 10000), 90);
  assert.equal(boundedConfigInteger('abc', 90, 1, 10000), 90);
  assert.equal(boundedConfigInteger(null, 90, 1, 10000), 90);
});

test('numeric config values are truncated and clamped to their documented range', () => {
  assert.equal(boundedConfigInteger('120.9', 90, 1, 10000), 120);
  assert.equal(boundedConfigInteger('0', 90, 1, 10000), 1);
  assert.equal(boundedConfigInteger('-5', 90, 1, 10000), 1);
  assert.equal(boundedConfigInteger('999999', 90, 1, 10000), 10000);
});

test('rate-limit settings never contain NaN, even with malformed environment values', () => {
  const settings = rateLimitSettings({ RATE_LIMIT_MAX: 'muitas', RATE_LIMIT_WINDOW_MS: 'x' });
  assert.equal(settings.limit, 90);
  assert.equal(settings.windowMs, 60000);
  assert.ok(Number.isFinite(settings.limit) && Number.isFinite(settings.windowMs));
});

test('rate-limit settings honour valid overrides and bound extreme ones', () => {
  assert.deepEqual(rateLimitSettings({ RATE_LIMIT_MAX: '30', RATE_LIMIT_WINDOW_MS: '30000' }), { windowMs: 30000, limit: 30 });
  assert.equal(rateLimitSettings({ RATE_LIMIT_WINDOW_MS: '5' }).windowMs, 1000);
  assert.equal(rateLimitSettings({ RATE_LIMIT_WINDOW_MS: '99999999' }).windowMs, 3600000);
});

test('error detail is exposed only when NODE_ENV is explicitly development', () => {
  assert.equal(exposesErrorDetail({ NODE_ENV: 'development' }), true);
  assert.equal(exposesErrorDetail({ NODE_ENV: 'production' }), false);
  assert.equal(exposesErrorDetail({ NODE_ENV: 'test' }), false);
  assert.equal(exposesErrorDetail({}), false, 'an unset NODE_ENV must not leak internal messages');
});

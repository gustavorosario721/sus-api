import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBrazilStateGeoJSON } from './ibge.js';
import { createDeadline } from './deadline.js';

test('an exhausted request budget starts no IBGE request at all', async () => {
  let now = 0;
  const deadline = createDeadline(100, () => now);
  now = 5000;
  let calls = 0;
  await assert.rejects(loadBrazilStateGeoJSON(async () => { calls += 1; return { data: null }; }, deadline), {
    code: 'IBGE_GEO_UNAVAILABLE',
    publicMessage: /malhas suficientes/
  });
  assert.equal(calls, 0);
});

test('the fallback stops issuing state requests once the budget runs out mid-way', async () => {
  let now = 0;
  const deadline = createDeadline(1000, () => now);
  let calls = 0;
  await assert.rejects(loadBrazilStateGeoJSON(async url => {
    calls += 1;
    if (url.includes('/paises/BR?')) throw new Error('national unavailable');
    now += 400;
    return { data: { type: 'Feature', id: 'x', properties: {}, geometry: null } };
  }, deadline));
  assert.ok(calls <= 4, `expected a bounded number of state requests, got ${calls}`);
});

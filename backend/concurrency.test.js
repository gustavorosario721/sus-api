import test from 'node:test';
import assert from 'node:assert/strict';
import { mapWithConcurrency } from './concurrency.js';

test('never runs more tasks at once than the limit', async () => {
  let active = 0;
  let peak = 0;
  const items = Array.from({ length: 12 }, (_, index) => index);
  const results = await mapWithConcurrency(items, 3, async item => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active -= 1;
    return item * 2;
  });
  assert.equal(peak, 3);
  assert.deepEqual(results.map(r => r.value), items.map(i => i * 2));
});

test('captures rejections per item without stopping the others', async () => {
  const results = await mapWithConcurrency([1, 2, 3], 2, async item => {
    if (item === 2) throw new Error('falhou');
    return item;
  });
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.equal(results[2].value, 3);
});

test('handles an empty list and a zero limit safely', async () => {
  assert.deepEqual(await mapWithConcurrency([], 4, async () => 1), []);
  const results = await mapWithConcurrency([5], 0, async item => item);
  assert.equal(results[0].value, 5);
});

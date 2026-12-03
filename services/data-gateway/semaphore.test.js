import test from 'node:test';
import assert from 'node:assert/strict';
import { createSemaphore } from './semaphore.js';

test('never admits more holders than the limit', async () => {
  const sem = createSemaphore(2);
  const a = await sem.acquire(0);
  const b = await sem.acquire(0);
  assert.equal(typeof a, 'function');
  assert.equal(typeof b, 'function');
  assert.equal(await sem.acquire(0), null, 'third holder is refused without waiting');
  assert.equal(sem.active, 2);
});

test('a released slot is handed to the next waiter in arrival order', async () => {
  const sem = createSemaphore(1);
  const first = await sem.acquire(0);
  const order = [];
  const second = sem.acquire(1000).then(release => { order.push('second'); return release; });
  const third = sem.acquire(1000).then(release => { order.push('third'); return release; });
  first();
  const releaseSecond = await second;
  assert.deepEqual(order, ['second']);
  releaseSecond();
  const releaseThird = await third;
  assert.deepEqual(order, ['second', 'third']);
  releaseThird();
  assert.equal(sem.active, 0);
});

test('a waiter that times out is removed and never receives a slot', async () => {
  const sem = createSemaphore(1);
  const holder = await sem.acquire(0);
  const result = await sem.acquire(20);
  assert.equal(result, null);
  assert.equal(sem.waiting, 0);
  holder();
  assert.equal(sem.active, 0);
});

test('release is idempotent and cannot free a slot twice', async () => {
  const sem = createSemaphore(1);
  const release = await sem.acquire(0);
  release();
  release();
  assert.equal(sem.active, 0);
  const again = await sem.acquire(0);
  assert.equal(typeof again, 'function');
  assert.equal(await sem.acquire(0), null, 'the double release did not create a phantom slot');
});

test('invalid limits fall back to a single slot', async () => {
  const sem = createSemaphore(0);
  assert.equal(sem.limit, 1);
});

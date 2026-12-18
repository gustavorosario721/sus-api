import test from 'node:test';
import assert from 'node:assert/strict';
import { quantileBreaks, quantileLabelRanges } from './mapScale.js';

test('quantileBreaks ignores invalid and negative values and returns ordered thresholds', () => {
  assert.deepEqual(quantileBreaks([0, 10, 20, 30, 40, null, 'x', -4]), [0, 20, 30, 40]);
});

test('quantileBreaks handles empty and single-value distributions', () => {
  assert.deepEqual(quantileBreaks([]), [0, 0, 0, 0]);
  assert.deepEqual(quantileBreaks([25]), [25, 25, 25, 25]);
});

test('quantile labels describe actual case ranges', () => {
  assert.deepEqual(quantileLabelRanges([2, 8, 15, 30]), ['Até 2', '2–8', '8–15', '15–30']);
});

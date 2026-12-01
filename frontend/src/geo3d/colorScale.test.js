import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  RAMP, STATUS, buildScale, classIndex, formatIndicator, heightFor, legendRanges, statusOf, styleFor
} from './colorScale.js';

test('statusOf separates zero-record, not-queried and geometry-pending territories', () => {
  assert.equal(statusOf({ hasQuery: false, value: 0 }), STATUS.NOT_QUERIED);
  assert.equal(statusOf({ hasQuery: true, value: 0 }), STATUS.NO_RECORDS);
  assert.equal(statusOf({ hasQuery: true, value: 12 }), STATUS.WITH_RECORDS);
  assert.equal(statusOf({ hasQuery: true, value: 0, geometryReady: false }), STATUS.GEOMETRY_PENDING);
});

test('absent records are never coloured like a real value', () => {
  const neutral = styleFor(STATUS.NO_RECORDS, 0, false).top;
  for (const color of RAMP) assert.notEqual(neutral.toLowerCase(), color.toLowerCase());
});

test('quantile breaks are sorted and classification is monotonic', () => {
  const values = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89];
  const scale = buildScale(values);
  assert.ok(scale.thresholds.length <= RAMP.length - 1);
  for (let i = 1; i < scale.thresholds.length; i += 1) {
    assert.ok(scale.thresholds[i] >= scale.thresholds[i - 1]);
  }
  let previous = 0;
  for (const value of [...values].sort((a, b) => a - b)) {
    const index = classIndex(value, scale);
    assert.ok(index >= previous, 'higher values must never fall into a lower class');
    previous = index;
  }
  assert.equal(scale.counts.reduce((a, b) => a + b, 0), values.length);
});

test('a scale without positive values is empty and does not invent classes', () => {
  const scale = buildScale([0, 0, -1, NaN]);
  assert.equal(scale.max, 0);
  assert.equal(scale.counts.reduce((a, b) => a + b, 0), 0);
});

test('extrusion height is flat without records and grows with the value', () => {
  const scale = buildScale([10, 100, 1000]);
  const flat = heightFor(STATUS.NO_RECORDS, 0, scale);
  const low = heightFor(STATUS.WITH_RECORDS, 10, scale);
  const high = heightFor(STATUS.WITH_RECORDS, 1000, scale);
  assert.ok(flat < low && low < high);
});

test('legend ranges cover every class and their counts add up', () => {
  const scale = buildScale([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const legend = legendRanges(scale, 'count');
  assert.equal(legend.length, RAMP.length);
  assert.equal(legend.reduce((sum, entry) => sum + entry.count, 0), 10);
});

test('share values are formatted as percentages in pt-BR', () => {
  assert.equal(formatIndicator(0.1234, 'share'), '12,3%');
  assert.equal(formatIndicator(1, 'share'), '100%');
});

test('legend collapses repeated quantile breaks and omits empty classes', () => {
  const scale = buildScale([93]);
  const legend = legendRanges(scale, 'count');
  assert.deepEqual(legend.map(entry => ({ label: entry.label, count: entry.count })), [
    { label: '93', count: 1 }
  ]);

  const repeated = buildScale([93, 93, 93, 94]);
  const repeatedLegend = legendRanges(repeated, 'count');
  assert.deepEqual(repeatedLegend.map(entry => entry.count), [3, 1]);
  assert.deepEqual(repeatedLegend.map(entry => entry.label), ['93', 'mais de 93 até 94']);
});

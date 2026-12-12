import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeVaccinationChartData } from './vaccinationChartData.js';

test('keeps the overview empty before the first query', () => {
  const result = normalizeVaccinationChartData(null);
  assert.equal(result.payload, null);
  assert.deepEqual(result.records, []);
  assert.deepEqual(result.years, []);
  assert.deepEqual(result.states, []);
});

test('normalizes the direct PNI API response', () => {
  const result = normalizeVaccinationChartData({
    payload: {
      records: [{ nu_ano: '2026', sg_uf: 'BA' }],
      analytics: {
        byYear: [{ name: '2026', value: 1000 }],
        byState: [{ name: 'BA', value: 120 }]
      }
    }
  });
  assert.deepEqual(result.years, [{ name: '2026', value: 1000 }]);
  assert.deepEqual(result.states, [{ name: 'BA', value: 120 }]);
  assert.equal(result.records.length, 1);
});

test('supports a response wrapped in data', () => {
  const result = normalizeVaccinationChartData({
    data: {
      records: [],
      analytics: {
        byYear: [{ name: 2025, value: '850' }],
        byState: [{ name: 'SP', value: '240' }]
      }
    }
  });
  assert.deepEqual(result.years, [{ name: '2025', value: 850 }]);
  assert.deepEqual(result.states, [{ name: 'SP', value: 240 }]);
});

test('uses aggregate aliases when the primary series is absent', () => {
  const result = normalizeVaccinationChartData({
    analytics: { timeSeries: [{ period: '2025', total: 30 }], byTerritory: [{ label: 'PE', count: 12 }] }
  });
  assert.deepEqual(result.years, [{ name: '2025', value: 30 }]);
  assert.deepEqual(result.states, [{ name: 'PE', value: 12 }]);
});

test('drops invalid values and leaves unavailable dimensions empty', () => {
  const result = normalizeVaccinationChartData({
    analytics: { byYear: [{ name: '2026', value: null }, { name: '', value: 2 }], byState: [] }
  });
  assert.deepEqual(result.years, []);
  assert.deepEqual(result.states, []);
});

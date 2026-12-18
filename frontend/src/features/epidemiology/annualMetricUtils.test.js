import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateAnnualRate, aggregateAnnualRows, annualCanonicalTerritoryRowKey, annualTerritoryRowKey, INCIDENCE_METRIC
} from './annualMetricUtils.js';

test('incidência territorial agregada é ponderada por população, não soma taxas', () => {
  const rows = [
    { probable_cases: 100, population: 100000, incidence_rate_per_100k: 100 },
    { probable_cases: 50, population: 200000, incidence_rate_per_100k: 25 }
  ];
  const [regional] = aggregateAnnualRows(rows, INCIDENCE_METRIC, () => 'Nordeste');
  assert.equal(regional.value, 50);
  assert.notEqual(regional.value, 125);
});

test('incidência não é calculada quando qualquer população do grupo está ausente', () => {
  const result = aggregateAnnualRate([
    { probable_cases: 10, population: 1000 },
    { probable_cases: 2, population: null }
  ]);
  assert.equal(result.value, null);
  assert.equal(result.complete, false);
  assert.equal(result.missing, 1);
});

test('métricas absolutas somam apenas quando todos os registros do grupo têm valor', () => {
  const rows = [
    { notification_count: 10 },
    { notification_count: 2 }
  ];
  assert.equal(aggregateAnnualRows(rows, 'notification_count', () => 'BA')[0].value, 12);
  assert.equal(aggregateAnnualRows([...rows, { notification_count: null }], 'notification_count', () => 'BA')[0].value, null);
});

test('a chave territorial identifica duplicidade por doença, ano, nível e território', () => {
  const row = { disease: 'dengue', reference_year: 2025, territory_level: 'municipality', territory_code: '2927408' };
  assert.equal(annualTerritoryRowKey(row), 'dengue:2025:municipality:2927408');
  assert.equal(annualTerritoryRowKey({ ...row, territory_code: '' }), null);
  assert.equal(annualCanonicalTerritoryRowKey(row), 'dengue:2025:municipality:292740');
});

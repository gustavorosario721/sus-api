import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAnnualChartModel } from './annualChartData.js';

const row = (disease, year, territory_code, probable_cases, population = 100000) => ({
  disease, reference_year: year, territory_level: 'state', territory_code,
  state_uf: territory_code === '29' ? 'BA' : 'SP', probable_cases, population
});

test('ranking territorial usa os valores publicados e ordena do maior para o menor', () => {
  const model = buildAnnualChartModel([row('dengue', 2025, '29', 90), row('dengue', 2025, '35', 40)]);
  assert.deepEqual(model.ranked.map(item => item.value), [90, 40]);
  assert.equal(model.combinations.length, 1);
});

test('comparação multidoença e multiano gera uma série distinta por combinação', () => {
  const model = buildAnnualChartModel([
    row('dengue', 2025, '29', 90), row('chikungunya', 2025, '29', 20),
    row('dengue', 2026, '29', 35)
  ]);
  assert.deepEqual(model.series.map(item => item.key), ['chikungunya:2025', 'dengue:2025', 'dengue:2026']);
  assert.equal(model.temporal, null, 'não deve desenhar uma linha única quando há mais de uma doença');
});

test('evolução temporal aparece apenas para uma doença em múltiplos anos', () => {
  const model = buildAnnualChartModel([row('dengue', 2024, '29', 10), row('dengue', 2025, '29', 25)]);
  assert.deepEqual(model.temporal, [{ year: 2024, value: 10 }, { year: 2025, value: 25 }]);
});

test('incidência é ponderada por população e não soma taxas', () => {
  const model = buildAnnualChartModel([
    row('dengue', 2025, '29', 100, 100000), row('dengue', 2025, '35', 50, 200000)
  ], 'incidence_rate_per_100k');
  assert.equal(model.series[0].value, 50);
});

test('valor ausente não é convertido em zero', () => {
  const model = buildAnnualChartModel([row('zika', 2025, '29', null)]);
  assert.equal(model.ranked.length, 0);
  assert.equal(model.series[0].value, null);
});

test('caso publicado igual a zero continua sendo um valor válido no ranking', () => {
  const model = buildAnnualChartModel([row('zika', 2025, '29', 0)]);
  assert.equal(model.ranked.length, 1);
  assert.equal(model.ranked[0].value, 0);
});

test('ranking municipal identifica o município com a sigla da UF pelo código IBGE', () => {
  const municipalRow = {
    disease: 'dengue', reference_year: 2025, territory_level: 'municipality',
    territory_code: '2927408', municipality_name: 'Salvador', probable_cases: 120, population: 2500000
  };
  const model = buildAnnualChartModel([municipalRow]);
  assert.equal(model.ranked[0].name, 'Salvador · BA');
});

test('ranking municipal prioriza a UF publicada quando disponível', () => {
  const municipalRow = {
    disease: 'dengue', reference_year: 2025, territory_level: 'municipality',
    territory_code: '2927408', municipality_name: 'Salvador', state_uf: 'BA', probable_cases: 120
  };
  const model = buildAnnualChartModel([municipalRow]);
  assert.equal(model.ranked[0].name, 'Salvador · BA');
});

test('ranking estadual converte códigos IBGE em nome do estado e sigla da UF', () => {
  const model = buildAnnualChartModel([
    row('dengue', 2025, '35', 890805),
    row('dengue', 2025, '31', 161137)
  ]);
  assert.deepEqual(model.ranked.map(item => item.name), ['São Paulo · SP', 'Minas Gerais · MG']);
});

test('ranking estadual identifica a UF mesmo sem o campo state_uf', () => {
  const model = buildAnnualChartModel([{
    disease: 'dengue', reference_year: 2025, territory_level: 'state',
    territory_code: '29', probable_cases: 500
  }]);
  assert.equal(model.ranked[0].name, 'Bahia · BA');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAnnualComparisonParams, buildAnnualComparisonChartData, summarizeAnnualComparisonSeries } from './annualComparison.js';

const rows = [
  { disease: 'dengue', reference_year: 2025, territory_level: 'state', territory_code: '29', state_uf: 'BA', probable_cases: 100, population: 100000 },
  { disease: 'dengue', reference_year: 2025, territory_level: 'state', territory_code: '26', state_uf: 'PE', probable_cases: 50, population: 50000 },
  { disease: 'dengue', reference_year: 2025, territory_level: 'state', territory_code: '35', state_uf: 'SP', probable_cases: 200, population: 200000 }
];

test('Brazil series aggregates cases and computes weighted incidence from all state rows', () => {
  const result = summarizeAnnualComparisonSeries({ disease: 'dengue', year: '2025', territory: 'country' }, rows);
  assert.equal(result.probable_cases, 350);
  assert.equal(result.population, 350000);
  assert.equal(result.incidence_rate_per_100k, null, 'não calcula taxa nacional quando faltam UFs');
  assert.equal(result.status, 'partial');
  assert.equal(result.missingTerritories, 24);
  assert.equal(result.records, 3);
});

test('state series selects only the configured UF', () => {
  const result = summarizeAnnualComparisonSeries({ disease: 'dengue', year: '2025', territory: 'state', uf: 'BA' }, rows);
  assert.equal(result.probable_cases, 100);
  assert.equal(result.population, 100000);
  assert.equal(result.incidence_rate_per_100k, 100);
  assert.equal(result.records, 1);
});

test('missing population remains unavailable instead of being treated as zero', () => {
  const result = summarizeAnnualComparisonSeries({ disease: 'dengue', year: '2025', territory: 'country' }, [
    { ...rows[0], population: null },
    rows[1]
  ]);
  assert.equal(result.probable_cases, 150);
  assert.equal(result.population, null);
  assert.equal(result.status, 'partial');
  assert.equal(result.incidence_rate_per_100k, null);
  assert.equal(result.missingPopulation, 1);
});

test('municipality query uses exact IBGE code and matching endpoint parameters', () => {
  const params = buildAnnualComparisonParams({ disease: 'zika', year: '2024', territory: 'municipality', municipalityCode: '2927408' });
  assert.deepEqual(params, { doenca: 'zika', ano: '2024', nivel: 'municipality', pagina: '1', limite: '500', codigo_municipio: '2927408' });
});

test('municipality group can be restricted to a UF without inventing a city', () => {
  const config = { disease: 'dengue', year: '2025', territory: 'municipality', uf: 'BA' };
  const params = buildAnnualComparisonParams(config);
  const result = summarizeAnnualComparisonSeries(config, [
    { ...rows[0], territory_level: 'municipality', territory_code: '2927408' },
    { ...rows[1], territory_level: 'municipality', territory_code: '2611606' }
  ]);
  assert.equal(params.uf, 'BA');
  assert.equal(result.probable_cases, 100);
  assert.equal(result.records, 1);
});

test('municipality comparison isolates the exact selected IBGE territory', () => {
  const municipalRows = [
    { disease: 'dengue', reference_year: 2025, territory_level: 'municipality', territory_code: '2927408', ibge_municipality_code: '2927408', state_uf: 'BA', probable_cases: 12, population: 300000 },
    { disease: 'dengue', reference_year: 2025, territory_level: 'municipality', territory_code: '2910800', ibge_municipality_code: '2910800', state_uf: 'BA', probable_cases: 8, population: 100000 }
  ];
  const result = summarizeAnnualComparisonSeries({ disease: 'dengue', year: '2025', territory: 'municipality', municipalityCode: '2927408', municipalityName: 'Salvador', uf: 'BA' }, municipalRows);
  assert.equal(result.probable_cases, 12);
  assert.equal(result.population, 300000);
  assert.equal(result.records, 1);
});

test('a published zero remains a valid value and is not treated as missing', () => {
  const result = summarizeAnnualComparisonSeries({ disease: 'zika', year: '2025', territory: 'state', uf: 'BA' }, [
    { disease: 'zika', reference_year: 2025, territory_level: 'state', territory_code: '29', state_uf: 'BA', probable_cases: 0, population: 100000 }
  ]);
  assert.equal(result.status, 'ready');
  assert.equal(result.probable_cases, 0);
  assert.equal(result.incidence_rate_per_100k, 0);
});


test('casos prováveis ficam indisponíveis quando algum território não tem o campo publicado', () => {
  const result = summarizeAnnualComparisonSeries({ disease: 'dengue', year: '2025', territory: 'country' }, [
    { ...rows[0], probable_cases: 100 },
    { ...rows[1], probable_cases: null }
  ]);
  assert.equal(result.probable_cases, null);
  assert.equal(result.missingCases, 1);
  assert.equal(result.status, 'partial');
});

test('população zero não é aceita como denominador válido', () => {
  const result = summarizeAnnualComparisonSeries({ disease: 'dengue', year: '2025', territory: 'country' }, [
    { ...rows[0], population: 0 },
    { ...rows[1], population: 50000 }
  ]);
  assert.equal(result.population, null);
  assert.equal(result.incidence_rate_per_100k, null);
  assert.equal(result.missingPopulation, 1);
});

test('zero casos publicados permanece um resultado válido', () => {
  const result = summarizeAnnualComparisonSeries({ disease: 'zika', year: '2025', territory: 'state', uf: 'BA' }, [
    { ...rows[0], disease: 'zika', probable_cases: 0 }
  ]);
  assert.equal(result.probable_cases, 0);
  assert.equal(result.status, 'ready');
});


test('linhas de outra doença ou ano não contaminam uma série comparativa', () => {
  const result = summarizeAnnualComparisonSeries({ disease: 'dengue', year: '2025', territory: 'country' }, [
    rows[0],
    { ...rows[1], disease: 'zika', probable_cases: 9000 },
    { ...rows[2], reference_year: 2024, probable_cases: 8000 }
  ]);
  assert.equal(result.probable_cases, 100);
  assert.equal(result.records, 1);
});

test('série nacional envia consulta no nível estadual para agregar UFs', () => {
  assert.deepEqual(buildAnnualComparisonParams({ disease: 'chikungunya', year: '2026', territory: 'country' }), {
    doenca: 'chikungunya', ano: '2026', nivel: 'state', pagina: '1', limite: '500'
  });
});

test('série estadual não mistura outra doença ou ano da mesma UF', () => {
  const result = summarizeAnnualComparisonSeries({ disease: 'dengue', year: '2025', territory: 'state', uf: 'BA' }, [
    rows[0],
    { ...rows[0], disease: 'zika', probable_cases: 9000 },
    { ...rows[0], reference_year: 2024, probable_cases: 8000 }
  ]);
  assert.equal(result.probable_cases, 100);
  assert.equal(result.records, 1);
});

test('the same UF can be compared across different years as independent series', () => {
  const currentYear = summarizeAnnualComparisonSeries(
    { disease: 'dengue', year: '2026', territory: 'state', uf: 'BA' },
    [{ ...rows[0], reference_year: 2026, probable_cases: 75 }]
  );
  const previousYear = summarizeAnnualComparisonSeries(
    { disease: 'dengue', year: '2025', territory: 'state', uf: 'BA' },
    rows
  );
  assert.equal(currentYear.probable_cases, 75);
  assert.equal(previousYear.probable_cases, 100);
  assert.equal(currentYear.label.includes('2026'), true);
  assert.equal(previousYear.label.includes('2025'), true);
});

test('Brazil comparison aggregates only state rows, never municipality rows', () => {
  const result = summarizeAnnualComparisonSeries({ disease: 'dengue', year: '2025', territory: 'country' }, [
    ...rows,
    { ...rows[0], territory_level: 'municipality', territory_code: '2927408', probable_cases: 999999 }
  ]);
  assert.equal(result.probable_cases, 350);
  assert.equal(result.records, 3);
});

test('comparison chart model detects same territory and disease across different years', () => {
  const model = buildAnnualComparisonChartData([
    { id: 1, disease: 'dengue', year: '2024', territory: 'state', uf: 'BA', probable_cases: 10, label: 'Dengue · Bahia · 2024' },
    { id: 2, disease: 'dengue', year: '2025', territory: 'state', uf: 'BA', probable_cases: 20, label: 'Dengue · Bahia · 2025' }
  ]);
  assert.equal(model.sameTerritoryDisease, true);
  assert.deepEqual(model.temporalRows.map(item => item.value), [10, 20]);
});

test('comparison chart model uses separate bars for different territories or diseases', () => {
  const model = buildAnnualComparisonChartData([
    { id: 1, disease: 'dengue', year: '2025', territory: 'state', uf: 'BA', probable_cases: 10, label: 'Dengue · Bahia · 2025' },
    { id: 2, disease: 'chikungunya', year: '2025', territory: 'country', probable_cases: 20, label: 'Chikungunya · Brasil · 2025' }
  ]);
  assert.equal(model.sameTerritoryDisease, false);
  assert.equal(model.availableRows.length, 2);
  assert.deepEqual(model.rows.map(item => item.value), [10, 20]);
});


test('comparison chart model keeps numerical rows available, including an explicit zero', () => {
  const model = buildAnnualComparisonChartData([
    { id: 1, disease: 'dengue', year: '2025', territory: 'country', probable_cases: 120, label: 'Dengue · Brasil · 2025' },
    { id: 2, disease: 'dengue', year: '2024', territory: 'country', probable_cases: 0, label: 'Dengue · Brasil · 2024' }
  ]);
  assert.equal(model.rows.length, 2);
  assert.deepEqual(model.rows.map(item => item.value), [120, 0]);
  assert.equal(model.availableRows.length, 2);
});

test('comparison chart model retains unavailable series for explicit rendering', () => {
  const model = buildAnnualComparisonChartData([
    { id: 1, disease: 'dengue', year: '2025', territory: 'country', probable_cases: null, label: 'Dengue · Brasil · 2025' },
    { id: 2, disease: 'dengue', year: '2024', territory: 'country', probable_cases: 45, label: 'Dengue · Brasil · 2024' }
  ]);
  assert.equal(model.rows.length, 2);
  assert.equal(model.rows[0].value, null);
  assert.equal(model.rows[1].value, 45);
  assert.deepEqual(model.availableRows.map(item => item.value), [45]);
});

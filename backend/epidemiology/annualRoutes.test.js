import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { registerAnnualEpidemiologyRoutes } from './annualRoutes.js';

function createSupabaseMock(rows) {
  const calls = [];
  const query = {
    select(...args) { calls.push(['select', ...args]); return this; },
    in(...args) { calls.push(['in', ...args]); return this; },
    eq(...args) { calls.push(['eq', ...args]); return this; },
    order(...args) { calls.push(['order', ...args]); return this; },
    range(...args) { calls.push(['range', ...args]); return this; },
    then(resolve, reject) { return Promise.resolve({ data: rows, count: rows.length, error: null }).then(resolve, reject); }
  };
  return { calls, client: { from(table) { calls.push(['from', table]); return query; } } };
}

async function withServer(app, callback) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    await callback(server.address().port);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('rota anual entrega envelope padronizado para comparação de doenças, anos e município', async () => {
  const row = {
    disease: 'dengue', reference_year: 2024, territory_level: 'municipality',
    territory_code: '2927408', ibge_municipality_code: '2927408',
    notification_count: '80', probable_cases: '60', confirmed_cases: '50',
    discarded_cases: '4', population: '241000', incidence_rate_per_100k: '24.9',
    source_key: 'sinan_dengue', source_reference: 'https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue',
    published_at: '2026-12-01T00:00:00Z', version_number: 1
  };
  const mock = createSupabaseMock([row]);
  const app = express();
  registerAnnualEpidemiologyRoutes(app, { getSupabase: () => mock.client });
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message, code: error.code }));

  await withServer(app, async port => {
    const response = await fetch(`http://127.0.0.1:${port}/api/epidemiologia/anual?doencas=dengue,zika&anos=2023,2024&codigo_municipio=2927408`);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.data[0].notification_count, 80);
    assert.equal(body.data[0].probable_cases, 60);
    assert.equal(body.data[0].population, 241000);
    assert.equal(body.data[0].incidence_rate_per_100k, 24.9);
    assert.equal(body.source.population.table, '6579');
    assert.equal(body.filters.nivel, 'municipality');
    assert.deepEqual(body.filters.doencas, ['dengue', 'zika']);
    assert.deepEqual(body.filters.anos, [2023, 2024]);
    assert.equal(body.meta.privacy.individualRecordsReturned, false);
    assert.ok(body.meta.indicators.incidence_rate_per_100k);
    assert.deepEqual(body.source.population.availableYears, [2019, 2020, 2021, 2024, 2025, 2026]);
    assert.deepEqual(body.source.population.unavailableYears, [2022, 2023]);
    assert.equal(body.meta.comparability.status, 'requires_methodology_context');
  });
  assert.ok(mock.calls.some(call => call[0] === 'eq' && call[1] === 'territory_code' && call[2] === '2927408'));
});

test('rota anual exige cliente Supabase configurado', async () => {
  const app = express();
  registerAnnualEpidemiologyRoutes(app, { getSupabase: () => null });
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message, code: error.code }));

  await withServer(app, async port => {
    const response = await fetch(`http://127.0.0.1:${port}/api/epidemiologia/anual?doenca=dengue&ano=2025`);
    const body = await response.json();
    assert.equal(response.status, 503);
    assert.equal(body.code, 'ANNUAL_DATA_UNAVAILABLE');
  });
});

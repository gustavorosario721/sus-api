import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPublishedEpidemiology } from './publishedEpidemiology.js';

function fakeClient({ data = [], error = null } = {}) {
  const calls = [];
  const builder = {
    from(table) { calls.push(['from', table]); return this; },
    select(columns) { calls.push(['select', columns]); return this; },
    eq(key, value) { calls.push(['eq', key, value]); return this; },
    order(key, options) { calls.push(['order', key, options]); return this; },
    limit(value) { calls.push(['limit', value]); return Promise.resolve({ data, error }); }
  };
  return { client: builder, calls };
}

test('lê apenas o snapshot corrente e devolve agregados', async () => {
  const { client, calls } = fakeClient({ data: [{
    dataset_key: 'dengue', version_number: 2, reference_year: 2025,
    reference_period: 'annual', territory_level: 'municipality',
    territory_code: '2927408', dimensions: {}, measures: { cases: 12 },
    source_key: 'SINAN', source_reference: 'official-resource',
    source_updated_at: null, published_at: '2026-12-01T00:00:00Z'
  }] });
  const result = await fetchPublishedEpidemiology('dengue', { nu_ano: '2025', id_municip: '2927408' }, client);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].cases, 12);
  assert.equal(result.records[0].territory_code, '2927408');
  assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'is_current' && call[2] === true));
  assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'reference_year' && call[2] === 2025));
  assert.ok(!JSON.stringify(result).match(/cpf|nome|telefone|notificacao_id/i));
});

test('retorna null quando não há snapshot: permite fallback DEMAS', async () => {
  const { client } = fakeClient({ data: [] });
  assert.equal(await fetchPublishedEpidemiology('zika', {}, client), null);
});

test('retorna null em falha da fonte pública', async () => {
  const { client } = fakeClient({ error: new Error('offline') });
  assert.equal(await fetchPublishedEpidemiology('chikungunya', {}, client), null);
});

test('não consulta datasets desconhecidos nem sem cliente', async () => {
  assert.equal(await fetchPublishedEpidemiology('unknown', {}, {}), null);
  assert.equal(await fetchPublishedEpidemiology('dengue', {}, null), null);
});

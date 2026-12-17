import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPublishedEpidemiology } from './publishedEpidemiology.js';

function row(index) {
  return {
    dataset_key: 'dengue', version_number: 2, record_key: String(index).padStart(8, '0'),
    reference_year: 2025, reference_period: 'annual', territory_level: 'municipality',
    territory_code: String(2900000 + index).padStart(7, '0'), dimensions: {},
    measures: { cases: 12 }, source_key: 'SINAN', source_reference: 'official-resource',
    source_updated_at: null, published_at: '2026-12-01T00:00:00Z'
  };
}

function fakeClient({ pages = [ [row(1)] ], failAt = -1 } = {}) {
  const calls = [];
  const builder = {
    offset: 0,
    from(table) { calls.push(['from', table]); return this; },
    select(columns) { calls.push(['select', columns]); return this; },
    eq(key, value) { calls.push(['eq', key, value]); return this; },
    order(key, options) { calls.push(['order', key, options]); return this; },
    range(from, to) {
      calls.push(['range', from, to]);
      const pageIndex = from / 1000;
      if (pageIndex === failAt) return Promise.resolve({ data: null, error: new Error('offline') });
      return Promise.resolve({ data: pages[pageIndex] || [], error: null });
    }
  };
  return { client: builder, calls };
}

test('lê snapshot corrente, aplica filtros e devolve somente agregados', async () => {
  const { client, calls } = fakeClient();
  const result = await fetchPublishedEpidemiology('dengue', { nu_ano: '2025', id_municip: '2927408' }, client);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].cases, 12);
  assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'is_current' && call[2] === true));
  assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'reference_year' && call[2] === 2025));
  assert.ok(calls.some(call => call[0] === 'eq' && call[1] === 'territory_code' && call[2] === '2927408'));
  assert.ok(calls.some(call => call[0] === 'order' && call[1] === 'record_key'));
  assert.ok(!JSON.stringify(result).match(/cpf|nome|telefone|notificacao_id/i));
});

test('recupera mais de 5.000 registros em páginas sem duplicar chaves', async () => {
  const first = Array.from({ length: 1000 }, (_, index) => row(index));
  const second = Array.from({ length: 1000 }, (_, index) => row(index + 1000));
  const third = Array.from({ length: 1000 }, (_, index) => row(index + 2000));
  const fourth = Array.from({ length: 1000 }, (_, index) => row(index + 3000));
  const fifth = Array.from({ length: 1000 }, (_, index) => row(index + 4000));
  const sixth = [row(5000), row(5000)];
  const { client, calls } = fakeClient({ pages: [first, second, third, fourth, fifth, sixth] });
  const result = await fetchPublishedEpidemiology('dengue', {}, client);
  assert.equal(result.records.length, 5001);
  assert.equal(new Set(result.records.map(item => item.territory_code)).size, 5001);
  assert.equal(result.pagination.pagesFetched, 6);
  assert.deepEqual(calls.filter(call => call[0] === 'range').map(call => call[1]), [0, 1000, 2000, 3000, 4000, 5000]);
});

test('retorna null quando não há snapshot: permite fallback DEMAS', async () => {
  const { client } = fakeClient({ pages: [[]] });
  assert.equal(await fetchPublishedEpidemiology('zika', {}, client), null);
});

test('retorna null se uma página falhar, sem devolver snapshot parcial', async () => {
  const { client } = fakeClient({ pages: [Array.from({ length: 1000 }, (_, index) => row(index))], failAt: 1 });
  assert.deepEqual(await fetchPublishedEpidemiology('chikungunya', {}, client), { fallbackReason: 'supabase_page_failed' });
});

test('não consulta datasets desconhecidos nem sem cliente', async () => {
  assert.equal(await fetchPublishedEpidemiology('unknown', {}, {}), null);
  assert.equal(await fetchPublishedEpidemiology('dengue', {}, null), null);
});

test('descarta snapshot inteiro quando a mesma chave aparece com conteúdo divergente', async () => {
  const duplicateA = row(1);
  const duplicateB = { ...row(1), measures: { cases: 99 } };
  const { client } = fakeClient({ pages: [[duplicateA, duplicateB]] });
  assert.deepEqual(await fetchPublishedEpidemiology('dengue', {}, client), {
    fallbackReason: 'conflicting_duplicate_record'
  });
});

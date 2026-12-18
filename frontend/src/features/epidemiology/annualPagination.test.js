import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchCompleteAnnualPages } from './annualPagination.js';

const row = (code, year = 2025) => ({ disease: 'dengue', reference_year: year, territory_level: 'state', territory_code: code });
const response = (data, page, total, limit = 2) => ({
  data,
  pagination: { page, limit, total, recordsReturned: data.length, hasNext: page * limit < total }
});

test('percorre todas as páginas e só marca completa após receber o total exato', async () => {
  const pages = [response([row('11'), row('12')], 1, 3), response([row('13')], 2, 3)];
  const result = await fetchCompleteAnnualPages(async ({ pagina }) => ({
    ...pages[Number(pagina) - 1],
    source: { publisher: 'Ministério da Saúde — SINAN' },
    meta: { schemaVersion: '1.0' }
  }), { limite: 2 });
  assert.deepEqual(result.source, { publisher: 'Ministério da Saúde — SINAN' });
  assert.deepEqual(result.meta, { schemaVersion: '1.0' });
  assert.equal(result.data.length, 3);
  assert.equal(result.pagination.pagesFetched, 2);
  assert.equal(result.pagination.isComplete, true);
});

test('rejeita resposta parcial que declara não haver próxima página', async () => {
  await assert.rejects(
    () => fetchCompleteAnnualPages(async () => ({ data: [row('11')], pagination: { page: 1, limit: 2, total: 3, recordsReturned: 1, hasNext: false } }), { limite: 2 }),
    error => error.code === 'ANNUAL_QUERY_INCOMPLETE'
  );
});

test('rejeita registro duplicado entre páginas', async () => {
  const pages = [response([row('11'), row('12')], 1, 3), response([row('12')], 2, 3)];
  await assert.rejects(
    () => fetchCompleteAnnualPages(async ({ pagina }) => pages[Number(pagina) - 1], { limite: 2 }),
    /duplicado/
  );
});

test('rejeita município repetido quando uma linha usa seis dígitos e outra usa sete', async () => {
  const pages = [response([
    { ...row('2927408'), territory_level: 'municipality' },
    { ...row('292740'), territory_level: 'municipality' }
  ], 1, 2)];
  await assert.rejects(
    () => fetchCompleteAnnualPages(async () => pages[0], { limite: 2 }),
    /duas representações do mesmo código municipal/
  );
});

test('rejeita metadados divergentes entre páginas', async () => {
  const pages = [response([row('11'), row('12')], 1, 3), response([row('13')], 2, 4)];
  await assert.rejects(
    () => fetchCompleteAnnualPages(async ({ pagina }) => pages[Number(pagina) - 1], { limite: 2 }),
    /mudou durante a paginação/
  );
});

test('rejeita página truncada que faz o backend saltar registros pelo offset', async () => {
  const first = Array.from({ length: 100 }, (_, index) => ({
    ...row(String(290000 + index)), territory_level: 'municipality'
  }));
  const second = Array.from({ length: 100 }, (_, index) => ({
    ...row(String(291000 + index)), territory_level: 'municipality'
  }));
  const pages = [response(first, 1, 600, 500), response(second, 2, 600, 500)];
  await assert.rejects(
    () => fetchCompleteAnnualPages(async ({ pagina }) => pages[Number(pagina) - 1], { limite: 500 }),
    /não corresponde ao total informado/
  );
});

test('respeita cancelamento antes de iniciar uma requisição', async () => {
  const controller = new AbortController();
  controller.abort();
  let called = false;
  await assert.rejects(
    () => fetchCompleteAnnualPages(async () => { called = true; }, { limite: 2 }, { signal: controller.signal }),
    error => error.name === 'AbortError'
  );
  assert.equal(called, false);
});

test('aceita uma consulta vazia somente quando a fonte informa total zero', async () => {
  const result = await fetchCompleteAnnualPages(async () => ({
    data: [], pagination: { page: 1, limit: 500, total: 0, recordsReturned: 0, hasNext: false }
  }), { limite: 500 });
  assert.deepEqual(result.data, []);
  assert.equal(result.pagination.isComplete, true);
});

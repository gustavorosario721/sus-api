import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchResource } from './ministry.js';
import { setDataGatewayTransport } from './dataGateway.js';
import { buildScopedAnalytics } from './scopedAnalytics.js';
import { RESOURCES } from './resources.js';

// Offline: the transport is a fake. No DEMAS endpoint is contacted. The Swagger fixture
// covers only the dengue operation used here (offset-based pagination).
const SWAGGER = {
  info: { version: 'test-fixture' },
  paths: {
    '/arboviroses/dengue': {
      get: {
        parameters: [
          { name: 'limit', in: 'query', type: 'integer', default: 100, description: 'Quantidade. Deve ser menor ou igual a 1000.' },
          { name: 'offset', in: 'query', type: 'integer', description: 'Índice da página iniciado em zero.' }
        ]
      }
    }
  }
};

// Each row is one notification in the same municipality and year, so every page contributes
// to a single group. Splitting that group per page would suppress it; combining pages must not.
const rowsFor = count => Array.from({ length: count }, () => ({ nu_ano: 2001, id_municip: '2927408', sg_uf: 'BA' }));

function installTransport({ total, failFromOffset = null }) {
  const all = rowsFor(total);
  const requests = [];
  setDataGatewayTransport({
    get: async (url) => {
      if (url.includes('/static/swagger.json')) return { status: 200, data: SWAGGER };
      const parsed = new URL(url);
      const offset = Number(parsed.searchParams.get('offset') || 0);
      const limit = Number(parsed.searchParams.get('limit') || 100);
      requests.push({ offset, limit });
      if (failFromOffset !== null && offset >= failFromOffset) throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
      return { status: 200, data: all.slice(offset, offset + limit) };
    },
    post: async () => { throw new Error('gateway not used in this test'); }
  });
  return requests;
}

async function withDirectUpstream(fn) {
  const saved = { NODE_ENV: process.env.NODE_ENV, RENDER_DATA_GATEWAY_URL: process.env.RENDER_DATA_GATEWAY_URL, RENDER_DATA_GATEWAY_TOKEN: process.env.RENDER_DATA_GATEWAY_TOKEN };
  delete process.env.NODE_ENV;
  delete process.env.RENDER_DATA_GATEWAY_URL;
  delete process.env.RENDER_DATA_GATEWAY_TOKEN;
  try { return await fn(); } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
}

test.afterEach(() => setDataGatewayTransport(null));

test('the table page keeps the single-page contract: six notifications with limit 2 are suppressed per page', async () => {
  await withDirectUpstream(async () => {
    installTransport({ total: 6 });
    const result = await fetchResource('dengue', { limit: '2' });
    assert.equal(result.analytics.byState.length, 0, 'each page holds only 2 rows, below the threshold');
    assert.equal(result.privacy.suppressedGroups, 1);
  });
});

test('the infographic combines pages, applies the threshold once, and reports full coverage', async () => {
  await withDirectUpstream(async () => {
    const requests = installTransport({ total: 6 });
    // Four pages are allowed: the fourth returns no rows, which is the only end signal this source gives.
    const result = await fetchResource('dengue', { limit: '2' }, { analyticsPages: 4 });
    assert.deepEqual(result.analytics.byState, [{ name: 'BA', value: 6 }]);
    assert.deepEqual(result.analytics.byYear, [{ name: '2001', value: 6 }]);
    assert.equal(result.scope.requestedPages, 4);
    assert.equal(result.scope.pagesRead, 3, 'an empty page is not counted as read');
    assert.equal(result.scope.rowsRead, 6);
    assert.equal(result.scope.complete, true, 'an empty page confirms the end of the source');
    assert.deepEqual(requests.map(request => request.offset), [0, 2, 4, 6]);
  });
});

test('a failure after the first page returns a partial analysis that says so', async () => {
  await withDirectUpstream(async () => {
    installTransport({ total: 20, failFromOffset: 5 });
    const result = await fetchResource('dengue', { limit: '5' }, { analyticsPages: 4 });
    assert.equal(result.scope.pagesRead, 1);
    assert.equal(result.scope.complete, false);
    assert.deepEqual(result.analytics.byState, [{ name: 'BA', value: 5 }]);
    assert.match(result.scope.note, /1 de 4 páginas/);
  });
});

test('the number of pages read is capped even when the source has more', async () => {
  await withDirectUpstream(async () => {
    installTransport({ total: 20 });
    const result = await fetchResource('dengue', { limit: '1' }, { analyticsPages: 5 });
    assert.equal(result.scope.pagesRead, 5);
    assert.equal(result.scope.rowsRead, 5);
    assert.equal(result.scope.complete, false);
  });
});

test('a failure on the first page is an error, not an empty analysis', async () => {
  await withDirectUpstream(async () => {
    installTransport({ total: 6, failFromOffset: 0 });
    await assert.rejects(() => fetchResource('dengue', { limit: '7' }, { analyticsPages: 3 }));
  });
});

test('pure builder: the threshold is applied to the combined pages, not to each page', () => {
  const pages = [rowsFor(2), rowsFor(2), rowsFor(2)];
  const scoped = buildScopedAnalytics(RESOURCES.dengue, 'dengue', pages, { totalRecordsReported: 6, complete: true, requestedPages: 3 });
  assert.deepEqual(scoped.analytics.byState, [{ name: 'BA', value: 6 }]);
  assert.equal(scoped.privacy.suppressedGroups, 0);
  assert.equal(scoped.scope.rowsRead, 6);
});

test('pure builder: groups below the threshold across all pages are still suppressed', () => {
  const pages = [rowsFor(2), rowsFor(2)];
  const scoped = buildScopedAnalytics(RESOURCES.dengue, 'dengue', pages, { totalRecordsReported: 4, complete: true, requestedPages: 2 });
  assert.deepEqual(scoped.analytics.byState, []);
  assert.equal(scoped.privacy.suppressedGroups, 1);
  assert.equal(scoped.analytics.dimensions.territory.status, 'suppressed');
});

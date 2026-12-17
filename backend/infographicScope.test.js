import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchResource, getSourceStatus } from './ministry.js';
import { setDataGatewayTransport } from './dataGateway.js';
import { buildScopedAnalytics } from './scopedAnalytics.js';
import { RESOURCES } from './resources.js';

// Offline: the transport is a fake. No DEMAS endpoint is contacted. The Swagger fixture
// covers the active dengue and Zika arbovirus operations.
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
    },
    '/arboviroses/zikavirus': { get: { parameters: [
      { name: 'limit', in: 'query', type: 'integer', default: 100, description: 'Quantidade. Deve ser menor ou igual a 1000.' },
      { name: 'offset', in: 'query', type: 'integer', description: 'Índice da página iniciado em zero.' }
    ] } },
    '/arboviroses/chikungunya': { get: { parameters: [
      { name: 'limit', in: 'query', type: 'integer', default: 100, description: 'Quantidade. Deve ser menor ou igual a 1000.' },
      { name: 'offset', in: 'query', type: 'integer', description: 'Índice da página iniciado em zero.' }
    ] } },
    '/vigilancia-e-meio-ambiente/sinan-febre-maculosa': {
      get: {
        parameters: [
          { name: 'nu_ano', in: 'query', type: 'string', description: 'Ano da notificação' },
          { name: 'sg_uf', in: 'query', type: 'string', description: 'UF de residência' },
          { name: 'id_municip', in: 'query', type: 'string', description: 'Município de notificação' },
          { name: 'limit', in: 'query', type: 'integer', default: 100, description: 'Quantidade. Deve ser menor ou igual a 1000.' },
          { name: 'offset', in: 'query', type: 'integer', description: 'Índice da página iniciado em zero.' }
        ]
      }
    }
  }
};

// Each row is one notification in the same municipality and year, so every page contributes
// to a single group. Splitting that group per page would suppress it; combining pages must not.
const rowsFor = count => Array.from({ length: count }, (_, index) => ({ nu_ano: 2001, id_municip: '2927408', sg_uf: 'BA', fixture_sequence: index }));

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
    // Offset pagination ends when the final page contains fewer rows than the requested limit.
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
    assert.equal(result.scope.interruptionReason, 'upstream_error');
    assert.match(result.scope.note, /falhou após 1 página/);
  });
});

test('Zika and Chikungunya infographic scans are capped at ten pages and explicitly partial', async () => {
  await withDirectUpstream(async () => {
    for (const resource of ['zika', 'chikungunya']) {
      const requests = installTransport({ total: 20 });
      const result = await fetchResource(resource, { limit: '1', id_municip: '2927408' }, { analyticsPages: 1000 });
      assert.equal(result.scope.requestedPages, 10, `${resource} must use the disease-specific page cap`);
      assert.equal(result.scope.pagesRead, 10);
      assert.equal(result.scope.rowsRead, 10);
      assert.equal(result.scope.complete, false);
      assert.equal(result.scope.interruptionReason, 'page_limit');
      assert.deepEqual(requests.map(request => request.offset), Array.from({ length: 10 }, (_, index) => index));
    }
  });
});

test('a manual refresh bypasses a short-lived partial cache and re-queries the source', async () => {
  await withDirectUpstream(async () => {
    installTransport({ total: 20, failFromOffset: 5 });
    const filters = { limit: '5', id_municip: '2927409' };
    const partial = await fetchResource('zika', filters, { analyticsPages: 1000 });
    assert.equal(partial.scope.complete, false);

    let dataCalls = 0;
    setDataGatewayTransport({
      get: async url => {
        if (url.includes('/static/swagger.json')) return { status: 200, data: SWAGGER };
        dataCalls += 1;
        return { status: 200, data: rowsFor(6).slice(Number(new URL(url).searchParams.get('offset') || 0), Number(new URL(url).searchParams.get('offset') || 0) + 5) };
      },
      post: async () => { throw new Error('gateway not used in this test'); }
    });
    const refreshed = await fetchResource('zika', filters, { analyticsPages: 1000, forceRefresh: true });
    assert.equal(dataCalls, 2, 'the refresh should fetch the first and terminal pages');
    assert.equal(refreshed.scope.complete, true);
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


test('the infographic continues from an explicitly requested row offset', async () => {
  await withDirectUpstream(async () => {
    const requests = installTransport({ total: 10 });
    const result = await fetchResource('dengue', { limit: '2', offset: '4' }, { analyticsPages: 2 });
    assert.deepEqual(requests.map(request => request.offset), [4, 6]);
    assert.equal(result.scope.rowsRead, 4);
    assert.equal(result.scope.complete, false);
  });
});

test('the infographic continues from an explicitly requested 1-based page', async () => {
  await withDirectUpstream(async () => {
    const parameters = SWAGGER.paths['/arboviroses/dengue'].get.parameters;
    parameters.push({ name: 'pagina', in: 'query', type: 'integer', default: 1, description: 'Número da página iniciado em um.' });
    const requestedPages = [];
    setDataGatewayTransport({
      get: async url => {
        if (url.includes('/static/swagger.json')) return { status: 200, data: SWAGGER };
        const parsed = new URL(url);
        const page = Number(parsed.searchParams.get('pagina') || 1);
        const limit = Number(parsed.searchParams.get('limit') || 100);
        requestedPages.push(page);
        return { status: 200, data: rowsFor(12).slice((page - 1) * limit, page * limit) };
      },
      post: async () => { throw new Error('gateway not used in this test'); }
    });
    try {
      const result = await fetchResource('dengue', { limit: '2', pagina: '3' }, { analyticsPages: 2 });
      assert.deepEqual(requestedPages, [3, 4]);
      assert.equal(result.pagination.page, 3);
      assert.equal(result.scope.pagesRead, 2);
    } finally {
      parameters.pop();
    }
  });
});

test('a repeated upstream page is excluded and marks the infographic as partial', async () => {
  await withDirectUpstream(async () => {
    const requests = [];
    const repeatedRows = rowsFor(2);
    setDataGatewayTransport({
      get: async url => {
        if (url.includes('/static/swagger.json')) return { status: 200, data: SWAGGER };
        const parsed = new URL(url);
        requests.push(Number(parsed.searchParams.get('offset') || 0));
        return { status: 200, data: { total: 20, records: repeatedRows } };
      },
      post: async () => { throw new Error('gateway not used in this test'); }
    });
    const result = await fetchResource('dengue', { limit: '2', id_municip: '2927408' }, { analyticsPages: 4 });
    assert.deepEqual(requests, [0, 2]);
    assert.equal(result.scope.pagesRead, 1);
    assert.equal(result.scope.rowsRead, 2);
    assert.equal(result.scope.complete, false);
    assert.equal(result.scope.duplicatePageDetected, true);
    assert.equal(result.scope.duplicatePageNumber, 2);
    assert.match(result.scope.note, /repetiu a página 2/);
  });
});

test('source health checks report each dataset and never return global online for mixed failures', async () => {
  await withDirectUpstream(async () => {
    setDataGatewayTransport({
      get: async url => {
        const path = new URL(url).pathname;
        if (path.endsWith('/static/swagger.json')) return { status: 200, data: SWAGGER };
        if (path.endsWith('/arboviroses/chikungunya')) {
          throw Object.assign(new Error('upstream timeout'), { code: 'ETIMEDOUT' });
        }
        if (path.endsWith('/vacinacao/doses-aplicadas-pni-2025')
          || path.endsWith('/assistencia-a-saude/hospitais-e-leitos')) {
          return { status: 200, data: { message: 'payload changed' } };
        }
        if (path.endsWith('/cnes/tipounidades')) return { status: 200, data: [{ codigo: 1 }] };
        if (path.endsWith('/vacinacao/doses-aplicadas-pni-2026')) return { status: 200, data: [] };
        if (path.endsWith('/arboviroses/dengue') || path.endsWith('/arboviroses/zikavirus')) {
          return { status: 200, data: [{ nu_ano: 2025, id_municip: '2927408' }] };
        }
        if (path.endsWith('/assistencia-a-saude/cnes-leitos')
          || path.endsWith('/assistencia-a-saude/cnes-equipamentos')) {
          return { status: 200, data: [{ codigo_cnes: '1234567' }] };
        }
        throw new Error(`Unexpected source check: ${path}`);
      },
      post: async () => { throw new Error('gateway not used in this test'); }
    });
    const result = await getSourceStatus();
    const byId = new Map(result.endpoints.map(item => [item.id, item]));
    assert.equal(result.application, 'online');
    assert.equal(result.swagger, 'online');
    assert.equal(result.api, 'degraded');
    assert.equal(byId.get('dengue').status, 'online');
    assert.equal(byId.has('febreMaculosa'), false);
    assert.equal(byId.get('chikungunya').status, 'timeout');
    assert.equal(byId.get('vaccination2025').status, 'invalid_response');
    assert.equal(byId.get('vaccination2026').status, 'online');
    assert.equal(byId.get('hospitalsBeds').status, 'invalid_response');
    assert.equal(byId.get('cnesBeds').status, 'online');
    assert.equal(byId.get('cnesEquipment').status, 'online');
    assert.match(result.apiMessage, /endpoints não estão plenamente disponíveis/);
  });
});


test('the infographic automatically reads every page until the source confirms the end', async () => {
  await withDirectUpstream(async () => {
    const requests = installTransport({ total: 13 });
    const result = await fetchResource('dengue', { limit: '2' }, { analyticsPages: 1000 });
    assert.equal(result.scope.rowsRead, 13);
    assert.equal(result.scope.complete, true);
    assert.deepEqual(requests.map(request => request.offset), [0, 2, 4, 6, 8, 10, 12]);
  });
});

test('an endpoint without documented pagination is never marked complete after a full page', async () => {
  await withDirectUpstream(async () => {
    const parameters = SWAGGER.paths['/arboviroses/dengue'].get.parameters;
    const offsetIndex = parameters.findIndex(parameter => parameter.name === 'offset');
    const [offsetParameter] = parameters.splice(offsetIndex, 1);
    try {
      installTransport({ total: 6 });
      const result = await fetchResource('dengue', { limit: '2' }, { analyticsPages: 1000 });
      assert.equal(result.scope.rowsRead, 2);
      assert.equal(result.scope.complete, false);
      assert.match(result.scope.note, /parcial/);
    } finally {
      parameters.splice(offsetIndex, 0, offsetParameter);
    }
  });
});

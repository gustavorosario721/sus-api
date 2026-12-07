import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchResource, getResourceSchema, getSourceStatus } from './ministry.js';
import { setDataGatewayTransport } from './dataGateway.js';

// Offline pipeline tests: transports are replaced by fakes, so no DEMAS, IBGE, Render,
// or Supabase endpoint is contacted. The Swagger document below is a minimal structural
// fixture covering only the operations these tests exercise.
const SWAGGER = {
  info: { version: 'test-fixture' },
  paths: {
    '/arboviroses/dengue': {
      get: {
        parameters: [
          { name: 'limit', in: 'query', type: 'integer', default: 100, description: 'Quantidade. Deve ser menor ou igual a 1000.' },
          { name: 'offset', in: 'query', type: 'integer', description: 'Deslocamento em linhas iniciado em zero.' },
          { name: 'pagina', in: 'query', type: 'integer', default: 1, description: 'Número da página iniciado em um.' }
        ]
      }
    },
    '/cnes/tipounidades': { get: { parameters: [] } }
  }
};

const ARBO_ROWS = Array.from({ length: 6 }, (_, index) => ({ nu_ano: 2001, id_municip: '2927408', sg_uf: 'BA', index }));
const URL_HINTS = { swagger: '/static/swagger.json', data: '/arboviroses/dengue', status: '/cnes/tipounidades' };

function harness({ dataGet, dataPost } = {}) {
  const calls = { get: [], post: [] };
  const transport = {
    get: async (url, config) => {
      calls.get.push({ url, config });
      if (url.includes(URL_HINTS.swagger)) return { status: 200, data: SWAGGER };
      if (dataGet) return dataGet(url, config);
      return { status: 200, data: ARBO_ROWS };
    },
    post: async (url, body, config) => {
      calls.post.push({ url, body, config });
      if (body.url.includes(URL_HINTS.swagger)) return { status: 200, data: SWAGGER };
      if (dataPost) return dataPost(body, config);
      return { status: 200, data: ARBO_ROWS };
    }
  };
  setDataGatewayTransport(transport);
  return calls;
}

const GATEWAY_ENV = { RENDER_DATA_GATEWAY_URL: 'https://gw.example.test', RENDER_DATA_GATEWAY_TOKEN: 'test-token-not-real' };

async function withEnv(vars, fn) {
  // Os testes simulam ambientes locais/Render independentemente do host que executa
  // o runner (incluindo VERCEL=1/VERCEL_ENV=production nos builds da Vercel).
  const isolatedVars = { VERCEL: undefined, VERCEL_ENV: undefined, ...vars };
  const saved = {};
  for (const [key, value] of Object.entries(isolatedVars)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test.beforeEach(() => setDataGatewayTransport(null));

test('a valid DEMAS-shaped response is aggregated, cached, and reported as online', async () => {
  await withEnv({ NODE_ENV: undefined, ...GATEWAY_ENV, RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined }, async () => {
    const calls = harness();
    const result = await fetchResource('dengue', { nu_ano: '2001' });
    assert.equal(result.sourceStatus, 'online');
    assert.equal(result.records.length, 1);
    assert.equal(result.records[0].registros_na_pagina, 6);
    const dataCalls = calls.get.filter(call => call.url.includes(URL_HINTS.data)).length;
    assert.equal(dataCalls, 1);
    assert.equal(calls.get.find(call => call.url.includes(URL_HINTS.data)).config.timeout, 40000);
  });
});

test('a year-filtered Dengue request uses one long upstream attempt instead of two short retries', async () => {
  await withEnv({ NODE_ENV: undefined, RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined }, async () => {
    let attempts = 0;
    const calls = harness({ dataGet: () => {
      attempts += 1;
      throw Object.assign(new Error('upstream timeout'), { code: 'ECONNABORTED' });
    } });
    await assert.rejects(fetchResource('dengue', { nu_ano: '2024' }), { code: 'UPSTREAM_TIMEOUT' });
    assert.equal(attempts, 1);
    assert.equal(calls.get.find(call => call.url.includes(URL_HINTS.data)).config.timeout, 40000);
  });
});

test('explicit page numbers are preserved instead of being reset to the first page', async () => {
  await withEnv({ NODE_ENV: undefined, RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined }, async () => {
    const calls = harness();
    const result = await fetchResource('dengue', { pagina: '2' });
    const dataRequest = calls.get.find(call => call.url.includes(URL_HINTS.data));
    assert.ok(dataRequest, 'the official data endpoint is requested');
    assert.equal(new URL(dataRequest.url).searchParams.get('pagina'), '2');
    assert.equal(result.pagination.page, 2);
    assert.equal(result.pagination.hasPrevious, true);
  });
});

test('the first page is used only when no page number or row offset was supplied', async () => {
  await withEnv({ NODE_ENV: undefined, RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined }, async () => {
    const calls = harness();
    const result = await fetchResource('dengue', {});
    const dataRequest = calls.get.find(call => call.url.includes(URL_HINTS.data));
    assert.equal(new URL(dataRequest.url).searchParams.get('pagina'), '1');
    assert.equal(result.pagination.page, 1);
  });
});

test('an unexpected JSON structure is rejected with UPSTREAM_INVALID_RESPONSE and never cached as success', async () => {
  await withEnv({ NODE_ENV: undefined, RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined }, async () => {
    let dataAttempts = 0;
    harness({ dataGet: () => { dataAttempts += 1; return { status: 200, data: { status: 'ok', mensagem: 'x' } }; } });
    for (let round = 0; round < 2; round += 1) {
      await assert.rejects(fetchResource('dengue', { nu_ano: '2002' }), error => {
        assert.equal(error.code, 'UPSTREAM_INVALID_RESPONSE');
        assert.equal(error.status, 502);
        assert.equal(error.publicMessage.includes('Os dados não foram atualizados'), true);
        return true;
      });
    }
    assert.equal(dataAttempts, 2, 'the invalid response was not served from cache on the second call');
  });
});

test('a non-JSON 2xx body (HTML maintenance page) is rejected, not reported as an empty dataset', async () => {
  await withEnv({ NODE_ENV: undefined, RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined }, async () => {
    harness({ dataGet: () => ({ status: 200, data: '<html>Manutenção</html>' }) });
    await assert.rejects(fetchResource('dengue', { nu_ano: '2003' }), { code: 'UPSTREAM_INVALID_RESPONSE' });
  });
});

test('a valid empty dataset is cached and reported as online with zero records', async () => {
  await withEnv({ NODE_ENV: undefined, RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined }, async () => {
    const calls = harness({ dataGet: () => ({ status: 200, data: { data: [] } }) });
    const first = await fetchResource('dengue', { nu_ano: '2004' });
    assert.equal(first.sourceStatus, 'online');
    assert.equal(first.records.length, 0);
    const second = await fetchResource('dengue', { nu_ano: '2004' });
    assert.equal(second.cache.hit, true, 'a valid empty result is cached normally');
    assert.equal(calls.get.filter(call => call.url.includes(URL_HINTS.data)).length, 1);
  });
});

test('gateway token rejection is reported as a gateway authentication problem, never a source restriction', async () => {
  await withEnv({ NODE_ENV: 'production', ...GATEWAY_ENV }, async () => {
    harness({ dataPost: () => { throw Object.assign(new Error('401'), { response: { status: 401, data: { code: 'GATEWAY_UNAUTHORIZED' } } }); } });
    await assert.rejects(fetchResource('dengue', { nu_ano: '2005' }), error => {
      assert.equal(error.code, 'GATEWAY_AUTHENTICATION_FAILED');
      assert.equal(error.scope, 'gateway');
      assert.equal(error.accessStatus, undefined);
      assert.equal(error.upstreamStatus, undefined);
      return true;
    });
  });
});

test('a source 403 forwarded through the gateway is reported as a source restriction with the real status', async () => {
  await withEnv({ NODE_ENV: 'production', ...GATEWAY_ENV }, async () => {
    harness({ dataPost: () => { throw Object.assign(new Error('502'), { response: { status: 502, data: { code: 'UPSTREAM_HTTP_ERROR', upstreamStatus: 403 } } }); } });
    await assert.rejects(fetchResource('dengue', { nu_ano: '2006' }), error => {
      assert.equal(error.code, 'UPSTREAM_RESTRICTED');
      assert.equal(error.accessStatus, 'restricted');
      assert.equal(error.upstreamStatus, 403);
      assert.equal(error.scope, 'source');
      return true;
    });
  });
});

test('production without a gateway fetches the official source directly from the Vercel function', async () => {
  await withEnv({ NODE_ENV: 'production', RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined, HEALTH_ALLOW_DIRECT_UPSTREAM: undefined }, async () => {
    const calls = harness();
    const result = await fetchResource('dengue', { nu_ano: '2007' });
    assert.equal(result.sourceStatus, 'online');
    assert.ok(calls.get.some(call => call.url.includes(URL_HINTS.data)), 'the resource request must go directly to the official API');
    assert.equal(calls.post.length, 0, 'no external gateway is required');
  });
});

test('direct upstream 503 is retried exactly once more (two attempts in total)', async () => {
  await withEnv({ NODE_ENV: undefined, RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined }, async () => {
    let dataAttempts = 0;
    harness({ dataGet: () => { dataAttempts += 1; throw Object.assign(new Error('503'), { response: { status: 503 } }); } });
    await assert.rejects(fetchResource('dengue', { limit: '99' }), { code: 'UPSTREAM_UNAVAILABLE' });
    assert.equal(dataAttempts, 2);
  });
});

test('gateway mode performs one backend call per request; the gateway owns upstream retries', async () => {
  await withEnv({ NODE_ENV: 'production', ...GATEWAY_ENV }, async () => {
    let dataAttempts = 0;
    harness({ dataPost: body => {
      if (!body.url.includes(URL_HINTS.data)) return { status: 200, data: SWAGGER };
      dataAttempts += 1;
      throw Object.assign(new Error('502'), { response: { status: 502, data: { code: 'UPSTREAM_HTTP_ERROR', upstreamStatus: 503 } } });
    } });
    await assert.rejects(fetchResource('dengue', { nu_ano: '2009' }), { code: 'UPSTREAM_UNAVAILABLE' });
    assert.equal(dataAttempts, 1, 'no duplicate retry layer above the gateway');
  });
});

test('prototype-like resource names are not found and never trigger a schema lookup', async () => {
  await withEnv({ NODE_ENV: undefined, RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined }, async () => {
    const calls = harness();
    for (const name of ['constructor', '__proto__', 'toString']) {
      await assert.rejects(fetchResource(name, {}), { status: 404 });
      await assert.rejects(getResourceSchema(name), { status: 404 });
    }
    assert.equal(calls.get.length, 0);
  });
});

test('source status treats an invalid 200 body as unavailable, not online', async () => {
  await withEnv({ NODE_ENV: undefined, RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined }, async () => {
    setDataGatewayTransport({
      get: async url => (url.includes(URL_HINTS.swagger) ? { status: 200, data: SWAGGER } : { status: 200, data: '<html>' }),
      post: async () => { throw new Error('unexpected post'); }
    });
    const status = await getSourceStatus();
    assert.equal(status.api, 'unavailable');
    assert.equal(status.apiLayer, 'source');
  });
});

test('source status in Vercel direct mode verifies the official API instead of a gateway', async () => {
  await withEnv({ NODE_ENV: 'production', RENDER_DATA_GATEWAY_URL: undefined, RENDER_DATA_GATEWAY_TOKEN: undefined, HEALTH_ALLOW_DIRECT_UPSTREAM: undefined }, async () => {
    harness({ dataGet: () => ({ status: 200, data: [{ codigo: 1, descricao: 'Unidade de teste' }] }) });
    const status = await getSourceStatus();
    assert.equal(status.api, 'degraded', 'a successful health check for one route does not make all monitored endpoints healthy');
    assert.equal(status.apiLayer, 'source');
    assert.ok(status.endpoints.some(endpoint => endpoint.status === 'online'));
    assert.ok(status.endpoints.some(endpoint => endpoint.status !== 'online'));
  });
});

import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { requestExternalJson, getDataGatewayStatus, gatewayCallTimeoutMs, setDataGatewayTransport } from './dataGateway.js';
import { createDeadline } from './deadline.js';
import { classifyUpstreamError } from './upstreamErrors.js';

const GATEWAY_ENV = {
  RENDER_DATA_GATEWAY_URL: 'https://gw.example.test',
  RENDER_DATA_GATEWAY_TOKEN: 'test-token-not-real'
};
const UPSTREAM = 'https://apidadosabertos.saude.gov.br/cnes/tipounidades';

function fakeTransport(handlers = {}) {
  const calls = [];
  return {
    calls,
    get: async (url, config) => { calls.push({ method: 'get', url, config }); return (handlers.get || (() => ({ status: 200, data: [] })))(url, config); },
    post: async (url, body, config) => { calls.push({ method: 'post', url, body, config }); return (handlers.post || (() => ({ status: 200, data: [] })))(url, body, config); }
  };
}

afterEach(() => setDataGatewayTransport(null));

test('modes: no gateway configuration uses direct official-source access in every environment', () => {
  assert.equal(getDataGatewayStatus({}).mode, 'direct');
  assert.equal(getDataGatewayStatus({ NODE_ENV: 'production' }).mode, 'direct');
  assert.equal(getDataGatewayStatus({ NODE_ENV: 'production', HEALTH_ALLOW_DIRECT_UPSTREAM: 'true' }).mode, 'direct');
  assert.equal(getDataGatewayStatus({ NODE_ENV: 'production', RENDER_DATA_GATEWAY_URL: 'https://gw.example.test' }).mode, 'misconfigured');
  assert.equal(getDataGatewayStatus({ NODE_ENV: 'production', ...GATEWAY_ENV }).mode, 'render');
});

test('production uses direct official-source requests when no gateway is configured', async () => {
  const transport = fakeTransport();
  setDataGatewayTransport(transport);
  const response = await requestExternalJson(UPSTREAM, {}, { NODE_ENV: 'production' });
  assert.deepEqual(response.data, []);
  assert.equal(transport.calls.length, 1);
  assert.equal(transport.calls[0].method, 'get');
  assert.equal(transport.calls[0].url, UPSTREAM);
});

test('Vercel ignores retired Render gateway variables and calls official sources directly', async () => {
  const vercelEnv = {
    VERCEL: '1',
    VERCEL_ENV: 'production',
    NODE_ENV: 'production',
    ...GATEWAY_ENV
  };
  assert.equal(getDataGatewayStatus(vercelEnv).mode, 'direct');

  const transport = fakeTransport();
  setDataGatewayTransport(transport);
  const response = await requestExternalJson(UPSTREAM, {}, vercelEnv);
  assert.deepEqual(response.data, []);
  assert.equal(transport.calls.length, 1);
  assert.equal(transport.calls[0].method, 'get');
  assert.equal(transport.calls[0].url, UPSTREAM);
});

test('explicit direct opt-in still allows direct requests in production', async () => {
  const transport = fakeTransport();
  setDataGatewayTransport(transport);
  await requestExternalJson(UPSTREAM, { timeout: 5000 }, { NODE_ENV: 'production', HEALTH_ALLOW_DIRECT_UPSTREAM: 'true' });
  assert.equal(transport.calls[0].method, 'get');
  assert.equal(transport.calls[0].url, UPSTREAM);
});

test('misconfigured gateway variables produce a configuration error without any request', async () => {
  const transport = fakeTransport();
  setDataGatewayTransport(transport);
  await assert.rejects(requestExternalJson(UPSTREAM, {}, { RENDER_DATA_GATEWAY_URL: 'https://gw.example.test' }), { code: 'DATA_GATEWAY_MISCONFIGURED' });
  assert.equal(transport.calls.length, 0);
});

test('gateway URL must be HTTPS outside local development', async () => {
  setDataGatewayTransport(fakeTransport());
  await assert.rejects(requestExternalJson(UPSTREAM, {}, { RENDER_DATA_GATEWAY_URL: 'http://gw.example.test', RENDER_DATA_GATEWAY_TOKEN: 'x', NODE_ENV: 'production' }), { code: 'DATA_GATEWAY_MISCONFIGURED' });
});

test('gateway call sends the upstream URL, bounded per-attempt timeout, and a total budget for the gateway', async () => {
  const transport = fakeTransport({ post: () => ({ status: 200, data: [{ codigo: 1 }] }) });
  setDataGatewayTransport(transport);
  const deadline = createDeadline(50000);
  const response = await requestExternalJson(UPSTREAM, { timeout: 60000, deadline }, GATEWAY_ENV);
  assert.deepEqual(response.data, [{ codigo: 1 }]);
  const [call] = transport.calls;
  assert.equal(call.url, 'https://gw.example.test/v1/proxy');
  assert.equal(call.body.url, UPSTREAM);
  assert.ok(call.body.upstreamTimeoutMs <= 40000, 'attempt timeout is capped by the upstream maximum');
  assert.ok(call.body.totalBudgetMs <= 50000 - 2000, 'gateway budget leaves a margin for the caller');
  assert.ok(call.config.timeout <= 50000, 'gateway call never exceeds the backend budget');
  assert.equal(call.config.headers.Authorization, 'Bearer test-token-not-real');
});

test('gateway call timeout is capped by the remaining deadline', async () => {
  let now = 0;
  const deadline = createDeadline(20000, () => now);
  now = 5000;
  const transport = fakeTransport({ post: () => ({ status: 200, data: [] }) });
  setDataGatewayTransport(transport);
  await requestExternalJson(UPSTREAM, { deadline }, GATEWAY_ENV);
  assert.ok(transport.calls[0].config.timeout <= 15000);
});

test('an exhausted deadline stops before any request is made', async () => {
  let now = 0;
  const deadline = createDeadline(100, () => now);
  now = 10000;
  const transport = fakeTransport();
  setDataGatewayTransport(transport);
  await assert.rejects(requestExternalJson(UPSTREAM, { deadline }, GATEWAY_ENV), { code: 'ETIMEDOUT', deadlineExceeded: true });
  assert.equal(transport.calls.length, 0);
});

test('gateway HTTP errors are marked as gateway failures with their body code preserved', async () => {
  const error = Object.assign(new Error('Request failed with status code 401'), {
    response: { status: 401, data: { code: 'GATEWAY_UNAUTHORIZED', error: 'x' } }
  });
  setDataGatewayTransport(fakeTransport({ post: () => { throw error; } }));
  await assert.rejects(requestExternalJson(UPSTREAM, {}, GATEWAY_ENV), thrown => {
    assert.equal(thrown.gateway, true);
    assert.equal(thrown.gatewayBody.code, 'GATEWAY_UNAUTHORIZED');
    assert.equal(classifyUpstreamError(thrown).kind, 'gateway_auth');
    return true;
  });
});

test('gateway transport failures distinguish timeouts from refused connections', async () => {
  setDataGatewayTransport(fakeTransport({ post: () => { throw Object.assign(new Error('timeout of 45000ms exceeded'), { code: 'ECONNABORTED' }); } }));
  await assert.rejects(requestExternalJson(UPSTREAM, {}, GATEWAY_ENV), thrown => {
    assert.equal(classifyUpstreamError(thrown).kind, 'gateway_timeout');
    return true;
  });
  setDataGatewayTransport(fakeTransport({ post: () => { throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }); } }));
  await assert.rejects(requestExternalJson(UPSTREAM, {}, GATEWAY_ENV), thrown => {
    assert.equal(classifyUpstreamError(thrown).kind, 'gateway_unavailable');
    return true;
  });
});

test('the gateway timeout env value is clamped to a bounded range', () => {
  assert.equal(gatewayCallTimeoutMs({}), 45000);
  assert.equal(gatewayCallTimeoutMs({ RENDER_DATA_GATEWAY_TIMEOUT_MS: '90000' }), 50000);
  assert.equal(gatewayCallTimeoutMs({ RENDER_DATA_GATEWAY_TIMEOUT_MS: '1000' }), 5000);
  assert.equal(gatewayCallTimeoutMs({ RENDER_DATA_GATEWAY_TIMEOUT_MS: 'abc' }), 45000);
});

test('an invalid Accept header is rejected before any gateway request', async () => {
  const transport = fakeTransport();
  setDataGatewayTransport(transport);
  await assert.rejects(requestExternalJson(UPSTREAM, { headers: { Accept: 'application/json\r\nX-Injected: 1' } }, GATEWAY_ENV), { code: 'DATA_GATEWAY_INVALID_REQUEST' });
  assert.equal(transport.calls.length, 0);
});

test('direct requests use the bounded attempt timeout and never exceed the remaining budget', async () => {
  let now = 0;
  const deadline = createDeadline(3000, () => now);
  const transport = fakeTransport();
  setDataGatewayTransport(transport);
  await requestExternalJson(UPSTREAM, { timeout: 12000, deadline }, {});
  assert.equal(transport.calls[0].config.timeout, 3000);
});

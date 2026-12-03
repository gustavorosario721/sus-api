import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyUpstreamError, toClientError, PUBLIC_MESSAGES } from './upstreamErrors.js';

const gatewayResponse = (status, body) => ({ gateway: true, gatewayBody: body, response: { status, data: body } });

test('source-level classification is unchanged for direct upstream errors', () => {
  assert.deepEqual(classifyUpstreamError({ response: { status: 400 } }), { code: 'UPSTREAM_INVALID_FILTER', status: 422, kind: 'invalid_filter' });
  assert.deepEqual(classifyUpstreamError({ response: { status: 404 } }), { code: 'UPSTREAM_UNAVAILABLE', status: 502, kind: 'unavailable' });
  assert.deepEqual(classifyUpstreamError({ response: { status: 503 } }), { code: 'UPSTREAM_UNAVAILABLE', status: 502, kind: 'unavailable' });
  assert.equal(classifyUpstreamError({ response: { status: 413 } }).kind, 'too_large');
});

test('an invalid internal gateway token is never reported as a source restriction', () => {
  const failure = classifyUpstreamError(gatewayResponse(401, { code: 'GATEWAY_UNAUTHORIZED' }));
  assert.equal(failure.kind, 'gateway_auth');
  assert.notEqual(failure.kind, 'restricted');
  const client = toClientError(Object.assign(new Error('x'), gatewayResponse(401, { code: 'GATEWAY_UNAUTHORIZED' })));
  assert.equal(client.scope, 'gateway');
  assert.equal(client.accessStatus, undefined);
  assert.equal(client.upstreamStatus, undefined);
});

test('gateway misconfiguration is reported as configuration, not as a network failure', () => {
  assert.equal(classifyUpstreamError({ code: 'DATA_GATEWAY_MISCONFIGURED' }).kind, 'gateway_config');
  assert.equal(classifyUpstreamError(gatewayResponse(503, { code: 'GATEWAY_NOT_CONFIGURED' })).kind, 'gateway_config');
  assert.equal(classifyUpstreamError({ code: 'DATA_GATEWAY_NOT_CONFIGURED' }).kind, 'gateway_config');
});

test('gateway path and query rejections are distinguished from source denials', () => {
  assert.equal(classifyUpstreamError(gatewayResponse(403, { code: 'GATEWAY_UPSTREAM_NOT_ALLOWED' })).kind, 'gateway_request');
  assert.equal(classifyUpstreamError(gatewayResponse(400, { code: 'GATEWAY_QUERY_NOT_ALLOWED' })).kind, 'gateway_request');
});

test('a source 403 forwarded through the gateway is still reported as a source restriction', () => {
  const failure = classifyUpstreamError(gatewayResponse(502, { code: 'UPSTREAM_HTTP_ERROR', upstreamStatus: 403 }));
  assert.equal(failure.kind, 'restricted');
  const client = toClientError(Object.assign(new Error('x'), gatewayResponse(502, { code: 'UPSTREAM_HTTP_ERROR', upstreamStatus: 403 })));
  assert.equal(client.scope, 'source');
  assert.equal(client.accessStatus, 'restricted');
  assert.equal(client.upstreamStatus, 403);
});

test('gateway-reported upstream 429 and 400 map to source rate limit and invalid filter', () => {
  assert.equal(classifyUpstreamError(gatewayResponse(502, { code: 'UPSTREAM_HTTP_ERROR', upstreamStatus: 429 })).kind, 'rate_limit');
  assert.equal(classifyUpstreamError(gatewayResponse(502, { code: 'UPSTREAM_HTTP_ERROR', upstreamStatus: 400 })).kind, 'invalid_filter');
});

test('gateway rate limiting and busy states are distinct from source rate limiting', () => {
  assert.equal(classifyUpstreamError(gatewayResponse(429, { code: 'GATEWAY_RATE_LIMITED' })).kind, 'gateway_rate_limit');
  assert.equal(classifyUpstreamError(gatewayResponse(503, { code: 'GATEWAY_BUSY' })).kind, 'gateway_busy');
});

test('gateway transport failures distinguish timeouts (cold start) from unreachable services', () => {
  assert.equal(classifyUpstreamError({ gateway: true, gatewayTransport: true, timeout: true }).kind, 'gateway_timeout');
  assert.equal(classifyUpstreamError({ gateway: true, gatewayTransport: true, code: 'ECONNREFUSED' }).kind, 'gateway_unavailable');
});

test('oversized gateway responses are detected from the HTTP client message', () => {
  const failure = classifyUpstreamError({ gateway: true, gatewayTransport: true, message: 'maxContentLength size of 20971520 exceeded' });
  assert.equal(failure.kind, 'too_large');
});

test('invalid upstream responses are classified and never shown as success', () => {
  assert.equal(classifyUpstreamError({ invalidResponse: true, code: 'UPSTREAM_INVALID_RESPONSE' }).kind, 'invalid_response');
  assert.equal(classifyUpstreamError(gatewayResponse(502, { code: 'UPSTREAM_INVALID_RESPONSE' })).kind, 'invalid_response');
});

test('deadline exhaustion is classified as a timeout', () => {
  assert.equal(classifyUpstreamError({ code: 'ETIMEDOUT', deadlineExceeded: true }).kind, 'timeout');
});

test('toClientError leaves internal errors untouched so they keep generic 500 handling', () => {
  const internal = new TypeError('cannot read properties of undefined');
  assert.equal(toClientError(internal), internal);
  assert.equal(internal.publicMessage, undefined);
});

test('client messages never expose tokens, hosts, or stack traces', () => {
  const secret = 'super-secret-token-value';
  const failure = toClientError(Object.assign(new Error(`Authorization: Bearer ${secret}`), gatewayResponse(401, { code: 'GATEWAY_UNAUTHORIZED' })));
  assert.equal(failure.publicMessage.includes(secret), false);
  assert.equal(failure.publicMessage.includes('onrender'), false);
  for (const message of Object.values(PUBLIC_MESSAGES)) {
    assert.equal(/token|Bearer|stack|render\.com|onrender|apidadosabertos|servicodados/i.test(message), false, message);
  }
});

test('every public message is Portuguese user text with a stable internal code', () => {
  for (const [kind, message] of Object.entries(PUBLIC_MESSAGES)) {
    assert.ok(message.length > 20, `${kind} has a message`);
    assert.ok(!/[A-Z_]{6,}/.test(message), `${kind} message does not leak an identifier`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { getDataGatewayStatus } from './dataGateway.js';

test('usa o caminho direto por padrão, inclusive em produção Vercel, quando o gateway não está configurado', () => {
  assert.equal(getDataGatewayStatus({}).mode, 'direct');
  assert.equal(getDataGatewayStatus({ RENDER_DATA_GATEWAY_URL: '', RENDER_DATA_GATEWAY_TOKEN: '' }).mode, 'direct');
  assert.equal(getDataGatewayStatus({ NODE_ENV: 'production' }).mode, 'direct');
});

test('ativa Render somente quando URL e token estão presentes', () => {
  assert.equal(getDataGatewayStatus({
    RENDER_DATA_GATEWAY_URL: 'https://healthdata-gateway.onrender.com',
    RENDER_DATA_GATEWAY_TOKEN: 'secret'
  }).mode, 'render');
});

test('não mascara configuração parcial como modo direto', () => {
  assert.equal(getDataGatewayStatus({ RENDER_DATA_GATEWAY_URL: 'https://healthdata-gateway.onrender.com' }).mode, 'misconfigured');
  assert.equal(getDataGatewayStatus({ RENDER_DATA_GATEWAY_TOKEN: 'secret' }).mode, 'misconfigured');
});

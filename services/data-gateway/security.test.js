import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedUpstreamUrl, matchesBearerToken } from './security.js';

test('permite somente os serviços geográficos do IBGE', () => {
  assert.equal(isAllowedUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/estados/29?formato=application%2Fvnd.geo%2Bjson&qualidade=minima'), true);
  assert.equal(isAllowedUpstreamUrl('https://servicodados.ibge.gov.br/api/v1/localidades/estados/29/municipios'), true);
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br/static/swagger.json'), false);
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br/arboviroses/dengue'), false);
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br/cnes/estabelecimentos/1234567'), false);
});
test('rejeita host, protocolo e caminhos territoriais inválidos', () => {
  assert.equal(isAllowedUpstreamUrl('http://servicodados.ibge.gov.br/api/v3/malhas/estados/29'), false);
  assert.equal(isAllowedUpstreamUrl('https://example.com/api/v3/malhas/estados/29'), false);
  assert.equal(isAllowedUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/estados/99'), false);
  assert.equal(isAllowedUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/municipios/9999999'), false);
});
test('valida token Bearer em tempo constante', () => {
  assert.equal(matchesBearerToken('Bearer token-seguro', 'token-seguro'), true);
  assert.equal(matchesBearerToken('Bearer outro', 'token-seguro'), false);
  assert.equal(matchesBearerToken('token-seguro', 'token-seguro'), false);
  assert.equal(matchesBearerToken('Bearer x', ''), false);
});

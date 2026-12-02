import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedUpstreamUrl, matchesBearerToken } from './security.js';

test('permite apenas o Swagger oficial do Ministério da Saúde', () => {
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br/static/swagger.json'), true);
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br/static/outro.json'), false);
});

test('permite caminhos do catálogo público e bloqueia recursos restritos', () => {
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br/arboviroses/dengue?nu_ano=2025'), true);
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br/cnes/estabelecimentos/1234567'), true);
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br/vigilancia-e-meio-ambiente/sistema-de-informacao-sobre-mortalidade'), false);
});

test('permite somente endpoints territoriais conhecidos do IBGE', () => {
  assert.equal(isAllowedUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/estados/29?formato=application%2Fvnd.geo%2Bjson&qualidade=minima'), true);
  assert.equal(isAllowedUpstreamUrl('https://servicodados.ibge.gov.br/api/v1/localidades/estados/29/municipios'), true);
  assert.equal(isAllowedUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/municipios/2927408?formato=application%2Fvnd.geo%2Bjson&qualidade=minima'), true);
  assert.equal(isAllowedUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/municipios/9999999'), false);
  assert.equal(isAllowedUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/municipios/2927408?redirect=https://example.com'), false);
});

test('rejeita host, protocolo, porta e caminhos não autorizados', () => {
  assert.equal(isAllowedUpstreamUrl('http://apidadosabertos.saude.gov.br/arboviroses/dengue'), false);
  assert.equal(isAllowedUpstreamUrl('https://example.com/arboviroses/dengue'), false);
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br:8443/arboviroses/dengue'), false);
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br/../../admin'), false);
});

test('valida token Bearer sem comparação de strings simples', () => {
  assert.equal(matchesBearerToken('Bearer super-secret-token', 'super-secret-token'), true);
  assert.equal(matchesBearerToken('Bearer other', 'super-secret-token'), false);
  assert.equal(matchesBearerToken('super-secret-token', 'super-secret-token'), false);
  assert.equal(matchesBearerToken('Bearer x', ''), false);
});

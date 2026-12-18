import test from 'node:test';
import assert from 'node:assert/strict';
import { enrichMunicipalityResult, findExactRegion, findExactState, matchRegionSuggestions, matchStateSuggestions, regionForUf } from './territorySearch.js';

test('busca vazia não abre uma lista de todas as UFs sobre o mapa', () => {
  assert.deepEqual(matchStateSuggestions(''), []);
  assert.deepEqual(matchStateSuggestions(' '), []);
  assert.deepEqual(matchStateSuggestions('b'), []);
});

test('sigla exata tem prioridade sobre trechos coincidentes em outros nomes', () => {
  assert.deepEqual(matchStateSuggestions('ba').map(item => item.uf), ['BA']);
  assert.deepEqual(matchStateSuggestions('am').map(item => item.uf), ['AM']);
  assert.deepEqual(matchStateSuggestions('29').map(item => item.uf), ['BA']);
});

test('nomes de UFs aceitam prefixos e ignoram acentuação', () => {
  assert.deepEqual(matchStateSuggestions('Bahia').map(item => item.code), ['29']);
  assert.deepEqual(matchStateSuggestions('para').map(item => item.uf), ['PA', 'PB', 'PR']);
  assert.deepEqual(matchStateSuggestions('espirito').map(item => item.uf), ['ES']);
});

test('findExactState aceita nome sem acento, sigla e código oficial', () => {
  assert.equal(findExactState('Amapa')?.sigla, 'AP');
  assert.equal(findExactState('BA')?.nome, 'Bahia');
  assert.equal(findExactState('29')?.sigla, 'BA');
  assert.equal(findExactState('Bahia do Sul'), null);
});

test('classifica as UFs nas cinco regiões brasileiras', () => {
  assert.equal(regionForUf('BA'), 'Nordeste');
  assert.equal(regionForUf('29'), 'Nordeste');
  assert.equal(regionForUf('AM'), 'Norte');
  assert.equal(regionForUf('SP'), 'Sudeste');
  assert.equal(regionForUf('RS'), 'Sul');
  assert.equal(regionForUf('GO'), 'Centro-Oeste');
  assert.equal(regionForUf('XX'), '');
});

test('completa estado e região no resultado da localidade do IBGE', () => {
  assert.deepEqual(enrichMunicipalityResult({ code: '2923707', name: 'Paratinga' }), {
    code: '2923707', name: 'Paratinga', type: 'municipality', uf: 'BA', ufName: 'Bahia', region: 'Nordeste'
  });
});


test('busca regiões por nome completo e prefixo sem acentos', () => {
  assert.equal(findExactRegion('Nordeste'), 'Nordeste');
  assert.equal(findExactRegion('centro oeste'), 'Centro-Oeste');
  assert.deepEqual(matchRegionSuggestions('sud').map(item => item.code), ['Sudeste']);
  assert.deepEqual(matchRegionSuggestions('nor').map(item => item.code), ['Norte', 'Nordeste']);
});

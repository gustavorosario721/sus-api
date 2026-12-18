import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMunicipalityCode, resolveUfSigla } from './territoryUtils.js';

test('resolve every Brazilian state from its full display name', () => {
  const expected = {
    'Acre': 'AC', 'Alagoas': 'AL', 'Amazonas': 'AM', 'Amapá': 'AP', 'Bahia': 'BA',
    'Ceará': 'CE', 'Distrito Federal': 'DF', 'Espírito Santo': 'ES', 'Goiás': 'GO',
    'Maranhão': 'MA', 'Mato Grosso': 'MT', 'Mato Grosso do Sul': 'MS', 'Minas Gerais': 'MG',
    'Pará': 'PA', 'Paraíba': 'PB', 'Pernambuco': 'PE', 'Piauí': 'PI', 'Paraná': 'PR',
    'Rio de Janeiro': 'RJ', 'Rio Grande do Norte': 'RN', 'Rio Grande do Sul': 'RS',
    'Rondônia': 'RO', 'Roraima': 'RR', 'Santa Catarina': 'SC', 'São Paulo': 'SP',
    'Sergipe': 'SE', 'Tocantins': 'TO'
  };
  for (const [name, sigla] of Object.entries(expected)) assert.equal(resolveUfSigla(name), sigla, name);
});

test('resolve UF siglas, IBGE codes, municipality codes and displayed names', () => {
  assert.equal(resolveUfSigla('BA'), 'BA');
  assert.equal(resolveUfSigla('29'), 'BA');
  assert.equal(resolveUfSigla('2927408'), 'BA');
  assert.equal(resolveUfSigla('292740'), 'BA');
  assert.equal(resolveUfSigla('Rio de Janeiro (RJ)'), 'RJ');
  assert.equal(resolveUfSigla('Paraíba (PB)'), 'PB');
  assert.equal(resolveUfSigla('UF desconhecida'), null);
});


test('normalizes six- and seven-digit municipal identifiers without inventing digits', () => {
  assert.equal(normalizeMunicipalityCode('292740'), '292740');
  assert.equal(normalizeMunicipalityCode('2927408'), '2927408');
  assert.equal(normalizeMunicipalityCode('29.274-08'), '2927408');
  assert.equal(normalizeMunicipalityCode('BA'), null);
  assert.equal(normalizeMunicipalityCode('12345'), null);
});

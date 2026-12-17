import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIbgeMunicipalityCrosswalk, resolveSinanMunicipalityCode } from './municipalityCrosswalk.js';

test('correspondência exata entre código SINAN de seis dígitos e IBGE de sete', () => {
  const built = buildIbgeMunicipalityCrosswalk([{ id: 2927408, nome: 'Salvador' }]);
  assert.equal(built.stats.matchedCodes, 1);
  assert.deepEqual(resolveSinanMunicipalityCode('292740', '29', built.crosswalk), {
    status: 'matched', sourceCode: '292740', ibgeCode: '2927408', ufCode: '29'
  });
});
test('código ausente, inválido e desconhecido têm estados distintos', () => {
  const crosswalk = buildIbgeMunicipalityCrosswalk([{ id: 2927408 }]).crosswalk;
  assert.equal(resolveSinanMunicipalityCode('', '29', crosswalk).status, 'missing');
  assert.equal(resolveSinanMunicipalityCode('29A740', '29', crosswalk).status, 'invalid');
  assert.equal(resolveSinanMunicipalityCode('999999', '99', crosswalk).status, 'unknown');
});
test('códigos ambíguos são recusados e nunca associados por nome', () => {
  const built = buildIbgeMunicipalityCrosswalk([{ id: 2927401, nome: 'Nome A' }, { id: 2927408, nome: 'Nome B' }]);
  assert.equal(built.crosswalk.get('292740').status, 'ambiguous');
  assert.equal(resolveSinanMunicipalityCode('292740', '29', built.crosswalk).status, 'ambiguous');
});
test('códigos descontinuados permanecem sem associação a sucessores', () => {
  const crosswalk = new Map([['292740', { status: 'discontinued' }]]);
  assert.equal(resolveSinanMunicipalityCode('292740', '29', crosswalk).status, 'discontinued');
});
test('UF divergente ou inválida não produz código IBGE', () => {
  const crosswalk = buildIbgeMunicipalityCrosswalk([{ id: 2927408 }]).crosswalk;
  assert.equal(resolveSinanMunicipalityCode('292740', '35', crosswalk).status, 'uf_mismatch');
  assert.equal(resolveSinanMunicipalityCode('292740', 'XX', crosswalk).status, 'invalid_uf');
});
test('sem correspondência e sem crosswalk não gera município presumido', () => {
  assert.equal(resolveSinanMunicipalityCode('292741', '29', new Map()).status, 'unknown');
  assert.equal(resolveSinanMunicipalityCode('292740', '29', null).status, 'crosswalk_unavailable');
});

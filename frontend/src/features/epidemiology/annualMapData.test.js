import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAnnualMapData, MUNICIPALITIES_PER_UF } from './annualMapData.js';

test('mapa associa estados pelo código IBGE ou pela sigla da UF', () => {
  const result = buildAnnualMapData({ stateRows: [
    { territory_level: 'state', territory_code: '29', probable_cases: 120 },
    { territory_level: 'state', territory_code: 'SP', state_uf: 'SP', probable_cases: 300 }
  ] });
  assert.equal(result.states.get('29'), 120);
  assert.equal(result.states.get('35'), 300);
});

test('mapa preserva zero publicado e ignora valor ausente', () => {
  const result = buildAnnualMapData({ stateRows: [
    { territory_level: 'state', territory_code: '29', state_uf: 'BA', probable_cases: 0 },
    { territory_level: 'state', territory_code: '35', state_uf: 'SP', probable_cases: null }
  ] });
  assert.equal(result.states.get('29'), 0);
  assert.equal(result.states.has('35'), false);
});

test('soma municipal só substitui valor estadual com cobertura completa da UF', () => {
  const completeBA = Array.from({ length: MUNICIPALITIES_PER_UF.BA }, (_, index) => ({
    territory_level: 'municipality', territory_code: String(2900000 + index), state_uf: 'BA', probable_cases: 1
  }));
  const partialSP = [{ territory_level: 'municipality', territory_code: '3550308', state_uf: 'SP', probable_cases: 500 }];
  const result = buildAnnualMapData({ municipalityRows: [...completeBA, ...partialSP] });
  assert.equal(result.states.get('29'), MUNICIPALITIES_PER_UF.BA);
  assert.equal(result.states.has('35'), false);
});

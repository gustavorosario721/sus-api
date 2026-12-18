import test from 'node:test';
import assert from 'node:assert/strict';
import { UF_TABLE } from '../../geo3d/territories.js';
import {
  aggregateRegionTotals, filterAnnualRowsByTerritory, municipalityCodeFromRow, municipalityValue
} from './territoryScope.js';

test('agregação regional soma valores disponíveis e informa cobertura parcial', () => {
  const result = aggregateRegionTotals('Nordeste', UF_TABLE, new Map([
    ['29', 12], ['28', 0], ['26', null]
  ]));
  assert.equal(result.total, 12);
  assert.equal(result.availableStates, 2);
  assert.equal(result.expectedStates, 9);
  assert.equal(result.complete, false);
  assert.equal(result.hasData, true);
});

test('agregação regional preserva zero como valor conhecido', () => {
  const result = aggregateRegionTotals('Sul', UF_TABLE, new Map([['41', 0], ['42', 0], ['43', 0]]));
  assert.equal(result.total, 0);
  assert.equal(result.availableStates, 3);
  assert.equal(result.complete, true);
});

test('filtro territorial restringe estado, região e município sem alterar as linhas de origem', () => {
  const rows = [
    { territory_level: 'state', state_uf: 'BA', territory_code: '29' },
    { territory_level: 'state', state_uf: 'SP', territory_code: '35' },
    { territory_level: 'municipality', state_uf: 'BA', territory_code: '2927408', ibge_municipality_code: '2927408' },
    { territory_level: 'municipality', state_uf: 'BA', territory_code: '292740', ibge_municipality_code: '292740' },
    { territory_level: 'municipality', state_uf: 'BA', territory_code: '2910800', ibge_municipality_code: '2910800' }
  ];
  assert.equal(filterAnnualRowsByTerritory(rows, { level: 'state', uf: 'BA' }).length, 1);
  assert.equal(filterAnnualRowsByTerritory(rows, { level: 'region', code: 'Nordeste' }).length, 1);
  assert.equal(filterAnnualRowsByTerritory(rows, { level: 'municipality', code: '2927408' }).length, 2);
  assert.equal(rows.length, 5);
});

test('códigos de seis dígitos são reconhecidos sem fabricar dígito verificador', () => {
  assert.equal(municipalityCodeFromRow({ territory_code: '292740' }), '292740');
  assert.equal(municipalityCodeFromRow({ territory_code: '2927408' }), '2927408');
  assert.equal(municipalityCodeFromRow({ territory_code: 'abc' }), null);
  assert.equal(municipalityCodeFromRow({ ibge_municipality_code: 'sem código', territory_code: '2927408' }), '2927408');
  assert.equal(municipalityValue(new Map([['292740', 4]]), '2927408'), 4);
});

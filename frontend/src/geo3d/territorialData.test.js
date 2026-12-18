import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateTerritorialTotals, getField } from './territorialData.js';
import { stateCodeFromFeature, municipalityCodeFromFeature, ufByCode, ufBySigla } from './territories.js';

test('aggregates municipal and UF totals using official IBGE codes', () => {
  const rows = [
    { id_municip: '2927408', nu_ano: '2024', registros_na_pagina: '12' },
    { id_municip: '2927408', nu_ano: '2025', registros_na_pagina: '8' },
    { id_municip: '3550308', nu_ano: '2024', registros_na_pagina: '30' }
  ];
  const data = aggregateTerritorialTotals(rows);
  assert.equal(data.byMunicipality.get('2927408'), 20);
  assert.equal(data.byUf.get('29'), 20);
  assert.equal(data.byUf.get('35'), 30);
  assert.equal(data.totalMapped, 50);
  assert.deepEqual(data.years, ['2024', '2025']);
});

test('territories without a row stay absent instead of becoming zero', () => {
  const data = aggregateTerritorialTotals([{ id_municip: '2927408', registros_na_pagina: 5 }]);
  assert.equal(data.byUf.has('35'), false);
  assert.equal(data.byMunicipality.has('3550308'), false);
  assert.equal(data.byUf.get('35') || 0, 0);
});

test('records that cannot be matched to a UF are reported, not silently dropped', () => {
  const data = aggregateTerritorialTotals([
    { nu_ano: '2024', registros_na_pagina: 7 },
    { sg_uf: 'BA', registros_na_pagina: 3 }
  ]);
  assert.equal(data.unmappedRecords, 7);
  assert.equal(data.byUf.get('29'), 3);
  assert.equal(data.totalMapped, 3);
});

test('UF acronyms and numeric UF codes are both accepted', () => {
  const data = aggregateTerritorialTotals([{ sg_uf: 'sp', registros_na_pagina: 2 }, { uf: '33', registros_na_pagina: 4 }]);
  assert.equal(data.byUf.get('35'), 2);
  assert.equal(data.byUf.get('33'), 4);
});

test('rows without a numeric measure are not converted into invented counts', () => {
  const data = aggregateTerritorialTotals([{ sg_uf: 'BA' }, { sg_uf: 'BA', registros_na_pagina: 'x' }]);
  assert.equal(data.byUf.has('29'), false);
  assert.equal(data.unmeasuredRecords, 2);
});

test('getField tolerates case differences and ignores empty values', () => {
  assert.equal(getField({ NU_ANO: '2024' }, ['nu_ano']), '2024');
  assert.equal(getField({ nu_ano: '' , ano: '2023' }, ['nu_ano', 'ano']), '2023');
  assert.equal(getField(null, ['x']), undefined);
});

test('feature codes are read from IBGE property names and validated', () => {
  assert.equal(stateCodeFromFeature({ properties: { codarea: 29 } }), '29');
  assert.equal(municipalityCodeFromFeature({ properties: { codarea: '2927408' } }), '2927408');
  assert.equal(municipalityCodeFromFeature({ properties: { codarea: '292740' } }), null);
});

test('UF lookups use the official code table in both directions', () => {
  assert.equal(ufByCode('29').sigla, 'BA');
  assert.equal(ufBySigla('mg').nome, 'Minas Gerais');
  assert.equal(ufByCode('99'), null);
});


test('zero is preserved as a valid territorial measure', () => {
  const data = aggregateTerritorialTotals([
    { sg_uf: 'BA', registros_na_pagina: 0 },
    { sg_uf: 'SP', registros_na_pagina: '0' },
    { sg_uf: 'RJ' }
  ]);
  assert.equal(data.byUf.get('29'), 0);
  assert.equal(data.byUf.get('35'), 0);
  assert.equal(data.byUf.has('33'), false);
  assert.equal(data.unmeasuredRecords, 1);
  assert.equal(data.totalMapped, 0);
});

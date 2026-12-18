import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAnnualFilters, annualFiltersForResponse } from './annualFilters.js';

test('mantém filtros legados de uma doença e um ano', () => {
  const filters = parseAnnualFilters({ doenca:'dengue', ano:'2025', nivel:'state' });
  assert.deepEqual(filters.doencas,['dengue']);
  assert.deepEqual(filters.anos,[2025]);
  assert.equal(filters.nivel,'state');
  assert.equal(filters.pagina,1);
  assert.equal(filters.limite,200);
  assert.equal(annualFiltersForResponse(filters).doenca,'dengue');
});

test('aceita seleção múltipla de doenças e anos para dashboards comparativos', () => {
  const filters = parseAnnualFilters({ doencas:'dengue,zika,chikungunya', anos:'2019,2022,2026', nivel:'state', pagina:'2', limite:'5000' });
  assert.deepEqual(filters.doencas,['dengue','zika','chikungunya']);
  assert.deepEqual(filters.anos,[2019,2022,2026]);
  assert.equal(filters.pagina,2);
  assert.equal(filters.limite,5000);
});

test('rejeita lotes de resposta maiores que cinco mil linhas', () => {
  assert.throws(() => parseAnnualFilters({ nivel:'municipality', limite:'5001' }), error => error.status === 400);
});

test('permite filtrar diretamente por código IBGE municipal sem UF redundante', () => {
  const filters = parseAnnualFilters({ codigo_municipio:'2927408', ano:'2024' });
  assert.equal(filters.nivel,'municipality');
  assert.equal(filters.codigo_municipio,'2927408');
});

test('valida correspondência entre código IBGE municipal e UF', () => {
  assert.throws(() => parseAnnualFilters({ nivel:'municipality', codigo_municipio:'2927408', uf:'SP' }), error => error.code === 'MUNICIPALITY_UF_MISMATCH');
});

test('permite explorar municípios de todo o Brasil sem filtrar UF', () => {
  const filters = parseAnnualFilters({ nivel:'municipality', ano:'2025' });
  assert.equal(filters.nivel, 'municipality');
  assert.equal(filters.uf, undefined);
});

test('rejeita anos fora da janela publicada de 2019 a 2026', () => {
  assert.throws(() => parseAnnualFilters({ ano:'2027' }), error => error.status === 400 && error.code === 'INVALID_ANNUAL_FILTERS');
  assert.throws(() => parseAnnualFilters({ anos:'2018,2025' }), /Valor inválido em anos/);
});

test('rejeita combinações ambíguas de filtros simples e múltiplos', () => {
  assert.throws(() => parseAnnualFilters({ doenca:'dengue', doencas:'zika' }), /Use doenca ou doencas/);
  assert.throws(() => parseAnnualFilters({ ano:'2025', anos:'2024,2025' }), /Use ano ou anos/);
});

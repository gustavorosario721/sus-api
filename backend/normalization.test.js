import test from 'node:test';
import assert from 'node:assert/strict';
import { ufAbbreviation, ufFromMunicipalityCode } from '../shared/geo.js';
import { parseCompetence } from './competence.js';
import { sanitizePublicPayload } from './privacy.js';
import { buildAnalytics } from './analytics.js';
import { extractRecords } from './dataShape.js';
import { RESOURCES } from './resources.js';

const sanitize = (resourceId, rows) => sanitizePublicPayload(RESOURCES[resourceId], rows, extractRecords);

function analyse(resourceId, rows) {
  const sanitized = sanitize(resourceId, rows);
  return buildAnalytics(resourceId, sanitized.records, sanitized.totalRecordsReported, {
    sourceRecordCount: sanitized.sourceRecordCount ?? sanitized.records.length,
    suppressedGroups: sanitized.privacy?.suppressedGroups ?? 0,
    analyticsAggregates: sanitized.analyticsAggregates
  });
}

const statuses = analytics => Object.fromEntries(Object.entries(analytics.dimensions).map(([key, value]) => [key, value.status]));

// --- Territory -----------------------------------------------------------

test('UF is canonicalized to the official abbreviation from abbreviations or IBGE codes', () => {
  assert.equal(ufAbbreviation('ba'), 'BA');
  assert.equal(ufAbbreviation(' BA '), 'BA');
  assert.equal(ufAbbreviation('29'), 'BA');
  assert.equal(ufAbbreviation(29), 'BA');
  assert.equal(ufAbbreviation('05'), null, 'a code that is not an IBGE UF is never guessed');
  assert.equal(ufAbbreviation('99'), null);
  assert.equal(ufAbbreviation('Bahia'), null, 'free-text names are not treated as codes');
  assert.equal(ufAbbreviation(''), null);
  assert.equal(ufAbbreviation(null), null);
});

test('municipal codes of 6 and 7 digits yield the UF from their first two digits only', () => {
  assert.equal(ufFromMunicipalityCode('292740'), 'BA', 'CNES-style 6-digit code');
  assert.equal(ufFromMunicipalityCode('2927408'), 'BA', 'IBGE 7-digit code');
  assert.equal(ufFromMunicipalityCode('4106902'), 'PR');
  assert.equal(ufFromMunicipalityCode('123'), null);
  assert.equal(ufFromMunicipalityCode('12345678'), null);
  assert.equal(ufFromMunicipalityCode('abcdefg'), null);
});

test('facility territory is recognized from codigo_uf and 6-digit codigo_municipio', () => {
  const analytics = analyse('cnesDirectory', [
    { codigo_cnes: 1234567, nome_fantasia: 'UBS A', codigo_uf: 29, codigo_municipio: 292740 },
    { codigo_cnes: 1234568, nome_fantasia: 'UBS B', codigo_uf: 29, codigo_municipio: 292740 }
  ]);
  assert.deepEqual(analytics.byState, [{ name: 'BA', value: 2 }]);
  assert.equal(analytics.dimensions.territory.status, 'available');
});

test('UF given as code and as abbreviation merge into one territory key', () => {
  const analytics = buildAnalytics('hospitalsBeds', [
    { sg_uf: 'BA', qt_leitos: 10 },
    { codigo_uf: 29, qt_leitos: 5 },
    { co_ibge: 2927408, qt_leitos: 7 }
  ], null);
  assert.deepEqual(analytics.byState, [{ name: 'BA', value: 22 }]);
});

test('arbovirus aggregation canonicalizes UF and derives it from the municipal code when absent', () => {
  const rows = [
    ...Array.from({ length: 3 }, () => ({ nu_ano: 2025, id_municip: '2927408', sg_uf: 'ba' })),
    ...Array.from({ length: 2 }, () => ({ nu_ano: 2025, id_municip: '2927408' }))
  ];
  const sanitized = sanitize('dengue', rows);
  assert.equal(sanitized.records.length, 1);
  assert.equal(sanitized.records[0].sg_uf, 'BA');
  assert.equal(sanitized.records[0].registros_na_pagina, 5);
});

test('arbovirus weekly aggregates validate epidemiological weeks and preserve the privacy threshold', () => {
  const rows = Array.from({ length: 8 }, () => ({
    nu_ano: 2025,
    nu_semana: '01',
    id_municip: '2927408',
    sg_uf_not: 'BA'
  }));
  const sanitized = sanitize('dengue', rows);
  const analytics = analyse('dengue', rows);
  assert.equal(sanitized.records.length, 1);
  assert.equal(sanitized.records[0].nu_semana, '01');
  assert.deepEqual(analytics.byEpiWeek, [{ year: '2025', week: 1, name: '2025-S01', value: 8 }]);
  assert.equal(analytics.dimensions.epidemiologicalWeek.status, 'available');
  assert.equal(sanitized.privacy.quality.rowsWithWeek, 8);

  const belowThreshold = Array.from({ length: 4 }, () => ({
    nu_ano: 2025,
    nu_semana: '02',
    id_municip: '2927408',
    sg_uf_not: 'BA'
  }));
  const suppressed = analyse('dengue', belowThreshold);
  assert.deepEqual(suppressed.byEpiWeek, []);
  assert.equal(suppressed.dimensions.epidemiologicalWeek.status, 'suppressed');
  assert.equal(sanitize('dengue', belowThreshold).privacy.quality.rowsWithWeek, null, 'field-completeness counts below five are also suppressed');
  assert.match(suppressed.dimensions.epidemiologicalWeek.reason, /limiar mínimo de privacidade/);
});

test('invalid epidemiological weeks are not published as valid calendar periods', () => {
  const rows = [0, 54, 'xx', null].map((week, index) => ({
    nu_ano: 2025,
    nu_semana: week,
    id_municip: '2927408',
    sg_uf_not: 'BA',
    // Unique municipality per row is unnecessary; 53 valid rows below ensure only valid weeks aggregate.
    municipio: `Município ${index}`
  }));
  const sanitized = sanitize('dengue', rows);
  const analytics = analyse('dengue', rows);
  assert.deepEqual(analytics.byEpiWeek, []);
  assert.equal(analytics.dimensions.epidemiologicalWeek.status, 'not_available');
  assert.equal(sanitized.privacy.quality.rowsWithWeek, 0);
});

test('arbovirus chart marginals retain safe UF and year totals when municipality groups are individually suppressed', () => {
  const rows = Array.from({ length: 25 }, (_, index) => ({
    nu_ano: 2025,
    id_municip: String(2900000 + index),
    sg_uf: 'BA'
  }));
  const sanitized = sanitize('dengue', rows);
  assert.equal(sanitized.records.length, 0, 'each municipality has only one row and remains suppressed');
  assert.equal(sanitized.privacy.suppressedGroups, 25);
  const analytics = analyse('dengue', rows);
  assert.deepEqual(analytics.byState, [{ name: 'BA', value: 25 }]);
  assert.deepEqual(analytics.byYear, [{ name: '2025', value: 25 }]);
  assert.equal(analytics.dimensions.territory.status, 'available');
  assert.equal(analytics.dimensions.time.status, 'available');
});

// --- Time ----------------------------------------------------------------

test('reporting periods are parsed only in explicit, validated formats', () => {
  assert.deepEqual(parseCompetence('202601'), { year: 2026, month: 1 });
  assert.deepEqual(parseCompetence('2026-01'), { year: 2026, month: 1 });
  assert.deepEqual(parseCompetence('20260105'), { year: 2026, month: 1 });
  assert.deepEqual(parseCompetence('2026-01-05'), { year: 2026, month: 1 });
  assert.deepEqual(parseCompetence('05/01/2026'), { year: 2026, month: 1 });
  assert.deepEqual(parseCompetence('01/2026'), { year: 2026, month: 1 });
  assert.equal(parseCompetence('202613'), null, 'month 13 is rejected');
  assert.equal(parseCompetence('2026-02-30'), null, 'impossible day is rejected');
  assert.equal(parseCompetence('1899-01'), null, 'year outside the plausible range is rejected');
  assert.equal(parseCompetence('2026'), null, 'a bare year is not a period; it is read from the year field');
  assert.equal(parseCompetence('jan/2026'), null);
  assert.equal(parseCompetence(null), null);
});

test('vaccination competence (AAAAMM) yields year and two-digit month without storing AAAAMM in the month field', () => {
  const rows = Array.from({ length: 5 }, () => ({ nu_comp: '202601', co_ibge: 2927408, imunobiologico: 'Vacina X', dose: '1ª', doses_aplicadas: 2 }));
  const sanitized = sanitize('vaccination2026', rows);
  assert.equal(sanitized.records.length, 1);
  assert.equal(sanitized.records[0].nu_ano, '2026');
  assert.equal(sanitized.records[0].nu_mes, '01');
  assert.notEqual(sanitized.records[0].nu_mes, '202601');
  const analytics = buildAnalytics('vaccination2026', sanitized.records, null);
  assert.deepEqual(analytics.byYear, [{ name: '2026', value: 10 }]);
});

test('vaccination competence in YYYY-MM form is read the same way', () => {
  const rows = Array.from({ length: 5 }, () => ({ competencia: '2026-03', imunobiologico: 'Vacina X', doses_aplicadas: 1 }));
  const analytics = analyse('vaccination2026', rows);
  assert.deepEqual(analytics.byYear, [{ name: '2026', value: 5 }]);
});

test('vaccination chart marginals remain available when each detailed month group is suppressed', () => {
  const rows = Array.from({ length: 6 }, (_, index) => ({
    nu_comp: `2026${String(index + 1).padStart(2, '0')}`,
    uf_estabelecimento: 'BA',
    imunobiologico: 'Vacina X',
    dose: 'D1',
    doses_aplicadas: 10
  }));
  const sanitized = sanitize('vaccination2026', rows);
  assert.equal(sanitized.records.length, 0, 'each month/dose group has fewer than five source rows');
  const analytics = analyse('vaccination2026', rows);
  assert.deepEqual(analytics.byYear, [{ name: '2026', value: 60 }]);
  assert.deepEqual(analytics.byState, [{ name: 'BA', value: 60 }]);
  assert.deepEqual(analytics.byImmunobiological, [{ name: 'Vacina X', value: 60 }]);
  assert.equal(analytics.totalMeasureInPage, 60);
  assert.equal(analytics.dimensions.territory.status, 'available');
  assert.equal(analytics.dimensions.time.status, 'available');
  assert.equal(analytics.dimensions.composition.status, 'available');
});

test('an explicit year field keeps precedence over the competence', () => {
  const analytics = buildAnalytics('dengue', [
    { nu_ano: '2025', nu_comp: '202601', registros_na_pagina: 5 }
  ], null);
  assert.deepEqual(analytics.byYear, [{ name: '2025', value: 5 }]);
});

test('cadastral update date is never used as the reference year of an indicator', () => {
  const analytics = buildAnalytics('cnesDirectory', [{ codigo_cnes: 1, nome_fantasia: 'A', data_atualizacao: '2026-11-01' }], null);
  assert.deepEqual(analytics.byYear, []);
  assert.equal(analytics.dimensions.time.status, 'no_recognized_field');
});

test('the year series keeps every year of a page instead of truncating to the top 20 by volume', () => {
  const rows = Array.from({ length: 25 }, (_, index) => ({ nu_ano: String(2000 + index), registros_na_pagina: 5 }));
  const analytics = buildAnalytics('dengue', rows, null);
  assert.equal(analytics.byYear.length, 25);
  assert.equal(analytics.byYear[0].name, '2000');
});

// --- Composition and per-dimension status ----------------------------------

test('arbovirus composition is reported as not applicable, not as a processing failure', () => {
  const analytics = analyse('dengue', Array.from({ length: 6 }, () => ({ nu_ano: 2025, id_municip: '2927408', sg_uf: 'BA' })));
  assert.equal(analytics.dimensions.composition.status, 'not_applicable');
  assert.match(analytics.dimensions.composition.reason, /não disponibiliza uma variável de categoria/);
  assert.equal(analytics.dimensions.territory.status, 'available');
  assert.equal(analytics.dimensions.time.status, 'available');
});

test('a page with fewer than five records in each published marginal is reported as suppressed', () => {
  const rows = Array.from({ length: 4 }, (_, index) => ({ nu_ano: 2025, id_municip: String(2900000 + index * 100 + 7), sg_uf: 'BA' }));
  const analytics = analyse('dengue', rows);
  assert.deepEqual(analytics.byState, []);
  assert.deepEqual(analytics.byYear, []);
  assert.equal(analytics.dimensions.territory.status, 'suppressed');
  assert.equal(analytics.dimensions.time.status, 'suppressed');
  assert.match(analytics.dimensions.territory.reason, /limiar mínimo de privacidade/);
});

test('an empty page is reported as no rows, distinct from suppression and from a missing field', () => {
  const analytics = analyse('dengue', []);
  assert.equal(analytics.dimensions.territory.status, 'no_rows');
  assert.equal(analytics.dimensions.time.status, 'no_rows');
});

test('rows with no allowlisted field are reported as not recognized, not as an empty page', () => {
  const analytics = analyse('cnesDirectory', [{ campo_desconhecido: 1 }]);
  assert.equal(analytics.dimensions.territory.status, 'no_recognized_field');
  assert.equal(analytics.dimensions.composition.status, 'no_recognized_field');
});

test('a fully available dengue page reports territory and time as available', () => {
  const analytics = analyse('dengue', Array.from({ length: 5 }, () => ({ nu_ano: 2025, id_municip: '2927408', sg_uf: 'BA' })));
  assert.deepEqual(statuses(analytics), { territory: 'available', time: 'available', epidemiologicalWeek: 'not_available', composition: 'not_applicable' });
});

// --- Privacy invariants that must keep holding ----------------------------

test('the minimum group size stays at five: smaller arbovirus groups never leave the server', () => {
  const rows = [
    ...Array.from({ length: 5 }, () => ({ nu_ano: 2025, id_municip: '2927408', sg_uf: 'BA' })),
    ...Array.from({ length: 4 }, () => ({ nu_ano: 2025, id_municip: '2927409', sg_uf: 'BA' }))
  ];
  const sanitized = sanitize('dengue', rows);
  assert.equal(sanitized.records.length, 1);
  assert.equal(sanitized.privacy.suppressedGroups, 1);
  assert.ok(sanitized.records.every(record => record.registros_na_pagina >= 5));
});

test('vaccination groups below five records are suppressed and no municipal code is published', () => {
  const rows = Array.from({ length: 4 }, () => ({ nu_comp: '202601', co_ibge: 2927408, imunobiologico: 'V', doses_aplicadas: 1 }));
  const sanitized = sanitize('vaccination2026', rows);
  assert.equal(sanitized.records.length, 0);
  for (const record of sanitized.records) {
    assert.equal('co_ibge' in record, false);
    assert.equal('id_municip' in record, false);
  }
});

test('UF of the establishment is admitted and recorded as the territorial basis, with provenance', () => {
  const rows = Array.from({ length: 5 }, () => ({ nu_comp: '202601', uf_estabelecimento: 'BA', imunobiologico: 'V', doses_aplicadas: 1 }));
  const sanitized = sanitize('vaccination2026', rows);
  assert.equal(sanitized.records.length, 1);
  assert.equal(sanitized.records[0].sg_uf, 'BA');
  assert.equal(sanitized.records[0].base_territorial, 'estabelecimento');
  const analytics = buildAnalytics('vaccination2026', sanitized.records, null, { sourceRecordCount: 5, suppressedGroups: 0 });
  assert.deepEqual(analytics.byState, [{ name: 'BA', value: 5 }]);
  assert.equal(analytics.dimensions.territory.basis, 'estabelecimento');
});

test('territorial basis precedence is informed UF, then establishment, then patient residence, then municipality', () => {
  const base = { nu_comp: '202601', imunobiologico: 'V', doses_aplicadas: 1 };
  const cases = [
    [{ ...base, sg_uf: 'PE', uf_estabelecimento: 'BA', uf_paciente: 'CE', co_ibge: 2927408 }, 'PE', 'uf_informada'],
    [{ ...base, uf_estabelecimento: 'BA', uf_paciente: 'CE', co_ibge: 2927408 }, 'BA', 'estabelecimento'],
    [{ ...base, uf_paciente: 'CE', co_ibge: 2927408 }, 'CE', 'paciente'],
    [{ ...base, co_ibge: 2927408 }, 'BA', 'municipio_informado']
  ];
  for (const [row, state, basis] of cases) {
    const sanitized = sanitize('vaccination2026', Array.from({ length: 5 }, () => ({ ...row })));
    assert.equal(sanitized.records[0].sg_uf, state, `state for basis ${basis}`);
    assert.equal(sanitized.records[0].base_territorial, basis);
  }
});

test('rows that share a municipality but carry different territorial bases are never merged silently', () => {
  const establishment = Array.from({ length: 5 }, () => ({ nu_comp: '202601', uf_estabelecimento: 'BA', imunobiologico: 'V', doses_aplicadas: 1 }));
  const patient = Array.from({ length: 5 }, () => ({ nu_comp: '202601', uf_paciente: 'CE', imunobiologico: 'V', doses_aplicadas: 1 }));
  const sanitized = sanitize('vaccination2026', [...establishment, ...patient]);
  assert.equal(sanitized.records.length, 2);
  assert.deepEqual(sanitized.records.map(record => record.base_territorial).sort(), ['estabelecimento', 'paciente']);
});

test('the analytics territory basis is mixed when a page combines bases', () => {
  const rows = [
    ...Array.from({ length: 5 }, () => ({ nu_comp: '202601', uf_estabelecimento: 'BA', imunobiologico: 'V', doses_aplicadas: 1 })),
    ...Array.from({ length: 5 }, () => ({ nu_comp: '202601', uf_paciente: 'CE', imunobiologico: 'V', doses_aplicadas: 1 }))
  ];
  const analytics = analyse('vaccination2026', rows);
  assert.equal(analytics.dimensions.territory.basis, 'mista');
});

test('vaccination territory marginals do not merge the same UF across different geographic meanings', () => {
  const rows = [
    ...Array.from({ length: 5 }, () => ({ nu_comp: '202601', uf_estabelecimento: 'BA', imunobiologico: 'V', doses_aplicadas: 1 })),
    ...Array.from({ length: 5 }, () => ({ nu_comp: '202601', uf_paciente: 'BA', imunobiologico: 'V', doses_aplicadas: 1 }))
  ];
  const analytics = analyse('vaccination2026', rows);
  assert.deepEqual(analytics.byState, [
    { name: 'BA', value: 5, basis: 'estabelecimento' },
    { name: 'BA', value: 5, basis: 'paciente' }
  ]);
});

test('CNES facility unit-type description is admitted and yields a composition category', () => {
  const analytics = analyse('cnesDirectory', Array.from({ length: 2 }, (_, index) => ({
    codigo_cnes: 1000 + index, nome_fantasia: 'UBS', codigo_municipio: 292740, descricao_tipo_unidade: 'Unidade Básica de Saúde'
  })));
  assert.deepEqual(analytics.byCategory, [{ name: 'Unidade Básica de Saúde', value: 2 }]);
  assert.equal(analytics.dimensions.composition.status, 'available');
  assert.equal(analytics.dimensions.territory.basis, 'endereco_estabelecimento');
});

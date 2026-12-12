import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { inspectRecordPayload, isGeoJsonPayload } from './responseValidation.js';
import { extractRecords, locateRecords } from './dataShape.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = name => JSON.parse(readFileSync(join(here, 'fixtures', 'upstream', name), 'utf8'));

test('valid DEMAS arbovirus array is accepted with its records', () => {
  const result = inspectRecordPayload(fixture('demas-arbovirus-array.json'), 'arbovirus');
  assert.equal(result.ok, true);
  assert.equal(result.empty, false);
  assert.equal(result.records.length, 1);
});

test('DEMAS yellow fever combined records are recognized through epidemiological dimensions only', () => {
  const payload = { febre_amarela_humanos_primatas: [{ ano_is: 2025, cod_mun_lpi: 2927408, mun_lpi: 'Salvador', uf_lpi: 'BA', sexo: 'F', idade: 34, dt_is: '2025-03-12' }] };
  const result = inspectRecordPayload(payload, 'arbovirus');
  assert.equal(result.ok, true);
  assert.equal(result.records.length, 1);
});

test('valid facilities data wrapper is accepted', () => {
  const result = inspectRecordPayload(fixture('demas-facilities-data-wrapper.json'), 'facilities');
  assert.equal(result.ok, true);
  assert.equal(result.records[0].codigo_cnes, 1234567);
});

test('SI-PNI 2020+ published microdata fields satisfy response validation', () => {
  const payload = {
    records: [{
      co_cnes_estabelecimento: '1234567',
      co_municipio_estabelecimento: '2927408',
      sg_uf_estabelecimento: 'BA',
      dt_vacina: '2025-04-12',
      ds_vacina: 'Vacina de teste',
      ds_dose_vacina: '1ª Dose',
      co_documento: 'registro-restrito',
      co_paciente: 'paciente-anonimizado',
      tp_sexo_paciente: 'F',
      nu_idade_paciente: 34
    }]
  };
  const result = inspectRecordPayload(payload, 'vaccination');
  assert.equal(result.ok, true);
  assert.equal(result.records.length, 1);
});

test('Hospitais e Leitos accepts the exact DEMAS envelope and real response field names', () => {
  const payload = {
    hospitais_leitos: [{
      nome_da_regiao_do_brasil_onde_fica_o_hospital: 'Nordeste',
      unidade_da_federacao_onde_fica_o_hospital: 'Bahia',
      nome_do_municipio_onde_fica_o_hospital: 'Salvador',
      nome_do_hospital: 'Hospital de teste',
      quantidade_total_de_leitos_do_hosptial: 120,
      quantidade_total_de_leitos_sus_do_hosptial: 100,
      codigo_ibge_do_municipio: '2927408'
    }]
  };
  const result = inspectRecordPayload(payload, 'hospitals');
  assert.equal(result.ok, true);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].quantidade_total_de_leitos_do_hosptial, 120);
});

test('Elasticsearch-style hits envelope is unwrapped and accepted', () => {
  const result = inspectRecordPayload(fixture('demas-elasticsearch-hits.json'), 'arbovirus');
  assert.equal(result.ok, true);
  assert.equal(result.records[0].id_municip, '2927408');
});

test('valid empty datasets are distinguished from malformed responses', () => {
  const emptyWrapper = inspectRecordPayload(fixture('demas-empty-data-wrapper.json'), 'facilities');
  assert.deepEqual([emptyWrapper.ok, emptyWrapper.empty], [true, true]);
  const emptyArray = inspectRecordPayload(fixture('demas-empty-array.json'), 'arbovirus');
  assert.deepEqual([emptyArray.ok, emptyArray.empty], [true, true]);
  const zeroTotal = inspectRecordPayload(fixture('demas-zero-total.json'), 'arbovirus');
  assert.deepEqual([zeroTotal.ok, zeroTotal.empty], [true, true]);
});

test('unexpected JSON object without a recognized container is rejected', () => {
  const result = inspectRecordPayload(fixture('demas-unexpected-object.json'), 'facilities');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'unexpected_structure');
});

test('records lacking every expected field are rejected as missing fields', () => {
  const result = inspectRecordPayload(fixture('demas-missing-expected-fields.json'), 'arbovirus');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'missing_expected_fields');
});

test('records that are not objects are rejected', () => {
  const result = inspectRecordPayload(fixture('demas-non-object-records.json'), 'arbovirus');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'no_object_records');
});

test('non-JSON 2xx bodies (strings) are rejected, never treated as empty success', () => {
  const html = readFileSync(join(here, 'fixtures', 'upstream', 'non-json-body.html'), 'utf8');
  const result = inspectRecordPayload(html, 'facilities');
  assert.deepEqual([result.ok, result.reason], [false, 'non_json']);
});

test('malformed JSON that the HTTP client could not parse stays a string and is rejected', () => {
  const result = inspectRecordPayload('{"records": [', 'arbovirus');
  assert.deepEqual([result.ok, result.reason], [false, 'non_json']);
});

test('empty bodies and JSON scalars are rejected', () => {
  assert.equal(inspectRecordPayload(undefined, 'arbovirus').reason, 'empty_body');
  assert.equal(inspectRecordPayload(null, 'arbovirus').reason, 'empty_body');
  assert.equal(inspectRecordPayload(42, 'arbovirus').reason, 'unexpected_type');
});

test('extractRecords keeps its historical behaviour for unknown shapes', () => {
  assert.deepEqual(extractRecords(fixture('demas-unexpected-object.json')), []);
  assert.deepEqual(locateRecords(fixture('demas-unexpected-object.json')).found, false);
  assert.deepEqual(locateRecords(fixture('demas-empty-data-wrapper.json')).found, true);
});

test('nested empty container is still recognized as a valid empty dataset', () => {
  const nested = { data: { records: [] } };
  assert.equal(locateRecords(nested).found, true);
  assert.equal(inspectRecordPayload(nested, 'facilities').ok, true);
});

test('IBGE GeoJSON collections are recognized; unexpected objects are not', () => {
  assert.equal(isGeoJsonPayload(fixture('ibge-state-collection.json')), true);
  assert.equal(isGeoJsonPayload(fixture('ibge-empty-collection.json')), true);
  assert.equal(isGeoJsonPayload(fixture('ibge-unexpected-object.json')), false);
  assert.equal(isGeoJsonPayload('<html>'), false);
  assert.equal(isGeoJsonPayload({ type: 'FeatureCollection' }), false);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidUfCode, municipalMeshUrl, municipalityMeshUrl, municipalNamesUrl, namesFromLocalidades, normalizeMunicipalityCollection, municipalitiesMatchingCodePrefix
} from './geoMunicipal.js';

test('only the 27 official UF codes are accepted by the municipal route', () => {
  assert.equal(isValidUfCode('29'), true);
  assert.equal(isValidUfCode('53'), true);
  assert.equal(isValidUfCode('99'), false);
  assert.equal(isValidUfCode('2'), false);
  assert.equal(isValidUfCode('29; DROP'), false);
});

test('mesh and names URLs point to the documented IBGE operations', () => {
  assert.equal(
    municipalMeshUrl('29'),
    'https://servicodados.ibge.gov.br/api/v3/malhas/estados/29?intrarregiao=municipio&formato=application%2Fvnd.geo%2Bjson&qualidade=minima'
  );
  assert.equal(municipalityMeshUrl('2927408'), 'https://servicodados.ibge.gov.br/api/v3/malhas/municipios/2927408?formato=application%2Fvnd.geo%2Bjson&qualidade=minima');
  assert.equal(municipalNamesUrl('29'), 'https://servicodados.ibge.gov.br/api/v1/localidades/estados/29/municipios');
});

test('localidades list becomes a map of 7-digit codes to names', () => {
  const names = namesFromLocalidades([{ id: 2927408, nome: 'Salvador' }, { id: 12, nome: 'invalido' }, { nome: 'sem id' }]);
  assert.equal(names.get('2927408'), 'Salvador');
  assert.equal(names.size, 1);
  assert.equal(namesFromLocalidades(null).size, 0);
});

test('normalisation keeps only 7-digit municipal features and fills missing names', () => {
  const data = {
    type: 'FeatureCollection',
    features: [
      { id: 2927408, properties: { codarea: 2927408 }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
      { properties: { codarea: '292740' }, geometry: null },
      { properties: { codarea: '2900108', nome: 'Abaíra' }, geometry: { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]]] } },
      { properties: { codarea: '2900108', nome: 'Abaíra duplicada' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
      { properties: { codarea: '2900207' }, geometry: null }
    ]
  };
  const names = new Map([['2927408', 'Salvador'], ['2900108', 'Outro nome']]);
  const collection = normalizeMunicipalityCollection(data, names);
  assert.equal(collection.features.length, 2, 'invalid geometries are excluded and duplicate municipality codes are collapsed');
  assert.equal(collection.features[0].properties.codarea, '2927408');
  assert.equal(collection.features[0].properties.nome, 'Salvador');
  assert.equal(collection.features[1].properties.nome, 'Abaíra', 'names supplied by the mesh are preserved');
});

test('invalid payloads normalise to an empty collection', () => {
  assert.deepEqual(normalizeMunicipalityCollection(null).features, []);
  assert.deepEqual(normalizeMunicipalityCollection({ type: 'Other' }).features, []);
});


test('busca código municipal legado de seis dígitos pelo prefixo do identificador IBGE', () => {
  const results = municipalitiesMatchingCodePrefix([
    { id: 2927408, nome: 'Salvador' },
    { id: 2927408, nome: 'Salvador duplicado' },
    { id: 2910800, nome: 'Feira de Santana' },
    { id: 3550308, nome: 'São Paulo' }
  ], '292740');
  assert.deepEqual(results, [{ code: '2927408', name: 'Salvador', uf: 'BA', ufName: 'BA' }]);
  assert.deepEqual(municipalitiesMatchingCodePrefix([], '292740'), []);
  assert.deepEqual(municipalitiesMatchingCodePrefix([], '123'), []);
});

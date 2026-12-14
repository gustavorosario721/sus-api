import test from 'node:test';
import assert from 'node:assert/strict';
import { facilityPointCollection, geometryBounds, municipalityMapCollection, stateMapCollection } from './mapGeoData.js';
import { TOURIST_ATTRACTIONS, validateTouristAttractions } from './touristAttractions.js';
import { aggregateTerritorialTotals } from '../../geo3d/territorialData.js';
import { UF_TABLE } from '../../geo3d/territories.js';

const polygon = {
  type: 'Polygon',
  coordinates: [[[-50, -24], [-49, -24], [-49, -23], [-50, -23], [-50, -24]]]
};

test('mapa estadual conserva os códigos IBGE e distingue território sem registro de zero', () => {
  const collection = stateMapCollection({ type: 'FeatureCollection', features: [
    { type: 'Feature', id: '35', properties: { codarea: '35', nome: 'São Paulo' }, geometry: polygon },
    { type: 'Feature', id: '00', properties: { codarea: '00' }, geometry: polygon }
  ] }, new Map([['35', 0]]));
  assert.equal(collection.features.length, 1);
  assert.equal(collection.features[0].id, '35');
  assert.equal(collection.features[0].properties.abbreviation, 'SP');
  assert.equal(collection.features[0].properties.records, 0);
  assert.equal(collection.features[0].properties.hasData, true);
});


test('alternativa textual do mapa recebe os nomes completos das 27 Unidades da Federação', () => {
  const collection = stateMapCollection({ type: 'FeatureCollection', features: UF_TABLE.map(uf => ({
    type: 'Feature', id: uf.code, properties: { codarea: uf.code }, geometry: polygon
  })) });
  assert.equal(collection.features.length, 27);
  assert.deepEqual(
    collection.features.map(feature => feature.properties.name).sort(),
    UF_TABLE.map(uf => uf.nome).sort()
  );
  assert.ok(collection.features.some(feature => feature.properties.name === 'Distrito Federal'));
  assert.ok(collection.features.some(feature => feature.properties.name === 'Rio Grande do Norte'));
});

test('malha municipal mantém somente códigos IBGE válidos e agrega dados da consulta atual', () => {
  const collection = municipalityMapCollection({ type: 'FeatureCollection', features: [
    { type: 'Feature', id: '3550308', properties: { codarea: '3550308', nome: 'São Paulo' }, geometry: polygon },
    { type: 'Feature', id: 'sp', properties: { codarea: 'sp' }, geometry: polygon }
  ] }, new Map([['3550308', 12]]));
  assert.equal(collection.features.length, 1);
  assert.equal(collection.features[0].properties.stateCode, '35');
  assert.equal(collection.features[0].properties.records, 12);
  assert.equal(collection.features[0].properties.hasData, true);
});

test('pontos de estabelecimentos rejeitam coordenadas ausentes ou fora do Brasil', () => {
  const collection = facilityPointCollection([
    { id: 'a', name: 'UBS', lat: -23.5, lng: -46.6 },
    { id: 'b', name: 'Inválido', lat: 80, lng: 10 },
    { id: 'c', name: 'Sem coordenadas', lat: null, lng: -47 }
  ]);
  assert.equal(collection.features.length, 1);
  assert.deepEqual(collection.features[0].geometry.coordinates, [-46.6, -23.5]);
  assert.equal('raw' in collection.features[0].properties, false);
});

test('pontos turísticos têm um registro OSM verificável para cada UF', () => {
  assert.equal(TOURIST_ATTRACTIONS.length, 27);
  assert.deepEqual(validateTouristAttractions(), []);
  assert.equal(new Set(TOURIST_ATTRACTIONS.map(({ uf }) => uf)).size, 27);
});

test('limites geométricos abrangem polígonos e multipolígonos', () => {
  assert.deepEqual(geometryBounds(polygon), [[-50, -24], [-49, -23]]);
  assert.deepEqual(geometryBounds({ type: 'MultiPolygon', coordinates: [polygon.coordinates, [[[[-52, -26], [-51, -26], [-51, -25], [-52, -26]]]]] }), [[-52, -26], [-49, -23]]);
  assert.equal(geometryBounds(null), null);
});

test('camada epidemiológica identifica UF de residência sem confundir município de notificação', () => {
  const totals = aggregateTerritorialTotals([
    { id_municip: '2927408', sg_uf: null, sg_uf_residencia: 'BA', registros_na_pagina: 6 }
  ]);
  assert.deepEqual([...totals.byUf], [['29', 6]]);
  assert.deepEqual([...totals.byMunicipality], [['2927408', 6]]);
});

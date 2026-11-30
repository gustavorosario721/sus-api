import test from 'node:test';
import assert from 'node:assert/strict';
import { asFeatureCollection, IBGE_UFS, loadBrazilCountryGeoJSON, loadBrazilStateGeoJSON } from './ibge.js';

const feature = (code) => ({
  type: 'Feature',
  id: code,
  properties: { codarea: code },
  geometry: { type: 'Polygon', coordinates: [] }
});

test('asFeatureCollection normalizes Feature and FeatureCollection payloads', () => {
  assert.equal(asFeatureCollection(feature('29')).features.length, 1);
  assert.equal(asFeatureCollection({ type: 'FeatureCollection', features: [feature('29')] }).features.length, 1);
  assert.equal(asFeatureCollection({ message: '404' }).features.length, 0);
});

test('loads the national IBGE boundary with UF subdivisions in one request', async () => {
  let calls = 0;
  const data = { type: 'FeatureCollection', features: Array.from({ length: 27 }, (_, index) => feature(String(index))) };
  const result = await loadBrazilStateGeoJSON(async (url) => {
    calls += 1;
    assert.match(url, /paises\/BR\?intrarregiao=UF/);
    return { data };
  });
  assert.equal(calls, 1);
  assert.equal(result.features.length, 27);
  assert.equal(result.completeness, 'complete');
});

test('falls back to the documented state-id endpoint when the national malha fails', async () => {
  const requested = [];
  const result = await loadBrazilStateGeoJSON(async (url) => {
    requested.push(url);
    if (url.includes('/paises/BR?')) throw new Error('404');
    const stateId = url.match(/\/estados\/(\d{2})\?/)[1];
    return { data: feature(stateId) };
  });
  assert.equal(requested.length, IBGE_UFS.length + 1);
  assert.equal(result.features.length, 27);
  assert.equal(result.completeness, 'complete');
  assert.match(requested[1], /\/estados\/\d{2}\?/);
});

test('loads every municipality for a selected UF from the official IBGE malha', async () => {
  let requestedUrl = '';
  const data = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', id: '2900001', properties: { codarea: '2900001', nome: 'Município A' }, geometry: { type: 'Polygon', coordinates: [] } },
      { type: 'Feature', id: '2900002', properties: { codarea: '2900002', nome: 'Município B' }, geometry: { type: 'Polygon', coordinates: [] } }
    ]
  };
  const { loadBrazilMunicipalityGeoJSON } = await import('./ibge.js');
  const result = await loadBrazilMunicipalityGeoJSON('29', async url => {
    requestedUrl = url;
    return { data };
  });

  assert.match(requestedUrl, /estados\/29\?intrarregiao=municipio/);
  assert.equal(result.stateAbbreviation, 'BA');
  assert.equal(result.features.length, 2);
  assert.equal(result.completeness, 'complete');
});

test('rejects a municipality-mesh request with an unknown UF code', async () => {
  const { loadBrazilMunicipalityGeoJSON } = await import('./ibge.js');
  await assert.rejects(
    () => loadBrazilMunicipalityGeoJSON('99', async () => ({ data: { type: 'FeatureCollection', features: [] } })),
    error => error.code === 'INVALID_STATE_CODE' && error.status === 400
  );
});
test('loads the official national Brazil outline as GeoJSON', async () => {
  let requestedUrl = '';
  const data = {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'MultiPolygon',
      coordinates: [[[[ -74, -34 ], [ -34, -34 ], [ -34, 6 ], [ -74, 6 ], [ -74, -34 ]]]]
    }
  };
  const result = await loadBrazilCountryGeoJSON(async url => {
    requestedUrl = url;
    return { data };
  });

  assert.match(requestedUrl, /\/paises\/BR\?formato=application\/vnd\.geo\+json/);
  assert.equal(result.features.length, 1);
  assert.equal(result.geography, 'Território nacional do Brasil');
  assert.equal(result.completeness, 'complete');
});

test('rejects a country-outline response without polygon geometry', async () => {
  await assert.rejects(
    () => loadBrazilCountryGeoJSON(async () => ({ data: { type: 'FeatureCollection', features: [] } })),
    error => error.code === 'IBGE_COUNTRY_GEO_UNAVAILABLE' && error.status === 502
  );
});

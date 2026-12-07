import test from 'node:test';
import assert from 'node:assert/strict';
import { asFeatureCollection, IBGE_UFS, loadBrazilStateGeoJSON } from './ibge.js';

const feature = (code, geometry = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }) => ({
  type: 'Feature',
  id: code,
  properties: { codarea: code },
  geometry
});

test('asFeatureCollection normalizes Feature and FeatureCollection payloads', () => {
  assert.equal(asFeatureCollection(feature('29')).features.length, 1);
  assert.equal(asFeatureCollection({ type: 'FeatureCollection', features: [feature('29')] }).features.length, 1);
  assert.equal(asFeatureCollection({ message: '404' }).features.length, 0);
});

test('loads the national IBGE boundary only when all 27 valid UFs are present', async () => {
  let calls = 0;
  const data = { type: 'FeatureCollection', features: IBGE_UFS.map(state => feature(state.id)) };
  const result = await loadBrazilStateGeoJSON(async url => {
    calls += 1;
    const parsed = new URL(url);
    assert.equal(parsed.pathname.endsWith('/paises/BR'), true);
    assert.equal(parsed.searchParams.get('intrarregiao'), 'UF');
    assert.equal(parsed.searchParams.get('formato'), 'application/vnd.geo+json');
    return { data };
  });
  assert.equal(calls, 1);
  assert.equal(result.features.length, 27);
  assert.equal(result.completeness, 'complete');
  assert.deepEqual(result.missingStates, []);
});

test('falls back to the documented state-id endpoint when the national malha fails', async () => {
  const requested = [];
  const result = await loadBrazilStateGeoJSON(async url => {
    requested.push(url);
    if (url.includes('/paises/BR?')) throw new Error('404');
    const stateId = new URL(url).pathname.split('/').at(-1);
    return { data: feature(stateId) };
  });
  assert.equal(requested.length, IBGE_UFS.length + 1);
  assert.equal(result.features.length, 27);
  assert.equal(result.completeness, 'complete');
  assert.equal(new URL(requested[1]).pathname.split('/').at(-2), 'estados');
});

test('a partial national response triggers the per-UF fallback', async () => {
  const requested = [];
  const result = await loadBrazilStateGeoJSON(async url => {
    requested.push(url);
    if (url.includes('/paises/BR?')) {
      return { data: { type: 'FeatureCollection', features: IBGE_UFS.slice(0, 26).map(state => feature(state.id)) } };
    }
    const stateId = new URL(url).pathname.split('/').at(-1);
    return { data: feature(stateId) };
  });
  assert.equal(requested.length, 2, 'only the single missing UF should be requested');
  assert.equal(new URL(requested[1]).pathname.split('/').at(-1), IBGE_UFS.at(-1).id);
  assert.equal(result.features.length, 27);
  assert.equal(result.completeness, 'complete');
});

test('ignores malformed geometries and reports missing UFs instead of counting invalid features', async () => {
  const result = await loadBrazilStateGeoJSON(async url => {
    if (url.includes('/paises/BR?')) throw new Error('force fallback');
    const stateId = new URL(url).pathname.split('/').at(-1);
    return { data: stateId === '29' ? feature(stateId, null) : feature(stateId) };
  });
  assert.equal(result.features.length, 26);
  assert.equal(result.completeness, 'partial');
  assert.deepEqual(result.missingStates, ['BA']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { invalidResponseError, isGeoJsonPayload } from './responseValidation.js';

test('aceita coleções e feições GeoJSON válidas do IBGE', () => {
  assert.equal(isGeoJsonPayload({ type: 'FeatureCollection', features: [] }), true);
  assert.equal(isGeoJsonPayload({ type: 'Feature', geometry: null, properties: {} }), true);
});
test('rejeita estruturas geográficas inválidas', () => {
  assert.equal(isGeoJsonPayload(null), false);
  assert.equal(isGeoJsonPayload({ type: 'FeatureCollection', features: {} }), false);
  assert.equal(isGeoJsonPayload({ type: 'Other' }), false);
});
test('erro de resposta inválida mantém código estável', () => {
  const error = invalidResponseError('ibge_mesh_structure', '29');
  assert.equal(error.code, 'UPSTREAM_INVALID_RESPONSE');
  assert.equal(error.invalidResponse, true);
  assert.equal(error.reason, 'ibge_mesh_structure');
});

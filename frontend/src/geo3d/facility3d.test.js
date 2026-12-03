import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScene, scenePoint } from './projection.js';
import { clusterScreenPoints, facilityClass, nearestHit } from './facility3d.js';

test('facilityClass classifies published descriptions and never invents a type', () => {
  assert.equal(facilityClass('HOSPITAL GERAL'), 'hospital');
  assert.equal(facilityClass('Unidade Básica de Saúde'), 'ubs');
  assert.equal(facilityClass('UPA 24h'), 'urgencia');
  assert.equal(facilityClass('CLINICA ESPECIALIZADA'), 'clinica');
  assert.equal(facilityClass('73'), 'outros');
  assert.equal(facilityClass(undefined), 'outros');
});

test('clusterScreenPoints merges nearby points and keeps distant ones apart', () => {
  const groups = clusterScreenPoints([
    { sx: 10, sy: 10, hy: 5, depth: 1 }, { sx: 14, sy: 12, hy: 7, depth: 1 }, { sx: 300, sy: 200, hy: 190, depth: 2 }
  ], 38);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups.map(group => group.count).sort(), [1, 2]);
});

test('nearestHit respects radius', () => {
  const hits = [{ x: 50, y: 50, r: 8 }, { x: 100, y: 100, r: 8 }];
  assert.equal(nearestHit(hits, 52, 51), hits[0]);
  assert.equal(nearestHit(hits, 70, 70), null);
});

test('scenePoint places real coordinates inside the normalized scene extent', () => {
  const square = { properties: {}, geometry: { type: 'Polygon', coordinates: [[[-50, -20], [-40, -20], [-40, -10], [-50, -10], [-50, -20]]] } };
  const scene = buildScene([square], { codeOf: () => '1' });
  const [x, y] = scenePoint(scene, -45, -15);
  assert.ok(Math.abs(x) < 1.01 && Math.abs(y) < 1.01);
});

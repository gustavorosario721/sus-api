import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildScene, cameraPlaneDirection, decimateRing, isWallVisible, makeView, planarPoint, pointInRings,
  projectPoint, signedArea
} from './projection.js';

const square = (x0, y0, size) => [[
  [x0, y0], [x0 + size, y0], [x0 + size, y0 + size], [x0, y0 + size], [x0, y0]
]];

test('planarPoint maps the reference centre to the origin', () => {
  const [x, y] = planarPoint(-52, -15);
  assert.equal(x, 0);
  assert.equal(y, 0);
});

test('decimateRing keeps the ring closed and bounds the vertex count', () => {
  const ring = Array.from({ length: 1000 }, (_, i) => [Math.cos(i / 159) * 10, Math.sin(i / 159) * 10]);
  ring.push(ring[0]);
  const reduced = decimateRing(ring, 120);
  assert.ok(reduced.length <= 122, `got ${reduced.length}`);
  assert.deepEqual(reduced[0], reduced[reduced.length - 1]);
});

test('signedArea is positive for counter-clockwise rings', () => {
  const ccw = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  assert.ok(signedArea(ccw) > 0);
  assert.ok(signedArea([...ccw].reverse()) < 0);
});

test('buildScene normalises every point into [-1, 1] and fills edges and centroids', () => {
  const features = [
    { properties: { codarea: '29' }, geometry: { type: 'Polygon', coordinates: square(-46, -14, 6) } },
    { properties: { codarea: '35' }, geometry: { type: 'Polygon', coordinates: square(-50, -23, 4) } }
  ];
  const scene = buildScene(features, { codeOf: f => f.properties.codarea });
  assert.equal(scene.items.length, 2);
  for (const item of scene.items) {
    assert.ok(item.edges.length >= 4);
    for (const ring of item.rings) {
      for (const [x, y] of ring) {
        assert.ok(x >= -1.0001 && x <= 1.0001, `x out of range ${x}`);
        assert.ok(y >= -1.0001 && y <= 1.0001, `y out of range ${y}`);
      }
    }
    assert.equal(item.centroid.length, 2);
  }
  assert.deepEqual(scene.items.map(item => item.code), ['29', '35']);
});

test('buildScene accepts MultiPolygon and skips invalid geometry', () => {
  const features = [
    { properties: {}, geometry: { type: 'MultiPolygon', coordinates: [square(0, 0, 1), square(3, 0, 1)] } },
    { properties: {}, geometry: null }
  ];
  const scene = buildScene(features, { codeOf: () => 'X' });
  assert.equal(scene.items.length, 1);
  assert.equal(scene.items[0].rings.length, 2);
});

test('pointInRings honours holes (even-odd rule)', () => {
  const outer = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
  const hole = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]];
  assert.equal(pointInRings(1, 1, [outer]), true);
  assert.equal(pointInRings(5, 5, [outer, hole]), false);
  assert.equal(pointInRings(20, 20, [outer]), false);
});

test('projectPoint places the scene centre on the canvas centre at zero height', () => {
  const view = makeView({ width: 600, height: 400, yaw: 0, tilt: 55, zoom: 1 });
  const p = projectPoint(view, 0, 0, 0);
  assert.ok(Math.abs(p.sx - 300) < 1e-9);
  assert.ok(Math.abs(p.sy - 200) < 1e-9);
  assert.ok(p.depth > 0);
});

test('raising a territory moves it up on screen when the view is tilted', () => {
  const view = makeView({ width: 600, height: 400, tilt: 55 });
  const flat = projectPoint(view, 0.2, 0.1, 0);
  const raised = projectPoint(view, 0.2, 0.1, 0.25);
  assert.ok(raised.sy < flat.sy, 'taller prisms must be drawn higher on the screen');
});

test('zoom scales the projected distance from the centre', () => {
  const near = makeView({ width: 600, height: 400, zoom: 1 });
  const far = makeView({ width: 600, height: 400, zoom: 2 });
  const a = projectPoint(near, 0.5, 0, 0);
  const b = projectPoint(far, 0.5, 0, 0);
  assert.ok(Math.abs(b.sx - 300) > Math.abs(a.sx - 300));
});

test('a south-facing wall is visible from the default camera and a north-facing one is not', () => {
  const view = makeView({ width: 600, height: 400, yaw: 0 });
  const camera = cameraPlaneDirection(view);
  const southFacing = { nx: 0, ny: -1 };
  const northFacing = { nx: 0, ny: 1 };
  assert.equal(isWallVisible(southFacing, camera), true);
  assert.equal(isWallVisible(northFacing, camera), false);
});

test('wall visibility stays consistent after rotating the scene', () => {
  const view = makeView({ width: 600, height: 400, yaw: 90 });
  const camera = cameraPlaneDirection(view);
  // Com yaw de 90°, a face que antes olhava para o sul agora olha para o leste/oeste.
  const rotatedSouth = { nx: 1, ny: 0 };
  const rotatedNorth = { nx: -1, ny: 0 };
  assert.notEqual(isWallVisible(rotatedSouth, camera), isWallVisible(rotatedNorth, camera));
});

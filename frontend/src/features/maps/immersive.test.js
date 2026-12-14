import test from 'node:test';
import assert from 'node:assert/strict';
import {
  QUALITY_LEVELS, attractionCamera, clampExaggeration, createQualityGovernor, effectivePixelRatio, initialQualityIndex,
  lightSpec, orbitBearing, pointsInView, quantizeZoom, skySpec, tourStep
} from './immersive.js';
import { TOURIST_ATTRACTIONS } from './touristAttractions.js';

test('nível inicial respeita capacidade do aparelho', () => {
  assert.equal(initialQualityIndex({}), 0);
  assert.equal(initialQualityIndex({ saveData: true }), 2);
  assert.equal(initialQualityIndex({ deviceMemory: 2 }), 2);
  assert.equal(initialQualityIndex({ mobile: true }), 1);
  assert.equal(initialQualityIndex({ hardwareConcurrency: 4 }), 1);
});

test('governador desce só após amostras ruins consecutivas e nunca passa do último nível', () => {
  const governor = createQualityGovernor({ lowFps: 28, strikesToDrop: 2 });
  assert.equal(governor.sample(60, 0), 0);
  assert.equal(governor.sample(20, 0), 0);
  assert.equal(governor.sample(20, 0), 1);
  assert.equal(governor.sample(20, 1), 1);
  assert.equal(governor.sample(60, 1), 1);
  assert.equal(governor.sample(20, 1), 1);
  assert.equal(governor.sample(20, 1), 2);
  assert.equal(governor.sample(5, QUALITY_LEVELS.length - 1), QUALITY_LEVELS.length - 1);
  assert.equal(governor.sample(Number.NaN, 0), 0);
});

test('pixel ratio e relevo são limitados', () => {
  assert.equal(effectivePixelRatio(QUALITY_LEVELS[0], 3), 2);
  assert.equal(effectivePixelRatio(QUALITY_LEVELS[2], 3), 1);
  assert.equal(effectivePixelRatio(QUALITY_LEVELS[0], Number.NaN), 1);
  assert.equal(clampExaggeration(99), 4);
  assert.equal(clampExaggeration(0), 1);
  assert.equal(clampExaggeration('x'), 2);
});

test('céu e luz têm formas válidas nos dois temas', () => {
  for (const dark of [false, true]) {
    const sky = skySpec(dark);
    assert.ok(sky['sky-color'] && sky['horizon-color'] && sky['fog-color']);
  }
  assert.equal(lightSpec(-90).position[1], 270);
  assert.equal(lightSpec(450).position[1], 90);
});

test('zoom é quantizado e pontos fora da tela são descartados', () => {
  assert.equal(quantizeZoom(4.26), 4.5);
  assert.equal(quantizeZoom(4.2), 4);
  assert.equal(quantizeZoom('x'), 4);
  assert.equal(pointsInView(TOURIST_ATTRACTIONS, { west: -80, east: -30, south: -35, north: 7 }, { zoom: 3 }).length, 27);
  const rio = pointsInView(TOURIST_ATTRACTIONS, { west: -43.5, east: -43, south: -23.2, north: -22.8 }, { zoom: 12 });
  assert.ok(rio.some(point => point.uf === 'RJ'));
  assert.ok(rio.length < 5);
  assert.equal(pointsInView(TOURIST_ATTRACTIONS, null, { zoom: 12 }).length, 27);
});

test('órbita, passos do tour e câmera de atrativo', () => {
  assert.equal(orbitBearing(350, 4000, 5), 10);
  assert.equal(tourStep(26, 27, 1), 0);
  assert.equal(tourStep(0, 27, -1), 26);
  assert.equal(tourStep(0, 0, 1), 0);
  const camera = attractionCamera(TOURIST_ATTRACTIONS[0], 350, true);
  assert.deepEqual(camera.center, [TOURIST_ATTRACTIONS[0].lon, TOURIST_ATTRACTIONS[0].lat]);
  assert.equal(camera.duration, 0);
  assert.ok(camera.bearing >= 0 && camera.bearing < 360);
  assert.ok(attractionCamera(TOURIST_ATTRACTIONS[0], 0, false).duration > 0);
});

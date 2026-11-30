import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScene } from './projection.js';
import { drawScene, hitTest } from './renderer.js';

// Contexto 2D simulado: registra operações e expõe os métodos usados pelo renderizador.
function fakeContext() {
  const calls = [];
  const record = name => (...args) => calls.push([name, ...args]);
  return {
    calls,
    setTransform: record('setTransform'), clearRect: record('clearRect'), fillRect: record('fillRect'),
    beginPath: record('beginPath'), moveTo: record('moveTo'), lineTo: record('lineTo'), closePath: record('closePath'),
    fill: record('fill'), stroke: record('stroke'), fillText: record('fillText'),
    createRadialGradient: () => ({ addColorStop: () => {} })
  };
}

const sq = (code, x0, y0, size) => ({
  properties: { codarea: code },
  geometry: { type: 'Polygon', coordinates: [[[x0, y0], [x0 + size, y0], [x0 + size, y0 + size], [x0, y0 + size], [x0, y0]]] }
});

const palette = { bgInner: '#fff', bgOuter: '#eee', label: '#000', stroke: '#fff', hover: '#000', select: '#07f' };

function buildModel({ hoverCode = null, selectedCode = null, showLabels = true } = {}) {
  const scene = buildScene([sq('29', -46, -14, 6), sq('35', -50, -23, 4)], { codeOf: f => f.properties.codarea });
  const geometry = new Map(scene.items.map(item => [item.code, {
    style: { top: '#23809c', wall: '#124a5c' }, height: item.code === '29' ? 0.2 : 0.006
  }]));
  return {
    width: 600, height: 440, dpr: 1, prepared: scene,
    camera: { yaw: 0, tilt: 55, zoom: 1, panX: 0, panY: 0 },
    geometry, palette, hoverCode, selectedCode, showLabels
  };
}

test('drawScene renders every prepared territory and returns hit areas', () => {
  const ctx = fakeContext();
  const hits = drawScene(ctx, buildModel());
  assert.equal(hits.length, 2);
  assert.ok(ctx.calls.some(([name]) => name === 'fill'));
  assert.ok(ctx.calls.some(([name]) => name === 'fillText'), 'national view labels UFs');
});

test('taller territories produce wall geometry and flat ones do not dominate', () => {
  const ctx = fakeContext();
  drawScene(ctx, buildModel());
  const wallFills = ctx.calls.filter(([name]) => name === 'fill');
  assert.ok(wallFills.length >= 3, 'walls for the extruded territory plus tops for both');
});

test('hover and selection do not throw and labels can be disabled for municipal view', () => {
  const ctx = fakeContext();
  const hits = drawScene(ctx, buildModel({ hoverCode: '29', selectedCode: '35', showLabels: false }));
  assert.equal(hits.length, 2);
  assert.equal(ctx.calls.some(([name]) => name === 'fillText'), false);
});

test('hitTest finds the territory under a point inside it and nothing outside', () => {
  const hits = drawScene(fakeContext(), buildModel());
  const target = hits.find(hit => hit.code === '29');
  const [minX, minY, maxX, maxY] = target.bbox;
  const centreX = (minX + maxX) / 2;
  const centreY = (minY + maxY) / 2;
  assert.equal(hitTest(hits, centreX, centreY)?.code, '29');
  assert.equal(hitTest(hits, -50, -50), null);
});

test('drawing an empty scene is a no-op that returns no hits', () => {
  const model = buildModel();
  model.prepared = { items: [] };
  model.geometry = new Map();
  assert.deepEqual(drawScene(fakeContext(), model), []);
});

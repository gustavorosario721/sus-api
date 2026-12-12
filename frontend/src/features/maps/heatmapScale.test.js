import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  HEATMAP_COLOR_STOPS, HEATMAP_LEGEND, heatmapColorExpression, heatmapLegendGradient
} from './heatmapScale.js';

test('a expressão do MapLibre usa exatamente as paradas da escala', () => {
  const expression = heatmapColorExpression();
  assert.equal(expression[0], 'interpolate');
  assert.deepEqual(expression[2], ['heatmap-density']);
  const pairs = expression.slice(3);
  assert.equal(pairs.length, HEATMAP_COLOR_STOPS.length * 2);
  HEATMAP_COLOR_STOPS.forEach((stop, index) => {
    assert.equal(pairs[index * 2], stop.density);
    assert.equal(pairs[index * 2 + 1], stop.color);
  });
});

test('as densidades são crescentes e começam em zero e terminam em um', () => {
  const densities = HEATMAP_COLOR_STOPS.map(stop => stop.density);
  assert.equal(densities[0], 0);
  assert.equal(densities.at(-1), 1);
  for (let i = 1; i < densities.length; i += 1) assert.ok(densities[i] > densities[i - 1]);
});

test('o gradiente da legenda omite o trecho transparente inicial', () => {
  const gradient = heatmapLegendGradient();
  assert.match(gradient, /^linear-gradient\(to right, /);
  assert.ok(!gradient.includes('rgba(23,142,165,0)'));
  assert.ok(gradient.includes('#b4444b 100%'));
});

test('a legenda declara que a escala não é prevalência ou risco', () => {
  assert.match(HEATMAP_LEGEND.note, /Não representa prevalência/);
  assert.ok(Object.isFrozen(HEATMAP_LEGEND));
});

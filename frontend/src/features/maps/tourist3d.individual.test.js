import { test } from 'node:test';
import assert from 'node:assert/strict';
import { touristModelCollection } from './tourist3d.js';
import { TOURIST_ATTRACTIONS } from './touristAttractions.js';

// Regressão: cada atrativo deve ter geometria própria, não o modelo genérico
// de categoria. A assinatura é o conjunto de partes geométricas com a altura.
test('cada atrativo tem geometria própria, sem repetir o modelo de outro ponto', () => {
  const collection = touristModelCollection(TOURIST_ATTRACTIONS, { zoom: 4 });
  const signatures = new Map();
  for (const feature of collection.features) {
    const { id, modelPart, height } = feature.properties;
    if (!signatures.has(id)) signatures.set(id, new Set());
    signatures.get(id).add(`${modelPart}:${height}`);
  }
  assert.equal(signatures.size, TOURIST_ATTRACTIONS.length, 'todo atrativo deve gerar geometria');
  const unique = new Set([...signatures.values()].map(parts => [...parts].sort().join('|')));
  assert.equal(unique.size, TOURIST_ATTRACTIONS.length, 'nenhum atrativo deve reutilizar o modelo de outro');
});

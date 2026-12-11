import test from 'node:test';
import assert from 'node:assert/strict';
import { CHRIST_REDEEMER_ID, LACERDA_ELEVATOR_ID, touristModelCollection, touristModelSummary } from './tourist3d.js';
import { TOURIST_ATTRACTIONS, validateTouristAttractions } from './touristAttractions.js';

function assertValidCollection(collection, expectedIds = []) {
  assert.equal(collection.type, 'FeatureCollection');
  assert.ok(collection.features.length > 0);
  for (const { properties, geometry } of collection.features) {
    assert.ok(Number.isFinite(properties.base) && properties.base >= 0);
    assert.ok(Number.isFinite(properties.height) && properties.height > properties.base);
    assert.ok(Number.isFinite(properties.lon) && Number.isFinite(properties.lat));
    assert.equal(geometry.type, 'Polygon');
    assert.deepEqual(geometry.coordinates[0][0], geometry.coordinates[0].at(-1));
    assert.ok(geometry.coordinates[0].every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat)));
  }
  for (const id of expectedIds) assert.ok(collection.features.some(feature => feature.properties.id === id), `modelo ausente: ${id}`);
}

test('o cadastro turístico tem um ponto consistente para cada UF', () => {
  assert.deepEqual(validateTouristAttractions(), []);
  assert.equal(TOURIST_ATTRACTIONS.length, 27);
  assert.equal(new Set(TOURIST_ATTRACTIONS.map(point => point.uf)).size, 27);
});

test('gera modelos cartográficos diferenciados para os 27 atrativos', () => {
  const collection = touristModelCollection(TOURIST_ATTRACTIONS, { zoom: 4, groundOf: () => 100 });
  assertValidCollection(collection, TOURIST_ATTRACTIONS.map(point => point.id));
  assert.equal(new Set(collection.features.map(feature => feature.properties.id)).size, TOURIST_ATTRACTIONS.length);
  assert.ok(collection.features.length > TOURIST_ATTRACTIONS.length * 8);
  assert.equal(new Set(TOURIST_ATTRACTIONS.map(point => touristModelSummary(point.id))).size, 27);
  const modelSignatures = TOURIST_ATTRACTIONS.map(point => [...new Set(
    collection.features.filter(feature => feature.properties.id === point.id).map(feature => feature.properties.modelPart)
  )].sort().join('|'));
  assert.equal(new Set(modelSignatures).size, 27, 'cada UF deve ter uma composição geométrica própria');
  assert.ok(collection.features.every(feature => typeof feature.properties.modelTitle === 'string' && feature.properties.modelTitle.length > 5));
});

test('descarta coordenadas inválidas e normaliza zoom e altura da base', () => {
  const collection = touristModelCollection([
    { id: 'valid', name: 'Ponto válido', category: 'Cultura', lat: -12, lon: -38 },
    { id: 'invalid', name: 'Ponto inválido', category: 'Cultura', lat: 100, lon: 0 }
  ], { zoom: Number.NaN, groundOf: () => Number.NaN });
  assertValidCollection(collection, ['valid']);
  assert.ok(collection.features.every(feature => feature.properties.id === 'valid'));
});

test('o Cristo Redentor recebe geometria própria com pedestal, túnica e braços abertos', () => {
  const christ = TOURIST_ATTRACTIONS.find(point => point.id === CHRIST_REDEEMER_ID);
  assert.ok(christ, 'o Cristo Redentor precisa estar no cadastro turístico');
  assert.equal(christ.municipality, 'Rio de Janeiro');
  assert.equal(christ.uf, 'RJ');
  const collection = touristModelCollection([christ], { zoom: 10, groundOf: () => 500 });
  assertValidCollection(collection, [CHRIST_REDEEMER_ID]);
  const parts = new Set(collection.features.map(feature => feature.properties.modelPart));
  for (const part of ['base-pedestal', 'pedestal', 'tunica-inferior', 'tunica-superior', 'braco-esquerdo', 'braco-direito', 'mao-esquerda', 'mao-direita', 'cabeca-topo']) {
    assert.ok(parts.has(part), `parte ausente no modelo: ${part}`);
  }
  assert.ok(collection.features.length >= 15);
  assert.ok(collection.features.every(feature => feature.properties.modelId === 'cristo-redentor'));
  assert.ok(collection.features.every(feature => feature.properties.base >= 500));
});

test('o Elevador Lacerda tem duas torres, passarela, janelas e frisos próprios', () => {
  const lacerda = TOURIST_ATTRACTIONS.find(point => point.id === LACERDA_ELEVATOR_ID);
  assert.ok(lacerda, 'o Elevador Lacerda precisa estar no cadastro turístico');
  assert.equal(lacerda.municipality, 'Salvador');
  assert.equal(lacerda.uf, 'BA');
  assert.ok(Math.abs(lacerda.lat - (-12.9740882)) < 1e-7);
  assert.ok(Math.abs(lacerda.lon - (-38.5133597)) < 1e-7);
  const collection = touristModelCollection([lacerda], { zoom: 12, groundOf: () => 22 });
  assertValidCollection(collection, [LACERDA_ELEVATOR_ID]);
  const parts = new Set(collection.features.map(feature => feature.properties.modelPart));
  for (const part of ['base-rochosa', 'torre-cidade-baixa', 'torre-cidade-alta', 'passarela-superior', 'janela-baixa-1', 'janela-alta-1', 'volume-superior-baixo', 'volume-superior-alto']) {
    assert.ok(parts.has(part), `parte ausente no modelo: ${part}`);
  }
  assert.ok(collection.features.length >= 25);
  assert.ok(collection.features.every(feature => feature.properties.modelId === 'elevador-lacerda'));
  assert.ok(collection.features.every(feature => feature.properties.base >= 22));
});

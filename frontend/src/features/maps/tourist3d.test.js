import test from 'node:test';
import assert from 'node:assert/strict';
import { CHRIST_REDEEMER_ID, LACERDA_ELEVATOR_ID, touristModelCollection } from './tourist3d.js';
import { TOURIST_ATTRACTIONS, validateTouristAttractions } from './touristAttractions.js';

test('o cadastro turístico tem um ponto consistente para cada UF', () => {
  assert.deepEqual(validateTouristAttractions(), []);
  assert.equal(TOURIST_ATTRACTIONS.length, 27);
  assert.equal(new Set(TOURIST_ATTRACTIONS.map(point => point.uf)).size, 27);
});

test('gera miniaturas 3D válidas para todos os atrativos', () => {
  const { features } = touristModelCollection(TOURIST_ATTRACTIONS, { zoom: 4, groundOf: () => 100 });
  assert.equal(new Set(features.map(feature => feature.properties.id)).size, TOURIST_ATTRACTIONS.length);
  assert.ok(features.length > TOURIST_ATTRACTIONS.length);

  for (const { properties, geometry } of features) {
    assert.ok(Number.isFinite(properties.base) && properties.base >= 100);
    assert.ok(Number.isFinite(properties.height) && properties.height > properties.base);
    assert.ok(Number.isFinite(properties.lon) && Number.isFinite(properties.lat));
    assert.equal(geometry.type, 'Polygon');
    assert.deepEqual(geometry.coordinates[0][0], geometry.coordinates[0].at(-1));
    assert.ok(geometry.coordinates[0].every(([lon, lat]) => Number.isFinite(lon) && Number.isFinite(lat)));
  }
});

test('descarta coordenadas inválidas e normaliza zoom e altura da base', () => {
  const { features } = touristModelCollection([
    { id: 'valid', name: 'Ponto válido', category: 'Cultura', lat: -12, lon: -38 },
    { id: 'invalid', name: 'Ponto inválido', category: 'Cultura', lat: 100, lon: 0 }
  ], { zoom: Number.NaN, groundOf: () => Number.NaN });

  assert.ok(features.length > 0);
  assert.ok(features.every(feature => feature.properties.id === 'valid'));
  assert.ok(features.every(feature => feature.properties.base >= 0 && Number.isFinite(feature.properties.height)));
});


test('o Cristo Redentor recebe um modelo 3D próprio com pedestal e braços abertos', () => {
  const christ = TOURIST_ATTRACTIONS.find(point => point.id === CHRIST_REDEEMER_ID);
  assert.ok(christ, 'o Cristo Redentor precisa estar no cadastro turístico');
  assert.equal(christ.municipality, 'Rio de Janeiro');
  assert.equal(christ.uf, 'RJ');

  const { features } = touristModelCollection([christ], { zoom: 10, groundOf: () => 500 });
  const parts = new Set(features.map(feature => feature.properties.modelPart));
  for (const part of [
    'base-do-pedestal', 'pedestal', 'tunica-inferior', 'tunica-superior',
    'braco-esquerdo', 'braco-direito', 'mao-esquerda', 'mao-direita', 'cabeca'
  ]) assert.ok(parts.has(part), `parte ausente no modelo: ${part}`);

  assert.equal(features.length, 11);
  assert.ok(features.every(feature => feature.properties.modelId === 'cristo-redentor'));
  assert.ok(features.every(feature => feature.properties.base >= 500));
  assert.ok(features.every(feature => feature.properties.height > feature.properties.base));
});


test('o Elevador Lacerda recebe um modelo 3D próprio com duas torres e passarela', () => {
  const lacerda = TOURIST_ATTRACTIONS.find(point => point.id === LACERDA_ELEVATOR_ID);
  assert.ok(lacerda, 'o Elevador Lacerda precisa estar no cadastro turístico');
  assert.equal(lacerda.municipality, 'Salvador');
  assert.equal(lacerda.uf, 'BA');
  assert.ok(Math.abs(lacerda.lat - (-12.9740882)) < 1e-7);
  assert.ok(Math.abs(lacerda.lon - (-38.5133597)) < 1e-7);

  const { features } = touristModelCollection([lacerda], { zoom: 12, groundOf: () => 22 });
  const parts = new Set(features.map(feature => feature.properties.modelPart));
  for (const part of [
    'base-rochosa', 'torre-cidade-baixa', 'torre-cidade-alta',
    'mirante-torre-baixa', 'mirante-torre-alta', 'passarela-superior',
    'volume-art-deco-baixo', 'volume-art-deco-alto', 'coroamento-baixo', 'coroamento-alto'
  ]) assert.ok(parts.has(part), `parte ausente no modelo: ${part}`);

  assert.equal(features.length, 19);
  assert.ok(features.every(feature => feature.properties.modelId === 'elevador-lacerda'));
  assert.ok(features.every(feature => feature.properties.base >= 22));
  assert.ok(features.every(feature => feature.properties.height > feature.properties.base));
});

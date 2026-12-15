import test from 'node:test';
import assert from 'node:assert/strict';
import { getPublicResource, RESOURCES } from './resources.js';

test('legitimate resource identifiers are preserved', () => {
  for (const id of Object.keys(RESOURCES)) {
    assert.equal(getPublicResource(id), RESOURCES[id], `${id} must still resolve`);
  }
});

test('inherited JavaScript properties are never treated as resources', () => {
  for (const id of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
    assert.equal(getPublicResource(id), undefined, `${id} must not resolve`);
  }
});

test('non-string lookups are rejected', () => {
  assert.equal(getPublicResource(undefined), undefined);
  assert.equal(getPublicResource(null), undefined);
  assert.equal(getPublicResource(['dengue']), undefined);
});

test('epidemiology uses dengue, Zika and chikungunya as active public resources', () => {
  assert.equal(RESOURCES.dengue.label, 'Dengue');
  assert.equal(RESOURCES.dengue.deprecated, undefined);
  assert.equal(RESOURCES.dengue.path, '/arboviroses/dengue');
  assert.equal(RESOURCES.febreMaculosa, undefined);
});

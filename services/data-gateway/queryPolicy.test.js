import test from 'node:test';
import assert from 'node:assert/strict';
import { explainUpstreamUrl } from './security.js';

test('IBGE aceita os parâmetros territoriais usados pela API', () => {
  assert.equal(explainUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/estados/29?formato=application%2Fvnd.geo%2Bjson&qualidade=minima').ok, true);
  assert.equal(explainUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/municipios/2927408?formato=application%2Fvnd.geo%2Bjson&qualidade=minima').ok, true);
});
test('IBGE rejeita parâmetros desconhecidos e valores fora da política', () => {
  assert.equal(explainUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/estados/29?redirect=x').ok, false);
  assert.equal(explainUpstreamUrl('https://servicodados.ibge.gov.br/api/v3/malhas/estados/29?qualidade=maxima').ok, false);
});

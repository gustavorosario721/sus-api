import test from 'node:test';
import assert from 'node:assert/strict';
import { requestAssistantResponse, resolveAssistantNavigation } from './assistantService.js';

test('ajuda contextual orienta a busca territorial no mapa epidemiológico 2D', async () => {
  const answer = await requestAssistantResponse({ question: 'Como uso esta página?', context: { path: '/mapa', page: 'Mapa interativo' } });
  assert.match(answer, /pesquise pelo nome/i);
  assert.match(answer, /código IBGE/i);
});

test('gotinha oferece navegação real para módulos', () => {
  assert.deepEqual(resolveAssistantNavigation('quero consultar vacinação'), { path: '/vacinacao', label: 'Abrir vacinação' });
  assert.equal(resolveAssistantNavigation('quero ver o mapa epidemiológico 2D')?.path, '/mapa');
  assert.equal(resolveAssistantNavigation('ver dengue')?.path, '/mapa');
});

test('assistente não direciona consultas de conta para uma tela inexistente', () => {
  assert.equal(resolveAssistantNavigation('quero abrir minha conta'), null);
});

test('ajuda não fornece diagnóstico nem recomendação clínica', async () => {
  const answer = await requestAssistantResponse({ question: 'qual vacina devo tomar?' });
  assert.match(answer, /Não consigo avaliar sintomas/i);
  assert.match(answer, /profissional habilitado/i);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import app from './app.js';

test('ignora o token interno de compartilhamento Vercel sem relaxar a validação dos filtros', async () => {
  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/indicadores/epidemiologia?resource=nao-existe&_vercel_share=token-interno`);
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.match(body.error, /Selecione Dengue, Zika ou chikungunya/);
    assert.doesNotMatch(body.error, /_vercel_share/);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});


test('a consulta de Dengue no Supabase rejeita anos fora da série publicada', async () => {
  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/epidemiologia/dengue?ano=2018`);
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.code, 'INVALID_DENGUE_FILTERS');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test('a consulta municipal de Dengue exige uma UF', async () => {
  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/epidemiologia/dengue?ano=2025&nivel=municipality`);
    const body = await response.json();
    assert.equal(response.status, 400);
    assert.equal(body.code, 'UF_REQUIRED');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

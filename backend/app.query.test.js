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
    assert.match(body.error, /Selecione febre maculosa, Zika ou chikungunya/);
    assert.doesNotMatch(body.error, /_vercel_share/);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

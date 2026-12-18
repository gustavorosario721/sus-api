import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import app from './app.js';
import { setDataGatewayTransport } from './dataGateway.js';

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


test('a consulta anual de Dengue rejeita anos fora da série publicada', async () => {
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



test('busca municipal usa listas por UF quando a resposta nacional do IBGE excede o limite', async () => {
  const originalVercel = process.env.VERCEL;
  process.env.VERCEL = '1';
  const requestedUrls = [];
  setDataGatewayTransport({
    get: async (url) => {
      const parsed = new URL(url);
      requestedUrls.push(parsed.toString());

      if (parsed.pathname.endsWith('/api/v1/localidades/municipios')) {
        throw Object.assign(new Error('maxContentLength size of 8388608 exceeded'), {
          code: 'ERR_FR_MAX_BODY_LENGTH_EXCEEDED'
        });
      }

      const pathParts = parsed.pathname.split('/').filter(Boolean);
      const stateIndex = pathParts.lastIndexOf('estados');
      const stateCode = pathParts[stateIndex + 1];
      if (pathParts[pathParts.length - 1] !== 'municipios' || !/^[0-9]{2}$/.test(stateCode || '')) {
        throw new Error('URL inesperada no teste: ' + parsed.pathname);
      }
      if (stateCode === '29') {
        return { data: [{ id: 2927408, nome: 'Salvador' }] };
      }
      return { data: [] };
    }
  });

  const server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/geo/busca?q=salvador`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.searchMethod, 'cached-state-directories');
    assert.equal(body.partial, false);
    assert.deepEqual(body.results, [{
      code: '2927408', name: 'Salvador', uf: 'BA', ufName: 'BA'
    }]);
    assert.equal(requestedUrls.length, 28, 'one oversized national request plus one list for each UF');
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    setDataGatewayTransport(null);
    if (originalVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = originalVercel;
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import app from './app.js';

test('Render expõe a API principal e preserva o Data Gateway', async () => {
  const server=createServer(app);
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(0,'127.0.0.1',resolve);
  });
  try {
    const {port}=server.address();
    const health=await fetch(`http://127.0.0.1:${port}/api/health`);
    const healthBody=await health.json();
    assert.equal(health.status,200);
    assert.equal(healthBody.status,'ok');

    const invalid=await fetch(`http://127.0.0.1:${port}/api/epidemiologia/anual?ano=2018`);
    const invalidBody=await invalid.json();
    assert.equal(invalid.status,400);
    assert.equal(invalidBody.code,'INVALID_ANNUAL_FILTERS');

    const gateway=await fetch(`http://127.0.0.1:${port}/health`);
    const gatewayBody=await gateway.json();
    assert.equal(gateway.status,200);
    assert.equal(gatewayBody.service,'HealthData Brasil Data Gateway');
  } finally {
    await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
  }
});

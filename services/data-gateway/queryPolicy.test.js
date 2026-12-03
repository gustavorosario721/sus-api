import test from 'node:test';
import assert from 'node:assert/strict';
import { explainUpstreamUrl, isAllowedUpstreamUrl } from './security.js';

const ok = url => explainUpstreamUrl(url).ok;
const DENGUE = 'https://apidadosabertos.saude.gov.br/arboviroses/dengue';

test('documented arbovirus filters and pagination are accepted', () => {
  assert.equal(ok(`${DENGUE}?nu_ano=2025&limit=100&offset=0`), true);
  assert.equal(ok(`${DENGUE}?nu_ano=2025&id_municip=2927408&limit=1000&offset=3`), true);
  assert.equal(ok(`${DENGUE}?nu_ano=2025&sg_uf=BA&pagina=2`), true);
});

test('arbovirus values outside the documented formats are rejected', () => {
  assert.equal(explainUpstreamUrl(`${DENGUE}?nu_ano=abcd`).code, 'GATEWAY_QUERY_NOT_ALLOWED');
  assert.equal(ok(`${DENGUE}?nu_ano=1800`), false);
  assert.equal(ok(`${DENGUE}?id_municip=123`), false);
  assert.equal(ok(`${DENGUE}?sg_uf=XX`), false);
  assert.equal(ok(`${DENGUE}?limit=5000`), false, 'documented maximum is 1000');
  assert.equal(ok(`${DENGUE}?limit=-1`), false);
  assert.equal(ok(`${DENGUE}?offset=1e3`), false);
});

test('unknown parameters are rejected on arbovirus endpoints, including the disabled "campos"', () => {
  assert.equal(ok(`${DENGUE}?nu_ano=2025&campos=cpf`), false);
  assert.equal(ok(`${DENGUE}?nu_ano=2025&campo_arbitrario=1`), false);
  assert.equal(ok(`${DENGUE}?nu_ano=2025&redirect=https://evil.example`), false);
});

test('operations documented without query parameters reject every query key', () => {
  assert.equal(ok('https://apidadosabertos.saude.gov.br/cnes/tipounidades'), true);
  assert.equal(ok('https://apidadosabertos.saude.gov.br/cnes/tipounidades?limit=1'), false);
  assert.equal(ok('https://apidadosabertos.saude.gov.br/cnes/estabelecimentos/1234567?limit=1'), false);
  assert.equal(ok('https://apidadosabertos.saude.gov.br/cnes/estabelecimentos/1234567'), true);
});

test('other DEMAS operations are syntax-checked: documented swagger-driven keys still pass', () => {
  assert.equal(ok('https://apidadosabertos.saude.gov.br/cnes/estabelecimentos?codigo_uf=29&limit=20&offset=0'), true);
  assert.equal(ok('https://apidadosabertos.saude.gov.br/cnes/estabelecimentos?data_atualizacao=2025-01-01'), true);
});

test('syntactically malformed parameter names are rejected even on generic endpoints', () => {
  assert.equal(ok('https://apidadosabertos.saude.gov.br/cnes/estabelecimentos?a[]=1'), false);
  assert.equal(ok('https://apidadosabertos.saude.gov.br/cnes/estabelecimentos?1abc=1'), false);
  assert.equal(ok('https://apidadosabertos.saude.gov.br/cnes/estabelecimentos?=x'), false);
});

test('IBGE accepts only the parameter values the backend sends', () => {
  const IBGE = 'https://servicodados.ibge.gov.br/api/v3/malhas';
  assert.equal(ok(`${IBGE}/paises/BR?intrarregiao=UF&formato=application%2Fvnd.geo%2Bjson&qualidade=minima`), true);
  assert.equal(ok(`${IBGE}/estados/29?intrarregiao=municipio&formato=application%2Fvnd.geo%2Bjson&qualidade=minima`), true);
  assert.equal(ok(`${IBGE}/paises/BR?intrarregiao=REGIAO`), false);
  assert.equal(ok(`${IBGE}/estados/29?formato=text%2Fhtml`), false);
  assert.equal(ok(`${IBGE}/estados/29?qualidade=maxima`), false);
  assert.equal(ok(`${IBGE}/estados/29?redirect=x`), false);
});

test('denials keep their stable status and code', () => {
  assert.deepEqual(
    { status: explainUpstreamUrl('https://evil.example/x').status, code: explainUpstreamUrl('https://evil.example/x').code },
    { status: 403, code: 'GATEWAY_UPSTREAM_NOT_ALLOWED' }
  );
  assert.equal(explainUpstreamUrl('not a url').code, 'GATEWAY_INVALID_URL');
  assert.equal(isAllowedUpstreamUrl('https://apidadosabertos.saude.gov.br/static/swagger.json'), true);
});

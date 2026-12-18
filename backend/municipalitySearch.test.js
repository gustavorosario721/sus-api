import test from 'node:test';
import assert from 'node:assert/strict';
import {
  municipalityEntriesFromLocalidades,
  filterMunicipalitySearchEntries,
  isTooLargeMunicipalityLookup
} from './municipalitySearch.js';

test('converte localidades do IBGE para opções mínimas com UF resolvida pelo código', () => {
  const entries = municipalityEntriesFromLocalidades([
    { id: 2927408, nome: 'Salvador' },
    { id: 3550308, nome: 'São Paulo' },
    { id: 123, nome: 'Código inválido' }
  ]);
  assert.deepEqual(entries, [
    { code: '2927408', name: 'Salvador', uf: 'BA', ufName: 'BA' },
    { code: '3550308', name: 'São Paulo', uf: 'SP', ufName: 'SP' }
  ]);
});

test('usa a UF da listagem estadual quando a resposta do IBGE não contém a hierarquia', () => {
  const entries = municipalityEntriesFromLocalidades(
    [{ id: 2927408, nome: 'Salvador' }],
    { id: '29', sigla: 'BA', nome: 'Bahia' }
  );
  assert.deepEqual(entries, [{ code: '2927408', name: 'Salvador', uf: 'BA', ufName: 'Bahia' }]);
});

test('busca nomes sem diferenciar acentos e prioriza correspondências no início', () => {
  const entries = [
    { code: '4314902', name: 'Porto Alegre', uf: 'RS', ufName: 'Rio Grande do Sul' },
    { code: '2927408', name: 'Salvador', uf: 'BA', ufName: 'Bahia' },
    { code: '3548708', name: 'São Bernardo do Campo', uf: 'SP', ufName: 'São Paulo' },
    { code: '3550308', name: 'São Paulo', uf: 'SP', ufName: 'São Paulo' }
  ];
  const matches = filterMunicipalitySearchEntries(entries, 'sao');
  assert.deepEqual(matches.map(item => item.code), ['3548708', '3550308']);
});

test('remove duplicidades por código IBGE', () => {
  const matches = filterMunicipalitySearchEntries([
    { code: '2927408', name: 'Salvador', uf: 'BA' },
    { code: '2927408', name: 'Salvador duplicado', uf: 'BA' }
  ], 'sal');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].name, 'Salvador');
});

test('identifica limites de tamanho do HTTP e do Render Data Gateway', () => {
  assert.equal(isTooLargeMunicipalityLookup({ response: { status: 413 } }), true);
  assert.equal(isTooLargeMunicipalityLookup({ gatewayBody: { code: 'UPSTREAM_RESPONSE_TOO_LARGE' } }), true);
  assert.equal(isTooLargeMunicipalityLookup({ message: 'maxContentLength size of 2097152 exceeded' }), true);
  assert.equal(isTooLargeMunicipalityLookup({ response: { status: 503 } }), false);
});

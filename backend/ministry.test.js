import test from 'node:test';
import assert from 'node:assert/strict';
import { extractRecords } from './dataShape.js';
import { inspectRecordPayload } from './responseValidation.js';

test('extractRecords reads array payload', () => {
  assert.deepEqual(extractRecords([{ a: 1 }]), [{ a: 1 }]);
});

test('extractRecords reads common object result wrappers', () => {
  assert.deepEqual(extractRecords({ data: [{ cnes: '1' }] }), [{ cnes: '1' }]);
  assert.deepEqual(extractRecords({ result: [{ value: 2 }] }), [{ value: 2 }]);
  assert.deepEqual(extractRecords({ hits: { hits: [{ _source: { cnes: '2' } }] } }), [{ cnes: '2' }]);
});

test('extractRecords recognizes the official SINAN febre maculosa container', () => {
  const payload = { sinan_febre_maculosa: [{ nu_ano: 2025, id_municip: '2927408' }] };
  assert.deepEqual(extractRecords(payload), payload.sinan_febre_maculosa);
  assert.deepEqual(inspectRecordPayload(payload, 'arbovirus'), {
    ok: true, empty: false, records: payload.sinan_febre_maculosa, reason: null
  });
});

test('extractRecords does not fabricate records', () => {
  assert.deepEqual(extractRecords({ message: 'sem dados' }), []);
  assert.deepEqual(extractRecords(null), []);
});

import { describedMaximum, buildPageMetadata } from './pagination.js';
import { classifyUpstreamError, normalizeResourceParameters, resolveResourceQueryParameter, resolveDefaultPageSize, sourceCompetence } from './ministry.js';
import { sanitizePublicPayload, normalizeFieldName } from './privacy.js';
import { buildAnalytics, toGeoPoints } from './analytics.js';
import { RESOURCES } from './resources.js';
import { validateParameter } from './validation.js';
import { aggregateTerritorialTotals } from '../frontend/src/geo3d/territorialData.js';

const extract = extractRecords;

test('Swagger page-size maximum is extracted from Portuguese descriptions', () => {
  assert.equal(describedMaximum({ description: 'O valor deve ser menor ou igual a 20.' }), 20);
  assert.equal(describedMaximum({ description: 'Quantidade de itens. Deve ser menor ou igual 1000.' }), 1000);
  assert.equal(describedMaximum({ maximum: 300, description: 'texto' }), 300);
  assert.equal(describedMaximum({ description: 'Sem limite informado.' }), null);
});

test('PNI pages default to the official maximum while other sources keep their documented default', () => {
  const documentedLimit = { default: 100, maximum: 1000 };
  assert.equal(resolveDefaultPageSize(RESOURCES.vaccination2025, documentedLimit), 1000);
  assert.equal(resolveDefaultPageSize(RESOURCES.vaccination2026, documentedLimit), 1000);
  assert.equal(resolveDefaultPageSize(RESOURCES.hospitalsBeds, documentedLimit), 100);
  assert.equal(resolveDefaultPageSize({ defaultPageSize: 5000 }, documentedLimit), 1000);
});

test('row-offset pagination calculates page numbers and advances by the page size', () => {
  const meta = buildPageMetadata(new Array(20).fill({}), new URLSearchParams('limit=20&offset=20'), { defaultLimit: 20, offsetParameter: 'offset' }, 55);
  assert.equal(meta.page, 2);
  assert.equal(meta.offset, 20);
  assert.equal(meta.hasPrevious, true);
  assert.equal(meta.hasNext, true);
  assert.equal(meta.previousOffset, 0);
  assert.equal(meta.nextOffset, 40);
});

test('page-number pagination follows the official 1-based pagina parameter', () => {
  const meta = buildPageMetadata(20, new URLSearchParams('limit=20&pagina=2'), {
    defaultLimit: 20, offsetParameter: 'offset', pageParameter: 'pagina'
  }, 55);
  assert.equal(meta.page, 2);
  assert.equal(meta.offset, 20);
  assert.equal(meta.hasPrevious, true);
  assert.equal(meta.hasNext, true);
  assert.equal(meta.previousOffset, 1);
  assert.equal(meta.nextOffset, 3);
});

test('pagination infers next page from raw source rows when the total is unknown', () => {
  const fullPage = buildPageMetadata(20, new URLSearchParams('limit=20&offset=0'), { defaultLimit: 20, offsetParameter: 'offset' }, null);
  const lastPage = buildPageMetadata(7, new URLSearchParams('limit=20&offset=20'), { defaultLimit: 20, offsetParameter: 'offset' }, null);
  assert.equal(fullPage.hasNext, true);
  assert.equal(lastPage.hasNext, false);
});

test('public facility sanitizer removes identifiers and contact/clinical fields', () => {
  const result = sanitizePublicPayload({ profile: 'facilities' }, { records: [{
    co_cnes: '1234567', no_fantasia: 'UBS Central', latitude: '-12', longitude: '-38',
    cpf: '12345678900', telefone: '71999999999', endereco: 'Rua particular', nome_paciente: 'Pessoa'
  }] }, extract);
  assert.deepEqual(result.records, [{ co_cnes: '1234567', no_fantasia: 'UBS Central', latitude: '-12', longitude: '-38' }]);
});

test('arbovirus notifications are aggregated and small groups suppressed', () => {
  const payload = { records: Array.from({ length: 6 }, () => ({ nu_ano: 2025, id_municip: '2927408', cpf: 'secret' }))
    .concat([{ nu_ano: 2025, id_municip: '2927409' }]) };
  const result = sanitizePublicPayload({ profile: 'arbovirus' }, payload, extract);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].registros_na_pagina, 6);
  assert.equal(result.sourceRecordCount, 7);
  assert.equal(result.privacy.suppressedGroups, 1);
  assert.equal(result.totalRecordsReported, null, 'não expõe o total quando existem grupos suprimidos');
  assert.equal('cpf' in result.records[0], false);
});

test('Dengue records are aggregated by notifying municipality without exposing individual fields', () => {
  const rows = Array.from({ length: 6 }, () => ({
    nu_ano: 2025, id_municip: '2927408', sg_uf: 'BA',
    cs_sexo: 'F', nu_idade_n: 34, dt_notific: '2025-03-12', dt_obito: '2025-03-20',
    classi_fin: 'CONFIRMADO', criterio: 'LABORATORIAL', evolucao: 'CURA'
  }));
  const result = sanitizePublicPayload(RESOURCES.dengue, { records: rows }, extract);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].nu_ano, '2025');
  assert.equal(result.records[0].id_municip, '2927408');
  assert.equal(result.records[0].sg_uf, 'BA');
  assert.equal(result.records[0].base_territorial, 'municipio_informado');
  assert.equal(result.records[0].registros_na_pagina, 6);
  assert.deepEqual(result.analyticsAggregates.byState, [{ name: 'BA', value: 6 }]);
  for (const field of ['cs_sexo', 'nu_idade_n', 'dt_notific', 'dt_obito', 'classi_fin', 'criterio', 'evolucao']) {
    assert.equal(field in result.records[0], false);
  }
  assert.equal(result.privacy.minimumGroupSize, 5);
  assert.equal(result.privacy.aggregated, true);
});
test('vaccination output aggregates recognized doses and never exposes unapproved fields', () => {
  const payload = { records: Array.from({ length: 6 }, (_, index) => ({
    nu_ano: 2025, nu_mes: 3, sg_uf: 'BA', imunobiologico: 'Vacina X', dose: 'D1',
    qt_doses: 10, cpf: `sensitive-${index}`, nome_paciente: `Pessoa ${index}`
  })) };
  const result = sanitizePublicPayload({ profile: 'vaccination' }, payload, extract);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].doses_aplicadas, 60);
  assert.equal('cpf' in result.records[0], false);
  assert.equal('nome_paciente' in result.records[0], false);
  assert.equal(result.privacy.aggregated, true);
});

test('field names are normalized and geo points reject out-of-Brazil coordinates', () => {
  assert.equal(normalizeFieldName('Código Município'), 'codigomunicipio');
  assert.equal(toGeoPoints([{ latitude: -12, longitude: -38, cnes: '1' }, { latitude: 48, longitude: 2, cnes: '2' }]).length, 1);
});

test('analytics counts notification measures instead of merely counting aggregate rows', () => {
  const analytics = buildAnalytics('dengue', [
    { nu_ano: '2025', id_municip: '2927408', registros_na_pagina: 12 },
    { nu_ano: '2025', id_municip: '2927409', registros_na_pagina: 4 }
  ], 16);
  assert.deepEqual(analytics.byYear, [{ name: '2025', value: 16 }]);
});


import { classifyApiHttpStatus } from './status.js';

test('API status is online only for successful 2xx responses', () => {
  assert.equal(classifyApiHttpStatus(200), 'online');
  assert.equal(classifyApiHttpStatus(204), 'online');
  assert.equal(classifyApiHttpStatus(401), 'restricted');
  assert.equal(classifyApiHttpStatus(403), 'restricted');
  assert.equal(classifyApiHttpStatus(429), 'limited');
  assert.equal(classifyApiHttpStatus(404), 'unavailable');
  assert.equal(classifyApiHttpStatus(503), 'unavailable');
  assert.equal(classifyApiHttpStatus(null), 'unavailable');
});


import { buildSafeCsv } from '../shared/csv.js';

test('CSV repeats metadata as columns and neutralizes spreadsheet formulas', () => {
  const csv = buildSafeCsv([
    { municipio: '=HYPERLINK("https://example.com")', registros: 6 },
    { municipio: 'Salvador', registros: 8 }
  ], { Fonte: 'DEMAS', Competencia: '2025' });
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0].split(';').length, 4);
  assert.equal(lines[1].split(';').length, 4);
  assert.match(lines[1], /'=HYPERLINK/);
  assert.match(lines[0], /"Fonte";"Competencia"/);
});


test('analytics sums only an explicit total-leitos field for hospital resources', () => {
  const analytics = buildAnalytics('hospitalsBeds', [
    { sg_uf: 'BA', qt_leitos: 120, nu_ano: '2025' },
    { sg_uf: 'SP', qt_leitos: 80, nu_ano: '2025' }
  ], null);
  assert.equal(analytics.measureLabel, 'Leitos existentes na página');
  assert.equal(analytics.totalMeasureInPage, 200);
  assert.deepEqual(analytics.byState, [{ name: 'BA', value: 120 }, { name: 'SP', value: 80 }]);
});


test('vaccination does not publish partial sums when any source row lacks the quantity field', () => {
  const rows = Array.from({ length: 6 }, (_, index) => ({
    nu_ano: 2025, sg_uf: 'BA', imunobiologico: 'Vacina X',
    ...(index === 5 ? {} : { qt_doses: 10 })
  }));
  const result = sanitizePublicPayload({ profile: 'vaccination' }, { records: rows }, extract);
  assert.equal(result.records.length, 1);
  assert.equal('doses_aplicadas' in result.records[0], false);
  assert.match(result.privacy.quantitySemantics, /todos os registros/);
});


test('analytics does not publish partial bed sums when any row lacks the quantity field', () => {
  const result = buildAnalytics('hospitalsBeds', [
    { sg_uf: 'BA', qt_leitos: 120 },
    { sg_uf: 'SP' }
  ], null);
  assert.equal(result.totalMeasureInPage, null);
  assert.deepEqual(result.byState, [{ name: 'BA', value: 1 }, { name: 'SP', value: 1 }]);
  assert.match(result.note, /apenas a página consultada/);
});


test('pagination does not advertise navigation when the Swagger operation has no offset parameter', () => {
  const metadata = buildPageMetadata(20, new URLSearchParams('limit=20'), {
    limitParameter: 'limit', offsetParameter: null, defaultLimit: 20
  }, 100);
  assert.equal(metadata.canNavigate, false);
  assert.equal(metadata.hasNext, false);
  assert.equal(metadata.nextOffset, null);
});


test('CNES current API fields pass the facility allowlist without exposing contacts', () => {
  const result = sanitizePublicPayload({ profile: 'facilities' }, {
    estabelecimentos: [{
      codigo_cnes: 1234567,
      nome_fantasia: 'UNIDADE DE SAUDE DE TESTE',
      nome_razao_social: 'SECRETARIA MUNICIPAL DE SAUDE',
      codigo_tipo_unidade: 2,
      codigo_uf: 29,
      codigo_municipio: 292740,
      latitude_estabelecimento_decimo_grau: -12.9714,
      longitude_estabelecimento_decimo_grau: -38.5014,
      data_atualizacao: '2025-09-03',
      numero_telefone_estabelecimento: '(71)3000-0000',
      endereco_email_estabelecimento: 'privado@example.com',
      cpf: '00000000000'
    }]
  }, extract);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].codigo_cnes, 1234567);
  assert.equal(result.records[0].latitude_estabelecimento_decimo_grau, -12.9714);
  assert.equal('numero_telefone_estabelecimento' in result.records[0], false);
  assert.equal('endereco_email_estabelecimento' in result.records[0], false);
  assert.equal('cpf' in result.records[0], false);
});

test('CNES current coordinate property names produce real map points', () => {
  const points = toGeoPoints([{
    codigo_cnes: 1234567,
    nome_fantasia: 'UNIDADE DE SAUDE DE TESTE',
    codigo_tipo_unidade: 2,
    codigo_municipio: 292740,
    codigo_uf: 29,
    latitude_estabelecimento_decimo_grau: -12.9714,
    longitude_estabelecimento_decimo_grau: -38.5014
  }]);
  assert.equal(points.length, 1);
  assert.equal(points[0].id, '1234567');
  assert.equal(points[0].name, 'UNIDADE DE SAUDE DE TESTE');
  assert.equal(points[0].lat, -12.9714);
  assert.equal(points[0].lng, -38.5014);
  assert.equal(points[0].municipality, '292740');
  assert.equal(points[0].uf, '29');
});


test('CNES directory uses the current Swagger path and field names', () => {
  assert.equal(RESOURCES.cnesEstablishments.path, '/cnes/estabelecimentos');
  assert.equal(RESOURCES.cnesLookup.path, '/cnes/estabelecimentos/{codigo_cnes}');
  assert.equal(RESOURCES.tiposUnidade.path, '/cnes/tipounidades');
});

test('map conversion does not invent zero coordinates when one coordinate is absent', () => {
  const points = toGeoPoints([
    { codigo_cnes: 1, longitude_estabelecimento_decimo_grau: -38.5 },
    { codigo_cnes: 2, latitude_estabelecimento_decimo_grau: -12.9 },
    { codigo_cnes: 3, latitude_estabelecimento_decimo_grau: -12.9, longitude_estabelecimento_decimo_grau: -38.5 }
  ]);
  assert.equal(points.length, 1);
  assert.equal(points[0].id, '3');
});


test('upstream errors distinguish timeouts, oversized payloads and connection failures', () => {
  assert.deepEqual(classifyUpstreamError({ code: 'ECONNABORTED', message: 'timeout' }), {
    code: 'UPSTREAM_TIMEOUT', status: 502, kind: 'timeout'
  });
  assert.deepEqual(classifyUpstreamError({ code: 'ERR_BAD_RESPONSE', message: 'maxContentLength size of 20971520 exceeded' }), {
    code: 'UPSTREAM_RESPONSE_TOO_LARGE', status: 502, kind: 'too_large'
  });
  assert.deepEqual(classifyUpstreamError({ code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND api.example' }), {
    code: 'UPSTREAM_CONNECTION_ERROR', status: 502, kind: 'connection'
  });
  assert.deepEqual(classifyUpstreamError({ response: { status: 429 } }), {
    code: 'UPSTREAM_RATE_LIMIT', status: 503, kind: 'rate_limit'
  });
});


test('Dengue omits nu_ano even when Swagger publishes the filter', () => {
  const parameters = [
    { name: 'limit', in: 'query', type: 'integer' },
    { name: 'nu_ano', in: 'query', type: 'integer', minimum: 1900, maximum: 9999 }
  ];
  assert.equal(resolveResourceQueryParameter(RESOURCES.dengue, parameters, 'nu_ano'), null);
  const normalized = normalizeResourceParameters(RESOURCES.dengue, parameters, 2026);
  assert.equal(normalized.some(parameter => parameter.name === 'nu_ano'), false);
  assert.equal(resolveResourceQueryParameter(RESOURCES.dengue, normalized, 'id_municip').minimum, 1000000);
  assert.equal(resolveResourceQueryParameter(RESOURCES.dengue, normalized, 'campo_arbitrario'), null);
});

test('Zika and Chikungunya keep year filters across their historical series through the current year', () => {
  const documentedYear = { name: 'nu_ano', in: 'query', type: 'string', minimum: 1900, maximum: 9999 };
  const zika = normalizeResourceParameters(RESOURCES.zika, [documentedYear], 2026)
    .find(parameter => parameter.name === 'nu_ano');
  const chikungunya = normalizeResourceParameters(RESOURCES.chikungunya, [], 2026)
    .find(parameter => parameter.name === 'nu_ano');

  assert.equal(zika.minimum, 2015);
  assert.equal(zika.maximum, 2026);
  assert.equal(chikungunya.minimum, 2014);
  assert.equal(chikungunya.maximum, 2026);
  assert.equal(validateParameter('2015', zika), '2015');
  assert.equal(validateParameter('2020', zika), '2020');
  assert.equal(validateParameter('2014', chikungunya), '2014');
  assert.equal(validateParameter('2025', chikungunya), '2025');
  assert.throws(() => validateParameter('2014', zika), /igual ou maior que 2015/);
  assert.throws(() => validateParameter('2013', chikungunya), /igual ou maior que 2014/);
});

test('SI-PNI microdata is grouped by vaccination date and facility territory without exposing patient data', () => {
  const rows = Array.from({ length: 6 }, () => ({
    co_cnes_estabelecimento: '1234567',
    co_municipio_estabelecimento: '2927408',
    no_municipio_estabelecimento: 'Salvador',
    sg_uf_estabelecimento: 'BA',
    dt_vacina: '2025-04-12',
    ds_vacina: 'Vacina de teste',
    ds_dose_vacina: '1ª Dose',
    co_documento: 'registro-restrito',
    co_paciente: 'paciente-anonimizado',
    tp_sexo_paciente: 'F',
    nu_idade_paciente: 34,
    nu_cep_paciente: '40000000'
  }));
  const result = sanitizePublicPayload(RESOURCES.vaccination2025, { records: rows }, extract);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].nu_ano, '2025');
  assert.equal(result.records[0].nu_mes, '04');
  assert.equal(result.records[0].sg_uf, 'BA');
  assert.equal(result.records[0].imunobiologico, 'Vacina de teste');
  assert.equal(result.records[0].dose, '1ª Dose');
  assert.equal('co_documento' in result.records[0], false);
  assert.equal('co_paciente' in result.records[0], false);
  assert.equal('tp_sexo_paciente' in result.records[0], false);
  assert.equal('nu_idade_paciente' in result.records[0], false);
  assert.equal('nu_cep_paciente' in result.records[0], false);
  assert.equal(result.privacy.minimumGroupSize, 5);
});

test('annual SI-PNI microdata derives the year from its configured dataset and counts one row per dose', () => {
  const rows = Array.from({ length: 6 }, () => ({
    co_municipio_estabelecimento: '2927408',
    sg_uf_estabelecimento: 'BA',
    co_vacina: '33',
    co_dose_vacina: '1'
  }));
  const result = sanitizePublicPayload(RESOURCES.vaccination2026, { records: rows }, extract);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].nu_ano, '2026');
  assert.equal(result.records[0].nu_mes, null);
  assert.deepEqual(result.analyticsAggregates.byYear, [{ name: '2026', value: 6 }]);
  assert.equal(result.analyticsAggregates.totalMeasureInPage, 6);
  assert.equal(result.analyticsAggregates.measureLabel, 'Doses aplicadas na página');
  assert.match(result.privacy.quantitySemantics, /Cada linha do microdado anual/);
});

test('Hospitais e Leitos sanitizes the real DEMAS fields and excludes contact details', () => {
  const source = {
    nome_da_regiao_do_brasil_onde_fica_o_hospital: 'Nordeste',
    unidade_da_federacao_onde_fica_o_hospital: 'Bahia',
    nome_do_municipio_onde_fica_o_hospital: 'Salvador',
    nome_do_hospital: 'Hospital de teste',
    nome_da_razao_social_do_hospital: 'Instituição de teste',
    tipo_da_gestao_do_hospital: 'M',
    codigo_do_tipo_da_unidade: '05',
    descricao_do_tipo_da_unidade: 'Hospital geral',
    natureza_juridica_do_hospital: '2062',
    descricao_da_natureza_juridica_do_hosptial: 'Entidade empresarial',
    enderco_do_hospital: 'Rua institucional',
    numero_do_endereco_do_hospital: '100',
    nome_do_bairro_do_endereco_do_hosptial: 'Centro',
    numero_do_cep_do_hospital: '40000000',
    quantidade_total_de_leitos_do_hosptial: 120,
    quantidade_total_de_leitos_sus_do_hosptial: 100,
    quantidade_de_leitos_de_uti_do_hosptial: 20,
    codigo_ibge_do_municipio: '2927408',
    nu_telefone: '71999999999',
    no_email: 'teste@example.org'
  };
  const result = sanitizePublicPayload(RESOURCES.hospitalsBeds, { hospitais_leitos: [source] }, extract);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].quantidade_total_de_leitos_do_hosptial, 120);
  assert.equal(result.records[0].codigo_ibge_do_municipio, '2927408');
  assert.equal('nu_telefone' in result.records[0], false);
  assert.equal('no_email' in result.records[0], false);
});

test('Hospitais e Leitos analytics reads UF abbreviations, municipality names and official bed totals', () => {
  const analytics = buildAnalytics('hospitalsBeds', [
    {
      unidade_da_federacao_onde_fica_o_hospital: 'PE',
      nome_do_municipio_onde_fica_o_hospital: 'Cabo de Santo Agostinho',
      quantidade_total_de_leitos_do_hosptial: 67
    },
    {
      unidade_da_federacao_onde_fica_o_hospital: 'SP',
      nome_do_municipio_onde_fica_o_hospital: 'São Paulo',
      quantidade_total_de_leitos_do_hosptial: 80
    }
  ], null);
  assert.equal(analytics.totalMeasureInPage, 147);
  assert.deepEqual(analytics.byState, [{ name: 'SP', value: 80 }, { name: 'PE', value: 67 }]);
  assert.deepEqual(analytics.byMunicipality, [{ name: 'São Paulo', value: 80 }, { name: 'Cabo de Santo Agostinho', value: 67 }]);
});


test('Dengue allows only the municipality filter when Swagger omits safe fields', () => {
  assert.equal(resolveResourceQueryParameter(RESOURCES.dengue, [], 'id_municip')?.name, 'id_municip');
  assert.equal(resolveResourceQueryParameter(RESOURCES.dengue, [], 'sg_uf'), null);
  assert.deepEqual(RESOURCES.dengue.safeQueryFields, ['id_municip']);
});

test('mapa epidemiológico usa UF de residência separadamente do município de notificação', () => {
  const totals = aggregateTerritorialTotals([
    { id_municip: '2927408', sg_uf: null, sg_uf_residencia: 'BA', registros_na_pagina: 6 }
  ]);
  assert.deepEqual([...totals.byUf], [['29', 6]]);
  assert.deepEqual([...totals.byMunicipality], [['2927408', 6]]);
});

test('arbovirus territory uses the notification UF instead of the patient residence UF', () => {
  const rows = Array.from({ length: 6 }, () => ({
    nu_ano: 2025,
    id_municip: '2927408',
    sg_uf_not: 'BA',
    sg_uf: 'SP',
    cs_sexo: 'F',
    classi_fin: 'CONFIRMADO'
  }));
  const sanitized = sanitizePublicPayload(RESOURCES.zika, { records: rows }, extract);
  assert.deepEqual(sanitized.analyticsAggregates.byState, [{ name: 'BA', value: 6 }]);
  assert.equal(sanitized.analyticsAggregates.territoryBasis, 'uf_notificacao');
  assert.equal(sanitized.records[0].sg_uf, 'BA');
  assert.equal(sanitized.records[0].sg_uf_residencia, 'SP');
  assert.equal('cs_sexo' in sanitized.records[0], false);
  assert.equal('classi_fin' in sanitized.records[0], false);
});

test('arbovirus does not publish malformed numeric municipality values or substitute residence UF', () => {
  const rows = Array.from({ length: 6 }, () => ({
    nu_ano: 2025,
    id_municip: '0150300450',
    municipio: '0150300450',
    sg_uf: 'SP'
  }));
  const sanitized = sanitizePublicPayload(RESOURCES.zika, { records: rows }, extract);
  assert.equal(sanitized.records.length, 1);
  assert.equal(sanitized.records[0].id_municip, null);
  assert.equal(sanitized.records[0].municipio, null);
  assert.equal(sanitized.records[0].base_territorial, null);
  assert.deepEqual(sanitized.analyticsAggregates.byState, []);
  const analytics = buildAnalytics('zika', sanitized.records, null, {
    sourceRecordCount: sanitized.sourceRecordCount,
    analyticsAggregates: sanitized.analyticsAggregates
  });
  assert.deepEqual(analytics.byMunicipality, []);
  assert.equal(analytics.dimensions.composition.status, 'not_applicable');
  assert.match(analytics.dimensions.composition.reason, /não disponibiliza uma variável de categoria/);
});

test('infographic reference shows notification years, not the source description', () => {
  assert.equal(sourceCompetence(RESOURCES.zika, { nu_ano: '2020' }, null), 'Ano de notificação: 2020');
  assert.equal(sourceCompetence(RESOURCES.zika, {}, { records: [
    { nu_ano: '2015' }, { NU_ANO: 2018 }, { nu_ano: '2020' }, { nu_ano: 'não informado' }
  ] }), 'Anos de notificação: 2015–2020');
  assert.match(sourceCompetence(RESOURCES.zika, {}, { records: [] }), /Período não identificado/);
});
test('arbovirus time series is chronological and ignores malformed year values', () => {
  const rows = [
    ...Array.from({ length: 10 }, () => ({ nu_ano: '2015', id_municip: '2927408', sg_uf_not: 'BA' })),
    ...Array.from({ length: 9 }, () => ({ nu_ano: '2016', id_municip: '2927408', sg_uf_not: 'BA' })),
    ...Array.from({ length: 8 }, () => ({ nu_ano: '2017', id_municip: '2927408', sg_uf_not: 'BA' }))
  ];
  const result = sanitizePublicPayload(RESOURCES.zika, { records: rows }, extract);
  assert.deepEqual(result.analyticsAggregates.byYear, [
    { name: '2015', value: 10 },
    { name: '2016', value: 9 },
    { name: '2017', value: 8 }
  ]);

  const malformed = sanitizePublicPayload(RESOURCES.zika, {
    records: Array.from({ length: 6 }, () => ({
      nu_ano: '20150150300450600', id_municip: '2927408', sg_uf_not: 'BA'
    }))
  }, extract);
  assert.deepEqual(malformed.analyticsAggregates.byYear, []);
});

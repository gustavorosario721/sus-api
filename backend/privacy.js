import { ufAbbreviation, ufFromMunicipalityCode } from '../shared/geo.js';
import { parseCompetence } from './competence.js';

export function normalizeFieldName(value) {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

const profile = fields => new Set(fields.map(normalizeFieldName));
const FIELD_PROFILES = {
  facilities: profile([
    // Identificadores e atributos institucionais públicos do CNES.
    'cnes', 'cnescode', 'cocnes', 'codigocnes', 'codigoestabelecimento', 'codigo_cnes',
    'codigo_estabelecimento_saude', 'nome_fantasia', 'nome_razao_social', 'nome_estabelecimento',
    'no_estabelecimento', 'no_fantasia', 'razao_social', 'descricao_esfera_administrativa',
    'descricao_natureza_juridica_estabelecimento', 'tipo_gestao', 'tp_gestao', 'no_grupo_nat_jur',
    'tipo_unidade', 'ds_tipo_unidade', 'descricao_tipo_unidade', 'codigo_tipo_unidade', 'codigo_identificador_turno_atendimento',
    'descricao_turno_atendimento', 'estabelecimento_faz_atendimento_ambulatorial_sus',
    'estabelecimento_possui_centro_cirurgico', 'estabelecimento_possui_centro_obstetrico',
    'estabelecimento_possui_centro_neonatal', 'estabelecimento_possui_atendimento_hospitalar',
    'estabelecimento_possui_servico_apoio', 'estabelecimento_possui_atendimento_ambulatorial',
    'cnes_status', 'status', 'situacao',
    // Território: endereço do estabelecimento (não endereço residencial de paciente).
    'co_ibge', 'codigo_municipio', 'codigomunicipio', 'municipio', 'nome_municipio',
    'nome_do_municipio', 'nome_municipio_estabelecimento', 'codigo_uf', 'uf', 'sg_uf',
    'codigo_cep_estabelecimento', 'endereco_estabelecimento', 'numero_estabelecimento', 'bairro_estabelecimento',
    // Coordenadas oficiais publicadas pelo CNES.
    'latitude', 'longitude', 'lat', 'lng', 'lon', 'latitude_estabelecimento_decimo_grau',
    'longitude_estabelecimento_decimo_grau', 'lat_estabelecimento', 'long_estabelecimento',
    'nu_comp', 'competencia', 'data_atualizacao', 'data_competencia',
    'qt_leitos', 'qt_leitos_gerais', 'qt_leitos_complementares', 'qt_leitos_sus', 'qt_leitos_nao_sus',
    'tipo_leito', 'descricao', 'equipamento', 'qt_equipamento', 'qt_em_uso', 'quantidade',
    'quantidade_existente', 'quantidade_em_uso'
  ]),
  unitTypes: profile(['codigo', 'codigo_tipo_unidade', 'descricao', 'descricao_tipo_unidade', 'nome', 'tipo_unidade']),
  arbovirus: profile(['nu_ano', 'ano', 'ano_is', 'nu_semana', 'semana_epidemiologica', 'sem_epi', 'semana', 'id_municip', 'id_municipio', 'co_ibge', 'codigo_municipio', 'cod_mun_lpi', 'municipio', 'nome_municipio', 'mun_lpi', 'sg_uf_not', 'sg_uf_notificacao', 'sg_uf', 'uf', 'uf_lpi', 'sg_uf_residencia']),
  vaccination: profile([
    // Esquema agregado histórico do SI-PNI (até 2019).
    'nu_ano', 'ano', 'anomes', 'nu_comp', 'competencia', 'nu_mes', 'mes', 'municip', 'imuno', 'uf',
    'doses', 'dose', 'tipo_dose', 'qt_dose', 'qt_doses', 'quantidade_doses', 'total_doses',
    'doses_aplicadas', 'quantidade', 'faixa_etaria', 'grupo_de_atendimento', 'ano_aplicacao',
    'mes_aplicacao', 'periodo',
    // Esquema de microdados publicado para SI-PNI (2020+): somente campos
    // de vacinação e do estabelecimento. Campos identificadores/demográficos
    // do paciente não entram nesta allowlist.
    'dt_vacina', 'data_vacina',
    'co_municipio_estabelecimento', 'codigo_municipio_estabelecimento',
    'no_municipio_estabelecimento', 'nome_municipio_estabelecimento',
    'sg_uf_estabelecimento', 'sigla_uf_estabelecimento',
    'no_uf_estabelecimento', 'nome_uf_estabelecimento',
    'co_cnes_estabelecimento', 'codigo_cnes_estabelecimento',
    'co_vacina', 'codigo_vacina', 'sg_vacina', 'sigla_vacina', 'ds_vacina', 'descricao_vacina',
    'imunobiologico', 'nome_imunobiologico', 'vacina', 'nome_vacina', 'sg_imunobiologico',
    'co_dose_vacina', 'codigo_dose_vacina', 'ds_dose_vacina', 'descricao_dose_vacina',
    'dose', 'tipo_dose', 'ds_tipo_dose',
    'co_local_aplicacao', 'codigo_local_aplicacao', 'ds_local_aplicacao', 'descricao_local_aplicacao',
    'co_via_administracao', 'codigo_via_administracao', 'ds_via_administracao', 'descricao_via_administracao',
    'co_estrategia_vacinacao', 'codigo_estrategia_vacinacao',
    'ds_estrategia_vacinacao', 'descricao_estrategia_vacinacao',
    'co_vacina_grupo_atendimento', 'codigo_vacina_grupo_atendimento',
    'ds_vacina_grupo_atendimento', 'descricao_vacina_grupo_atendimento',
    'co_vacina_categoria_atendimento', 'codigo_vacina_categoria_atendimento',
    'ds_vacina_categoria_atendimento', 'descricao_vacina_categoria_atendimento',
    'co_tipo_estabelecimento', 'codigo_tipo_estabelecimento',
    'ds_tipo_estabelecimento', 'descricao_tipo_estabelecimento',
    'co_natureza_estabelecimento', 'codigo_natureza_estabelecimento',
    'ds_natureza_estabelecimento', 'descricao_natureza_estabelecimento',
    'co_vacina_fabricante', 'codigo_vacina_fabricante',
    'ds_vacina_fabricante', 'descricao_vacina_fabricante',
    // Campos de compatibilidade já usados pelo acolheSUS.
    'sg_uf', 'uf', 'co_ibge', 'codigo_municipio', 'id_municip', 'municipio',
    'nome_municipio', 'uf_estabelecimento', 'uf_paciente'
  ]),
  hospitals: profile([
    // Dicionário oficial da base Hospitais e Leitos. Apenas dados do
    // estabelecimento e quantidades agregadas; telefone e e-mail são omitidos.
    'comp', 'regiao', 'uf', 'municipio', 'motivo_desabilitacao',
    'cnes', 'nome_estabelecimento', 'razao_social', 'tp_gestao',
    'co_tipo_unidade', 'ds_tipo_unidade', 'natureza_juridica', 'desc_natureza_juridica',
    'no_logradouro', 'nu_endereco', 'no_complemento', 'no_bairro', 'co_cep',
    'leitos_existente', 'leitos_sus',
    'uti_total_exist', 'uti_total_sus',
    'uti_adulto_exist', 'uti_adulto_sus',
    'uti_pediatrico_exist', 'uti_pediatrico_sus',
    'uti_neonatal_exist', 'uti_neonatal_sus',
    'uti_queimado_exist', 'uti_queimado_sus',
    'uti_coronariana_exist', 'uti_coronariana_sus',
    // Nomes efetivos retornados pelo endpoint DEMAS /hospitais-e-leitos.
    // A API usa descrições extensas e mantém grafias históricas inconsistentes.
    'nome_da_regiao_do_brasil_onde_fica_o_hospital',
    'unidade_da_federacao_onde_fica_o_hospital',
    'nome_do_municipio_onde_fica_o_hospital',
    'motivo_da_desabilitacao_do_hospital_caso_esteja_desabilitado',
    'nome_do_hospital',
    'nome_da_razao_social_do_hospital',
    'tipo_da_gestao_do_hospital',
    'codigo_do_tipo_da_unidade',
    'descricao_do_tipo_da_unidade',
    'natureza_juridica_do_hospital',
    'descricao_da_natureza_juridica_do_hosptial',
    'enderco_do_hospital',
    'numero_do_endereco_do_hospital',
    'complemento_do_endereco_do_hospital',
    'nome_do_bairro_do_endereco_do_hosptial',
    'numero_do_cep_do_hospital',
    'quantidade_total_de_leitos_do_hosptial',
    'quantidade_total_de_leitos_sus_do_hosptial',
    'quantidade_de_leitos_de_uti_do_hosptial',
    'quantidade_de_leitos_de_uti_sus_do_hosptial',
    'quantidade_de_leitos_de_uti_adulto_do_hosptial',
    'quantidade_de_leitos_de_uti_sus_adulto_do_hosptial',
    'quantidade_de_leitos_de_uti_pediatrico_do_hosptial',
    'quantidade_de_leitos_de_uti_sus_pediatrico_do_hosptial',
    'quantidade_de_leitos_de_uti_neonatal_do_hosptial',
    'quantidade_de_leitos_de_uti_sus_neonatal_do_hosptial',
    'quantidade_de_leitos_de_uti_queimado_do_hosptial',
    'quantidade_de_leitos_de_uti_sus_queimado_do_hosptial',
    'quantidade_de_leitos_de_uti_coronariana_do_hosptial',
    'quantidade_de_leitos_de_uti_sus_coronariana_do_hosptial',
    'codigo_ibge_do_municipio'
  ])
};

const configuredMinimum = Number(process.env.HEALTH_MIN_AGGREGATE_COUNT || 5);
const MIN_AGGREGATE_COUNT = Number.isFinite(configuredMinimum) ? Math.max(5, configuredMinimum) : 5;

function sanitizeRow(row, profileName) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  const allowed = FIELD_PROFILES[profileName] || new Set();
  const safe = {};
  for (const [key, value] of Object.entries(row)) {
    if (!allowed.has(normalizeFieldName(key))) continue;
    if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) safe[key] = value;
  }
  return Object.keys(safe).length ? safe : null;
}

function valueFor(row, candidates) {
  const map = new Map(Object.entries(row || {}).map(([key, value]) => [normalizeFieldName(key), value]));
  for (const candidate of candidates) {
    const value = map.get(normalizeFieldName(candidate));
    if (value !== undefined && value !== null && value !== '') return String(value);
  }
  return null;
}

export function findTotal(payload) {
  if (!payload || typeof payload !== 'object') return null;
  for (const key of ['total_registros', 'totalRegistros', 'total', 'count', 'total_count', 'totalCount']) {
    const value = payload[key];
    const numeric = Number(value?.value ?? value);
    if (Number.isFinite(numeric) && numeric >= 0) return numeric;
  }
  for (const value of Object.values(payload)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const nested = findTotal(value);
      if (nested !== null) return nested;
    }
  }
  return null;
}

// Primeiro período válido entre os campos informados (AAAAMM, AAAA-MM, datas).
function firstPeriod(row, names) {
  for (const name of names) {
    const period = parseCompetence(valueFor(row, [name]));
    if (period) return period;
  }
  return null;
}

// Mês como texto de dois dígitos. Valores que não são um mês (ex.: AAAAMM) são rejeitados.
function normalizeMonth(raw) {
  const text = String(raw).trim();
  if (!/^\d{1,2}$/.test(text)) return null;
  const month = Number(text);
  return month >= 1 && month <= 12 ? String(month).padStart(2, '0') : null;
}

function addMarginalGroup(groups, key, name, quantity = null, basis = null) {
  if (key === null || key === undefined || key === '' || name === null || name === undefined || name === '') return;
  const group = groups.get(key) || { name: String(name), count: 0, quantity: 0, basis };
  group.count += 1;
  if (quantity !== null && Number.isFinite(quantity)) group.quantity += quantity;
  groups.set(key, group);
}

function marginalSeries(groups, { weighted = false, limit = 100, includeBasis = false } = {}) {
  return [...groups.values()]
    .filter(group => group.count >= MIN_AGGREGATE_COUNT)
    .map(group => ({
      name: group.name,
      value: weighted ? group.quantity : group.count,
      ...(includeBasis && group.basis ? { basis: group.basis } : {})
    }))
    .sort((a, b) => b.value - a.value
      || String(a.name).localeCompare(String(b.name), 'pt-BR')
      || String(a.basis || '').localeCompare(String(b.basis || ''), 'pt-BR'))
    .slice(0, limit);
}

function suppressedMarginalGroups(groups) {
  return [...groups.values()].filter(group => group.count < MIN_AGGREGATE_COUNT).length;
}

function aggregateArbovirus(rows, resource = {}) {
  const groups = new Map();
  const yearGroups = new Map();
  const stateGroups = new Map();
  const epiWeekGroups = new Map();
  const territoryBases = new Set();
  let rowsWithYear = 0;
  let rowsWithValidMunicipality = 0;
  let rowsWithNotificationUf = 0;
  let rowsWithWeek = 0;
  let rowsWithInvalidMunicipalityCode = 0;

  for (const row of rows) {
    const rawYear = valueFor(row, ['nu_ano', 'ano', 'ano_is']);
    const year = rawYear && /^\d{4}$/.test(rawYear.trim()) ? rawYear.trim() : null;
    if (year) rowsWithYear += 1;
    const rawWeek = valueFor(row, ['nu_semana', 'semana_epidemiologica', 'sem_epi', 'semana']);
    const parsedWeek = rawWeek !== null && /^\d{1,2}$/.test(rawWeek.trim()) ? Number(rawWeek.trim()) : null;
    const epiWeek = Number.isInteger(parsedWeek) && parsedWeek >= 1 && parsedWeek <= 53 ? String(parsedWeek).padStart(2, '0') : null;
    if (year && epiWeek) {
      rowsWithWeek += 1;
      addMarginalGroup(epiWeekGroups, `${year}|${epiWeek}`, `${year}-S${epiWeek}`);
    }
    const rawMunicipality = valueFor(row, ['id_municip', 'id_municipio', 'co_ibge', 'codigo_municipio', 'cod_mun_lpi', 'municipio']);
    // ID_MUNICIP é um código municipal IBGE de seis dígitos na documentação
    // SINAN (algumas integrações o retornam com sete). Outros comprimentos,
    // como "0150300450", não são códigos municipais publicáveis.
    const derivedNotificationState = ufFromMunicipalityCode(rawMunicipality);
    const municipality = derivedNotificationState ? rawMunicipality : null;
    if (municipality) rowsWithValidMunicipality += 1;
    else if (rawMunicipality !== null) rowsWithInvalidMunicipalityCode += 1;
    const rawMunicipalityName = valueFor(row, ['mun_lpi', 'municipio', 'nome_municipio']);
    // Algumas respostas repetem o código inválido no campo "municipio".
    // Não o reutilizar como se fosse o nome de uma cidade.
    const municipalityName = rawMunicipalityName && /^\d+$/.test(rawMunicipalityName.trim())
      ? null
      : rawMunicipalityName;

    // SG_UF_NOT identifica a UF do município que notificou. SG_UF é a UF
    // de residência do paciente e nunca substitui a UF de notificação.
    const explicitNotificationState = ufAbbreviation(valueFor(row, ['sg_uf_not', 'sg_uf_notificacao']));
    const residenceState = ufAbbreviation(valueFor(row, ['sg_uf', 'sg_uf_residencia']));
    const notificationState = explicitNotificationState || derivedNotificationState;
    if (notificationState) rowsWithNotificationUf += 1;
    const state = resource.separateTerritorialDimensions
      ? residenceState
      : notificationState;
    const basis = resource.separateTerritorialDimensions
      ? (residenceState ? 'paciente' : null)
      : explicitNotificationState
        ? 'uf_notificacao'
        : derivedNotificationState
          ? 'municipio_informado'
          : null;

    // A tabela pública contém somente agregados. Campos clínicos, demográficos
    // e datas individuais não são liberados. Sem código municipal válido, o
    // agrupamento permanece no nível da UF quando esta estiver disponível.
    const territoryKey = municipality || municipalityName || (state ? `UF:${state}` : 'território não informado');
    const key = [year || 'não informado', epiWeek || 'sem-semana', territoryKey, state || '', basis || ''].join('|');
    const group = groups.get(key) || {
      nu_ano: year,
      ...(epiWeek ? { nu_semana: epiWeek } : {}),
      id_municip: municipality,
      municipio: municipalityName,
      sg_uf: resource.separateTerritorialDimensions ? null : state,
      ...(residenceState ? { sg_uf_residencia: residenceState } : {}),
      ...(resource.separateTerritorialDimensions && state ? { sg_uf_residencia: state } : {}),
      base_territorial: basis,
      registros_na_pagina: 0
    };
    group.registros_na_pagina += 1;
    groups.set(key, group);

    if (year) addMarginalGroup(yearGroups, year, year);
    if (state) {
      territoryBases.add(basis);
      addMarginalGroup(stateGroups, JSON.stringify([state, basis]), state, null, basis);
    }
  }

  const grouped = [...groups.values()];
  const visible = grouped.filter(row => row.registros_na_pagina >= MIN_AGGREGATE_COUNT);
  const territoryBasis = territoryBases.size === 0
    ? null
    : territoryBases.size === 1 ? [...territoryBases][0] : 'mista';
  const byEpiWeek = [...epiWeekGroups.entries()]
    .filter(([, group]) => group.count >= MIN_AGGREGATE_COUNT)
    .map(([key, group]) => {
      const [year, week] = key.split('|');
      return { year, week: Number(week), name: group.name, value: group.count };
    })
    .sort((left, right) => Number(left.year) - Number(right.year) || left.week - right.week);
  // Diagnósticos de completude também respeitam o limiar mínimo: contagens
  // positivas abaixo de cinco não são expostas nem convertidas em percentuais.
  const safeQualityCount = count => count > 0 && count < MIN_AGGREGATE_COUNT ? null : count;
  const qualityCounts = [rowsWithYear, rowsWithValidMunicipality, rowsWithNotificationUf, rowsWithWeek, rowsWithInvalidMunicipalityCode];
  const hasSuppressedQualityCounts = qualityCounts.some(count => count > 0 && count < MIN_AGGREGATE_COUNT);
  const analyticsAggregates = {
    byYear: marginalSeries(yearGroups, { limit: 100 }).sort((left, right) => Number(left.name) - Number(right.name)),
    byEpiWeek,
    byState: marginalSeries(stateGroups, { limit: 27, includeBasis: territoryBases.size > 1 }),
    byCategory: [],
    byImmunobiological: [],
    totalMeasureInPage: rows.length,
    measureLabel: 'Registros de notificação no recorte',
    territoryBasis,
    suppressedGroups: {
      territory: suppressedMarginalGroups(stateGroups),
      time: suppressedMarginalGroups(yearGroups),
      week: suppressedMarginalGroups(epiWeekGroups),
      composition: 0
    }
  };

  return {
    records: visible,
    analyticsAggregates,
    suppressedGroups: grouped.length - visible.length,
    privacy: {
      aggregated: true,
      minimumGroupSize: MIN_AGGREGATE_COUNT,
      suppressedGroups: grouped.length - visible.length,
      note: resource.privacyNote || 'Os registros são agregados por ano e município de notificação. A distribuição por UF prioriza SG_UF_NOT (UF de notificação) ou deriva a UF de um código IBGE municipal válido; SG_UF é residência e só é usada quando não há território de notificação reconhecível. Cada dimensão respeita o mínimo de cinco registros; a contagem não representa incidência nem total nacional.',
      quality: {
        sourceRows: rows.length,
        rowsWithYear: safeQualityCount(rowsWithYear),
        rowsWithValidMunicipality: safeQualityCount(rowsWithValidMunicipality),
        rowsWithNotificationUf: safeQualityCount(rowsWithNotificationUf),
        rowsWithWeek: safeQualityCount(rowsWithWeek),
        rowsWithInvalidMunicipalityCode: safeQualityCount(rowsWithInvalidMunicipalityCode),
        weekFieldAvailable: rowsWithWeek > 0,
        hasSuppressedCounts: hasSuppressedQualityCounts,
        measuredAt: new Date().toISOString()
      }
    },
    totalRecordsReported: null,
    sourceRecordCount: rows.length
  };
}

function aggregateVaccination(rows, originalRowCount = rows.length, referenceYear = null) {
  const groups = new Map();
  const yearGroups = new Map();
  const stateGroups = new Map();
  const vaccineGroups = new Map();
  const territorialBases = new Set();
  let quantityRows = 0;
  let quantityTotal = 0;
  for (const row of rows) {
    // Competência (AAAAMM / AAAA-MM) só é usada quando o ano ou o mês não vêm em campos próprios.
    // Nunca é gravada em nu_mes: o mês sai como MM, e o ano, como AAAA.
    const period = firstPeriod(row, ['nu_comp', 'competencia', 'anomes', 'dt_vacina', 'data_vacina']);
    const explicitYear = valueFor(row, ['nu_ano', 'ano', 'ano_aplicacao']);
    const year = explicitYear ?? (period ? String(period.year) : (Number.isInteger(referenceYear) ? String(referenceYear) : null));
    const explicitMonth = valueFor(row, ['nu_mes', 'mes', 'mes_aplicacao']);
    const month = explicitMonth !== null
      ? normalizeMonth(explicitMonth)
      : (period ? String(period.month).padStart(2, '0') : null);
    // A UF vem do campo de UF ou, na falta dele, dos dois primeiros dígitos de um código municipal já permitido.
    // Base territorial, em ordem: UF informada > UF do estabelecimento > UF do paciente > município informado.
    // A base é registrada no grupo, para que nunca se misturem dois significados de território.
    let state = null;
    let basis = null;
    const candidates = [
      ['uf_informada', valueFor(row, ['sg_uf', 'uf'])],
      ['estabelecimento', valueFor(row, ['uf_estabelecimento', 'sg_uf_estabelecimento', 'sigla_uf_estabelecimento', 'no_uf_estabelecimento', 'nome_uf_estabelecimento'])],
      ['paciente', valueFor(row, ['uf_paciente'])]
    ];
    for (const [name, raw] of candidates) {
      const uf = ufAbbreviation(raw);
      if (uf) { state = uf; basis = name; break; }
    }
    if (!state) {
      const fromMunicipality = ufFromMunicipalityCode(valueFor(row, ['co_ibge', 'codigo_municipio', 'id_municip', 'co_municipio_estabelecimento', 'codigo_municipio_estabelecimento', 'municip']));
      if (fromMunicipality) { state = fromMunicipality; basis = 'municipio_informado'; }
    }
    const vaccine = valueFor(row, ['imunobiologico', 'nome_imunobiologico', 'vacina', 'nome_vacina', 'sg_imunobiologico', 'sg_vacina', 'sigla_vacina', 'ds_vacina', 'descricao_vacina', 'co_vacina', 'codigo_vacina', 'imuno']);
    const dose = valueFor(row, ['dose', 'tipo_dose', 'ds_tipo_dose', 'ds_dose_vacina', 'descricao_dose_vacina', 'co_dose_vacina', 'codigo_dose_vacina']);
    const quantityRaw = valueFor(row, ['doses_aplicadas', 'qt_dose', 'qt_doses', 'quantidade_doses', 'total_doses', 'quantidade']);
    const quantity = quantityRaw !== null && Number.isFinite(Number(quantityRaw)) ? Number(quantityRaw) : null;
    if (quantity !== null) {
      quantityRows += 1;
      quantityTotal += quantity;
    }
    if (year) addMarginalGroup(yearGroups, year, year, quantity);
    if (state) {
      territorialBases.add(basis);
      addMarginalGroup(stateGroups, JSON.stringify([state, basis]), state, quantity, basis);
    }
    if (vaccine) {
      const category = vaccine.trim();
      if (category) addMarginalGroup(vaccineGroups, category, category, quantity);
    }
    const key = [year || '', month || '', state || '', basis || '', vaccine || '', dose || ''].join('|');
    const group = groups.get(key) || {
      nu_ano: year, nu_mes: month, sg_uf: state, base_territorial: basis,
      imunobiologico: vaccine, dose, doses_aplicadas: 0, registros_agregados: 0
    };
    group.registros_agregados += 1;
    if (quantity !== null) group.doses_aplicadas += quantity;
    groups.set(key, group);
  }
  const all = [...groups.values()];
  const hasCompleteQuantity = originalRowCount > 0 && quantityRows === originalRowCount;
  // Os endpoints anuais atuais do SI-PNI são microdados: cada linha representa
  // uma dose aplicada. Quando não há coluna de quantidade, a contagem de linhas
  // é a medida válida da página; o ano vem do endpoint anual.
  const oneRowPerDose = Number.isInteger(referenceYear) && !hasCompleteQuantity;
  const visible = all.filter(row => row.registros_agregados >= MIN_AGGREGATE_COUNT);
  const analyticsAggregates = {
    byYear: marginalSeries(yearGroups, { weighted: hasCompleteQuantity, limit: 100 }),
    byState: marginalSeries(stateGroups, {
      weighted: hasCompleteQuantity,
      limit: 27,
      includeBasis: territorialBases.size > 1
    }),
    byCategory: [],
    byImmunobiological: marginalSeries(vaccineGroups, { weighted: hasCompleteQuantity, limit: 20 }),
    totalMeasureInPage: hasCompleteQuantity ? quantityTotal : rows.length,
    measureLabel: hasCompleteQuantity || oneRowPerDose ? 'Doses aplicadas na página' : 'Registros de vacinação na página',
    territoryBasis: territorialBases.size === 0 ? null : territorialBases.size === 1 ? [...territorialBases][0] : 'mista',
    suppressedGroups: {
      territory: suppressedMarginalGroups(stateGroups),
      time: suppressedMarginalGroups(yearGroups),
      composition: suppressedMarginalGroups(vaccineGroups)
    }
  };
  return {
    records: visible.map(row => {
      if (!hasCompleteQuantity) delete row.doses_aplicadas;
      delete row.registros_agregados;
      return row;
    }),
    analyticsAggregates,
    suppressedGroups: all.length - visible.length,
    privacy: {
      aggregated: true,
      minimumGroupSize: MIN_AGGREGATE_COUNT,
      suppressedGroups: all.length - visible.length,
      quantitySemantics: hasCompleteQuantity
        ? 'Soma de coluna quantitativa reconhecida em todos os registros recebidos.'
        : oneRowPerDose
          ? 'Cada linha do microdado anual do SI-PNI representa uma dose aplicada; a medida é a contagem de registros da página.'
          : 'A fonte não forneceu uma quantidade reconhecida para todos os registros; não foi calculado total de doses.',
      note: 'A tabela conserva a agregação por competência, território, imunobiológico e dose. Os gráficos são agregados separadamente por dimensão, com o limite mínimo de cinco linhas aplicado antes da publicação.'
    },
    totalRecordsReported: null,
    sourceRecordCount: rows.length
  };
}

export function sanitizePublicPayload(resource, payload, extractRecords) {
  return sanitizeRawRows(resource, extractRecords(payload), findTotal(payload));
}

// Regra única de privacidade para linhas brutas de uma ou de várias páginas.
// A agregação e o limiar de grupos mínimos são aplicados sobre o conjunto recebido.
export function sanitizeRawRows(resource, sourceRecords, totalFromSource = null) {
  if (resource.profile === 'arbovirus') {
    const aggregated = aggregateArbovirus(sourceRecords, resource);
    return { data: { records: aggregated.records, total_registros: aggregated.totalRecordsReported }, ...aggregated };
  }
  if (resource.profile === 'vaccination') {
    const safeRows = sourceRecords.map(row => sanitizeRow(row, resource.profile)).filter(Boolean);
    const aggregated = aggregateVaccination(safeRows, sourceRecords.length, resource.referenceYear);
    return { data: { records: aggregated.records, total_registros: aggregated.totalRecordsReported }, ...aggregated };
  }

  const records = sourceRecords.map(row => sanitizeRow(row, resource.profile)).filter(Boolean);
  return {
    data: { records, total_registros: totalFromSource }, records,
    sourceRecordCount: sourceRecords.length,
    totalRecordsReported: totalFromSource,
    privacy: { aggregated: false, fieldsFiltered: true, note: 'Somente campos públicos permitidos para esta fonte foram mantidos.' }
  };
}

export function safeCsvRows(rows, resource) {
  const profileName = resource?.profile;
  return (Array.isArray(rows) ? rows : []).map(row => sanitizeRow(row, profileName)).filter(Boolean);
}

// True when a row contains at least one field that the profile's allowlist recognizes.
// Profiles without an allowlist cannot be judged, so they are not rejected here.
export function hasRecognizedFields(row, profileName) {
  if (!row || typeof row !== 'object') return false;
  if (!Object.hasOwn(FIELD_PROFILES, profileName)) return true;
  const allowed = FIELD_PROFILES[profileName];
  return Object.keys(row).some(key => allowed.has(normalizeFieldName(key)));
}

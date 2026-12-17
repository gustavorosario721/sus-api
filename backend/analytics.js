import { normalizeFieldName } from './privacy.js';
import { ufAbbreviation, ufFromMunicipalityCode } from '../shared/geo.js';
import { parseCompetence } from './competence.js';

function valueFor(row, names) {
  const map = new Map(Object.entries(row || {}).map(([key, value]) => [normalizeFieldName(key), value]));
  for (const name of names) {
    const value = map.get(normalizeFieldName(name));
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return null;
}

function sortedCounts(map, limit = 15) {
  return [...map.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value || String(a.name).localeCompare(String(b.name), 'pt-BR'))
    .slice(0, limit);
}

// Ano de referência: campo de ano explícito primeiro; na falta dele, o ano da
// competência (AAAAMM, AAAA-MM, datas). Datas de atualização do cadastro NÃO são
// usadas: não representam o período de referência do indicador.
function yearOf(row) {
  const explicit = valueFor(row, ['nu_ano', 'ano', 'ano_is', 'ano_referencia', 'anoaplicacao']);
  if (explicit !== null) return String(explicit);
  for (const name of ['nu_comp', 'competencia', 'data_competencia', 'comp', 'dt_vacina', 'data_vacina']) {
    const period = parseCompetence(valueFor(row, [name]));
    if (period) return String(period.year);
  }
  return null;
}

// UF canônica (sigla). Usa o campo de UF quando reconhecido; senão, os dois
// primeiros dígitos do código municipal (6 ou 7 dígitos).
function monthOf(row) {
  const explicit = valueFor(row, ['nu_mes', 'mes', 'mes_aplicacao']);
  if (explicit !== null && /^\d{1,2}$/.test(String(explicit).trim())) {
    const month = Number(explicit);
    if (month >= 1 && month <= 12) return String(month).padStart(2, '0');
  }
  for (const name of ['nu_comp', 'competencia', 'comp', 'dt_vacina', 'data_vacina']) {
    const period = parseCompetence(valueFor(row, [name]));
    if (period) return String(period.month).padStart(2, '0');
  }
  return null;
}

function epiWeekOf(row) {
  const raw = valueFor(row, ['nu_semana', 'semana_epidemiologica', 'sem_epi', 'semana']);
  if (raw === null || !/^\d{1,2}$/.test(String(raw).trim())) return null;
  const week = Number(raw);
  return Number.isInteger(week) && week >= 1 && week <= 53 ? String(week).padStart(2, '0') : null;
}

function stateOf(row) {
  // Percorre os campos de UF na ordem e usa o primeiro valor reconhecido (um valor inválido não encobre o seguinte).
  for (const name of ['sg_uf_not', 'sg_uf_notificacao', 'sg_uf', 'uf', 'uf_lpi', 'codigo_uf', 'uf_estabelecimento', 'uf_paciente', 'sg_uf_estabelecimento', 'sigla_uf_estabelecimento', 'unidade_da_federacao_onde_fica_o_hospital']) {
    const uf = ufAbbreviation(valueFor(row, [name]));
    if (uf) return uf;
  }
  return ufFromMunicipalityCode(valueFor(row, ['id_municip', 'id_municipio', 'co_ibge', 'codigo_municipio', 'cod_mun_lpi', 'co_municipio_estabelecimento', 'codigo_municipio_estabelecimento', 'codigo_ibge_do_municipio', 'municip']));
}

// Dimensões que o próprio perfil de privacidade da base não comporta. Só nesses
// casos a ausência é declarada como "não se aplica"; qualquer outra ausência é
// tratada como campo não reconhecido ou grupo suprimido.
const EPIDEMIOLOGICAL_IDS = new Set(['dengue', 'zika', 'chikungunya']);
const vaccinationIds = new Set(['vaccination2025', 'vaccination2026']);
function dimensionApplies(resourceId, dimension) {
  if (EPIDEMIOLOGICAL_IDS.has(resourceId) && dimension === 'composition') return false;
  return true;
}

const NOT_RECOGNIZED_REASON = {
  territory: 'Os registros desta página não trouxeram UF nem código municipal reconhecidos pelo perfil de privacidade desta base.',
  time: 'Os registros desta página não trouxeram ano nem competência reconhecidos pelo perfil de privacidade desta base.',
  composition: 'Os registros desta página não trouxeram categorias ou imunobiológicos reconhecidos pelo perfil de privacidade desta base.'
};

function dimensionStatus(resourceId, dimension, { hasValues, rowCount, sourceRecordCount, suppressedGroups }) {
  if (!dimensionApplies(resourceId, dimension)) {
    return {
      status: 'not_applicable',
      reason: 'O endpoint público desta base entrega a série por ano e município de notificação, mas não disponibiliza uma variável de categoria neste recorte. A composição não é calculada para evitar inferir dados que a fonte não fornece.'
    };
  }
  if (hasValues) return { status: 'available', reason: null };
  if (sourceRecordCount === 0) {
    return { status: 'no_rows', reason: 'A página consultada não retornou registros para os filtros aplicados.' };
  }
  if (rowCount === 0 && suppressedGroups > 0) {
    return {
      status: 'suppressed',
      reason: 'Todos os grupos desta página ficaram abaixo do limiar mínimo de privacidade, por isso nenhum valor é exibido. Refine os filtros, por exemplo por ano, para obter grupos maiores.'
    };
  }
  return { status: 'no_recognized_field', reason: NOT_RECOGNIZED_REASON[dimension] };
}

// options.sourceRecordCount: registros recebidos da fonte antes da agregação/sanitização.
// options.suppressedGroups: grupos omitidos por privacidade nesta página.
export function buildAnalytics(resourceId, rows, totalRecordsReported = null, options = {}) {
  const sourceRecordCount = options.sourceRecordCount ?? rows.length;
  const suppressedGroups = options.suppressedGroups ?? 0;
  const measureFields = resourceId === 'hospitalsBeds' ? ['quantidade_total_de_leitos_do_hosptial', 'leitos_existente', 'qt_leitos', 'qt_leitos_gerais']
    : resourceId === 'cnesBeds' ? ['qt_leitos']
      : resourceId === 'cnesEquipment' ? ['qt_equipamento']
        : ['doses_aplicadas', 'registros_na_pagina'];
  const measureLabelByResource = {
    hospitalsBeds: 'Leitos existentes na página',
    cnesBeds: 'Leitos informados na página',
    cnesEquipment: 'Equipamentos informados na página',
    vaccination2025: 'Doses agregadas na página',
    vaccination2026: 'Doses agregadas na página',
    dengue: 'Registros de notificação na página',
    zika: 'Registros de notificação na página',
    chikungunya: 'Registros de notificação na página'
  };
  const measureValues = rows.map((row) => {
    const rawMeasure = valueFor(row, measureFields);
    if (rawMeasure === null) return null;
    const parsed = Number(rawMeasure);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  });
  const hasCompleteMeasure = rows.length > 0 && measureValues.every((value) => value !== null);
  const explicitMeasureTotal = hasCompleteMeasure
    ? measureValues.reduce((total, value) => total + value, 0)
    : null;
  const result = {
    pageRecords: rows.length,
    totalRecordsReported,
    measureLabel: measureLabelByResource[resourceId] || 'Registros na página',
    totalMeasureInPage: null,
    note: totalRecordsReported === null
      ? 'A fonte não informou o total correspondente aos filtros. O quantitativo abaixo representa apenas a página consultada.'
      : 'O total informado é o total retornado pela fonte para os filtros aplicados.'
  };
  const byYear = new Map();
  const byMonth = new Map();
  const byYearMonth = new Map();
  const byState = new Map();
  const byMunicipality = new Map();
  const byCategory = new Map();
  const byImmunobiological = new Map();
  const basisSet = new Set();
  const defaultTerritorialBasis = EPIDEMIOLOGICAL_IDS.has(resourceId) || vaccinationIds.has(resourceId) ? null : 'endereco_estabelecimento';

  for (const [index, row] of rows.entries()) {
    const weight = hasCompleteMeasure ? measureValues[index] : 1;

    const year = yearOf(row);
    if (year !== null) byYear.set(year, (byYear.get(year) || 0) + weight);
    const month = monthOf(row);
    if (month !== null) {
      byMonth.set(month, (byMonth.get(month) || 0) + weight);
      if (year !== null) {
        const key = `${year}-${month}`;
        byYearMonth.set(key, (byYearMonth.get(key) || 0) + weight);
      }
    }

    const state = stateOf(row);
    if (state) {
      byState.set(state, (byState.get(state) || 0) + weight);
      // Base do território: informada pela agregação, ou endereço do estabelecimento para cadastros.
      basisSet.add(row.base_territorial || defaultTerritorialBasis);
    }

    const municipality = valueFor(row, ['nome_do_municipio_onde_fica_o_hospital', 'mun_lpi', 'municipio', 'nome_municipio', 'id_municip', 'id_municipio', 'co_ibge', 'codigo_municipio', 'cod_mun_lpi', 'co_municipio_estabelecimento', 'codigo_municipio_estabelecimento', 'codigo_ibge_do_municipio', 'municip', 'no_municipio_estabelecimento', 'nome_municipio_estabelecimento']);
    if (municipality !== null) byMunicipality.set(String(municipality), (byMunicipality.get(String(municipality)) || 0) + weight);

    const category = valueFor(row, ['descricao_do_tipo_da_unidade', 'tipo_unidade', 'ds_tipo_unidade', 'descricao_tipo_unidade', 'tp_unidade', 'tipo_leito', 'equipamento']);
    if (category) byCategory.set(String(category), (byCategory.get(String(category)) || 0) + weight);

    const vaccine = valueFor(row, ['imunobiologico', 'nome_imunobiologico', 'vacina', 'nome_vacina']);
    if (vaccine) byImmunobiological.set(String(vaccine), (byImmunobiological.get(String(vaccine)) || 0) + weight);
  }

  result.totalMeasureInPage = explicitMeasureTotal;
  if (resourceId.startsWith('vaccination') && !hasCompleteMeasure) result.measureLabel = 'Registros de vacinação na página';

  const aggregate = options.analyticsAggregates || null;
  const yearSeries = aggregate?.byYear ?? sortedCounts(byYear, 100).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const epiWeekSeries = aggregate?.byEpiWeek ?? [];
  const stateSeries = aggregate?.byState ?? sortedCounts(byState, 27);
  const categorySeries = aggregate?.byCategory ?? sortedCounts(byCategory, 20);
  const vaccineSeries = aggregate?.byImmunobiological ?? sortedCounts(byImmunobiological, 20);
  const territoryBasis = aggregate?.territoryBasis
    ?? (basisSet.size === 0 ? null : basisSet.size === 1 ? [...basisSet][0] : 'mista');
  const dimensionSuppressions = aggregate?.suppressedGroups || {};
  const dimensions = {
    territory: {
      ...dimensionStatus(resourceId, 'territory', {
        hasValues: stateSeries.length > 0,
        rowCount: stateSeries.length,
        sourceRecordCount,
        suppressedGroups: dimensionSuppressions.territory ?? suppressedGroups
      }),
      basis: territoryBasis
    },
    time: dimensionStatus(resourceId, 'time', {
      hasValues: yearSeries.length > 0,
      rowCount: yearSeries.length,
      sourceRecordCount,
      suppressedGroups: dimensionSuppressions.time ?? suppressedGroups
    }),
    epidemiologicalWeek: {
      status: epiWeekSeries.length ? 'available' : dimensionSuppressions.week > 0 ? 'suppressed' : sourceRecordCount === 0 ? 'no_rows' : 'not_available',
      reason: epiWeekSeries.length ? null : dimensionSuppressions.week > 0
        ? 'Foram identificados grupos semanais, mas todos ficaram abaixo do limiar mínimo de privacidade; os valores não são exibidos.'
        : sourceRecordCount === 0
          ? 'A página consultada não retornou registros para os filtros aplicados.'
          : 'A estrutura pública consultada não trouxe semana epidemiológica válida para este recorte.'
    },
    composition: dimensionStatus(resourceId, 'composition', {
      hasValues: categorySeries.length > 0 || vaccineSeries.length > 0,
      rowCount: categorySeries.length + vaccineSeries.length,
      sourceRecordCount,
      suppressedGroups: dimensionSuppressions.composition ?? suppressedGroups
    })
  };
  if (aggregate) {
    result.totalMeasureInPage = aggregate.totalMeasureInPage;
    result.measureLabel = aggregate.measureLabel || result.measureLabel;
  }

  return {
    ...result,
    byYear: yearSeries,
    byMonth: sortedCounts(byMonth, 12).sort((a, b) => Number(a.name) - Number(b.name)),
    byYearMonth: [...byYearMonth.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => a.name.localeCompare(b.name)),
    byEpiWeek: epiWeekSeries,
    byState: stateSeries,
    byMunicipality: sortedCounts(byMunicipality, 20),
    byCategory: categorySeries,
    byImmunobiological: vaccineSeries,
    dimensions
  };
}

export function toGeoPoints(rows) {
  const points = [];
  for (const row of rows || []) {
    const lookup = new Map(Object.entries(row || {}).map(([key, value]) => [normalizeFieldName(key), value]));
    const rawLat = lookup.get('latitude') ?? lookup.get('lat') ?? lookup.get('latitudeestabelecimentodecimograu') ?? lookup.get('latestabelecimento');
    const rawLng = lookup.get('longitude') ?? lookup.get('lng') ?? lookup.get('lon') ?? lookup.get('longitudeestabelecimentodecimograu') ?? lookup.get('longestabelecimento');
    if (rawLat === undefined || rawLat === null || rawLat === '' || rawLng === undefined || rawLng === null || rawLng === '') continue;
    const lat = Number(String(rawLat).replace(',', '.'));
    const lng = Number(String(rawLng).replace(',', '.'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -34 || lat > 6 || lng < -75 || lng > -32) continue;
    points.push({
      id: String(lookup.get('codigocnes') ?? lookup.get('codigoestabelecimentosaude') ?? lookup.get('cnes') ?? lookup.get('cocnes') ?? points.length + 1),
      name: String(lookup.get('nomefantasia') ?? lookup.get('nomerazaosocial') ?? lookup.get('nomeestabelecimento') ?? lookup.get('noestabelecimento') ?? 'Estabelecimento de saúde'),
      category: String(lookup.get('tipounidade') ?? lookup.get('dstipounidade') ?? lookup.get('codigotipounidade') ?? 'Estabelecimento de saúde'),
      municipality: String(lookup.get('municipio') ?? lookup.get('nomemunicipio') ?? lookup.get('codigomunicipio') ?? 'Município não informado'),
      uf: String(lookup.get('sguf') ?? lookup.get('uf') ?? lookup.get('codigouf') ?? ''),
      lat, lng
    });
  }
  return points;
}

import { parseAnnualFilters, annualFiltersForResponse } from './annualFilters.js';
import { fetchAnnualEpidemiology } from './annualRepository.js';
import { getServiceSupabase } from '../supabase.js';

const INDICATORS = {
  notification_count: { label: 'Notificações', unit: 'notificações', meaning: 'Contagem de notificações agregadas publicada na fonte.' },
  probable_cases: { label: 'Casos prováveis', unit: 'casos', meaning: 'Contagem conforme a classificação publicada para cada agravo.' },
  confirmed_cases: { label: 'Casos confirmados', unit: 'casos', meaning: 'Contagem de casos confirmados conforme a classificação publicada.' },
  discarded_cases: { label: 'Casos descartados', unit: 'casos', meaning: 'Contagem de casos descartados conforme a classificação publicada.' },
  population: { label: 'População de referência', unit: 'habitantes', meaning: 'Denominador territorial e anual disponível na dimensão populacional.' },
  incidence_rate_per_100k: { label: 'Incidência por 100 mil habitantes', unit: 'casos por 100 mil habitantes', meaning: 'Casos prováveis divididos pela população de referência e multiplicados por 100 mil.' }
};

function sourceMetadata(filters) {
  return {
    publisher: 'Ministério da Saúde — SINAN',
    system: 'SINAN',
    databaseView: 'public.epidemiological_annual',
    period: '2019–2026',
    population: {
      publisher: 'Instituto Brasileiro de Geografia e Estatística (IBGE)',
      dataset: 'SIDRA — Estimativas da População',
      table: '6579',
      variable: '9324',
      sourceKey: 'ibge_sidra_6579',
      availableYears: [2019, 2020, 2021, 2024, 2025, 2026],
      unavailableYears: [2022, 2023],
      territoryLevels: ['country', 'state', 'municipality'],
      note: 'A tabela SIDRA 6579 não publica estimativas para 2022 e 2023; nesses anos a incidência permanece indisponível.',
      referenceDate: '1º de julho de cada ano',
      url: 'https://www.ibge.gov.br/estatisticas/sociais/populacao/9103-estimativas-de-populacao.html'
    },
    note: filters.anos.includes(2026)
      ? 'O ano de 2026 é parcial e pode receber atualizações.'
      : 'Série anual publicada. Consulte a proveniência e a versão de cada registro.'
  };
}

function buildAnnualPayload(result, filters, startedAt) {
  const queriedAt = new Date().toISOString();
  return {
    data: result.data,
    filters: annualFiltersForResponse(filters),
    pagination: result.pagination,
    source: sourceMetadata(filters),
    meta: {
      schemaVersion: '1.0',
      queriedAt,
      elapsedMs: Date.now() - startedAt,
      scope: {
        diseases: filters.doencas,
        years: filters.anos,
        territoryLevel: filters.nivel,
        uf: filters.uf || null,
        municipalityCode: filters.codigo_municipio || null,
        recordsReturned: result.pagination.recordsReturned,
        recordsMatchingFilters: result.pagination.total,
        currentPageIsComplete: result.pagination.isComplete,
        year2026IncludedAsPartial: filters.anos.includes(2026)
      },
      privacy: {
        aggregationLevel: filters.nivel,
        individualRecordsReturned: false,
        note: 'A API retorna somente agregados territoriais e anuais; não retorna notificações individuais.'
      },
      indicators: INDICATORS,
      comparability: {
        status: 'requires_methodology_context',
        warning: 'A nomenclatura comum dos indicadores não garante definições epidemiológicas idênticas entre doenças. Ao comparar agravos, apresente a definição de caso, a fonte e o denominador correspondente.'
      }
    }
  };
}

function remapDengueLegacyError(error) {
  if (error.code === 'INVALID_ANNUAL_FILTERS') {
    error.code = 'INVALID_DENGUE_FILTERS';
    error.message = 'Filtros inválidos. Selecione um ano entre 2019 e 2026 e informe parâmetros válidos.';
  }
  if (error.code === 'MUNICIPALITY_FILTER_REQUIRED') {
    error.code = 'UF_REQUIRED';
    error.message = 'Informe uma UF ou um código IBGE municipal para consultar municípios.';
  }
  return error;
}

/** Registra a rota anual padronizada e o adaptador legado de Dengue. */
export function registerAnnualEpidemiologyRoutes(app, { getSupabase = getServiceSupabase } = {}) {
  app.get('/api/epidemiologia/anual', async (req, res, next) => {
    const startedAt = Date.now();
    try {
      const filters = parseAnnualFilters(req.query);
      const result = await fetchAnnualEpidemiology(getSupabase(), filters);
      res.json(buildAnnualPayload(result, filters, startedAt));
    } catch (error) { next(error); }
  });

  app.get('/api/epidemiologia/dengue', async (req, res, next) => {
    const startedAt = Date.now();
    try {
      if (req.query.doencas || (req.query.doenca && req.query.doenca !== 'dengue')) {
        throw Object.assign(new Error('Esta rota legada aceita somente Dengue; use /api/epidemiologia/anual para outros agravos.'), {
          status: 400, code: 'DENGUE_ROUTE_ONLY'
        });
      }
      const filters = parseAnnualFilters({ ...req.query, doenca: 'dengue' });
      const result = await fetchAnnualEpidemiology(getSupabase(), { ...filters, doencas: ['dengue'] });
      const payload = buildAnnualPayload(result, filters, startedAt);
      const records = payload.data.map(row => ({
        ...row,
        sg_uf: row.state_uf,
        id_municip: row.ibge_municipality_code,
        municipio: row.municipality_name,
        registros_na_pagina: row.notification_count
      }));
      const total = result.pagination.total;
      res.json({
        ...payload,
        records,
        sourceRecordCount: total,
        totalRecordsReported: total,
        source: {
          ...payload.source,
          label: 'Ministério da Saúde — SINAN · agregados anuais publicados no Supabase',
          endpoint: 'public.epidemiological_annual',
          competence: filters.anos.length === 1 ? String(filters.anos[0]) : filters.anos.join(',')
        },
        sourceStatus: 'ok',
        fetchedAt: payload.meta.queriedAt,
        elapsedMs: payload.meta.elapsedMs,
        cache: { hit: false },
        privacy: payload.meta.privacy,
        pagination: {
          ...payload.pagination,
          totalRecordsReported: total,
          canNavigate: result.pagination.hasNext || result.pagination.hasPrevious,
          pageParameter: 'pagina'
        },
        filters: { disease: 'dengue', ...annualFiltersForResponse(filters) }
      });
    } catch (error) { next(remapDengueLegacyError(error)); }
  });
}

import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { rateLimitSettings, exposesErrorDetail } from './runtimeConfig.js';
import { INFOGRAPHIC_PAGE_LIMIT_DEFAULT } from './scopedAnalytics.js';
import { RESOURCES, RESTRICTED_RESOURCES, RESOURCE_GROUPS } from './resources.js';
import { requestExternalJson, getDataGatewayStatus } from './dataGateway.js';
import { fetchResource, getResourceSchema, getSourceStatus, getResourceCatalog } from './ministry.js';
import { getPublicSupabase } from './supabase.js';
import { cacheGet, cacheSet, cacheStats } from './cache.js';
import { toGeoPoints } from './analytics.js';
import { loadBrazilStateGeoJSON } from './ibge.js';
import { BACKEND_REQUEST_BUDGET_MS } from '../shared/timeouts.js';
import { createDeadline } from './deadline.js';
import { mapWithConcurrency } from './concurrency.js';
import { toClientError } from './upstreamErrors.js';
import { invalidResponseError, isGeoJsonPayload } from './responseValidation.js';
import {
  isValidUfCode, municipalMeshUrl, municipalityMeshUrl, municipalNamesUrl, namesFromLocalidades, normalizeMunicipalityCollection
} from './geoMunicipal.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const origins = new Set((process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:4173')
  .split(',').map(value => value.trim()).filter(Boolean));
app.use(cors((req, callback) => {
  const origin = req.get('Origin');
  const requestOrigin = `${req.protocol}://${req.get('host')}`;
  const isSameOrigin = Boolean(origin && origin === requestOrigin);
  const isAllowedOrigin = !origin || isSameOrigin || origins.has(origin);

  if (!isAllowedOrigin) {
    return callback(Object.assign(new Error('Origem não autorizada pelo CORS.'), { status: 403 }));
  }

  return callback(null, {
    origin: origin || false,
    credentials: true,
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  });
}));
app.use(express.json({ limit: '128kb' }));
const limits = rateLimitSettings();
app.use(rateLimit({
  windowMs: limits.windowMs,
  limit: limits.limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Muitas consultas em sequência. Aguarde um pouco e tente novamente.' }
}));

const queryRecordSchema = z.record(z.string(), z.string());
const publicResourceIds = new Set(Object.keys(RESOURCES));
const epidemiologyIds = new Set(['dengue', 'zika', 'chikungunya']);
const vaccinationIds = new Set(['vaccination2025', 'vaccination2026']);

function getQuery(req) {
  // Token interno usado pela Vercel ao compartilhar deployments protegidos.
  // Ele autoriza o acesso ao deployment, mas não é um filtro da API de dados.
  const raw = Object.fromEntries(Object.entries(req.query)
    .filter(([key]) => key !== '_vercel_share' && key !== '_refresh')
    .map(([key, value]) => [key, String(value)]));
  const parsed = queryRecordSchema.safeParse(raw);
  if (!parsed.success) throw Object.assign(new Error('Parâmetros de consulta inválidos.'), { status: 400 });
  return parsed.data;
}

function assertResource(id) {
  if (publicResourceIds.has(id)) return;
  const restricted = RESTRICTED_RESOURCES.find(item => item.id === id);
  if (restricted) throw Object.assign(new Error('Esta fonte está temporariamente bloqueada para consulta pública por revisão de privacidade ou autorização.'), { status: 403, accessStatus: restricted.status });
  throw Object.assign(new Error('Fonte de dados não reconhecida.'), { status: 404 });
}

app.get('/api/health', (_req, res) => res.json({
  status: 'ok', service: 'HealthData Brasil API', time: new Date().toISOString(), cache: cacheStats(), dataGateway: getDataGatewayStatus()
}));

app.get('/api/sources', (_req, res) => res.json({ groups: RESOURCE_GROUPS, ...getResourceCatalog() }));

app.get('/api/sources/status', async (_req, res, next) => {
  try { res.json(await getSourceStatus()); } catch (error) { next(error); }
});

app.get('/api/sources/:resource/schema', async (req, res, next) => {
  try { res.json(await getResourceSchema(req.params.resource)); } catch (error) { next(error); }
});

app.get('/api/data/:resource', async (req, res, next) => {
  try { res.json(await fetchResource(req.params.resource, getQuery(req))); } catch (error) { next(error); }
});

// Infográfico: percorre as páginas disponíveis até o fim da fonte ou o deadline operacional; a cobertura é declarada em `scope`.
// A tabela continua usando /api/data, cujo contrato não muda.
app.get('/api/infografico/:resource', async (req, res, next) => {
  try {
    res.json(await fetchResource(req.params.resource, getQuery(req), { analyticsPages: INFOGRAPHIC_PAGE_LIMIT_DEFAULT, forceRefresh: req.query._refresh === '1' }));
  } catch (error) { next(error); }
});

// Contratos internos da plataforma: eles não representam endpoints da API DEMAS.
app.get('/api/overview', async (req, res, next) => {
  try {
    const resource = req.query.resource ? String(req.query.resource) : 'cnesEstablishments';
    assertResource(resource);
    const params = getQuery(req);
    delete params.resource;
    const result = await fetchResource(resource, params);
    res.json({
      resource: result.source,
      pageRecords: result.records.length,
      totalRecordsReported: result.totalRecordsReported,
      analytics: result.analytics,
      pagination: result.pagination,
      fetchedAt: result.fetchedAt,
      sourceStatus: result.sourceStatus,
      cache: result.cache,
      note: result.analytics?.note || 'O resultado representa somente o escopo e a página consultados. Não é total nacional, salvo confirmação explícita da fonte.'
    });
  } catch (error) { next(error); }
});

app.get('/api/estabelecimentos', async (req, res, next) => {
  try {
    const resource = req.query.tipo === 'ubs' ? 'ubs' : req.query.tipo === 'hospitais' ? 'hospitalsBeds' : 'cnesEstablishments';
    const params = getQuery(req);
    delete params.tipo;
    res.json(await fetchResource(resource, params));
  } catch (error) { next(error); }
});

app.get('/api/estabelecimentos/:cnes', async (req, res, next) => {
  try { res.json(await fetchResource('cnesLookup', { codigo_cnes: String(req.params.cnes) })); }
  catch (error) { next(error); }
});

app.get('/api/map/points', async (req, res, next) => {
  try {
    const resource = req.query.resource ? String(req.query.resource) : 'cnesEstablishments';
    assertResource(resource);
    const params = getQuery(req);
    delete params.resource;
    const result = await fetchResource(resource, params);
    res.json({
      source: result.source,
      points: toGeoPoints(result.records),
      recordsWithoutCoordinates: Math.max(0, result.records.length - toGeoPoints(result.records).length),
      pagination: result.pagination,
      fetchedAt: result.fetchedAt,
      sourceStatus: result.sourceStatus,
      note: 'Somente coordenadas fornecidas pela fonte foram representadas. Nenhuma geocodificação presumida foi aplicada.'
    });
  } catch (error) { next(error); }
});


app.get('/api/epidemiologia/anual', async (req, res, next) => {
  try {
    const query = Object.fromEntries(Object.entries(req.query)
      .filter(([key]) => key !== '_vercel_share')
      .map(([key, value]) => [key, String(value)]));
    const parsed = z.object({
      doenca: z.enum(['dengue', 'chikungunya', 'zika']).default('dengue'),
      ano: z.coerce.number().int().min(2019).max(2026).default(2025),
      nivel: z.enum(['state', 'municipality']).default('state'),
      uf: z.string().regex(/^[A-Z]{2}$/).optional(),
      pagina: z.coerce.number().int().min(1).max(10000).default(1),
      limite: z.coerce.number().int().min(1).max(500).default(200)
    }).safeParse(query);
    if (!parsed.success) {
      throw Object.assign(new Error('Filtros inválidos. Use doença, ano entre 2019 e 2026, nível territorial e UF opcional.'), { status: 400 });
    }
    const filters = parsed.data;
    if (filters.nivel === 'municipality' && !filters.uf) {
      throw Object.assign(new Error('Informe uma UF para consultar os municípios.'), { status: 400 });
    }
    const validUfs = new Set(['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']);
    if (filters.uf && !validUfs.has(filters.uf)) {
      throw Object.assign(new Error('Informe uma sigla de UF válida.'), { status: 400 });
    }
    const supabase = getPublicSupabase();
    if (!supabase) {
      throw Object.assign(new Error('A consulta anual ainda não está conectada ao Supabase neste ambiente.'), { status: 503, code: 'ANNUAL_DATA_UNAVAILABLE' });
    }
    const from = (filters.pagina - 1) * filters.limite;
    let statement = supabase.from('epidemiological_annual')
      .select('*', { count: 'exact' })
      .eq('disease', filters.doenca)
      .eq('reference_year', filters.ano)
      .eq('territory_level', filters.nivel);
    if (filters.uf) statement = statement.eq('state_uf', filters.uf);
    const { data, error, count } = await statement
      .order('probable_cases', { ascending: false })
      .order('territory_code', { ascending: true })
      .range(from, from + filters.limite - 1);
    if (error) {
      throw Object.assign(new Error('Não foi possível consultar a série epidemiológica anual.'), {
        status: 503, code: 'ANNUAL_QUERY_FAILED'
      });
    }
    res.json({
      data: data || [],
      filters,
      pagination: {
        page: filters.pagina,
        limit: filters.limite,
        total: count || 0,
        hasPrevious: filters.pagina > 1,
        hasNext: from + (data || []).length < (count || 0)
      },
      source: {
        publisher: 'Ministério da Saúde — SINAN',
        period: '2019–2026',
        note: filters.ano === 2026 ? '2026 é uma série parcial, sujeita a atualizações.' : 'Série anual histórica; consulte a proveniência da versão publicada.'
      }
    });
  } catch (error) { next(error); }
});


app.get('/api/epidemiologia/dengue', async (req, res, next) => {
  const startedAt = Date.now();
  try {
    const parsed = z.object({
      ano: z.coerce.number().int().min(2019).max(2026),
      nivel: z.enum(['state', 'municipality']).default('state'),
      uf: z.string().regex(/^[A-Z]{2}$/).optional(),
      pagina: z.coerce.number().int().min(1).max(10000).default(1),
      limite: z.coerce.number().int().min(1).max(500).default(500)
    }).safeParse(Object.fromEntries(Object.entries(req.query)
      .filter(([key]) => key !== '_vercel_share')
      .map(([key, value]) => [key, String(value)])));
    if (!parsed.success) {
      throw Object.assign(new Error('Filtros inválidos. Selecione um ano entre 2019 e 2026.'), { status: 400, code: 'INVALID_DENGUE_FILTERS' });
    }
    const filters = parsed.data;
    const validUfs = new Set(['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO']);
    if (filters.uf && !validUfs.has(filters.uf)) {
      throw Object.assign(new Error('Informe uma sigla de UF válida.'), { status: 400, code: 'INVALID_UF' });
    }
    if (filters.nivel === 'municipality' && !filters.uf) {
      throw Object.assign(new Error('Informe uma UF para consultar os municípios.'), { status: 400, code: 'UF_REQUIRED' });
    }
    const supabase = getPublicSupabase();
    if (!supabase) {
      throw Object.assign(new Error('A consulta de Dengue no Supabase não está configurada neste ambiente.'), { status: 503, code: 'DENGUE_SUPABASE_UNAVAILABLE' });
    }
    const from = (filters.pagina - 1) * filters.limite;
    let statement = supabase.from('epidemiological_annual')
      .select('*', { count: 'exact' })
      .eq('disease', 'dengue')
      .eq('reference_year', filters.ano)
      .eq('territory_level', filters.nivel);
    if (filters.uf) statement = statement.eq('state_uf', filters.uf);
    const { data, error, count } = await statement
      .order('notification_count', { ascending: false })
      .order('territory_code', { ascending: true })
      .range(from, from + filters.limite - 1);
    if (error) {
      throw Object.assign(new Error('Não foi possível consultar os agregados de Dengue no Supabase.'), { status: 503, code: 'DENGUE_SUPABASE_QUERY_FAILED' });
    }
    const records = (data || []).map(row => ({
      ...row,
      sg_uf: row.state_uf,
      id_municip: row.ibge_municipality_code,
      municipio: row.municipality_name,
      registros_na_pagina: row.notification_count
    }));
    const total = count || 0;
    res.json({
      records,
      sourceRecordCount: total,
      totalRecordsReported: total,
      source: {
        label: 'Ministério da Saúde — SINAN · agregados anuais publicados no Supabase',
        endpoint: 'public.epidemiological_annual',
        competence: String(filters.ano)
      },
      sourceStatus: 'ok',
      fetchedAt: new Date().toISOString(),
      elapsedMs: Date.now() - startedAt,
      cache: { hit: false },
      privacy: { note: 'Consulta somente dados agregados por UF ou município. Nenhum microdado individual é retornado.' },
      pagination: {
        page: filters.pagina,
        limit: filters.limite,
        totalRecordsReported: total,
        hasPrevious: filters.pagina > 1,
        hasNext: from + records.length < total,
        canNavigate: from + records.length < total || filters.pagina > 1,
        pageParameter: 'pagina'
      },
      filters: { disease: 'dengue', ...filters }
    });
  } catch (error) { next(error); }
});

app.get('/api/indicadores/dengue', async (req, res, next) => {
  try {
    const result = await fetchResource('dengue', getQuery(req));
    res.json({ ...result, indicator: { name: 'Registros de dengue agregados', unit: 'registros de notificação na página', method: 'Contagem de linhas recebidas na página agrupadas por ano e município; não representa incidência nem total nacional. Grupos com menos de cinco registros foram suprimidos.' } });
  } catch (error) { next(error); }
});

app.get('/api/indicadores/epidemiologia', async (req, res, next) => {
  try {
    const resource = String(req.query.resource || 'dengue');
    if (!epidemiologyIds.has(resource)) throw Object.assign(new Error('Selecione Dengue, Zika ou chikungunya.'), { status: 400 });
    const params = getQuery(req);
    delete params.resource;
    res.json(await fetchResource(resource, params));
  } catch (error) { next(error); }
});

app.get('/api/indicadores/vacinacao', async (req, res, next) => {
  try {
    const year = String(req.query.ano || '2026');
    const resource = `vaccination${year}`;
    if (!vaccinationIds.has(resource)) throw Object.assign(new Error('A API configurada oferece as consultas desta plataforma para 2025 e 2026.'), { status: 400 });
    const params = getQuery(req);
    delete params.ano;
    res.json(await fetchResource(resource, params));
  } catch (error) { next(error); }
});

// Errors from a source call keep the route's own wording; gateway and internal errors keep their classification.
function ibgeSourceFailure(reason, message) {
  const failure = toClientError(reason);
  if (failure.scope !== 'source' || !failure.publicMessage) return failure;
  return Object.assign(new Error(message), {
    status: failure.status,
    code: failure.code,
    publicMessage: message,
    upstreamStatus: failure.upstreamStatus,
    accessStatus: failure.accessStatus
  });
}

app.get('/api/geo/estados', async (_req, res, next) => {
  const key = 'ibge:malhas-estados:geojson-minima-v3';
  const cached = cacheGet(key);
  if (cached) return res.json({ ...cached, cache: { hit: true } });
  try {
    // /malhas/estados sem código de UF retorna 404. O helper usa a malha
    // nacional com divisões por UF e, se necessário, consulta cada UF por ID.
    const deadline = createDeadline(BACKEND_REQUEST_BUDGET_MS);
    const geojson = await loadBrazilStateGeoJSON(
      (url, config) => requestExternalJson(url, { ...config, deadline }),
      deadline
    );
    const payload = {
      ...geojson,
      reference: 'Malhas oficiais do IBGE, qualidade mínima; geometrias agregadas por Unidade da Federação.'
    };
    // Dados incompletos (por falha ou prazo) são mantidos por pouco tempo, para que a próxima consulta tente novamente.
    cacheSet(key, payload, geojson.completeness === 'complete' ? 43200 : 300);
    res.json({ ...payload, cache: { hit: false } });
  } catch (error) { next(toClientError(error)); }
});

// Malhas municipais de uma UF (IBGE). Diferente de /api/geo/municipios, não exige
// lista de códigos: retorna todos os municípios da UF, com cache de 24 horas.
app.get('/api/geo/estados/:uf/municipios', async (req, res, next) => {
  try {
    const uf = String(req.params.uf || '');
    if (!isValidUfCode(uf)) {
      throw Object.assign(new Error('Informe um código IBGE de UF válido, com 2 dígitos.'), { status: 400 });
    }
    const cacheKey = `ibge:malhas:uf:${uf}:municipios:v1`;
    const cached = cacheGet(cacheKey);
    if (cached) return res.json({ ...cached, cache: { hit: true } });

    const deadline = createDeadline(BACKEND_REQUEST_BUDGET_MS);
    const geoGet = (url, config) => requestExternalJson(url, { ...config, deadline });
    const headers = { Accept: 'application/geo+json, application/json' };
    const [meshResult, namesResult] = await Promise.allSettled([
      geoGet(municipalMeshUrl(uf), { timeout: 15000, headers, maxContentLength: 12 * 1024 * 1024 }),
      geoGet(municipalNamesUrl(uf), { timeout: 10000, headers: { Accept: 'application/json' } })
    ]);

    if (meshResult.status !== 'fulfilled') {
      throw ibgeSourceFailure(meshResult.reason, 'O serviço de malhas do IBGE não respondeu para esta Unidade da Federação.');
    }
    if (!isGeoJsonPayload(meshResult.value.data)) {
      throw invalidResponseError('ibge_mesh_structure', uf);
    }
    const namesById = namesResult.status === 'fulfilled' ? namesFromLocalidades(namesResult.value.data) : new Map();
    const collection = normalizeMunicipalityCollection(meshResult.value.data, namesById);
    if (!collection.features.length) {
      throw Object.assign(new Error('O IBGE não retornou malhas municipais para esta Unidade da Federação.'), {
        status: 502, upstreamStatus: 502, code: 'IBGE_GEO_UNAVAILABLE',
        publicMessage: 'O IBGE não retornou malhas municipais para esta Unidade da Federação.'
      });
    }

    const payload = {
      ...collection,
      uf,
      source: 'IBGE — API de Malhas Geográficas',
      namesSource: namesResult.status === 'fulfilled' ? 'IBGE — Localidades' : null,
      geography: 'Municípios da Unidade da Federação',
      returnedFeatures: collection.features.length,
      namedFeatures: collection.features.filter(feature => feature.properties.nome).length,
      reference: 'Malhas oficiais do IBGE, qualidade mínima, com código IBGE de 7 dígitos.'
    };
    cacheSet(cacheKey, payload, 86400);
    res.json({ ...payload, cache: { hit: false } });
  } catch (error) { next(toClientError(error)); }
});

app.get('/api/geo/municipios', async (req, res, next) => {
  try {
    const rawCodes = String(req.query.codigos || '');
    const codes = [...new Set(rawCodes.split(',').map(code => code.trim()).filter(Boolean))];
    if (!codes.length || codes.length > 25 || codes.some(code => !/^\d{7}$/.test(code))) {
      throw Object.assign(new Error('Informe de 1 a 25 códigos IBGE municipais válidos, separados por vírgula.'), { status: 400 });
    }
    const cacheKey = `ibge:malhas:municipios:v1:${codes.sort().join(',')}`;
    const cached = cacheGet(cacheKey);
    if (cached) return res.json({ ...cached, cache: { hit: true } });

    // One deadline and bounded concurrency for the whole request: fan-out cannot
    // exceed the function limit, and the shared gateway quota is not exhausted by one request.
    const deadline = createDeadline(BACKEND_REQUEST_BUDGET_MS);
    const geoGet = (url, config) => requestExternalJson(url, { ...config, deadline });

    const meshResults = await mapWithConcurrency(codes, 5, code => geoGet(
      municipalityMeshUrl(code),
      { timeout: 12000, headers: { Accept: 'application/geo+json, application/json' }, maxContentLength: 2 * 1024 * 1024 }
    ));
    const rawFeatures = [];
    const failures = [];
    meshResults.forEach((result, index) => {
      const code = codes[index];
      if (result.status !== 'fulfilled' || !isGeoJsonPayload(result.value.data)) {
        failures.push(code);
        return;
      }
      const data = result.value.data;
      if (data.type === 'FeatureCollection') rawFeatures.push(...data.features);
      else rawFeatures.push(data);
    });

    // Complementa os nomes por UF em lote (no máximo 3 simultâneas) e padroniza os
    // códigos das feições, assim o mapa recebe a mesma estrutura da rota por UF.
    const ufCodes = [...new Set(codes.map(code => code.slice(0, 2)))];
    const nameResults = await mapWithConcurrency(ufCodes, 3, uf => geoGet(
      municipalNamesUrl(uf),
      { timeout: 10000, headers: { Accept: 'application/json' } }
    ));
    const namesById = new Map();
    for (const result of nameResults) {
      if (result.status === 'fulfilled') {
        for (const [code, name] of namesFromLocalidades(result.value.data)) namesById.set(code, name);
      }
    }
    const features = normalizeMunicipalityCollection({ type: 'FeatureCollection', features: rawFeatures }, namesById).features;
    const returnedCodes = new Set(features.map(feature => String(feature.properties.codarea)));
    for (const code of codes) {
      if (!returnedCodes.has(code) && !failures.includes(code)) failures.push(code);
    }
    const payload = {
      type: 'FeatureCollection', features,
      source: 'IBGE — API de Malhas Geográficas',
      geography: 'Municípios do conjunto consultado',
      requestedCodes: codes.length,
      returnedFeatures: features.length,
      failedCodes: failures,
      completeness: failures.length ? 'partial' : 'complete'
    };
    // Resultados parciais (falhas ou prazo) não permanecem por 24 horas.
    if (features.length) cacheSet(cacheKey, payload, failures.length ? 300 : 86400);
    res.json({ ...payload, cache: { hit: false } });
  } catch (error) { next(toClientError(error)); }
});

app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

app.use((rawError, _req, res, _next) => {
  // Every failure passes through one mapping, so no path can leak an internal message or be mislabeled.
  const error = toClientError(rawError);
  const status = Number(error.status || 500);
  const accessStatus = error.accessStatus || (error.upstreamStatus === 401 || error.upstreamStatus === 403 ? 'restricted' : error.upstreamStatus === 429 ? 'limited' : undefined);
  const safeMessage = error.publicMessage || (status >= 500 ? 'A consulta não pôde ser concluída porque um serviço externo não respondeu.' : error.message);
  res.status(status).json({
    error: safeMessage,
    detail: exposesErrorDetail() ? error.message : undefined,
    code: error.code || 'REQUEST_FAILED',
    upstreamStatus: error.upstreamStatus || undefined,
    accessStatus,
    supportedParameters: error.supportedParameters || undefined
  });
});

export default app;

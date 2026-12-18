import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { rateLimitSettings, exposesErrorDetail } from './runtimeConfig.js';
import { requestExternalJson, getDataGatewayStatus } from './dataGateway.js';
import { cacheGet, cacheSet, cacheStats } from './cache.js';
import { IBGE_UFS, loadBrazilStateGeoJSON } from './ibge.js';
import {
  municipalityEntriesFromLocalidades,
  filterMunicipalitySearchEntries,
  isTooLargeMunicipalityLookup
} from './municipalitySearch.js';
import { BACKEND_REQUEST_BUDGET_MS } from '../shared/timeouts.js';
import { createDeadline } from './deadline.js';
import { mapWithConcurrency } from './concurrency.js';
import { toClientError } from './upstreamErrors.js';
import { invalidResponseError, isGeoJsonPayload } from './responseValidation.js';
import {
  IBGE_LOCALIDADES_BASE, isValidUfCode, municipalMeshUrl, municipalityMeshUrl, municipalNamesUrl, namesFromLocalidades, normalizeMunicipalityCollection, municipalitiesMatchingCodePrefix
} from './geoMunicipal.js';
import { registerAnnualEpidemiologyRoutes } from './epidemiology/annualRoutes.js';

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

app.get('/api/health', (_req, res) => res.json({
  status: 'ok', service: 'HealthData Brasil API', time: new Date().toISOString(), cache: cacheStats(), dataGateway: getDataGatewayStatus()
}));

registerAnnualEpidemiologyRoutes(app);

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

// O endpoint nacional de Localidades pode devolver uma carga muito grande em
// buscas curtas. O fallback consulta listas pequenas por UF e as mantém em cache.
async function getMunicipalityDirectoryForUf(state, deadline) {
  const key = `ibge:localidade-directory:uf:${state.id}:v1`;
  const cached = cacheGet(key);
  if (cached) return cached;

  const response = await requestExternalJson(municipalNamesUrl(state.id), {
    timeout: 9000,
    headers: { Accept: 'application/json' },
    deadline,
    maxContentLength: 2 * 1024 * 1024
  });
  if (!Array.isArray(response.data)) throw invalidResponseError('ibge_locality_search_structure');

  const entries = municipalityEntriesFromLocalidades(response.data, state);
  cacheSet(key, entries, 86400);
  return entries;
}

async function getMunicipalitySearchDirectory(deadline) {
  const directoryKey = 'ibge:localidade-directory:br:v1';
  const cached = cacheGet(directoryKey);
  if (cached) return { entries: cached, partial: false };

  const stateResults = await mapWithConcurrency(IBGE_UFS, 6, state =>
    getMunicipalityDirectoryForUf(state, deadline)
  );
  const entries = [];
  let failures = 0;
  let firstFailure = null;

  for (const result of stateResults) {
    if (result.status === 'fulfilled') entries.push(...result.value);
    else {
      failures += 1;
      firstFailure ||= result.reason;
    }
  }

  const unique = [...new Map(entries.map(item => [item.code, item])).values()];
  if (!unique.length && firstFailure) throw firstFailure;
  if (failures === 0) cacheSet(directoryKey, unique, 86400);
  return { entries: unique, partial: failures > 0 };
}

// Busca localidades no IBGE pelo nome, sem transferir a malha nacional de municípios.
app.get('/api/geo/busca', async (req, res, next) => {
  try {
    const term = String(req.query.q || '').trim();
    if (term.length < 2 || term.length > 80) {
      throw Object.assign(new Error('Informe ao menos duas letras ou um código municipal válido.'), { status: 400, code: 'INVALID_GEO_SEARCH' });
    }
    if (/^\d{6}$/.test(term)) {
      const ufCode = term.slice(0, 2);
      if (!isValidUfCode(ufCode)) return res.json({ results: [], source: 'IBGE — Localidades' });
      const response = await requestExternalJson(municipalNamesUrl(ufCode), {
        timeout: 10000, headers: { Accept: 'application/json' }, deadline: createDeadline(BACKEND_REQUEST_BUDGET_MS), maxContentLength: 2 * 1024 * 1024
      });
      if (!Array.isArray(response.data)) throw invalidResponseError('ibge_locality_search_structure');
      return res.json({ results: municipalitiesMatchingCodePrefix(response.data, term), source: 'IBGE — Localidades' });
    }
    if (/^\d{7}$/.test(term)) {
      const code = term;
      const ufCode = code.slice(0, 2);
      if (!isValidUfCode(ufCode)) return res.json({ results: [], source: 'IBGE — Localidades' });
      const response = await requestExternalJson(`${IBGE_LOCALIDADES_BASE}/municipios/${code}`, {
        timeout: 9000, headers: { Accept: 'application/json' }, deadline: createDeadline(BACKEND_REQUEST_BUDGET_MS)
      });
      const item = response.data;
      const uf = item?.microrregiao?.mesorregiao?.UF || item?.['regiao-imediata']?.['regiao-intermediaria']?.UF;
      return res.json({ results: item?.id && item?.nome ? [{ code: String(item.id), name: item.nome, uf: uf?.sigla || '', ufName: uf?.nome || '' }] : [], source: 'IBGE — Localidades' });
    }
    const normalizedTerm = term.toLocaleLowerCase('pt-BR');
    const cacheKey = `ibge:localidade-search:v2:${normalizedTerm}`;
    const cached = cacheGet(cacheKey);
    if (cached) return res.json({ ...cached, cache: { hit: true } });

    const url = new URL(`${IBGE_LOCALIDADES_BASE}/municipios`);
    url.searchParams.set('nome', term);
    url.searchParams.set('orderBy', 'nome');
    let entries;
    let searchMethod = 'ibge-name-filter';
    let partial = false;

    try {
      const response = await requestExternalJson(url.toString(), {
        timeout: 10000,
        headers: { Accept: 'application/json' },
        deadline: createDeadline(BACKEND_REQUEST_BUDGET_MS),
        maxContentLength: 8 * 1024 * 1024
      });
      if (!Array.isArray(response.data)) throw invalidResponseError('ibge_locality_search_structure');
      entries = municipalityEntriesFromLocalidades(response.data);
    } catch (lookupError) {
      if (!isTooLargeMunicipalityLookup(lookupError)) throw lookupError;

      // Se a busca nacional ultrapassar o limite, procura nas listas por UF.
      // Cada lista estadual é pequena e reutilizada em consultas seguintes.
      const directory = await getMunicipalitySearchDirectory(createDeadline(BACKEND_REQUEST_BUDGET_MS));
      if (!directory.entries.length) throw lookupError;
      entries = directory.entries;
      partial = directory.partial;
      searchMethod = 'cached-state-directories';
    }

    const matches = filterMunicipalitySearchEntries(entries, term);
    const payload = {
      results: matches.slice(0, 20),
      limited: matches.length > 20 || partial,
      partial,
      searchMethod,
      source: 'IBGE — Localidades'
    };
    cacheSet(cacheKey, payload, partial ? 300 : 86400);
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

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { RESOURCES, RESTRICTED_RESOURCES, getPublicResource } from './resources.js';
import { cacheGet, cacheSet } from './cache.js';
import { getServiceSupabase } from './supabase.js';
import { extractRecords } from './dataShape.js';
import { sanitizePublicPayload, sanitizeRawRows, findTotal, normalizeFieldName } from './privacy.js';
import { buildAnalytics } from './analytics.js';
import { describedMaximum, buildPageMetadata } from './pagination.js';
import { classifyApiHttpStatus } from './status.js';
import { validateParameter } from './validation.js';
import { requestExternalJson } from './dataGateway.js';
import { BACKEND_REQUEST_BUDGET_MS, DENGUE_YEAR_QUERY_TIMEOUT_MS, MIN_ATTEMPT_MS } from '../shared/timeouts.js';
import { buildScopedAnalytics, INFOGRAPHIC_ROW_LIMIT, INFOGRAPHIC_PAGE_LIMIT_MAX } from './scopedAnalytics.js';
import { createDeadline, deadlineExceededError } from './deadline.js';
import { runWithRetry, isRetryableFailure } from './retryPolicy.js';
import { toClientError, PUBLIC_MESSAGES } from './upstreamErrors.js';
import { inspectRecordPayload, invalidResponseError } from './responseValidation.js';
import { mapWithConcurrency } from './concurrency.js';
export { classifyUpstreamError } from './upstreamErrors.js';
export { describedMaximum, buildPageMetadata } from './pagination.js';

const querySchema = z.record(z.string(), z.string()).superRefine((value, ctx) => {
  if (Object.keys(value).length > 40) ctx.addIssue({ code: 'custom', message: 'Quantidade excessiva de parâmetros.' });
  for (const [key, item] of Object.entries(value)) {
    if (key.length > 80 || item.length > 500) ctx.addIssue({ code: 'custom', message: 'Parâmetro excede o tamanho permitido.' });
  }
});
const DEFAULT_SWAGGER = 'https://apidadosabertos.saude.gov.br/static/swagger.json';
const DEFAULT_BASE = 'https://apidadosabertos.saude.gov.br';
const CACHE_VERSION = 'v9-complete-infographic-pagination';
const SOURCE_HEALTH_RESOURCE_IDS = [
  'tiposUnidade', 'dengue', 'chikungunya', 'zika',
  'vaccination2025', 'vaccination2026', 'hospitalsBeds', 'cnesBeds', 'cnesEquipment'
];
let swaggerPromise;
let swaggerLoadedAt = 0;

function httpConfig(timeout) {
  return {
    timeout: timeout || Math.min(Number(process.env.HEALTH_API_TIMEOUT_MS || 12000), 15000),
    headers: { Accept: 'application/json', 'User-Agent': 'HealthData-Brasil/1.2 (dados públicos de saúde)' },
    maxContentLength: 20 * 1024 * 1024,
    maxBodyLength: 2 * 1024 * 1024,
    validateStatus: status => status >= 200 && status < 300
  };
}

export async function requestWithRetry(url, attempts = 2, options = {}) {
  const deadline = options.deadline ?? createDeadline(BACKEND_REQUEST_BUDGET_MS);
  return runWithRetry(
    () => requestExternalJson(url, { ...httpConfig(options.timeout), ...(options.config || {}), deadline }),
    { attempts, deadline, isRetryable: isRetryableFailure }
  );
}

// Waits for a shared (possibly in-flight) promise without exceeding this caller's deadline.
// The underlying promise keeps running so its result can still populate caches.
function joinWithDeadline(promise, deadline) {
  const remaining = deadline.remaining();
  if (remaining <= 0) return Promise.reject(deadlineExceededError());
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(deadlineExceededError()), remaining);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function getSwagger(force = false, deadline = createDeadline(BACKEND_REQUEST_BUDGET_MS)) {
  if (!force && swaggerPromise && Date.now() - swaggerLoadedAt < 30 * 60 * 1000) {
    return joinWithDeadline(swaggerPromise, deadline);
  }
  swaggerPromise = requestWithRetry(process.env.HEALTH_API_SWAGGER_URL || DEFAULT_SWAGGER, 1, { timeout: 9000, deadline })
    .then(({ data }) => {
      if (!data || typeof data !== 'object' || !data.paths) throw invalidResponseError('swagger_structure');
      swaggerLoadedAt = Date.now();
      return data;
    })
    .catch(error => {
      swaggerPromise = null;
      throw toClientError(error);
    });
  return joinWithDeadline(swaggerPromise, deadline);
}

function resolveParameterRef(parameter, spec) {
  if (!parameter?.$ref) return parameter;
  const ref = parameter.$ref.replace(/^#\//, '').split('/');
  return ref.reduce((value, key) => value?.[key], spec) || parameter;
}

function operationParameters(pathItem, operation, spec) {
  const merged = new Map();
  for (const p of [...(pathItem.parameters || []), ...(operation.parameters || [])]) {
    const item = resolveParameterRef(p, spec);
    if (item?.name && item.in) merged.set(`${item.in}:${item.name}`, item);
  }
  return [...merged.values()];
}

function normalizedParameter(parameter) {
  return {
    name: parameter.name,
    in: parameter.in,
    required: Boolean(parameter.required),
    type: parameter.type || parameter.schema?.type || 'string',
    description: parameter.description || '',
    enum: parameter.enum || parameter.schema?.enum || null,
    format: parameter.format || parameter.schema?.format || null,
    minimum: parameter.minimum ?? parameter.schema?.minimum ?? (parameter.name === 'offset' ? 0 : parameter.name === 'limit' ? 1 : null),
    maximum: describedMaximum(parameter),
    default: parameter.default ?? parameter.schema?.default ?? null
  };
}

function normalizeYearFilterParameter(resource, parameter = null, currentYear = new Date().getFullYear()) {
  const configuredMinimum = Number.isInteger(resource.yearFilterMinimum) ? resource.yearFilterMinimum : null;
  const configuredMaximum = Number.isInteger(resource.yearFilterMaximum) ? resource.yearFilterMaximum : currentYear;
  const requestedMinimum = parameter?.minimum == null ? configuredMinimum : Number(parameter.minimum);
  const requestedMaximum = parameter?.maximum == null ? currentYear : Number(parameter.maximum);
  const minimum = Math.max(
    configuredMinimum ?? (Number.isFinite(requestedMinimum) ? requestedMinimum : currentYear),
    Number.isFinite(requestedMinimum) ? requestedMinimum : (configuredMinimum ?? currentYear)
  );
  const maximum = Math.min(
    currentYear,
    configuredMaximum,
    Number.isFinite(requestedMaximum) ? requestedMaximum : currentYear
  );
  const description = minimum === maximum
    ? `Filtro de ano limitado a ${minimum}.`
    : `Ano de referência. Série disponível entre ${minimum} e ${maximum}.`;
  return {
    ...(parameter || {}),
    name: 'nu_ano',
    in: 'query',
    required: false,
    type: 'integer',
    minimum,
    maximum,
    description
  };
}

export function normalizeResourceParameters(resource, parameters, currentYear = new Date().getFullYear()) {
  const normalized = [];
  let hasYearParameter = false;
  for (const parameter of parameters) {
    if (parameter.in === 'query' && parameter.name === 'nu_ano') {
      if (resource.yearFilterEnabled === false) continue;
      if (Number.isInteger(resource.yearFilterMinimum) || Number.isInteger(resource.yearFilterMaximum)) {
        normalized.push(normalizeYearFilterParameter(resource, parameter, currentYear));
        hasYearParameter = true;
        continue;
      }
    }
    normalized.push(parameter);
  }
  if (resource.yearFilterEnabled !== false && (Number.isInteger(resource.yearFilterMinimum) || Number.isInteger(resource.yearFilterMaximum)) && !hasYearParameter) {
    normalized.push(normalizeYearFilterParameter(resource));
  }
  return normalized;
}

export function resolveDefaultPageSize(resource, limitParameter) {
  if (!limitParameter) return null;
  const configured = Number(resource?.defaultPageSize);
  const documented = limitParameter.default == null ? NaN : Number(limitParameter.default);
  const fallback = Number.isFinite(documented) && documented > 0 ? documented : 100;
  const preferred = Number.isFinite(configured) && configured > 0 ? configured : fallback;
  return Math.min(preferred, limitParameter.maximum || 100);
}

export async function getResourceSchema(resourceId, deadline = createDeadline(BACKEND_REQUEST_BUDGET_MS)) {
  const resource = getPublicResource(resourceId);
  if (!resource) {
    const restricted = RESTRICTED_RESOURCES.find(item => item.id === resourceId);
    if (restricted) throw Object.assign(new Error(`${restricted.label}: consulta pública bloqueada. ${restricted.reason}`), { status: 403, accessStatus: restricted.status });
    throw Object.assign(new Error('Recurso não reconhecido.'), { status: 404 });
  }
  const spec = await getSwagger(false, deadline);
  const pathItem = spec.paths?.[resource.path];
  const operation = pathItem?.get;
  if (!operation) throw Object.assign(new Error(`A operação GET ${resource.path} não foi encontrada no Swagger atual.`), { status: 503 });
  const parameters = normalizeResourceParameters(resource, operationParameters(pathItem, operation, spec).map(normalizedParameter));
  const limit = parameters.find(item => item.in === 'query' && item.name === 'limit');
  const offset = parameters.find(item => item.in === 'query' && item.name === 'offset');
  const safeDefault = resolveDefaultPageSize(resource, limit);
  const page = parameters.find(item => item.in === 'query' && item.name === 'pagina');
  const paging = limit ? {
    limitParameter: 'limit',
    offsetParameter: offset?.name || null,
    pageParameter: page?.name || null,
    maxLimit: limit.maximum,
    defaultLimit: safeDefault,
    offsetSemantics: page ? 'page-number-one-based' : 'row-offset-zero-based'
  } : null;
  return {
    id: resourceId,
    ...resource,
    summary: operation.summary || resource.description,
    operationDescription: operation.description || '',
    parameters,
    pagination: paging,
    security: operation.security || spec.security || [],
    responseContentType: operation.produces || spec.produces || ['application/json'],
    swaggerVersion: spec.info?.version || null,
    lastSwaggerCheck: new Date(swaggerLoadedAt).toISOString()
  };
}

async function readPersistedCache(cacheKey) {
  const supabase = getServiceSupabase();
  if (!supabase) return null;
  try {
    const { data, error } = await supabase.from('api_cache').select('payload, expires_at').eq('cache_key', cacheKey).maybeSingle();
    if (error || !data?.payload) return null;
    return { payload: data.payload, fresh: new Date(data.expires_at).getTime() > Date.now() };
  } catch { return null; }
}

async function writePersistedCache(cacheKey, resourceId, payload, ttlSeconds) {
  const supabase = getServiceSupabase();
  if (!supabase || ttlSeconds <= 0) return;
  const fetchedAt = new Date();
  try {
    await supabase.from('api_cache').upsert({
      cache_key: cacheKey, source_key: resourceId, payload,
      fetched_at: fetchedAt.toISOString(),
      expires_at: new Date(fetchedAt.getTime() + ttlSeconds * 1000).toISOString()
    }, { onConflict: 'cache_key' });
  } catch { /* Cache persistente é auxiliar. */ }
}

async function writeSyncLog(resourceId, status, details = {}) {
  const supabase = getServiceSupabase();
  if (!supabase) return;
  try {
    await supabase.from('api_sync_logs').insert({
      source_key: resourceId, status,
      details: { upstreamStatus: details.upstreamStatus || null, elapsedMs: details.elapsedMs || null, errorCode: details.errorCode || null },
      completed_at: new Date().toISOString()
    });
  } catch { /* Logs nunca devem derrubar a consulta. */ }
}

export function sourceCompetence(resource, params, payload) {
  if (params.nu_ano) return `Ano de notificação: ${params.nu_ano}`;
  for (const key of ['nu_comp', 'ano', 'ano_referencia', 'anomes', 'ano_mes']) {
    if (params[key]) return `${key}=${params[key]}`;
  }

  const years = new Set();
  for (const row of extractRecords(payload)) {
    if (!row || typeof row !== 'object') continue;
    const values = new Map(Object.entries(row).map(([key, value]) => [normalizeFieldName(key), value]));
    for (const name of ['nu_ano', 'ano', 'ano_is', 'ano_referencia']) {
      const value = values.get(normalizeFieldName(name));
      if (value !== null && value !== undefined && /^\d{4}$/.test(String(value).trim())) {
        years.add(Number(String(value).trim()));
        break;
      }
    }
  }

  const orderedYears = [...years].sort((left, right) => left - right);
  if (orderedYears.length === 1) return `Ano de notificação: ${orderedYears[0]}`;
  if (orderedYears.length > 1) return `Anos de notificação: ${orderedYears[0]}–${orderedYears.at(-1)}`;
  return 'Período não identificado nos registros retornados pela fonte';
}

function withoutTrailingSlashes(value) {
  let normalized = String(value ?? '');
  while (normalized.endsWith('/')) normalized = normalized.slice(0, -1);
  return normalized;
}

function stableQueryString(params) {
  const sorted = new URLSearchParams();
  [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).forEach(([key, value]) => sorted.set(key, value));
  return sorted.toString();
}

export function resolveResourceQueryParameter(resource, parameters, name) {
  if (name === 'nu_ano' && resource?.yearFilterEnabled === false) return null;
  const documented = parameters.find(parameter => parameter.in === 'query' && parameter.name === name);
  if (documented) {
    return name === 'nu_ano' && (Number.isInteger(resource?.yearFilterMinimum) || Number.isInteger(resource?.yearFilterMaximum))
      ? normalizeYearFilterParameter(resource, documented)
      : documented;
  }

  // A API de arboviroses aceita estes filtros, embora algumas versões do
  // Swagger não os publiquem. A allowlist vem do cadastro interno do recurso;
  // nenhum outro parâmetro deixa de passar pela validação documental.
  if (resource?.profile !== 'arbovirus' || !resource.safeQueryFields?.includes(name)) return null;

  if (name === 'nu_ano' && (Number.isInteger(resource?.yearFilterMinimum) || Number.isInteger(resource?.yearFilterMaximum))) {
    return normalizeYearFilterParameter(resource);
  }
  if (name === 'id_municip') {
    return { name, in: 'query', type: 'integer', minimum: 1000000, maximum: 9999999, description: 'Código IBGE do município (7 dígitos)' };
  }
  if (name === 'sg_uf') {
    return { name, in: 'query', type: 'string', minLength: 2, maxLength: 2, description: 'Sigla da UF de residência (ex.: BA)' };
  }
  return null;
}

// Análise do infográfico sobre várias páginas. Percorre até o fim da fonte, o limite
// operacional de páginas ou o deadline. Falha na primeira página é erro; falha
// em página posterior devolve a análise parcial, marcada como tal.
function fingerprintPage(rows) {
  const hash = createHash('sha256');
  for (const row of rows) {
    const stableFields = Object.entries(row || {}).sort(([left], [right]) => left.localeCompare(right));
    hash.update(JSON.stringify(stableFields));
    hash.update('\\n');
  }
  return hash.digest('hex');
}

// Análise de várias páginas. Respeita a página/offset inicial solicitado,
// interrompe se a fonte repetir uma página e nunca inclui a repetição na agregação.
async function fetchScopedAnalytics({ resource, resourceId, schema, queryParams, deadline, pages, base, path, forceRefresh = false }) {
  const requestedPageLimit = Math.min(Math.max(1, pages), INFOGRAPHIC_PAGE_LIMIT_MAX);
  // Zika and Chikungunya are more expensive DEMAS collections. Bound their
  // infographic scan while keeping the coverage explicitly marked as partial.
  const diseasePageLimit = ['zika', 'chikungunya'].includes(resourceId) ? 10 : INFOGRAPHIC_PAGE_LIMIT_MAX;
  const cappedPages = Math.min(requestedPageLimit, diseasePageLimit);
  const paging = schema.pagination || {};
  const requestedPage = Boolean(paging.pageParameter && queryParams.has(paging.pageParameter));
  const requestedOffset = Boolean(paging.offsetParameter && queryParams.has(paging.offsetParameter));
  const pagedBy = requestedPage ? 'page'
    : requestedOffset ? 'offset'
      : paging.pageParameter ? 'page'
        : paging.offsetParameter ? 'offset' : null;
  const maxAllowed = schema.parameters.find(item => item.name === 'limit' && item.in === 'query')?.maximum ?? null;
  if (!queryParams.has('limit')) {
    const preferred = maxAllowed ? Math.min(Number(maxAllowed), INFOGRAPHIC_ROW_LIMIT) : (paging.defaultLimit || 100);
    queryParams.set('limit', String(preferred));
  }

  const limit = Number(queryParams.get('limit'));
  const startingPage = pagedBy === 'page'
    ? Math.max(1, Number(queryParams.get(paging.pageParameter) || 1))
    : 1;
  const startingOffset = pagedBy === 'offset'
    ? Math.max(0, Number(queryParams.get(paging.offsetParameter) || 0))
    : 0;
  const scopeKey = `${CACHE_VERSION}:scope:${cappedPages}:${resourceId}:${stableQueryString(queryParams)}`;
  const cachedScope = forceRefresh ? null : cacheGet(scopeKey);
  if (cachedScope) return { ...cachedScope, cache: { hit: true, persistent: false }, sourceStatus: 'cached' };

  const pagesToRead = pagedBy ? cappedPages : 1;
  const ttl = Number(process.env.HEALTH_API_CACHE_TTL_SECONDS || 600);
  const timeout = Math.min(Number(process.env.HEALTH_API_TIMEOUT_MS || 12000), 15000);
  const pageRows = [];
  const pageFingerprints = new Set();
  let firstPageData = null;
  let total = null;
  let complete = false;
  let duplicatePageDetected = false;
  let duplicatePageNumber = null;
  let interruptionReason = null;

  for (let index = 0; index < pagesToRead; index += 1) {
    if (index > 0 && deadline.remaining() < MIN_ATTEMPT_MS) { interruptionReason = 'deadline'; break; }
    const pageParams = new URLSearchParams(queryParams);
    if (pagedBy === 'page') pageParams.set(paging.pageParameter, String(startingPage + index));
    else if (pagedBy === 'offset') pageParams.set(paging.offsetParameter, String(startingOffset + index * limit));
    const url = `${withoutTrailingSlashes(base)}${path}${pageParams.size ? `?${stableQueryString(pageParams)}` : ''}`;

    let response;
    try {
      response = await requestWithRetry(url, 2, { timeout, deadline });
    } catch (error) {
      if (index === 0) throw error;
      interruptionReason = deadline.remaining() < MIN_ATTEMPT_MS || error?.deadlineExceeded ? 'deadline' : 'upstream_error';
      break;
    }
    const inspection = inspectRecordPayload(response.data, resource.profile);
    if (!inspection.ok) {
      if (index === 0) throw invalidResponseError(inspection.reason, resourceId);
      interruptionReason = 'invalid_response';
      break;
    }
    if (index === 0) {
      firstPageData = response.data;
      total = findTotal(response.data);
    }

    const rows = extractRecords(response.data);
    if (rows.length) {
      const fingerprint = fingerprintPage(rows);
      if (pageFingerprints.has(fingerprint)) {
        duplicatePageDetected = true;
        interruptionReason = 'duplicate_page';
        duplicatePageNumber = pagedBy === 'page'
          ? startingPage + index
          : Math.floor((startingOffset + index * limit) / limit) + 1;
        break;
      }
      pageFingerprints.add(fingerprint);
      pageRows.push(rows);
    }

    const absoluteOffset = pagedBy === 'page'
      ? (startingPage + index - 1) * limit
      : startingOffset + index * limit;
    const endOfData = rows.length < limit
      || (total !== null && absoluteOffset + rows.length >= total);
    if (endOfData) { complete = true; break; }
  }

  const firstRows = pageRows[0] || [];
  const scoped = buildScopedAnalytics(resource, resourceId, pageRows, {
    totalRecordsReported: total,
    complete,
    requestedPages: pagesToRead,
    duplicatePageDetected,
    duplicatePageNumber,
    interruptionReason: interruptionReason || (!complete && pageRows.length >= pagesToRead ? 'page_limit' : null)
  });
  const pageView = sanitizeRawRows(resource, firstRows, total);
  const pageParamsForMeta = new URLSearchParams(queryParams);
  const payload = {
    source: { id: resourceId, label: resource.label, endpoint: resource.path, competence: sourceCompetence(resource, Object.fromEntries(queryParams), { records: pageRows.flat() }), fetchedAt: new Date().toISOString(), referenceNote: resource.dataReference || null },
    fetchedAt: new Date().toISOString(),
    records: pageView.records,
    sourceRecordCount: pageView.sourceRecordCount ?? pageView.records.length,
    totalRecordsReported: total,
    pagination: buildPageMetadata(firstRows.length, pageParamsForMeta, schema.pagination, total),
    analytics: scoped.analytics,
    privacy: scoped.privacy || { aggregated: false, fieldsFiltered: true },
    scope: scoped.scope,
    sourceStatus: scoped.scope.complete ? 'online' : 'partial'
  };
  // Keep partials briefly so repeated visits do not hammer DEMAS. A user-triggered
  // refresh bypasses this entry; complete results retain the normal cache lifetime.
  cacheSet(scopeKey, payload, scoped.scope.complete ? ttl : Math.min(ttl, 20));
  return { ...payload, cache: { hit: false, persistent: false } };
}
export async function fetchResource(resourceId, rawParams = {}, options = {}) {
  const parsed = querySchema.safeParse(rawParams);
  if (!parsed.success) throw Object.assign(new Error('Parâmetros de consulta inválidos.'), { status: 400 });
  const deadline = createDeadline(BACKEND_REQUEST_BUDGET_MS);
  const resource = getPublicResource(resourceId);
  if (!resource) {
    const restricted = RESTRICTED_RESOURCES.find(item => item.id === resourceId);
    if (restricted) throw Object.assign(new Error(`Consulta bloqueada por privacidade: ${restricted.reason}`), { status: 403, accessStatus: restricted.status });
    throw Object.assign(new Error('Recurso não reconhecido.'), { status: 404 });
  }

  const schema = await getResourceSchema(resourceId, deadline);
  const allowed = new Map(schema.parameters.map(parameter => [`${parameter.in}:${parameter.name}`, parameter]));
  const pathParams = new Map();
  const queryParams = new URLSearchParams();

  for (const [name, value] of Object.entries(parsed.data)) {
    if (!String(value).trim()) continue;
    const parameter = resolveResourceQueryParameter(resource, schema.parameters, name) || allowed.get(`path:${name}`);
    if (!parameter) {
      const supported = schema.parameters.filter(item => item.in === 'query' || item.in === 'path').map(item => item.name);
      throw Object.assign(new Error(`Parâmetro "${name}" não documentado para este endpoint. Parâmetros aceitos: ${supported.join(', ') || 'nenhum'}.`), { status: 400, supportedParameters: supported });
    }
    const clean = validateParameter(value, parameter);
    if (parameter.in === 'path') pathParams.set(name, encodeURIComponent(clean));
    else queryParams.set(name, clean);
  }

  // Limite e deslocamento são específicos da operação; o máximo é extraído
  // do próprio Swagger, inclusive quando a restrição consta na descrição.
  if (schema.pagination) {
    const parameter = schema.parameters.find(item => item.name === 'limit' && item.in === 'query');
    const requested = Number(queryParams.get('limit') || schema.pagination.defaultLimit || 100);
    const maxAllowed = parameter?.maximum ?? null;
    if (maxAllowed !== null && requested > maxAllowed) throw Object.assign(new Error(`O limite máximo documentado para ${resource.label} é ${maxAllowed} registros por página.`), { status: 400 });
    if (!queryParams.has('limit')) queryParams.set('limit', String(schema.pagination.defaultLimit || 100));
    if (schema.pagination.pageParameter) {
      // Prefer the documented 1-based page parameter. Add the default only when
      // neither a page number nor an explicit row offset was supplied.
      if (
        !queryParams.has(schema.pagination.pageParameter)
        && !queryParams.has(schema.pagination.offsetParameter)
      ) {
        queryParams.set(schema.pagination.pageParameter, '1');
      }
    } else if (schema.pagination.offsetParameter && !queryParams.has(schema.pagination.offsetParameter)) {
      queryParams.set(schema.pagination.offsetParameter, '0');
    }
  }

  // Não enviar o parâmetro "campos" aos endpoints de arboviroses: os testes
  // confirmaram que a API oficial fica sem responder quando esse parâmetro é
  // utilizado, mesmo com um único campo e limit=100. A proteção de privacidade
  // permanece no backend: sanitizePublicPayload agrega os registros e só expõe
  // ano, município, UF e contagens, suprimindo grupos abaixo do mínimo.
  // Também rejeita "campos" informado pelo cliente para impedir consultas com
  // colunas arbitrárias na fonte oficial.
  if (resource.profile === 'arbovirus' && queryParams.has('campos')) {
    throw Object.assign(
      new Error('A seleção de campos não está disponível para consultas públicas de arboviroses.'),
      { status: 400 }
    );
  }

  const path = resource.path.replace(/\{([^}]+)\}/g, (_match, name) => {
    if (!pathParams.has(name)) throw Object.assign(new Error(`O parâmetro de caminho ${name} é obrigatório.`), { status: 400 });
    return pathParams.get(name);
  });
  const url = `${(process.env.HEALTH_API_BASE_URL || DEFAULT_BASE).replace(/\/$/, '')}${path}${queryParams.size ? `?${stableQueryString(queryParams)}` : ''}`;
  if (options.analyticsPages > 1) {
    return fetchScopedAnalytics({
      resource, resourceId, schema, queryParams, deadline,
      pages: options.analyticsPages,
      forceRefresh: options.forceRefresh === true,
      base: process.env.HEALTH_API_BASE_URL || DEFAULT_BASE,
      path
    });
  }
  const cacheKey = `${CACHE_VERSION}:${resourceId}:${stableQueryString(queryParams)}`;
  const memoryPayload = cacheGet(cacheKey);
  const cached = memoryPayload
    ? { payload: memoryPayload, fresh: true, memory: true }
    : await readPersistedCache(cacheKey);
  if (cached?.fresh) return { ...cached.payload, cache: { hit: true, persistent: !cached.memory }, sourceStatus: 'cached' };

  const startedAt = Date.now();
  try {
    // O endpoint de Dengue com nu_ano tem uma consulta notoriamente mais pesada
    // que a página sem filtros. Uma única tentativa longa evita duas chamadas
    // de 12–15 s que expiram antes de o serviço oficial concluir a consulta.
    // O prazo continua limitado pelo deadline global da Function da Vercel.
    const isDengueYearQuery = resourceId === 'dengue' && queryParams.has('nu_ano');
    const response = await requestWithRetry(url, isDengueYearQuery ? 1 : 2, {
      timeout: isDengueYearQuery
        ? DENGUE_YEAR_QUERY_TIMEOUT_MS
        : Math.min(Number(process.env.HEALTH_API_TIMEOUT_MS || 12000), 15000),
      deadline
    });
    const inspection = inspectRecordPayload(response.data, resource.profile);
    if (!inspection.ok) throw invalidResponseError(inspection.reason, resourceId);
    const sanitized = sanitizePublicPayload(resource, response.data, extractRecords);
    const pageParams = new URLSearchParams(queryParams);
    const pagination = buildPageMetadata(sanitized.sourceRecordCount ?? sanitized.records.length, pageParams, schema.pagination, sanitized.totalRecordsReported);
    const payload = {
      source: { id: resourceId, label: resource.label, endpoint: resource.path, competence: sourceCompetence(resource, parsed.data, response.data), fetchedAt: new Date().toISOString(), referenceNote: resource.dataReference || null },
      fetchedAt: new Date().toISOString(), elapsedMs: Date.now() - startedAt,
      records: sanitized.records, sourceRecordCount: sanitized.sourceRecordCount ?? sanitized.records.length, totalRecordsReported: sanitized.totalRecordsReported,
      pagination,
      analytics: buildAnalytics(resourceId, sanitized.records, sanitized.totalRecordsReported, {
        sourceRecordCount: sanitized.sourceRecordCount ?? sanitized.records.length,
        suppressedGroups: sanitized.privacy?.suppressedGroups ?? 0,
        analyticsAggregates: sanitized.analyticsAggregates
      }),
      privacy: sanitized.privacy || { aggregated: false, fieldsFiltered: true },
      sourceStatus: 'online'
    };
    const ttl = Number(process.env.HEALTH_API_CACHE_TTL_SECONDS || 600);
    cacheSet(cacheKey, payload, ttl);
    await writePersistedCache(cacheKey, resourceId, payload, ttl);
    await writeSyncLog(resourceId, 'success', { upstreamStatus: response.status, elapsedMs: payload.elapsedMs });
    return { ...payload, cache: { hit: false, persistent: false } };
  } catch (error) {
    const failure = toClientError(error);
    await writeSyncLog(resourceId, 'error', {
      upstreamStatus: failure.upstreamStatus ?? error.response?.status,
      elapsedMs: Date.now() - startedAt,
      errorCode: failure.code || error.code || null
    });
    const stale = cached?.payload;
    if (stale) return { ...stale, sourceStatus: 'cached_stale', cache: { hit: true, stale: true }, warning: 'A fonte não respondeu. Os dados abaixo vieram de cache e não representam atualização atual.' };
    throw failure;
  }
}

function sourceFailureStatus(error, failure) {
  const upstreamStatus = failure.upstreamStatus ?? error.response?.status ?? null;
  if (upstreamStatus === 429 || failure.code === 'UPSTREAM_RATE_LIMIT') return 'limited';
  if ([401, 403].includes(upstreamStatus) || failure.code === 'UPSTREAM_RESTRICTED') return 'restricted';
  if (['UPSTREAM_TIMEOUT', 'GATEWAY_TIMEOUT'].includes(failure.code)
    || ['ETIMEDOUT', 'ECONNABORTED', 'ESOCKETTIMEDOUT'].includes(error.code)) return 'timeout';
  if (failure.code === 'UPSTREAM_INVALID_RESPONSE') return 'invalid_response';
  if (failure.scope === 'gateway') return 'unverified';
  return 'unavailable';
}

async function checkSourceEndpoint(resourceId, spec, deadline) {
  const resource = getPublicResource(resourceId);
  const startedAt = Date.now();
  if (!resource) return {
    id: resourceId, label: resourceId, endpoint: null,
    status: 'unverified', httpStatus: null, errorCode: 'RESOURCE_NOT_CONFIGURED',
    recordsObserved: 0, elapsedMs: 0
  };
  if (deadline.remaining() < MIN_ATTEMPT_MS) return {
    id: resourceId, label: resource.label, endpoint: resource.path,
    status: 'unverified', httpStatus: null, errorCode: 'STATUS_BUDGET_EXHAUSTED',
    recordsObserved: 0, elapsedMs: Date.now() - startedAt
  };

  const pathItem = spec?.paths?.[resource.path];
  const operation = pathItem?.get;
  const supportsLimit = operation && operationParameters(pathItem, operation, spec)
    .some(parameter => parameter.in === 'query' && parameter.name === 'limit');
  // If Swagger is unavailable or omits a configured operation, keep health checks bounded.
  const query = supportsLimit || (!operation && resourceId !== 'tiposUnidade') ? '?limit=1' : '';
  const base = withoutTrailingSlashes(process.env.HEALTH_API_BASE_URL || DEFAULT_BASE);
  try {
    const response = await requestWithRetry(`${base}${resource.path}${query}`, 1, {
      timeout: Math.min(4500, deadline.remaining()),
      deadline
    });
    const inspection = inspectRecordPayload(response.data, resource.profile);
    const status = inspection.ok ? classifyApiHttpStatus(response.status) : 'invalid_response';
    return {
      id: resourceId,
      label: resource.label,
      endpoint: resource.path,
      status,
      httpStatus: response.status,
      errorCode: inspection.ok ? null : 'UPSTREAM_INVALID_RESPONSE',
      recordsObserved: inspection.records.length,
      elapsedMs: Date.now() - startedAt
    };
  } catch (error) {
    const failure = toClientError(error);
    return {
      id: resourceId,
      label: resource.label,
      endpoint: resource.path,
      status: sourceFailureStatus(error, failure),
      httpStatus: failure.upstreamStatus ?? error.response?.status ?? null,
      errorCode: failure.code || error.code || 'UPSTREAM_UNAVAILABLE',
      recordsObserved: 0,
      elapsedMs: Date.now() - startedAt
    };
  }
}

export async function getSourceStatus() {
  const checkedAt = new Date().toISOString();
  const deadline = createDeadline(BACKEND_REQUEST_BUDGET_MS);
  let swagger = 'unverified';
  let spec = null;
  let version = null;
  let resourcesDocumented = 0;
  let swaggerMessage = null;
  try {
    spec = await getSwagger(false, deadline);
    swagger = 'online';
    version = spec.info?.version || null;
    resourcesDocumented = Object.values(spec.paths || {}).reduce((sum, item) => sum + (item.get ? 1 : 0), 0);
  } catch (error) {
    const failure = toClientError(error);
    swagger = failure.scope === 'gateway' ? 'unverified' : 'unavailable';
    swaggerMessage = failure.publicMessage || null;
  }

  // A saúde da API é composta pelas operações realmente usadas pela plataforma.
  // A checagem é limitada a três conexões simultâneas e 4,5 s por tentativa.
  const endpointResults = await mapWithConcurrency(
    SOURCE_HEALTH_RESOURCE_IDS,
    3,
    resourceId => checkSourceEndpoint(resourceId, spec, deadline)
  );
  const endpoints = endpointResults.map((result, index) => result.status === 'fulfilled'
    ? result.value
    : {
        id: SOURCE_HEALTH_RESOURCE_IDS[index],
        label: SOURCE_HEALTH_RESOURCE_IDS[index],
        endpoint: null,
        status: 'unverified',
        httpStatus: null,
        errorCode: 'STATUS_CHECK_FAILED',
        recordsObserved: 0,
        elapsedMs: 0
      });

  const onlineCount = endpoints.filter(item => item.status === 'online').length;
  const unverifiedCount = endpoints.filter(item => item.status === 'unverified').length;
  const limitedCount = endpoints.filter(item => item.status === 'limited').length;
  const restrictedCount = endpoints.filter(item => item.status === 'restricted').length;
  const api = onlineCount === endpoints.length ? 'online'
    : onlineCount > 0 ? 'degraded'
      : unverifiedCount === endpoints.length ? 'unverified'
        : limitedCount > 0 ? 'limited'
          : restrictedCount === endpoints.length ? 'restricted'
            : 'unavailable';
  const failedEndpoints = endpoints.filter(item => item.status !== 'online');
  const apiMessage = failedEndpoints.length === 0
    ? 'Todos os endpoints monitorados responderam com estrutura válida.'
    : `${failedEndpoints.length} de ${endpoints.length} endpoints não estão plenamente disponíveis; verifique o estado individual de cada conjunto de dados.`;

  return {
    title: 'API de Dados Abertos — DEMAS',
    application: 'online',
    version,
    resourcesDocumented,
    swagger,
    swaggerMessage,
    api,
    apiLayer: 'source',
    apiHttpStatus: failedEndpoints.find(item => item.httpStatus)?.httpStatus ?? null,
    apiMessage,
    endpoints,
    checkedAt,
    cache: CACHE_VERSION
  };
}
export function getResourceCatalog() {
  const active = Object.entries(RESOURCES).filter(([, item]) => !item.deprecated).map(([id, item]) => ({ id, ...item, status: 'configured' }));
  return {
    resources: active,
    restricted: RESTRICTED_RESOURCES.map(item => ({ ...item })),
    note: 'Configurado não significa sincronizado: cada fonte é consultada somente quando o usuário solicita e o status real é retornado pela API.'
  };
}

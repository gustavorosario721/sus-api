import express from 'express';
import backendApp from '../../backend/app.js';
import axios from 'axios';
import rateLimit from 'express-rate-limit';
import { explainUpstreamUrl, matchesBearerToken } from './security.js';
import { createSemaphore } from './semaphore.js';
import { runWithRetry, isRetryableUpstreamFailure } from '../../backend/retryPolicy.js';
import { createDeadline } from '../../backend/deadline.js';
import { isTooLargeError } from '../../backend/upstreamErrors.js';
import {
  UPSTREAM_ATTEMPT_DEFAULT_MS,
  UPSTREAM_ATTEMPT_MIN_MS,
  UPSTREAM_ATTEMPT_MAX_MS,
  GATEWAY_BUDGET_MAX_MS
} from '../../shared/timeouts.js';

const MAX_RESPONSE_BYTES = 20 * 1024 * 1024;
const MAX_CONCURRENT_UPSTREAM = 6;

function positiveInteger(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

const proxyRateLimit = positiveInteger(process.env.DATA_GATEWAY_RATE_LIMIT, 600, 10, 5000);
const authFailureLimit = positiveInteger(process.env.DATA_GATEWAY_AUTH_FAILURE_LIMIT, 60, 5, 1000);
const semaphore = createSemaphore(positiveInteger(process.env.DATA_GATEWAY_MAX_CONCURRENCY, MAX_CONCURRENT_UPSTREAM, 1, 20));

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '8kb', strict: true }));

app.get('/health', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({
    status: 'ok',
    service: 'HealthData Brasil Data Gateway',
    capabilities: ['ministerio-da-saude', 'ibge'],
    time: new Date().toISOString()
  });
});

function sendError(res, status, code, message, extra = {}) {
  return res.status(status).set('Cache-Control', 'no-store').json({ error: message, code, ...extra });
}

// Failed credentials are limited per client address, so a guessing attempt cannot
// lock out the legitimate caller. Successful requests do not count.
const failedAuthLimiter = rateLimit({
  windowMs: 60000,
  limit: authFailureLimit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  handler: (_req, res) => sendError(res, 429, 'GATEWAY_AUTH_RATE_LIMITED', 'Muitas tentativas de autenticação. Aguarde antes de tentar novamente.')
});

// Applied after authentication and keyed on the single trusted caller (the Vercel backend).
// It deliberately does not key on the client address: that address is the backend's egress,
// so keying on it would not protect individual visitors. It is a global ceiling instead,
// sized for the bounded fan-out of the backend.
const proxyLimiter = rateLimit({
  windowMs: 60000,
  limit: proxyRateLimit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: () => 'trusted-backend',
  handler: (_req, res) => sendError(res, 429, 'GATEWAY_RATE_LIMITED', 'O serviço de consulta recebeu muitas requisições. Aguarde alguns instantes e tente novamente.')
});

function requireServiceToken(req, res, next) {
  const expectedToken = String(process.env.RENDER_DATA_GATEWAY_TOKEN || '');
  if (!expectedToken) {
    return sendError(res, 503, 'GATEWAY_NOT_CONFIGURED', 'Data Gateway ainda não recebeu a credencial de serviço.');
  }
  if (!matchesBearerToken(req.get('Authorization'), expectedToken)) {
    return sendError(res, 401, 'GATEWAY_UNAUTHORIZED', 'Credencial do serviço inválida.');
  }
  return next();
}

function boundedInteger(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

function safeAccept(value) {
  const candidate = typeof value === 'string' ? value.trim() : '';
  const allowed = new Set([
    'application/json',
    'application/geo+json, application/json',
    'application/vnd.geo+json, application/json'
  ]);
  return allowed.has(candidate) ? candidate : 'application/json';
}

function isJsonContainer(data) {
  return data !== null && typeof data === 'object';
}

async function getWithRetry(url, { timeoutMs, accept, deadline }) {
  return runWithRetry(({ remaining }) => axios.get(url, {
    timeout: Math.min(timeoutMs, remaining),
    headers: {
      Accept: accept,
      'User-Agent': 'HealthData-Brasil-Data-Gateway/1.0'
    },
    maxContentLength: MAX_RESPONSE_BYTES,
    maxBodyLength: 2 * 1024 * 1024,
    maxRedirects: 0,
    validateStatus: status => status >= 200 && status < 300
  }), {
    attempts: 2,
    deadline,
    isRetryable: isRetryableUpstreamFailure,
    maxRetryAfterMs: 2000
  });
}

function describeUpstreamFailure(error) {
  if (error.deadlineExceeded) {
    return { status: 504, code: 'UPSTREAM_TIMEOUT', message: 'A fonte externa não respondeu dentro do prazo.' };
  }
  if (error.response) {
    return {
      status: 502,
      code: 'UPSTREAM_HTTP_ERROR',
      message: 'A fonte externa respondeu com erro.',
      extra: { upstreamStatus: error.response.status }
    };
  }
  if (isTooLargeError(error)) {
    return { status: 502, code: 'UPSTREAM_RESPONSE_TOO_LARGE', message: 'A resposta da fonte externa excede o tamanho permitido.' };
  }
  if (['ECONNABORTED', 'ETIMEDOUT'].includes(error.code)) {
    return { status: 504, code: 'UPSTREAM_TIMEOUT', message: 'A fonte externa não respondeu dentro do prazo.' };
  }
  return { status: 502, code: 'UPSTREAM_CONNECTION_ERROR', message: 'Não foi possível conectar à fonte externa.' };
}

function logUpstream(event, details) {
  if (process.env.LOG_UPSTREAM_REQUESTS !== 'true') return;
  const line = JSON.stringify({ event, ...details });
  if (event === 'upstream_request') console.info(line);
  else console.warn(line);
}

app.post('/v1/proxy', failedAuthLimiter, requireServiceToken, proxyLimiter, async (req, res) => {
  const targetValue = req.body?.url;
  if (typeof targetValue !== 'string' || targetValue.length > 4096) {
    return sendError(res, 400, 'GATEWAY_INVALID_URL', 'Informe uma URL de origem válida.');
  }

  let target;
  try {
    target = new URL(targetValue);
  } catch {
    return sendError(res, 400, 'GATEWAY_INVALID_URL', 'A URL de origem é inválida.');
  }

  const decision = explainUpstreamUrl(target);
  if (!decision.ok) return sendError(res, decision.status, decision.code, decision.message);

  const attemptMs = boundedInteger(req.body?.upstreamTimeoutMs, UPSTREAM_ATTEMPT_DEFAULT_MS, UPSTREAM_ATTEMPT_MIN_MS, UPSTREAM_ATTEMPT_MAX_MS);
  const budgetMs = boundedInteger(req.body?.totalBudgetMs, Math.min(GATEWAY_BUDGET_MAX_MS, attemptMs * 2 + 1000), 1000, GATEWAY_BUDGET_MAX_MS);
  const deadline = createDeadline(budgetMs);

  const release = await semaphore.acquire(Math.min(2000, deadline.remaining()));
  if (!release) {
    return res.status(503).set('Retry-After', '1').set('Cache-Control', 'no-store').json({
      error: 'O serviço de consulta está ocupado. Tente novamente em instantes.',
      code: 'GATEWAY_BUSY'
    });
  }

  const startedAt = Date.now();
  try {
    const upstream = await getWithRetry(target.toString(), {
      timeoutMs: attemptMs,
      accept: safeAccept(req.body?.accept),
      deadline
    });
    const elapsedMs = Date.now() - startedAt;

    // A 2xx body that did not parse as JSON (e.g. an HTML maintenance page) is never forwarded as data.
    if (!isJsonContainer(upstream.data)) {
      logUpstream('upstream_error', { source: target.hostname, path: target.pathname, status: upstream.status, elapsedMs, code: 'UPSTREAM_INVALID_RESPONSE' });
      return sendError(res, 502, 'UPSTREAM_INVALID_RESPONSE', 'A fonte externa respondeu em formato inesperado.');
    }

    logUpstream('upstream_request', { source: target.hostname, path: target.pathname, status: upstream.status, elapsedMs });
    return res
      .status(upstream.status)
      .set('Content-Type', 'application/json; charset=utf-8')
      .set('Cache-Control', 'no-store')
      .json(upstream.data);
  } catch (error) {
    const failure = describeUpstreamFailure(error);
    logUpstream('upstream_error', {
      source: target.hostname,
      path: target.pathname,
      status: error.response?.status || null,
      elapsedMs: Date.now() - startedAt,
      code: failure.code
    });
    return sendError(res, failure.status, failure.code, failure.message, failure.extra);
  } finally {
    release();
  }
});

// API principal AcolheSUS; mantém /v1/proxy e /health do Data Gateway.
app.use(backendApp);

app.use((error, _req, res, _next) => {
  const status = Number(error.status || 500);
  res.status(status >= 400 && status <= 599 ? status : 500).json({
    error: status === 413 ? 'A requisição excedeu o tamanho permitido.' : 'Não foi possível processar a solicitação.',
    code: status === 413 ? 'GATEWAY_REQUEST_TOO_LARGE' : 'GATEWAY_REQUEST_FAILED'
  });
});

export default app;

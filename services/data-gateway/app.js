import express from 'express';
import axios from 'axios';
import rateLimit from 'express-rate-limit';
import { isAllowedUpstreamUrl, matchesBearerToken } from './security.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '8kb', strict: true }));
app.use(rateLimit({
  windowMs: 60000,
  limit: Number(process.env.DATA_GATEWAY_RATE_LIMIT || 300),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: req => req.path === '/health'
}));

const MAX_RESPONSE_BYTES = 20 * 1024 * 1024;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 12000;
const MAX_UPSTREAM_TIMEOUT_MS = 15000;

app.get('/health', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({
    status: 'ok',
    service: 'HealthData Brasil Data Gateway',
    capabilities: ['ministerio-da-saude', 'ibge'],
    time: new Date().toISOString()
  });
});

function authorize(req, res) {
  const expectedToken = String(process.env.RENDER_DATA_GATEWAY_TOKEN || '');
  if (!expectedToken) {
    res.status(503).json({ error: 'Data Gateway ainda não recebeu a credencial de serviço.', code: 'GATEWAY_NOT_CONFIGURED' });
    return false;
  }
  if (!matchesBearerToken(req.get('Authorization'), expectedToken)) {
    res.status(401).json({ error: 'Credencial do serviço inválida.', code: 'GATEWAY_UNAUTHORIZED' });
    return false;
  }
  return true;
}

function boundedTimeout(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_UPSTREAM_TIMEOUT_MS;
  return Math.min(MAX_UPSTREAM_TIMEOUT_MS, Math.max(1000, Math.trunc(parsed)));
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

async function getWithRetry(url, options) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await axios.get(url, {
        timeout: options.timeout,
        headers: {
          Accept: options.accept,
          'User-Agent': 'HealthData-Brasil-Data-Gateway/1.0'
        },
        maxContentLength: MAX_RESPONSE_BYTES,
        maxBodyLength: 2 * 1024 * 1024,
        maxRedirects: 0,
        validateStatus: status => status >= 200 && status < 300
      });
    } catch (error) {
      lastError = error;
      const status = error.response?.status;
      const retryable = !status || status === 408 || status === 425 || status === 429 || [500, 502, 503, 504].includes(status);
      if (!retryable || attempt === 1) break;
      const retryAfter = Number(error.response?.headers?.['retry-after']);
      const delay = Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 2000)
        : 300 * (2 ** attempt);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  throw lastError;
}

app.post('/v1/proxy', async (req, res) => {
  if (!authorize(req, res)) return;

  const targetValue = req.body?.url;
  if (typeof targetValue !== 'string' || targetValue.length > 4096) {
    return res.status(400).json({ error: 'Informe uma URL de origem válida.', code: 'GATEWAY_INVALID_URL' });
  }

  let target;
  try {
    target = new URL(targetValue);
  } catch {
    return res.status(400).json({ error: 'A URL de origem é inválida.', code: 'GATEWAY_INVALID_URL' });
  }
  if (!isAllowedUpstreamUrl(target)) {
    return res.status(403).json({ error: 'A origem ou o caminho solicitado não está autorizado.', code: 'GATEWAY_UPSTREAM_NOT_ALLOWED' });
  }

  const startedAt = Date.now();
  try {
    const upstream = await getWithRetry(target.toString(), {
      timeout: boundedTimeout(req.body?.upstreamTimeoutMs),
      accept: safeAccept(req.body?.accept)
    });
    if (process.env.LOG_UPSTREAM_REQUESTS === 'true') {
      console.info(JSON.stringify({
        event: 'upstream_request',
        source: target.hostname,
        path: target.pathname,
        status: upstream.status,
        elapsedMs: Date.now() - startedAt
      }));
    }
    return res
      .status(upstream.status)
      .set('Content-Type', upstream.headers['content-type'] || 'application/json')
      .set('Cache-Control', 'no-store')
      .send(upstream.data);
  } catch (error) {
    const upstreamStatus = Number(error.response?.status);
    if (process.env.LOG_UPSTREAM_REQUESTS === 'true') {
      console.warn(JSON.stringify({
        event: 'upstream_error',
        source: target.hostname,
        path: target.pathname,
        status: upstreamStatus || null,
        elapsedMs: Date.now() - startedAt,
        code: error.code || 'UPSTREAM_ERROR'
      }));
    }

    if (Number.isInteger(upstreamStatus) && upstreamStatus >= 400 && upstreamStatus <= 599) {
      return res
        .status(upstreamStatus)
        .set('Content-Type', error.response.headers?.['content-type'] || 'application/json')
        .set('Cache-Control', 'no-store')
        .send(error.response.data);
    }
    return res.status(502).json({
      error: 'A fonte externa não respondeu ao Data Gateway.',
      code: 'UPSTREAM_UNAVAILABLE'
    });
  }
});

app.use((error, _req, res, _next) => {
  const status = Number(error.status || 500);
  res.status(status >= 400 && status <= 599 ? status : 500).json({
    error: status === 413 ? 'A requisição excedeu o tamanho permitido.' : 'Não foi possível processar a solicitação.',
    code: status === 413 ? 'GATEWAY_REQUEST_TOO_LARGE' : 'GATEWAY_REQUEST_FAILED'
  });
});

export default app;

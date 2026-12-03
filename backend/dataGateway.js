import {
  BACKEND_REQUEST_BUDGET_MS,
  UPSTREAM_ATTEMPT_DEFAULT_MS,
  UPSTREAM_ATTEMPT_MIN_MS,
  UPSTREAM_ATTEMPT_MAX_MS,
  GATEWAY_CALL_DEFAULT_MS,
  GATEWAY_CALL_MIN_MS,
  GATEWAY_CALL_MAX_MS,
  GATEWAY_BUDGET_MARGIN_MS,
  MIN_ATTEMPT_MS
} from '../shared/timeouts.js';
import { createDeadline, deadlineExceededError } from './deadline.js';

const MAX_RESPONSE_BYTES = 20 * 1024 * 1024;
const GATEWAY_REQUEST_MAX_BYTES = 8192;

// The HTTP client is loaded lazily so modules that only need configuration logic can be
// imported (and tested) without installing it. Tests may inject a transport.
let transportOverride = null;
let defaultTransport = null;

export function setDataGatewayTransport(transport) {
  transportOverride = transport;
}

async function getTransport() {
  if (transportOverride) return transportOverride;
  if (!defaultTransport) {
    const { default: axios } = await import('axios');
    defaultTransport = {
      get: (url, config) => axios.get(url, config),
      post: (url, body, config) => axios.post(url, body, config)
    };
  }
  return defaultTransport;
}

function boundedInteger(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

export function isProductionRuntime(env = process.env) {
  return env.NODE_ENV === 'production';
}

// Explicit, documented opt-in. Off by default so production can never silently bypass the gateway.
export function allowsDirectUpstream(env = process.env) {
  return String(env.HEALTH_ALLOW_DIRECT_UPSTREAM || '').trim().toLowerCase() === 'true';
}

export function getDataGatewayStatus(env = process.env) {
  const url = String(env.RENDER_DATA_GATEWAY_URL || '').trim();
  const token = String(env.RENDER_DATA_GATEWAY_TOKEN || '').trim();

  if (!url && !token) {
    if (isProductionRuntime(env) && !allowsDirectUpstream(env)) {
      return {
        mode: 'blocked',
        configured: false,
        message: 'Render Data Gateway não configurado em produção. Consultas externas estão bloqueadas (fail-closed) até a configuração ser concluída.'
      };
    }
    return { mode: 'direct', configured: false, message: 'Render Data Gateway ainda não configurado; usando consumo direto temporário (fora de produção ou com HEALTH_ALLOW_DIRECT_UPSTREAM=true).' };
  }
  if (url && token) {
    return { mode: 'render', configured: true, message: 'Consultas externas direcionadas ao Render Data Gateway.' };
  }
  return { mode: 'misconfigured', configured: false, message: 'Configure URL e token do Render Data Gateway em conjunto.' };
}

// Effective Vercel->gateway call timeout before the request deadline is applied.
export function gatewayCallTimeoutMs(env = process.env) {
  return boundedInteger(env.RENDER_DATA_GATEWAY_TIMEOUT_MS, GATEWAY_CALL_DEFAULT_MS, GATEWAY_CALL_MIN_MS, GATEWAY_CALL_MAX_MS);
}

function resolveGatewaySettings(env = process.env) {
  const status = getDataGatewayStatus(env);
  if (status.mode === 'misconfigured') {
    throw Object.assign(new Error('Configuração incompleta do Render Data Gateway: URL e token são obrigatórios juntos.'), {
      code: 'DATA_GATEWAY_MISCONFIGURED'
    });
  }
  if (status.mode === 'blocked') {
    throw Object.assign(new Error(status.message), { code: 'DATA_GATEWAY_NOT_CONFIGURED' });
  }
  if (status.mode === 'direct') return null;

  let base;
  try {
    base = new URL(String(env.RENDER_DATA_GATEWAY_URL).trim());
  } catch {
    throw Object.assign(new Error('RENDER_DATA_GATEWAY_URL não é uma URL válida.'), { code: 'DATA_GATEWAY_MISCONFIGURED' });
  }
  const localDevelopment = ['localhost', '127.0.0.1'].includes(base.hostname) && env.NODE_ENV !== 'production';
  if ((!localDevelopment && base.protocol !== 'https:') || base.username || base.password || base.search || base.hash || (base.pathname !== '/' && base.pathname !== '')) {
    throw Object.assign(new Error('RENDER_DATA_GATEWAY_URL deve ser a URL HTTPS base do serviço, sem credenciais, caminho ou parâmetros.'), {
      code: 'DATA_GATEWAY_MISCONFIGURED'
    });
  }
  return {
    proxyUrl: new URL('/v1/proxy', base).toString(),
    token: String(env.RENDER_DATA_GATEWAY_TOKEN).trim()
  };
}

// Marks failures from the gateway hop so classification never confuses them with source errors.
function markGatewayFailure(error) {
  error.upstream = true;
  error.gateway = true;
  if (error.response) {
    error.gatewayStatus = error.response.status;
    error.gatewayBody = error.response.data && typeof error.response.data === 'object' ? error.response.data : {};
  } else {
    error.gatewayTransport = true;
    error.timeout = ['ECONNABORTED', 'ETIMEDOUT'].includes(error.code);
  }
  return error;
}

function markDirectFailure(error) {
  error.upstream = true;
  return error;
}

/**
 * Requests an external DEMAS/IBGE JSON resource. All attempts and the gateway call share
 * `options.deadline`, so the total time never exceeds the request budget.
 */
export async function requestExternalJson(url, options = {}, env = process.env) {
  const { deadline: providedDeadline, ...requestOptions } = options;
  const deadline = providedDeadline ?? createDeadline(BACKEND_REQUEST_BUDGET_MS);
  const settings = resolveGatewaySettings(env);
  const remaining = deadline.remaining();
  if (remaining < MIN_ATTEMPT_MS) throw markDirectFailure(deadlineExceededError());

  const transport = await getTransport();
  const attemptTimeoutMs = boundedInteger(requestOptions.timeout, UPSTREAM_ATTEMPT_DEFAULT_MS, UPSTREAM_ATTEMPT_MIN_MS, UPSTREAM_ATTEMPT_MAX_MS);

  if (!settings) {
    const { timeout: _ignored, ...directOptions } = requestOptions;
    try {
      return await transport.get(String(url), { ...directOptions, timeout: Math.min(attemptTimeoutMs, remaining) });
    } catch (error) {
      throw markDirectFailure(error);
    }
  }

  const accept = String(requestOptions.headers?.Accept || requestOptions.headers?.accept || 'application/json').slice(0, 180);
  if (/[\r\n]/.test(accept)) {
    throw Object.assign(new Error('Cabeçalho Accept inválido para o Data Gateway.'), { code: 'DATA_GATEWAY_INVALID_REQUEST' });
  }

  // The gateway call may wait for a Render cold start, but never beyond the caller's remaining budget.
  const gatewayCallMs = Math.min(gatewayCallTimeoutMs(env), remaining);
  // The gateway gets less time than the caller, so it gives up before the caller's own timer fires.
  const totalBudgetMs = Math.max(MIN_ATTEMPT_MS, remaining - GATEWAY_BUDGET_MARGIN_MS);

  try {
    return await transport.post(settings.proxyUrl, {
      url: String(url),
      upstreamTimeoutMs: Math.min(attemptTimeoutMs, remaining),
      totalBudgetMs,
      accept
    }, {
      timeout: gatewayCallMs,
      headers: {
        Authorization: `Bearer ${settings.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      maxContentLength: requestOptions.maxContentLength || MAX_RESPONSE_BYTES,
      maxBodyLength: GATEWAY_REQUEST_MAX_BYTES,
      validateStatus: requestOptions.validateStatus || (status => status >= 200 && status < 300)
    });
  } catch (error) {
    throw markGatewayFailure(error);
  }
}

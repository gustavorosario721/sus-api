import axios from 'axios';

const MAX_UPSTREAM_TIMEOUT_MS = 15000;
const DEFAULT_GATEWAY_TIMEOUT_MS = 90000;
const MAX_GATEWAY_TIMEOUT_MS = 120000;
const MAX_RESPONSE_BYTES = 20 * 1024 * 1024;

function boundedInteger(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}

export function getDataGatewayStatus(env = process.env) {
  const url = String(env.RENDER_DATA_GATEWAY_URL || '').trim();
  const token = String(env.RENDER_DATA_GATEWAY_TOKEN || '').trim();

  if (!url && !token) {
    return { mode: 'direct', configured: false, message: 'Render Data Gateway ainda não configurado; usando consumo direto temporário.' };
  }
  if (url && token) {
    return { mode: 'render', configured: true, message: 'Consultas externas direcionadas ao Render Data Gateway.' };
  }
  return { mode: 'misconfigured', configured: false, message: 'Configure URL e token do Render Data Gateway em conjunto.' };
}

function resolveGatewaySettings(env = process.env) {
  const status = getDataGatewayStatus(env);
  if (status.mode === 'misconfigured') {
    throw Object.assign(new Error('Configuração incompleta do Render Data Gateway: URL e token são obrigatórios juntos.'), {
      code: 'DATA_GATEWAY_MISCONFIGURED'
    });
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

export async function requestExternalJson(url, options = {}) {
  const settings = resolveGatewaySettings();
  if (!settings) {
    return axios.get(url, options);
  }

  const upstreamTimeoutMs = boundedInteger(options.timeout, 12000, 1000, MAX_UPSTREAM_TIMEOUT_MS);
  const gatewayTimeoutMs = boundedInteger(
    process.env.RENDER_DATA_GATEWAY_TIMEOUT_MS,
    DEFAULT_GATEWAY_TIMEOUT_MS,
    10000,
    MAX_GATEWAY_TIMEOUT_MS
  );
  const accept = String(options.headers?.Accept || options.headers?.accept || 'application/json').slice(0, 180);
  if (/[\r\n]/.test(accept)) {
    throw Object.assign(new Error('Cabeçalho Accept inválido para o Data Gateway.'), { code: 'DATA_GATEWAY_INVALID_REQUEST' });
  }

  return axios.post(settings.proxyUrl, {
    url: String(url),
    upstreamTimeoutMs,
    accept
  }, {
    timeout: gatewayTimeoutMs,
    headers: {
      Authorization: `Bearer ${settings.token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    maxContentLength: options.maxContentLength || MAX_RESPONSE_BYTES,
    maxBodyLength: 8192,
    validateStatus: options.validateStatus || (status => status >= 200 && status < 300)
  });
}

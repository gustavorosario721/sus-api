// Classifies failures from the Vercel->gateway hop and from direct upstream calls.
// Each kind carries its own internal code, HTTP status, and whether it belongs to the
// external source (DEMAS/IBGE) or to the platform's own gateway. Gateway kinds must
// never be presented to users as restrictions imposed by the source.

const KINDS = {
  invalid_filter: { code: 'UPSTREAM_INVALID_FILTER', status: 422, scope: 'source' },
  too_large: { code: 'UPSTREAM_RESPONSE_TOO_LARGE', status: 502, scope: 'source' },
  rate_limit: { code: 'UPSTREAM_RATE_LIMIT', status: 503, scope: 'source' },
  restricted: { code: 'UPSTREAM_RESTRICTED', status: 503, scope: 'source' },
  timeout: { code: 'UPSTREAM_TIMEOUT', status: 502, scope: 'source' },
  connection: { code: 'UPSTREAM_CONNECTION_ERROR', status: 502, scope: 'source' },
  unavailable: { code: 'UPSTREAM_UNAVAILABLE', status: 502, scope: 'source' },
  invalid_response: { code: 'UPSTREAM_INVALID_RESPONSE', status: 502, scope: 'source' },
  gateway_config: { code: 'GATEWAY_CONFIGURATION_ERROR', status: 503, scope: 'gateway' },
  gateway_auth: { code: 'GATEWAY_AUTHENTICATION_FAILED', status: 503, scope: 'gateway' },
  gateway_request: { code: 'GATEWAY_REQUEST_REJECTED', status: 502, scope: 'gateway' },
  gateway_rate_limit: { code: 'GATEWAY_RATE_LIMITED', status: 503, scope: 'gateway' },
  gateway_busy: { code: 'GATEWAY_BUSY', status: 503, scope: 'gateway' },
  gateway_timeout: { code: 'GATEWAY_TIMEOUT', status: 504, scope: 'gateway' },
  gateway_unavailable: { code: 'GATEWAY_UNAVAILABLE', status: 503, scope: 'gateway' }
};

export const PUBLIC_MESSAGES = {
  invalid_filter: 'A fonte oficial recusou os filtros informados. Revise os campos e tente novamente.',
  too_large: 'A resposta da fonte oficial excedeu o tamanho suportado por esta consulta. Reduza o período ou aplique filtros mais específicos.',
  rate_limit: 'A fonte oficial recebeu muitas consultas. Aguarde um pouco antes de tentar novamente.',
  restricted: 'A fonte oficial restringiu temporariamente o acesso a este conjunto de dados.',
  timeout: 'A fonte oficial excedeu o tempo de resposta. Tente novamente em instantes; seus filtros foram mantidos.',
  connection: 'Não foi possível estabelecer conexão com a fonte oficial. Tente novamente em instantes.',
  unavailable: 'A fonte oficial está temporariamente indisponível. Tente novamente em instantes.',
  invalid_response: 'A fonte oficial retornou uma resposta em formato inesperado. Os dados não foram atualizados.',
  gateway_config: 'O serviço intermediário de consulta não está configurado corretamente. Informe o administrador da plataforma.',
  gateway_auth: 'O serviço intermediário de consulta recusou a credencial configurada. Informe o administrador da plataforma.',
  gateway_request: 'O serviço intermediário recusou a requisição montada pela plataforma. Informe o administrador da plataforma.',
  gateway_rate_limit: 'O serviço intermediário de consulta recebeu muitas requisições. Aguarde alguns instantes e tente novamente.',
  gateway_busy: 'O serviço intermediário de consulta está ocupado. Tente novamente em instantes.',
  gateway_timeout: 'O serviço intermediário de consulta demorou a responder, possivelmente por estar sendo reativado. Tente novamente em instantes; seus filtros foram mantidos.',
  gateway_unavailable: 'O serviço intermediário de consulta está temporariamente indisponível. Tente novamente em instantes.'
};

const TIMEOUT_CODES = ['ECONNABORTED', 'ETIMEDOUT'];

function describe(kind) {
  const entry = KINDS[kind];
  return { code: entry.code, status: entry.status, kind };
}

function messageOf(error) {
  return String(error?.message || '');
}

export function isTooLargeError(error) {
  return error?.response?.status === 413
    || error?.code === 'ERR_FR_MAX_BODY_LENGTH_EXCEEDED'
    || /maxContentLength size of/i.test(messageOf(error));
}

function classifySourceStatus(status) {
  if (status === 413) return describe('too_large');
  if (status === 400) return describe('invalid_filter');
  if (status === 429) return describe('rate_limit');
  if (status === 401 || status === 403) return describe('restricted');
  return describe('unavailable');
}

function classifyGatewayFailure(error) {
  if (isTooLargeError(error)) return describe('too_large');
  if (!error.response) {
    return describe(error.timeout || TIMEOUT_CODES.includes(error.code) ? 'gateway_timeout' : 'gateway_unavailable');
  }
  const body = error.gatewayBody || error.response.data || {};
  switch (body.code) {
    case 'GATEWAY_NOT_CONFIGURED': return describe('gateway_config');
    case 'GATEWAY_UNAUTHORIZED': return describe('gateway_auth');
    case 'GATEWAY_UPSTREAM_NOT_ALLOWED':
    case 'GATEWAY_INVALID_URL':
    case 'GATEWAY_QUERY_NOT_ALLOWED':
    case 'GATEWAY_REQUEST_TOO_LARGE':
      return describe('gateway_request');
    case 'GATEWAY_RATE_LIMITED': return describe('gateway_rate_limit');
    case 'GATEWAY_BUSY': return describe('gateway_busy');
    case 'UPSTREAM_HTTP_ERROR': return classifySourceStatus(Number(body.upstreamStatus));
    case 'UPSTREAM_TIMEOUT': return describe('timeout');
    case 'UPSTREAM_CONNECTION_ERROR': return describe('connection');
    case 'UPSTREAM_UNAVAILABLE': return describe('unavailable');
    case 'UPSTREAM_INVALID_RESPONSE': return describe('invalid_response');
    case 'UPSTREAM_RESPONSE_TOO_LARGE': return describe('too_large');
    default:
      if (error.response.status === 401) return describe('gateway_auth');
      if (error.response.status === 429) return describe('gateway_rate_limit');
      return describe('gateway_unavailable');
  }
}

export function classifyUpstreamError(error) {
  if (error?.gateway) return classifyGatewayFailure(error);
  if (error?.code === 'DATA_GATEWAY_MISCONFIGURED' || error?.code === 'DATA_GATEWAY_NOT_CONFIGURED') {
    return describe('gateway_config');
  }
  if (error?.code === 'DATA_GATEWAY_INVALID_REQUEST') return describe('gateway_request');
  if (error?.invalidResponse || error?.code === 'UPSTREAM_INVALID_RESPONSE') return describe('invalid_response');
  if (isTooLargeError(error)) return describe('too_large');
  const status = error?.response?.status;
  if (status === 400) return describe('invalid_filter');
  if (status === 429) return describe('rate_limit');
  if (status === 401 || status === 403) return describe('restricted');
  if (TIMEOUT_CODES.includes(error?.code)) return describe('timeout');
  if (!status) return describe('connection');
  return describe('unavailable');
}

// True when an error originated in an outbound call (direct or via the gateway).
export function isUpstreamFailure(error) {
  if (!error || typeof error !== 'object') return false;
  if (error.upstream || error.gateway || error.response || error.invalidResponse || error.deadlineExceeded) return true;
  return typeof error.code === 'string' && /^(E[A-Z]+|UPSTREAM_|DATA_GATEWAY_|GATEWAY_)/.test(error.code);
}

// Converts any failure into the client-facing error the Express handler renders.
// Internal errors are returned unchanged so they keep their generic 500 handling.
export function toClientError(error) {
  if (error?.publicMessage && error?.status) return error;
  if (!isUpstreamFailure(error)) return error;
  const classification = classifyUpstreamError(error);
  const { kind, status, code } = classification;
  const scope = KINDS[kind].scope;
  const isSource = scope === 'source';
  // Through the gateway the real source status is reported in the body, not in the gateway's own HTTP status.
  const upstreamStatus = isSource
    ? (error.gateway ? error.gatewayBody?.upstreamStatus : error.response?.status)
    : undefined;
  const accessStatus = isSource && kind === 'restricted' ? 'restricted'
    : isSource && kind === 'rate_limit' ? 'limited'
      : isSource && kind === 'unavailable' ? 'unavailable'
        : undefined;
  const publicMessage = PUBLIC_MESSAGES[kind];
  return Object.assign(new Error(publicMessage), {
    status, code, kind, scope, publicMessage, upstreamStatus, accessStatus
  });
}

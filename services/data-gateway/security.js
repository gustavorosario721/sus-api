import { timingSafeEqual } from 'node:crypto';
import { RESOURCES } from '../../backend/resources.js';
import { IBGE_UFS } from '../../backend/ibge.js';

const UF_CODES = new Set(IBGE_UFS.map(state => String(state.id)));
const UF_SIGLAS = new Set(IBGE_UFS.map(state => String(state.sigla).toUpperCase()));
const QUERY_KEY_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
const MAX_QUERY_PARAMS = 40;
const MAX_QUERY_VALUE_LENGTH = 500;
const MINISTRY_HOST = 'apidadosabertos.saude.gov.br';
const IBGE_HOST = 'servicodados.ibge.gov.br';

const OK = Object.freeze({ ok: true });
const PATH_DENIED = Object.freeze({ ok: false, status: 403, code: 'GATEWAY_UPSTREAM_NOT_ALLOWED', message: 'A origem ou o caminho solicitado não está autorizado.' });
const QUERY_DENIED = Object.freeze({ ok: false, status: 400, code: 'GATEWAY_QUERY_NOT_ALLOWED', message: 'Parâmetros de consulta não permitidos para este endpoint.' });
const INVALID_URL = Object.freeze({ ok: false, status: 400, code: 'GATEWAY_INVALID_URL', message: 'A URL de origem é inválida.' });

// ---------------------------------------------------------------------------
// Endpoint-specific query policy.
//
// Strict allowlists are used only where the repository documents the contract:
// - arboviroses: keys and value formats derived from docs/INTEGRACOES-DEMAS-IBGE.md
//   and backend/ministry.js (nu_ano, id_municip, pagination, sg_uf);
// - operations documented as having no query parameters (tipos de unidade, CNES lookup);
// - IBGE: the three parameter values the backend actually sends.
// Other DEMAS operations take parameters from the live Swagger at runtime, and the
// backend already validates them against that Swagger. For those, the gateway only
// checks syntax and size. This residual surface is documented, not invented.
// ---------------------------------------------------------------------------

const isIntegerInRange = (value, min, max) => {
  if (!/^\d{1,7}$/.test(value)) return false;
  const number = Number(value);
  return number >= min && number <= max;
};

const ARBOVIRUS_QUERY = Object.freeze({
  nu_ano: value => /^\d{4}$/.test(value) && isIntegerInRange(value, 1900, 9999),
  id_municip: value => /^\d{7}$/.test(value),
  sg_uf: value => UF_SIGLAS.has(value.toUpperCase()),
  limit: value => isIntegerInRange(value, 1, 1000),
  offset: value => isIntegerInRange(value, 0, 100000),
  pagina: value => isIntegerInRange(value, 1, 100000)
});

const IBGE_QUERY = Object.freeze({
  intrarregiao: value => value === 'UF' || value === 'municipio',
  formato: value => value === 'application/vnd.geo+json',
  qualidade: value => value === 'minima'
});

function matchesResourcePath(pathname, template) {
  const actual = pathname.split('/').filter(Boolean);
  const expected = template.split('/').filter(Boolean);
  if (actual.length !== expected.length) return false;

  return expected.every((segment, index) => {
    if (segment.startsWith('{') && segment.endsWith('}')) {
      return /^\d{1,20}$/.test(actual[index]);
    }
    return actual[index] === segment;
  });
}

function isAllowedMinistryPath(pathname) {
  if (pathname === '/static/swagger.json') return true;
  return Object.values(RESOURCES).some(resource => matchesResourcePath(pathname, resource.path));
}

const ARBOVIRUS_TEMPLATES = Object.values(RESOURCES)
  .filter(resource => resource.profile === 'arbovirus')
  .map(resource => resource.path);

// Documented as having no query parameters in docs/INTEGRACOES-DEMAS-IBGE.md.
const NO_QUERY_TEMPLATES = [RESOURCES.tiposUnidade.path, RESOURCES.cnesLookup.path];

function ministryQueryRules(pathname) {
  if (ARBOVIRUS_TEMPLATES.some(template => matchesResourcePath(pathname, template))) return { keys: ARBOVIRUS_QUERY };
  if (NO_QUERY_TEMPLATES.some(template => matchesResourcePath(pathname, template))) return { keys: {} };
  return { keys: null };
}

function isAllowedIbgePath(pathname) {
  if (pathname === '/api/v3/malhas/paises/BR') return true;

  const stateMesh = pathname.match(/^\/api\/v3\/malhas\/estados\/(\d{2})$/);
  if (stateMesh) return UF_CODES.has(stateMesh[1]);

  const municipalMesh = pathname.match(/^\/api\/v3\/malhas\/municipios\/(\d{7})$/);
  if (municipalMesh) return UF_CODES.has(municipalMesh[1].slice(0, 2));

  const localityList = pathname.match(/^\/api\/v1\/localidades\/estados\/(\d{2})\/municipios$/);
  if (localityList) return UF_CODES.has(localityList[1]);

  return false;
}

function queryAllowed(url, rules) {
  const entries = [...url.searchParams.entries()];
  if (entries.length > MAX_QUERY_PARAMS) return false;
  return entries.every(([key, value]) => {
    if (!QUERY_KEY_PATTERN.test(key) || value.length > MAX_QUERY_VALUE_LENGTH) return false;
    if (!rules.keys) return true;
    if (!Object.hasOwn(rules.keys, key)) return false;
    return rules.keys[key](value);
  });
}

/**
 * Explains whether a URL may be fetched through the gateway. Returns { ok: true } or a
 * denial with an HTTP status and a stable code, so the caller can respond precisely.
 */
export function explainUpstreamUrl(value) {
  let url;
  try {
    url = value instanceof URL ? value : new URL(String(value));
  } catch {
    return INVALID_URL;
  }

  if (
    url.protocol !== 'https:' ||
    ![MINISTRY_HOST, IBGE_HOST].includes(url.hostname) ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    url.hash ||
    url.href.length > 4096
  ) return PATH_DENIED;

  if (url.hostname === MINISTRY_HOST) {
    if (!isAllowedMinistryPath(url.pathname)) return PATH_DENIED;
    return queryAllowed(url, ministryQueryRules(url.pathname)) ? OK : QUERY_DENIED;
  }

  if (!isAllowedIbgePath(url.pathname)) return PATH_DENIED;
  return queryAllowed(url, { keys: IBGE_QUERY }) ? OK : QUERY_DENIED;
}

export function isAllowedUpstreamUrl(value) {
  return explainUpstreamUrl(value).ok;
}

export function matchesBearerToken(authorization, expectedToken) {
  if (!expectedToken || typeof authorization !== 'string') return false;
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;

  const expected = Buffer.from(String(expectedToken));
  const provided = Buffer.from(match[1]);
  if (expected.length !== provided.length) return false;
  return timingSafeEqual(expected, provided);
}

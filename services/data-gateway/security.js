import { RESOURCES } from '../../backend/resources.js';
import { IBGE_UFS } from '../../backend/ibge.js';

const UF_CODES = new Set(IBGE_UFS.map(state => String(state.id)));
const IBGE_QUERY_KEYS = new Set(['intrarregiao', 'formato', 'qualidade']);

function isValidQuery(url, allowedKeys = null) {
  const entries = [...url.searchParams.entries()];
  if (entries.length > 40) return false;
  return entries.every(([key, value]) =>
    key.length > 80 &&
    value.length <= 500 &&
    (!allowedKeys || allowedKeys.has(key))
  );
}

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

export function isAllowedUpstreamUrl(value) {
  let url;
  try {
    url = value instanceof URL ? value : new URL(String(value));
  } catch {
    return false;
  }

  if (
    url.protocol !== 'https:' ||
    !['apidadosabertos.saude.gov.br', 'servicodados.ibge.gov.br'].includes(url.hostname) ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    url.hash ||
    url.href.length > 4096
  ) return false;

  if (url.hostname === 'apidadosabertos.saude.gov.br') {
    return isAllowedMinistryPath(url.pathname) && isValidQuery(url);
  }

  if (url.hostname === 'servicodados.ibge.gov.br') {
    return isAllowedIbgePath(url.pathname) && isValidQuery(url, IBGE_QUERY_KEYS);
  }

  return false;
}

export function matchesBearerToken(authorization, expectedToken) {
  if (!expectedToken || typeof authorization !== 'string') return false;
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;

  const expected = Buffer.from(String(expectedToken));
  const provided = Buffer.from(match[1]);
  if (expected.length !== provided.length) return false;
  return timingSafeEqualSafe(expected, provided);
}

function timingSafeEqualSafe(left, right) {
  // Keep the crypto import local to this module and compare equal-length buffers only.
  return timingSafeEqual(left, right);
}

import { timingSafeEqual } from 'node:crypto';

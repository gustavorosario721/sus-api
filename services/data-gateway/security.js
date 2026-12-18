import { timingSafeEqual } from 'node:crypto';
import { IBGE_UFS } from '../../backend/ibge.js';

const UF_CODES = new Set(IBGE_UFS.map(state => String(state.id)));
const IBGE_HOST = 'servicodados.ibge.gov.br';
const OK = Object.freeze({ ok: true });
const PATH_DENIED = Object.freeze({ ok: false, status: 403, code: 'GATEWAY_UPSTREAM_NOT_ALLOWED', message: 'A origem ou o caminho solicitado não está autorizado.' });
const QUERY_DENIED = Object.freeze({ ok: false, status: 400, code: 'GATEWAY_QUERY_NOT_ALLOWED', message: 'Parâmetros de consulta não permitidos para este endpoint.' });
const INVALID_URL = Object.freeze({ ok: false, status: 400, code: 'GATEWAY_INVALID_URL', message: 'A URL de origem é inválida.' });
const IBGE_QUERY = Object.freeze({
  intrarregiao: value => value === 'UF' || value === 'municipio',
  formato: value => value === 'application/vnd.geo+json',
  qualidade: value => value === 'minima',
  nome: value => value.length >= 2 && value.length <= 80,
  orderBy: value => value === 'nome'
});

function isAllowedIbgePath(pathname) {
  if (pathname === '/api/v3/malhas/paises/BR') return true;
  const stateMesh = pathname.match(/^\\/api\\/v3\\/malhas\\/estados\\/(\\d{2})$/);
  if (stateMesh) return UF_CODES.has(stateMesh[1]);
  const municipalMesh = pathname.match(/^\\/api\\/v3\\/malhas\\/municipios\\/(\\d{7})$/);
  if (municipalMesh) return UF_CODES.has(municipalMesh[1].slice(0, 2));
  const localityList = pathname.match(/^\\/api\\/v1\\/localidades\\/estados\\/(\\d{2})\\/municipios$/);
  if (localityList) return UF_CODES.has(localityList[1]);
  if (pathname === '/api/v1/localidades/municipios') return true;
  if (/^\\/api\\/v1\\/localidades\\/municipios\\/\\d{7}$/.test(pathname)) return true;
  return false;
}

export function explainUpstreamUrl(value) {
  let url;
  try { url = value instanceof URL ? value : new URL(String(value)); }
  catch { return INVALID_URL; }
  if (url.protocol !== 'https:' || url.hostname !== IBGE_HOST || url.username || url.password || (url.port && url.port !== '443') || url.hash || url.href.length > 4096) return PATH_DENIED;
  if (!isAllowedIbgePath(url.pathname)) return PATH_DENIED;
  const entries = [...url.searchParams.entries()];
  if (entries.length > 40 || entries.some(([key, item]) => !Object.hasOwn(IBGE_QUERY, key) || item.length > 500 || !IBGE_QUERY[key](item))) return QUERY_DENIED;
  return OK;
}

export function isAllowedUpstreamUrl(value) { return explainUpstreamUrl(value).ok; }

export function matchesBearerToken(authorization, expectedToken) {
  if (!expectedToken || typeof authorization !== 'string') return false;
  const match = authorization.match(/^Bearer\\s+(.+)$/i);
  if (!match) return false;
  const expected = Buffer.from(String(expectedToken));
  const provided = Buffer.from(match[1]);
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

import { CLIENT_REQUEST_TIMEOUT_MS } from '../../shared/timeouts.js';

const API_BASE = import.meta.env?.VITE_API_BASE_URL || '/api';

// A client-side timeout gets a stable code. A caller's own cancellation (AbortError) is
// passed through unchanged, so callers can keep ignoring it.
export function requestFailure(error, { timedOut }) {
  if (!timedOut) return error;
  return Object.assign(new Error('A consulta demorou mais do que o esperado. Tente novamente em instantes; os filtros foram mantidos.'), {
    code: 'CLIENT_TIMEOUT',
    status: 504
  });
}

async function request(path, options = {}) {
  const timeoutSignal = AbortSignal.timeout(CLIENT_REQUEST_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: { Accept: 'application/json', ...(options.headers || {}) },
      signal
    });
  } catch (error) {
    throw requestFailure(error, { timedOut: timeoutSignal.aborted && !options.signal?.aborted });
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || `Erro HTTP ${response.status}`);
    error.status = response.status;
    error.detail = body.detail;
    error.accessStatus = body.accessStatus;
    error.upstreamStatus = body.upstreamStatus;
    error.supportedParameters = body.supportedParameters;
    error.code = body.code || 'REQUEST_FAILED';
    error.hint = body.hint;
    throw error;
  }
  return body;
}

export const getHealth = () => request('/health');
export const getSources = () => request('/sources');
export const getSourceStatus = () => request('/sources/status');
export const getResourceSchema = id => request(`/sources/${encodeURIComponent(id)}/schema`);
export const getResourceData = (id, params = {}, options = {}) => {
  const search = new URLSearchParams(params);
  return request(`/data/${encodeURIComponent(id)}${search.size ? `?${search.toString()}` : ''}`, options);
};
export const getInfographicData = (id, params = {}, options = {}) => {
  const search = new URLSearchParams(params);
  if (options.refresh === true) search.set('_refresh', '1');
  const { refresh: _refresh, ...requestOptions } = options;
  return request(`/infografico/${encodeURIComponent(id)}${search.size ? `?${search.toString()}` : ''}`, requestOptions);
};
export const getGeoStates = () => request('/geo/estados');
export const getGeoMunicipalities = codes => request(`/geo/municipios?codigos=${encodeURIComponent(codes.join(','))}`);
export const getGeoStateMunicipalities = uf => request(`/geo/estados/${encodeURIComponent(uf)}/municipios`);
export const searchGeoPlaces = (term, options = {}) => request(`/geo/busca?q=${encodeURIComponent(term)}`, options);

export const getAnnualEpidemiology = (params = {}, options = {}) => {
  const search = new URLSearchParams(params);
  return request('/epidemiologia/anual' + (search.size ? '?' + search.toString() : ''), options);
};

export const getDengueAnnualEpidemiology = (params = {}, options = {}) => {
  const search = new URLSearchParams(params);
  return request('/epidemiologia/dengue' + (search.size ? '?' + search.toString() : ''), options);
};

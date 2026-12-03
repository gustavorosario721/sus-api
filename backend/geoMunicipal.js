import { IBGE_UFS } from './ibge.js';

export const IBGE_MALHAS_BASE = 'https://servicodados.ibge.gov.br/api/v3/malhas';
export const IBGE_LOCALIDADES_BASE = 'https://servicodados.ibge.gov.br/api/v1/localidades';

export function isValidUfCode(value) {
  return IBGE_UFS.some(state => state.id === String(value));
}

/** URL oficial das malhas municipais de uma UF (todos os municípios de uma vez). */
function withGeoJsonFormat(url) {
  const parsed = new URL(url);
  parsed.searchParams.set('formato', 'application/vnd.geo+json');
  parsed.searchParams.set('qualidade', 'minima');
  return parsed.toString();
}

export function municipalMeshUrl(ufCode) {
  const url = new URL(`${IBGE_MALHAS_BASE}/estados/${ufCode}`);
  url.searchParams.set('intrarregiao', 'municipio');
  return withGeoJsonFormat(url.toString());
}

export function municipalityMeshUrl(municipalityCode) {
  return withGeoJsonFormat(`${IBGE_MALHAS_BASE}/municipios/${municipalityCode}`);
}

/** URL oficial da lista de municípios com nomes, usada para completar as propriedades. */
export function municipalNamesUrl(ufCode) {
  return `${IBGE_LOCALIDADES_BASE}/estados/${ufCode}/municipios`;
}

/** Converte a lista de localidades do IBGE em mapa código → nome. */
export function namesFromLocalidades(list) {
  const names = new Map();
  if (!Array.isArray(list)) return names;
  for (const item of list) {
    const id = String(item?.id ?? '').replace(/\D/g, '');
    if (id.length === 7 && typeof item?.nome === 'string') names.set(id, item.nome);
  }
  return names;
}

/**
 * Normaliza a malha municipal: mantém apenas feições com código IBGE de 7 dígitos,
 * padroniza a propriedade codarea e completa o nome quando a malha não o informa.
 */
export function normalizeMunicipalityCollection(data, namesById = new Map()) {
  let features = [];
  if (data?.type === 'FeatureCollection' && Array.isArray(data.features)) features = data.features;
  else if (data?.type === 'Feature') features = [data];

  const normalizedByCode = new Map();
  for (const feature of features) {
    const properties = { ...(feature?.properties || {}) };
    const code = String(properties.codarea ?? properties.CD_MUN ?? properties.cd_mun ?? feature?.id ?? '').replace(/\D/g, '');
    if (!/^\d{7}$/.test(code)) continue;

    const geometry = feature?.geometry;
    if (!geometry || !['Polygon', 'MultiPolygon'].includes(geometry.type)
      || !Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0) continue;
    if (normalizedByCode.has(code)) continue;

    properties.codarea = code;
    if (!properties.nome && !properties.name && !properties.NM_MUN && namesById.has(code)) {
      properties.nome = namesById.get(code);
    }
    normalizedByCode.set(code, { type: 'Feature', id: code, geometry, properties });
  }
  return { type: 'FeatureCollection', features: [...normalizedByCode.values()] };
}

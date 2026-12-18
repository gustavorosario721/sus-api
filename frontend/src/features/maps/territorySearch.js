import { UF_TABLE } from '../../geo3d/territories.js';

export const REGION_NAMES = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];

const REGION_BY_UF = {
  AC: 'Norte', AP: 'Norte', AM: 'Norte', PA: 'Norte', RO: 'Norte', RR: 'Norte', TO: 'Norte',
  AL: 'Nordeste', BA: 'Nordeste', CE: 'Nordeste', MA: 'Nordeste', PB: 'Nordeste', PE: 'Nordeste', PI: 'Nordeste', RN: 'Nordeste', SE: 'Nordeste',
  DF: 'Centro-Oeste', GO: 'Centro-Oeste', MT: 'Centro-Oeste', MS: 'Centro-Oeste',
  ES: 'Sudeste', MG: 'Sudeste', RJ: 'Sudeste', SP: 'Sudeste',
  PR: 'Sul', RS: 'Sul', SC: 'Sul'
};

function normalize(value) {
  return String(value ?? '').trim().toLocaleLowerCase('pt-BR')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeRegion(value) {
  return normalize(value).replace(/[^a-z0-9]/g, '');
}

/** Retorna a região geográfica oficial da UF. Aceita sigla ou código IBGE. */
export function regionForUf(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  const state = UF_TABLE.find(item => item.sigla === raw || item.code === raw);
  return state ? REGION_BY_UF[state.sigla] || '' : '';
}

/** Localiza uma UF por nome completo, sigla ou código IBGE. Ignora acentos. */
export function findExactState(term) {
  const normalized = normalize(term);
  if (!normalized) return null;
  return UF_TABLE.find(item => normalize(item.sigla) === normalized
    || normalize(item.nome) === normalized
    || item.code === String(term ?? '').trim()) || null;
}

/** Sugere UFs após dois caracteres, priorizando sigla/código exatos para evitar colisões. */
export function matchStateSuggestions(term) {
  const normalized = normalize(term);
  if (normalized.length < 2) return [];

  const exact = UF_TABLE.filter(item => normalize(item.sigla) === normalized || item.code === normalized);
  const matches = exact.length
    ? exact
    : UF_TABLE.filter(item => normalize(item.nome).startsWith(normalized));

  return matches.map(item => ({
    code: item.code,
    name: item.nome,
    uf: item.sigla,
    ufName: item.nome,
    region: regionForUf(item.sigla),
    type: 'state'
  }));
}

/** Localiza uma região pelo nome, ignorando acentos e caixa. */
export function findExactRegion(term) {
  const normalized = normalizeRegion(term);
  return REGION_NAMES.find(region => normalizeRegion(region) === normalized) || null;
}

/** Sugere regiões para a busca textual do mapa. */
export function matchRegionSuggestions(term) {
  const normalized = normalizeRegion(term);
  if (normalized.length < 2) return [];
  return REGION_NAMES.filter(region => normalizeRegion(region).startsWith(normalized)).map(region => ({
    code: region,
    name: region,
    region,
    type: 'region'
  }));
}

/** Completa metadados de estado/região em um resultado municipal da API do IBGE. */
export function enrichMunicipalityResult(result = {}) {
  const code = String(result.code ?? '');
  const state = UF_TABLE.find(item => item.code === code.slice(0, 2));
  const uf = String(result.uf || state?.sigla || '').toUpperCase();
  return {
    ...result,
    code,
    type: 'municipality',
    uf,
    ufName: result.ufName || state?.nome || uf,
    region: regionForUf(uf)
  };
}

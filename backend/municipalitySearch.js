import { IBGE_UFS } from './ibge.js';

function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .trim()
    .replace(/\\s+/g, ' ');
}

/** Reduz respostas da API de Localidades a metadados mínimos para o autocomplete. */
export function municipalityEntriesFromLocalidades(list, fallbackState = null) {
  if (!Array.isArray(list)) return [];
  return list.map(item => {
    const code = String(item?.id ?? '').replace(/\\D/g, '');
    if (!/^\\d{7}$/.test(code) || !item?.nome) return null;

    const officialUf = item?.microrregiao?.mesorregiao?.UF
      || item?.['regiao-imediata']?.['regiao-intermediaria']?.UF;
    const state = IBGE_UFS.find(candidate => candidate.id === code.slice(0, 2));
    const uf = officialUf?.sigla || state?.sigla || fallbackState?.sigla || '';
    const ufName = officialUf?.nome || fallbackState?.nome || uf;

    return {
      code,
      name: String(item.nome).trim(),
      uf,
      ufName
    };
  }).filter(item => item && item.name && item.uf);
}

/** Faz busca local tolerante a acentos, sem diferenciar maiúsculas e minúsculas. */
export function filterMunicipalitySearchEntries(entries, term) {
  const normalizedTerm = normalizeSearchText(term);
  if (!normalizedTerm) return [];

  const unique = new Map();
  for (const entry of entries || []) {
    if (!entry?.code || !entry?.name) continue;
    const code = String(entry.code);
    if (!/^\\d{7}$/.test(code) || unique.has(code)) continue;
    const normalizedName = normalizeSearchText(entry.name);
    if (normalizedName.includes(normalizedTerm)) unique.set(code, { ...entry, code });
  }

  return [...unique.values()].sort((left, right) => {
    const leftName = normalizeSearchText(left.name);
    const rightName = normalizeSearchText(right.name);
    const leftRank = leftName.startsWith(normalizedTerm) ? 0 : 1;
    const rightRank = rightName.startsWith(normalizedTerm) ? 0 : 1;
    return leftRank - rightRank
      || left.name.localeCompare(right.name, 'pt-BR')
      || left.uf.localeCompare(right.uf, 'pt-BR');
  });
}

/** Detecta limite de tamanho tanto em consultas HTTP diretas quanto via Render Gateway. */
export function isTooLargeMunicipalityLookup(error) {
  const message = String(error?.message || '');
  return error?.response?.status === 413
    || error?.gatewayBody?.code === 'UPSTREAM_RESPONSE_TOO_LARGE'
    || error?.response?.data?.code === 'UPSTREAM_RESPONSE_TOO_LARGE'
    || error?.code === 'ERR_FR_MAX_BODY_LENGTH_EXCEEDED'
    || /maxContentLength size of/i.test(message);
}

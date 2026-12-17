import { UF_BY_CODE, ufAbbreviation } from '../../shared/geo.js';

export const IBGE_LOCALITIES_API = 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome';
export const IBGE_CROSSWALK_SOURCE = 'IBGE API de Localidades — códigos oficiais de municípios';
export const IBGE_CROSSWALK_VERSION = 'ibge-localidades-current-v1';

export function buildIbgeMunicipalityCrosswalk(municipalities) {
  if (!Array.isArray(municipalities)) throw new TypeError('A tabela oficial de municípios do IBGE deve ser uma lista.');
  const candidates = new Map();
  let invalidOfficialRows = 0;
  for (const municipality of municipalities) {
    const ibgeCode = String(municipality?.id ?? '').trim();
    if (!/^\d{7}$/.test(ibgeCode) || !UF_BY_CODE[ibgeCode.slice(0, 2)]) {
      invalidOfficialRows += 1;
      continue;
    }
    // SINAN stores the six-digit IBGE base code; the seventh IBGE digit is the check digit.
    const sourceCode = ibgeCode.slice(0, 6);
    const entries = candidates.get(sourceCode) || [];
    entries.push({ ibgeCode, ufCode: ibgeCode.slice(0, 2) });
    candidates.set(sourceCode, entries);
  }
  const crosswalk = new Map();
  let matched = 0;
  let ambiguous = 0;
  for (const [sourceCode, entries] of candidates) {
    if (entries.length !== 1) {
      crosswalk.set(sourceCode, { status: 'ambiguous' });
      ambiguous += 1;
    } else {
      crosswalk.set(sourceCode, { status: 'matched', ...entries[0] });
      matched += 1;
    }
  }
  return {
    crosswalk,
    stats: {
      officialRows: municipalities.length,
      validOfficialRows: municipalities.length - invalidOfficialRows,
      invalidOfficialRows,
      matchedCodes: matched,
      ambiguousCodes: ambiguous
    },
    source: IBGE_CROSSWALK_SOURCE,
    version: IBGE_CROSSWALK_VERSION
  };
}

export function resolveSinanMunicipalityCode(sourceCodeValue, sourceUfValue, crosswalk) {
  const sourceCode = String(sourceCodeValue ?? '').trim();
  if (!sourceCode) return { status: 'missing', sourceCode: null };
  if (!/^\d{6}$/.test(sourceCode)) return { status: 'invalid', sourceCode };
  if (!crosswalk) return { status: 'crosswalk_unavailable', sourceCode };
  const entry = crosswalk instanceof Map ? crosswalk.get(sourceCode) : crosswalk[sourceCode];
  if (!entry) return { status: 'unknown', sourceCode };
  if (entry.status === 'ambiguous') return { status: 'ambiguous', sourceCode };
  if (entry.status === 'discontinued') return { status: 'discontinued', sourceCode };
  if (entry.status !== 'matched' || !/^\d{7}$/.test(String(entry.ibgeCode ?? ''))
    || String(entry.ibgeCode).slice(0, 6) !== sourceCode
    || !UF_BY_CODE[String(entry.ibgeCode).slice(0, 2)]) {
    return { status: 'invalid_mapping', sourceCode };
  }
  const hasSourceUf = sourceUfValue !== null && sourceUfValue !== undefined && String(sourceUfValue).trim() !== '';
  const sourceUf = hasSourceUf ? ufAbbreviation(sourceUfValue) : null;
  const mappedUfCode = String(entry.ibgeCode).slice(0, 2);
  if (hasSourceUf && !sourceUf) return { status: 'invalid_uf', sourceCode };
  if (sourceUf && UF_BY_CODE[mappedUfCode] !== sourceUf) {
    return { status: 'uf_mismatch', sourceCode, ibgeCode: String(entry.ibgeCode) };
  }
  return { status: 'matched', sourceCode, ibgeCode: String(entry.ibgeCode), ufCode: mappedUfCode };
}

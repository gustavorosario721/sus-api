import { UF_CODE_BY_SIGLA } from './territories.js';

/**
 * Lê um campo de uma linha tolerando variações de caixa, como nas respostas
 * da API de Dados Abertos. Mantém a mesma ordem de preferência do explorador.
 */
export function getField(row, candidates) {
  if (!row || typeof row !== 'object') return undefined;
  const entries = Object.entries(row);
  for (const wanted of candidates) {
    const exact = row[wanted];
    if (exact !== undefined && exact !== null && exact !== '') return exact;
    const found = entries.find(([key]) => key.toLowerCase() === wanted.toLowerCase());
    if (found && found[1] !== undefined && found[1] !== null && found[1] !== '') return found[1];
  }
  return undefined;
}

const VALUE_FIELDS = ['registros_na_pagina', 'doses_aplicadas'];
const MUNICIPALITY_FIELDS = ['id_municip', 'id_municipio', 'co_ibge', 'codigo_municipio'];
const UF_FIELDS = ['sg_uf_residencia', 'sg_uf', 'uf'];
const YEAR_FIELDS = ['nu_ano', 'ano', 'ano_aplicacao'];

// Mesma regra de contagem usada desde a versão anterior: linhas sem valor
// numérico contam como um registro. Nunca transformamos ausência em zero.
function valueOf(row) {
  const raw = getField(row, VALUE_FIELDS);
  if (raw === undefined) return 1;
  const value = Number(raw);
  // Zero é uma medida válida; somente valores ausentes ou inválidos usam a
  // regra de contagem de linhas. Valores negativos não são medidas públicas.
  return Number.isFinite(value) && value >= 0 ? value : 1;
}

/**
 * Agrega as linhas já recebidas da fonte por UF e por município (código IBGE).
 * Não preenche territórios sem registro: a ausência permanece ausente.
 */
export function aggregateTerritorialTotals(rows = []) {
  const byUf = new Map();
  const byMunicipality = new Map();
  const years = new Set();
  let unmappedRecords = 0;

  for (const row of rows) {
    const value = valueOf(row);
    const digits = String(getField(row, MUNICIPALITY_FIELDS) ?? '').replace(/\D/g, '');
    const ufRaw = getField(row, UF_FIELDS);
    const ufText = String(ufRaw ?? '');
    const ufCode = digits.length === 7
      ? digits.slice(0, 2)
      : UF_CODE_BY_SIGLA[ufText.toUpperCase()] || (/^\d+$/.test(ufText) ? ufText.padStart(2, '0') : null);

    const year = getField(row, YEAR_FIELDS);
    if (year !== undefined) years.add(String(year));

    if (!ufCode) {
      unmappedRecords += value;
      continue;
    }
    byUf.set(ufCode, (byUf.get(ufCode) || 0) + value);
    if (digits.length === 7) byMunicipality.set(digits, (byMunicipality.get(digits) || 0) + value);
  }

  const totalMapped = [...byUf.values()].reduce((sum, value) => sum + value, 0);
  return {
    byUf,
    byMunicipality,
    totalMapped,
    unmappedRecords,
    years: [...years].sort()
  };
}

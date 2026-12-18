import { regionForUf } from './territorySearch.js';

const numericValue = value => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

/** Soma somente UFs com valores publicados e informa a cobertura do recorte. */
export function aggregateRegionTotals(region, ufTable, totals) {
  const members = ufTable.filter(item => regionForUf(item.sigla) === region);
  const values = members
    .map(item => numericValue(totals?.get?.(item.code)))
    .filter(value => value !== null);

  return {
    total: values.length ? values.reduce((sum, value) => sum + value, 0) : null,
    availableStates: values.length,
    expectedStates: members.length,
    complete: members.length > 0 && values.length === members.length,
    hasData: values.length > 0
  };
}

/** Código municipal publicado pode vir com 6 ou 7 dígitos; não inventa DV. */
export function municipalityCodeFromRow(row) {
  for (const candidate of [row?.ibge_municipality_code, row?.territory_code]) {
    const raw = String(candidate ?? '').replace(/\D/g, '');
    if (/^\d{6,7}$/.test(raw)) return raw;
  }
  return null;
}

export function municipalityValue(totals, code) {
  const normalized = String(code ?? '');
  if (totals?.has?.(normalized)) return numericValue(totals.get(normalized));
  if (/^\d{7}$/.test(normalized)) return numericValue(totals?.get?.(normalized.slice(0, 6)));
  return null;
}

function municipalityMatches(row, selectedCode) {
  const code = municipalityCodeFromRow(row);
  if (!code || !selectedCode) return false;
  return code === selectedCode || (code.length === 6 && selectedCode.startsWith(code));
}

/** Filtra linhas já consultadas sem alterar nem inventar dados da fonte. */
export function filterAnnualRowsByTerritory(rows = [], territory = null) {
  if (!territory || territory.level === 'country') return rows;
  if (territory.level === 'municipality') {
    return rows.filter(row => row.territory_level === 'municipality' && municipalityMatches(row, territory.code));
  }
  if (territory.level === 'state') {
    const uf = String(territory.uf || '').toUpperCase();
    return rows.filter(row => row.territory_level === 'state' && String(row.state_uf || '').toUpperCase() === uf);
  }
  if (territory.level === 'region') {
    return rows.filter(row => row.territory_level === 'state'
      && regionForUf(String(row.state_uf || '').toUpperCase()) === territory.code);
  }
  return rows;
}

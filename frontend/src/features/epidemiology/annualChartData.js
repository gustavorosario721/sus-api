import { aggregateAnnualRows, INCIDENCE_METRIC } from './annualMetricUtils.js';

const asNumber = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);

const IBGE_STATE_BY_CODE = {
  '11': { uf: 'RO', name: 'Rondônia' }, '12': { uf: 'AC', name: 'Acre' },
  '13': { uf: 'AM', name: 'Amazonas' }, '14': { uf: 'RR', name: 'Roraima' },
  '15': { uf: 'PA', name: 'Pará' }, '16': { uf: 'AP', name: 'Amapá' },
  '17': { uf: 'TO', name: 'Tocantins' }, '21': { uf: 'MA', name: 'Maranhão' },
  '22': { uf: 'PI', name: 'Piauí' }, '23': { uf: 'CE', name: 'Ceará' },
  '24': { uf: 'RN', name: 'Rio Grande do Norte' }, '25': { uf: 'PB', name: 'Paraíba' },
  '26': { uf: 'PE', name: 'Pernambuco' }, '27': { uf: 'AL', name: 'Alagoas' },
  '28': { uf: 'SE', name: 'Sergipe' }, '29': { uf: 'BA', name: 'Bahia' },
  '31': { uf: 'MG', name: 'Minas Gerais' }, '32': { uf: 'ES', name: 'Espírito Santo' },
  '33': { uf: 'RJ', name: 'Rio de Janeiro' }, '35': { uf: 'SP', name: 'São Paulo' },
  '41': { uf: 'PR', name: 'Paraná' }, '42': { uf: 'SC', name: 'Santa Catarina' },
  '43': { uf: 'RS', name: 'Rio Grande do Sul' }, '50': { uf: 'MS', name: 'Mato Grosso do Sul' },
  '51': { uf: 'MT', name: 'Mato Grosso' }, '52': { uf: 'GO', name: 'Goiás' },
  '53': { uf: 'DF', name: 'Distrito Federal' }
};
const IBGE_STATE_BY_UF = Object.fromEntries(
  Object.values(IBGE_STATE_BY_CODE).map(state => [state.uf, state])
);

export const annualChartTerritoryName = row => {
  if (row.territory_level === 'state') {
    const code = String(row.territory_code || '').padStart(2, '0');
    const state = IBGE_STATE_BY_CODE[code] || IBGE_STATE_BY_UF[String(row.state_uf || '').toUpperCase()];
    const suppliedName = row.state_name || row.territory_name;
    const name = suppliedName && suppliedName !== row.territory_code
      ? suppliedName
      : state?.name || suppliedName || row.territory_code;
    const uf = state?.uf || row.state_uf;
    return uf ? `${name} · ${uf}` : name;
  }
  const municipality = row.municipality_name || row.territory_name || row.territory_code;
  const uf = row.state_uf || IBGE_STATE_BY_CODE[String(row.territory_code || '').slice(0, 2)]?.uf;
  return uf ? `${municipality} · ${uf}` : municipality;
};

function aggregateMetric(rows, metric) {
  if (!rows.length) return null;
  if (metric === INCIDENCE_METRIC) return aggregateAnnualRows(rows, metric, () => 'total')[0]?.value ?? null;
  let total = 0;
  for (const row of rows) {
    const value = asNumber(row[metric]);
    if (value === null) return null;
    total += value;
  }
  return total;
}

export function buildAnnualChartModel(rows = [], metric = 'probable_cases') {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.disease}:${row.reference_year}`;
    if (!groups.has(key)) groups.set(key, { key, disease: row.disease, year: Number(row.reference_year), rows: [] });
    groups.get(key).rows.push(row);
  }
  const combinations = [...groups.values()].sort((a, b) => a.year - b.year || a.disease.localeCompare(b.disease));
  const validRows = rows.filter(row => asNumber(row[metric]) !== null);
  const ranked = validRows.map(row => ({
    name: annualChartTerritoryName(row), value: asNumber(row[metric]),
    disease: row.disease, year: Number(row.reference_year)
  })).sort((a, b) => b.value - a.value);
  const byTerritory = new Map();
  for (const row of validRows) {
    const name = annualChartTerritoryName(row);
    const territoryKey = `${row.territory_level}:${row.territory_code}`;
    const entry = byTerritory.get(territoryKey) || { name };
    entry[`${row.disease}:${row.reference_year}`] = asNumber(row[metric]);
    byTerritory.set(territoryKey, entry);
  }
  const series = combinations.map(group => ({
    key: group.key, disease: group.disease, year: group.year,
    value: aggregateMetric(group.rows, metric)
  }));
  const diseases = [...new Set(combinations.map(group => group.disease))];
  const temporal = diseases.length === 1 && new Set(combinations.map(group => group.year)).size > 1
    ? combinations.map(group => ({ year: group.year, value: aggregateMetric(group.rows, metric) })).sort((a, b) => a.year - b.year)
    : null;
  return { combinations, ranked, grouped: [...byTerritory.values()], series, temporal };
}

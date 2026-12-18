import { aggregateAnnualRows, INCIDENCE_METRIC } from './annualMetricUtils.js';

const asNumber = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);

const IBGE_UF_BY_PREFIX = {
  '11': 'RO', '12': 'AC', '13': 'AM', '14': 'RR', '15': 'PA', '16': 'AP', '17': 'TO',
  '21': 'MA', '22': 'PI', '23': 'CE', '24': 'RN', '25': 'PB', '26': 'PE', '27': 'AL',
  '28': 'SE', '29': 'BA', '31': 'MG', '32': 'ES', '33': 'RJ', '35': 'SP',
  '41': 'PR', '42': 'SC', '43': 'RS', '50': 'MS', '51': 'MT', '52': 'GO', '53': 'DF'
};

export const annualChartTerritoryName = row => {
  if (row.territory_level === 'state') {
    return row.state_name || row.territory_name || row.territory_code;
  }
  const municipality = row.municipality_name || row.territory_name || row.territory_code;
  const uf = row.state_uf || IBGE_UF_BY_PREFIX[String(row.territory_code || '').slice(0, 2)];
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

const asNumber = value => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export const INCIDENCE_METRIC = 'incidence_rate_per_100k';

/**
 * Agrupa observações sem somar taxas. Para incidência, calcula a taxa ponderada
 * pela população: soma(casos) / soma(população) * 100.000.
 * Um grupo só é publicado quando todos os registros recebidos têm os campos
 * necessários; ausência de denominador nunca é convertida em zero.
 */
export function aggregateAnnualRows(rows = [], metric, keyOf) {
  const grouped = new Map();

  for (const row of rows) {
    const rawKey = keyOf(row);
    if (rawKey === null || rawKey === undefined || rawKey === '') continue;
    const key = String(rawKey);
    const group = grouped.get(key) || {
      key,
      value: 0,
      numerator: 0,
      denominator: 0,
      observations: 0,
      missing: 0,
      complete: true
    };

    group.observations += 1;
    if (metric === INCIDENCE_METRIC) {
      const cases = asNumber(row.probable_cases);
      const population = asNumber(row.population);
      if (cases === null || population === null || population <= 0) {
        group.complete = false;
        group.missing += 1;
      } else {
        group.numerator += cases;
        group.denominator += population;
      }
    } else {
      const value = asNumber(row[metric]);
      if (value === null) {
        group.complete = false;
        group.missing += 1;
      } else {
        group.value += value;
      }
    }
    grouped.set(key, group);
  }

  return [...grouped.values()].map(group => ({
    ...group,
    value: !group.complete ? null : metric === INCIDENCE_METRIC
      ? (group.denominator > 0 ? group.numerator / group.denominator * 100000 : null)
      : group.value
  }));
}

export function aggregateAnnualRate(rows = []) {
  const [result] = aggregateAnnualRows(rows, INCIDENCE_METRIC, () => 'all');
  return result || {
    key: 'all', value: null, numerator: 0, denominator: 0,
    observations: 0, missing: 0, complete: false
  };
}

/** Chave estável para detectar linhas duplicadas antes de expô-las aos gráficos. */
export function annualTerritoryRowKey(row = {}) {
  const disease = String(row.disease ?? '').trim().toLowerCase();
  const year = String(row.reference_year ?? '').trim();
  const level = String(row.territory_level ?? '').trim().toLowerCase();
  const code = String(row.territory_code ?? '').trim();
  if (!disease || !/^\d{4}$/.test(year) || !['state', 'municipality'].includes(level) || !code) return null;
  if (level === 'state' && !/^\d{2}$/.test(code)) return null;
  if (level === 'municipality' && !/^\d{6,7}$/.test(code)) return null;
  return `${disease}:${year}:${level}:${code}`;
}

/**
 * Alias de seis dígitos e código IBGE de sete dígitos compartilham o prefixo
 * oficial. A chave serve somente para detectar colisões; nunca gera o dígito
 * verificador nem tenta escolher um município em caso de ambiguidade.
 */
export function annualCanonicalTerritoryRowKey(row = {}) {
  const raw = annualTerritoryRowKey(row);
  if (!raw) return null;
  const code = String(row.territory_code);
  const canonicalCode = row.territory_level === 'municipality' ? code.slice(0, 6) : code;
  return `${row.disease}:${row.reference_year}:${row.territory_level}:${canonicalCode}`;
}

import { aggregateAnnualRate } from './annualMetricUtils.js';

const DISEASE_LABELS = { dengue: 'Dengue', chikungunya: 'Chikungunya', zika: 'Zika' };
const STATE_LABELS = {
  AC:'Acre', AL:'Alagoas', AP:'Amapá', AM:'Amazonas', BA:'Bahia', CE:'Ceará', DF:'Distrito Federal', ES:'Espírito Santo', GO:'Goiás',
  MA:'Maranhão', MT:'Mato Grosso', MS:'Mato Grosso do Sul', MG:'Minas Gerais', PA:'Pará', PB:'Paraíba', PR:'Paraná', PE:'Pernambuco', PI:'Piauí',
  RJ:'Rio de Janeiro', RN:'Rio Grande do Norte', RS:'Rio Grande do Sul', RO:'Rondônia', RR:'Roraima', SC:'Santa Catarina', SP:'São Paulo', SE:'Sergipe', TO:'Tocantins'
};
const asNumber = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);

export function annualComparisonSeriesLabel(config) {
  const territory = config.territory === 'country' ? 'Brasil'
    : config.territory === 'state' ? (STATE_LABELS[config.uf] || config.uf || 'UF não selecionada')
      : config.municipalityName || (config.uf ? `Municípios de ${config.uf}` : 'Município não selecionado');
  return `${DISEASE_LABELS[config.disease] || config.disease} · ${territory} · ${config.year}`;
}

export function buildAnnualComparisonParams(config) {
  const params = {
    doenca: config.disease,
    ano: String(config.year),
    nivel: config.territory === 'municipality' ? 'municipality' : 'state',
    pagina: '1',
    limite: '500'
  };
  if (config.territory === 'state') params.uf = config.uf;
  if (config.territory === 'municipality') {
    if (config.municipalityCode) params.codigo_municipio = config.municipalityCode;
    else if (config.uf) params.uf = config.uf;
  }
  // Brasil é agregado a partir das 27 UFs; não existe nível country na tabela.
  return params;
}

export function summarizeAnnualComparisonSeries(config, rows = []) {
  let selected = rows.filter(row => String(row.disease || '').toLowerCase() === String(config.disease || '').toLowerCase()
    && String(row.reference_year || '') === String(config.year || ''));

  if (config.territory === 'country') {
    selected = selected.filter(row => row.territory_level === 'state');
  } else if (config.territory === 'state') {
    selected = selected.filter(row => row.territory_level === 'state'
      && String(row.state_uf || '').toUpperCase() === String(config.uf || '').toUpperCase());
  } else if (config.territory === 'municipality' && config.municipalityCode) {
    selected = selected.filter(row => row.territory_level === 'municipality'
      && (String(row.territory_code) === String(config.municipalityCode)
        || String(row.ibge_municipality_code) === String(config.municipalityCode)));
  } else if (config.territory === 'municipality' && config.uf) {
    selected = selected.filter(row => row.territory_level === 'municipality'
      && String(row.state_uf || '').toUpperCase() === String(config.uf || '').toUpperCase());
  }

  if (!selected.length) return {
    ...config, label: annualComparisonSeriesLabel(config), status: 'empty', probable_cases: null,
    population: null, incidence_rate_per_100k: null, records: 0, missingPopulation: 0, missingCases: 0, missingTerritories: config.territory === 'country' ? 27 : 0
  };

  const missingCases = selected.filter(row => asNumber(row.probable_cases) === null).length;
  const missingPopulation = selected.filter(row => asNumber(row.population) === null || asNumber(row.population) <= 0).length;
  const representedStates = config.territory === 'country'
    ? new Set(selected.map(row => String(row.state_uf || '').toUpperCase()).filter(Boolean)).size
    : null;
  const missingTerritories = config.territory === 'country' ? Math.max(0, 27 - representedStates) : 0;
  const sumField = field => {
    const values = selected.map(row => asNumber(row[field]));
    return values.some(value => value === null) ? null : values.reduce((sum, value) => sum + value, 0);
  };
  const rate = aggregateAnnualRate(selected);
  return {
    ...config,
    label: annualComparisonSeriesLabel(config),
    status: missingCases || missingTerritories ? 'partial' : 'ready',
    probable_cases: missingCases || missingTerritories ? null : sumField('probable_cases'),
    population: missingPopulation || missingTerritories ? null : sumField('population'),
    incidence_rate_per_100k: rate.complete && !missingTerritories ? rate.value : null,
    missingCases,
    missingPopulation,
    missingTerritories,
    records: selected.length
  };
}
export function buildAnnualComparisonChartData(series = [], metric = 'probable_cases') {
  const rows = series.map((item, index) => ({
    ...item,
    value: asNumber(item[metric]),
    color: item.color || ['#176b87', '#b56b24', '#6554a4', '#24836c', '#bd4e65', '#5576b8', '#8a6b32', '#397d91'][index % 8]
  }));
  const first = rows[0];
  const sameTerritoryDisease = rows.length > 1 && rows.every(item =>
    item.disease === first.disease
    && item.territory === first.territory
    && (item.uf || '') === (first.uf || '')
    && (item.municipalityCode || '') === (first.municipalityCode || '')
  ) && new Set(rows.map(item => String(item.year))).size === rows.length;
  return {
    rows,
    sameTerritoryDisease,
    temporalRows: [...rows].sort((a, b) => Number(a.year) - Number(b.year)),
    availableRows: rows.filter(item => item.value !== null)
  };
}

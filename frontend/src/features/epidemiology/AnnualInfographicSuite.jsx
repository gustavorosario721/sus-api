import { useEffect, useMemo, useState } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart,
  Pie, PieChart, Radar, RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  ResponsiveContainer, Scatter, ScatterChart, Tooltip, Treemap, XAxis, YAxis, ZAxis,
  Legend, ReferenceLine
} from 'recharts';
import { ChartNoAxesCombined, Download, Info } from 'lucide-react';
import { UF_TABLE } from '../../geo3d/territories.js';
import { formatNumber } from '../../lib/data.js';
import { aggregateAnnualRate, aggregateAnnualRows, INCIDENCE_METRIC } from './annualMetricUtils.js';
import './annual-infographics.css';

const METRICS = [
  ['probable_cases', 'Casos prováveis'],
  ['notification_count', 'Notificações'],
  ['confirmed_cases', 'Casos confirmados'],
  ['discarded_cases', 'Casos descartados'],
  ['incidence_rate_per_100k', 'Incidência por 100 mil habitantes']
];
const DISEASE_LABELS = { dengue: 'Dengue', chikungunya: 'Chikungunya', zika: 'Zika' };
const DISEASE_COLORS = { dengue: '#147f9a', chikungunya: '#d18b35', zika: '#7c6eb3' };
const REGION_BY_UF = {
  AC: 'Norte', AP: 'Norte', AM: 'Norte', PA: 'Norte', RO: 'Norte', RR: 'Norte', TO: 'Norte',
  AL: 'Nordeste', BA: 'Nordeste', CE: 'Nordeste', MA: 'Nordeste', PB: 'Nordeste', PE: 'Nordeste', PI: 'Nordeste', RN: 'Nordeste', SE: 'Nordeste',
  DF: 'Centro-Oeste', GO: 'Centro-Oeste', MT: 'Centro-Oeste', MS: 'Centro-Oeste',
  ES: 'Sudeste', MG: 'Sudeste', RJ: 'Sudeste', SP: 'Sudeste',
  PR: 'Sul', RS: 'Sul', SC: 'Sul'
};
const REGION_COLORS = ['#147f9a', '#289c91', '#7c6eb3', '#d18b35', '#6288b5'];
const CHART_OPTIONS = [
  { group: 'Comparação territorial', items: [
    ['columns', 'Colunas verticais'], ['bars', 'Barras horizontais'], ['pareto', 'Pareto territorial'], ['radar', 'Radar por região'],
    ['treemap', 'Treemap territorial'], ['pie', 'Pizza por região'], ['donut', 'Rosca por região']
  ] },
  { group: 'Evolução temporal', items: [
    ['line', 'Linha histórica'], ['area', 'Área histórica'], ['waterfall', 'Cascata de variação anual'], ['heatmap', 'Matriz de calor · doença × ano']
  ] },
  { group: 'Distribuição estatística', items: [
    ['histogram', 'Histograma de territórios'], ['boxplot', 'Box plot territorial'], ['violin', 'Violino / densidade'], ['dotplot', 'Dot plot territorial']
  ] },
  { group: 'Relações entre indicadores', items: [['scatter', 'Dispersão · notificações × casos prováveis'], ['bubble', 'Bolhas · tamanho por confirmados']] }
];
const NOT_APPLICABLE = [
  ['Barras empilhadas / 100%', 'As classificações publicadas não são tratadas como parcelas exclusivas do mesmo total.'],
  ['Bullet chart e gauge', 'Não há meta ou referência oficial associada ao recorte consultado.'],
  ['Sankey, funil e rede', 'Os agregados anuais não contêm etapas, fluxos ou relacionamentos entre entidades.'],
  ['Venn / Euler e Marimekko', 'A fonte não fornece interseções ou duas dimensões categóricas compatíveis.'],
  ['Candlestick / OHLC e Gantt', 'A série não possui abertura, máxima, mínima, fechamento ou duração de tarefas.']
];

function numeric(value) {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}
function stateFor(row) {
  const explicit = String(row?.state_uf ?? '').trim().toUpperCase();
  const digits = String(row?.territory_code ?? '').replace(/\D/g, '');
  return UF_TABLE.find(item => item.sigla === explicit || item.code === explicit)?.sigla
    || (row?.territory_level === 'state' && /^\d{2}$/.test(digits)
      ? UF_TABLE.find(item => item.code === digits)?.sigla
      : digits.length === 6 || digits.length === 7
        ? UF_TABLE.find(item => item.code === digits.slice(0, 2))?.sigla
        : null);
}
function regionFor(row) {
  const uf = stateFor(row);
  return uf ? REGION_BY_UF[uf] || null : null;
}
function territoryLabel(row) {
  if (row.territory_level === 'state') {
    const uf = stateFor(row);
    return UF_TABLE.find(item => item.sigla === uf)?.nome || uf || row.territory_code;
  }
  return row.municipality_name || row.territory_code;
}
function quantile(sorted, proportion) {
  if (!sorted.length) return null;
  const position = (sorted.length - 1) * proportion;
  const lower = Math.floor(position);
  const fraction = position - lower;
  return sorted[lower] + (sorted[Math.min(lower + 1, sorted.length - 1)] - sorted[lower]) * fraction;
}
function distributionStats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { min: sorted[0], q1: quantile(sorted, .25), median: quantile(sorted, .5), q3: quantile(sorted, .75), max: sorted.at(-1), count: sorted.length };
}
function makeHistogram(values) {
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (max === min) return [{ name: `${formatNumber(min)} (valor único)`, from: min, to: max, count: values.length }];
  const binsCount = Math.min(8, Math.max(4, Math.ceil(Math.sqrt(values.length))));
  const width = (max - min) / binsCount;
  const bins = Array.from({ length: binsCount }, (_, index) => ({
    name: `${formatNumber(min + index * width)}–${formatNumber(index === binsCount - 1 ? max : min + (index + 1) * width)}`,
    from: min + index * width,
    to: min + (index + 1) * width,
    count: 0
  }));
  values.forEach(value => {
    const index = max === min ? 0 : Math.min(binsCount - 1, Math.floor((value - min) / width));
    bins[index].count += 1;
  });
  return bins;
}
function BoxPlot({ values }) {
  const stats = distributionStats(values);
  const width = 760;
  const left = 34;
  const right = 726;
  const span = stats.max - stats.min || 1;
  const x = value => left + ((value - stats.min) / span) * (right - left);
  return <div className="annual-custom-chart">
    <svg viewBox={`0 0 ${width} 146`} role="img" aria-label={`Box plot de ${stats.count} territórios. Mínimo ${formatNumber(stats.min)}, primeiro quartil ${formatNumber(stats.q1)}, mediana ${formatNumber(stats.median)}, terceiro quartil ${formatNumber(stats.q3)} e máximo ${formatNumber(stats.max)}.`}>
      <line x1={left} x2={right} y1="74" y2="74" className="annual-boxplot-axis" />
      <line x1={x(stats.min)} x2={x(stats.max)} y1="74" y2="74" className="annual-boxplot-whisker" />
      <line x1={x(stats.min)} x2={x(stats.min)} y1="62" y2="86" className="annual-boxplot-whisker" />
      <line x1={x(stats.max)} x2={x(stats.max)} y1="62" y2="86" className="annual-boxplot-whisker" />
      <rect x={x(stats.q1)} y="48" width={Math.max(2, x(stats.q3) - x(stats.q1))} height="52" rx="5" className="annual-boxplot-range" />
      <line x1={x(stats.median)} x2={x(stats.median)} y1="45" y2="103" className="annual-boxplot-median" />
      {[['Mín.', stats.min], ['Q1', stats.q1], ['Mediana', stats.median], ['Q3', stats.q3], ['Máx.', stats.max]].map(([label, value]) => <g key={label}><text x={x(value)} y="22" textAnchor="middle">{label}</text><text x={x(value)} y="132" textAnchor="middle">{formatNumber(value)}</text></g>)}
    </svg>
    <p>Resumo estatístico dos valores agregados por território; cada observação representa uma UF ou município, não uma pessoa.</p>
  </div>;
}
function TreemapNode({ x, y, width, height, name, value, index }) {
  if (width < 34 || height < 28) return <g><rect x={x} y={y} width={width} height={height} fill={REGION_COLORS[index % REGION_COLORS.length]} stroke="#fff" strokeWidth={2} /></g>;
  const label = String(name || '').length > 24 ? `${String(name).slice(0, 21)}…` : name;
  return <g><rect x={x} y={y} width={width} height={height} fill={REGION_COLORS[index % REGION_COLORS.length]} fillOpacity={.88} stroke="#fff" strokeWidth={2} /><text x={x + 8} y={y + 18} fill="#fff" fontSize={Math.min(13, Math.max(9, width / 13))} fontWeight={700}>{label}</text>{height > 43 && <text x={x + 8} y={y + 35} fill="#fff" fontSize="10">{formatNumber(value)}</text>}</g>;
}
function ViolinPlot({ values }) {
  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted.at(-1);
  const range = max - min || Math.max(Math.abs(min) * 0.1, 1);
  const plotMin = max === min ? min - range / 2 : min;
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  const variance = sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length;
  const bandwidth = Math.max(Math.sqrt(variance) * 1.06 * sorted.length ** -.2, range / 18, 1e-9);
  const points = Array.from({ length: 48 }, (_, index) => {
    const value = plotMin + (range * index) / 47;
    const density = sorted.reduce((sum, sample) => sum + Math.exp(-.5 * ((value - sample) / bandwidth) ** 2), 0);
    return { value, density };
  });
  const maxDensity = Math.max(...points.map(point => point.density), 1);
  const halfWidth = 190;
  const yOf = value => 142 - ((value - plotMin) / range) * 120;
  const upper = points.map(point => `${260 + (point.density / maxDensity) * halfWidth},${yOf(point.value)}`).join(' ');
  const lower = [...points].reverse().map(point => `${260 - (point.density / maxDensity) * halfWidth},${yOf(point.value)}`).join(' ');
  const polygon = `${upper} ${lower}`;
  return <div className="annual-custom-chart">
    <svg viewBox="0 0 520 174" role="img" aria-label={`Densidade estimada dos valores de ${sorted.length} territórios; mínimo ${formatNumber(min)} e máximo ${formatNumber(max)}.`}>
      <line x1="260" x2="260" y1="17" y2="147" className="annual-boxplot-axis" />
      <polygon points={polygon} className="annual-violin-shape" />
      <text x="275" y="17">{formatNumber(max)}</text><text x="275" y="158">{formatNumber(min)}</text>
    </svg>
    <p>Estimativa de densidade dos valores territoriais (KDE). A curva resume municípios/UFs e não representa a distribuição de pessoas.</p>
  </div>;
}
function Heatmap({ values, years, diseases, metricLabel }) {
  const numericValues = [...values.values()].filter(value => value !== null && Number.isFinite(value));
  const max = Math.max(1, ...numericValues);
  return <div className="annual-heatmap-wrap"><table className="annual-heatmap-table"><thead><tr><th>Doença</th>{years.map(year => <th key={year}>{year}{String(year) === '2026' ? '*' : ''}</th>)}</tr></thead><tbody>{diseases.map(disease => <tr key={disease}><th>{DISEASE_LABELS[disease] || disease}</th>{years.map(year => {
    const value = values.get(`${disease}:${year}`);
    const hasValue = value !== undefined && value !== null && Number.isFinite(value);
    const intensity = !hasValue ? 0 : .12 + .78 * Math.sqrt(value / max);
    return <td key={year}><span className={!hasValue ? 'is-empty' : ''} style={!hasValue ? undefined : { '--cell-intensity': intensity }} title={!hasValue ? 'Sem valor divulgado ou denominador suficiente' : `${formatNumber(value)} ${metricLabel}`} aria-label={!hasValue ? `${disease}, ${year}: sem valor divulgado ou denominador suficiente` : `${disease}, ${year}: ${formatNumber(value)} ${metricLabel}`}>{!hasValue ? '—' : formatNumber(value)}</span></td>;
  })}</tr>)}</tbody></table><small>* 2026 é parcial. Células sem valor não equivalem a zero.</small></div>;
}

export default function AnnualInfographicSuite({ rows = [], filters = {}, sourceLabel = 'Ministério da Saúde — SINAN', scopeLabel = 'Brasil' }) {
  const [chartType, setChartType] = useState('columns');
  const [metric, setMetric] = useState('probable_cases');
  const availableDiseases = useMemo(() => [...new Set(rows.map(row => row.disease).filter(Boolean))], [rows]);
  const availableYears = useMemo(() => [...new Set(rows.map(row => Number(row.reference_year)).filter(Number.isFinite))].sort((a, b) => a - b), [rows]);
  const [disease, setDisease] = useState(() => filters?.doencas?.[0] || '');
  const [year, setYear] = useState(() => String(filters?.anos?.[0] || ''));
  const preferredDisease = filters?.doencas?.[0] || '';
  const preferredYear = String(filters?.anos?.[0] || '');
  const activeDisease = availableDiseases.includes(disease) ? disease
    : availableDiseases.includes(preferredDisease) ? preferredDisease : availableDiseases[0] || '';
  const activeYear = availableYears.map(String).includes(String(year)) ? Number(year)
    : availableYears.map(String).includes(preferredYear) ? Number(preferredYear) : availableYears.at(-1);
  useEffect(() => {
    if (!availableDiseases.includes(disease)) setDisease(availableDiseases.includes(preferredDisease) ? preferredDisease : availableDiseases[0] || '');
  }, [availableDiseases, disease, preferredDisease]);
  useEffect(() => {
    if (!availableYears.map(String).includes(String(year))) {
      setYear(availableYears.map(String).includes(preferredYear) ? preferredYear : String(availableYears.at(-1) ?? ''));
    }
  }, [availableYears, year, preferredYear]);
  const metricLabel = METRICS.find(([key]) => key === metric)?.[1] || 'Medida';
  const chartMeasureLabel = chartType === 'scatter' ? 'Notificações × casos prováveis'
    : chartType === 'bubble' ? 'Notificações × casos prováveis · tamanho: confirmados'
      : metricLabel;

  const currentRows = useMemo(() => rows.filter(row => row.disease === activeDisease && Number(row.reference_year) === Number(activeYear)), [rows, activeDisease, activeYear]);
  const territoryData = useMemo(() => {
    const metadataByTerritory = new Map();
    for (const row of currentRows) {
      const key = `${row.territory_level}:${row.territory_code}`;
      if (!metadataByTerritory.has(key)) metadataByTerritory.set(key, row);
    }
    return aggregateAnnualRows(currentRows, metric, row => `${row.territory_level}:${row.territory_code}`)
      .filter(item => item.value !== null)
      .map(item => {
        const row = metadataByTerritory.get(item.key);
        return {
          key: item.key,
          name: territoryLabel(row),
          code: row.territory_code,
          uf: row.state_uf,
          region: regionFor(row),
          value: item.value,
          observations: item.observations
        };
      })
      .sort((a, b) => b.value - a.value);
  }, [currentRows, metric]);
  const regionData = useMemo(() => {
    return aggregateAnnualRows(currentRows, metric, row => regionFor(row))
      .filter(item => item.value !== null)
      .map(item => ({ name: item.key, value: item.value, observations: item.observations }))
      .sort((a, b) => b.value - a.value);
  }, [currentRows, metric]);
  const yearSeries = useMemo(() => {
    return aggregateAnnualRows(rows.filter(row => row.disease === activeDisease), metric, row => Number(row.reference_year))
      .filter(item => item.value !== null)
      .map(item => ({ year: Number(item.key), value: item.value, observations: item.observations }))
      .sort((a, b) => a.year - b.year);
  }, [rows, activeDisease, metric]);
  const firstTemporalPoint = yearSeries[0] || null;
  const lastTemporalPoint = yearSeries.at(-1) || null;
  const temporalDifference = yearSeries.length >= 2 ? lastTemporalPoint.value - firstTemporalPoint.value : null;
  const temporalPercentage = firstTemporalPoint?.value > 0 && temporalDifference !== null
    ? temporalDifference / firstTemporalPoint.value * 100 : null;
  const scatterRows = useMemo(() => currentRows.map(row => ({
    name: territoryLabel(row),
    notification_count: numeric(row.notification_count),
    probable_cases: numeric(row.probable_cases)
  })).filter(row => row.notification_count !== null && row.probable_cases !== null), [currentRows]);
  const bubbleRows = useMemo(() => currentRows.map(row => ({
    name: territoryLabel(row),
    notification_count: numeric(row.notification_count),
    probable_cases: numeric(row.probable_cases),
    confirmed_cases: numeric(row.confirmed_cases)
  })).filter(row => row.notification_count !== null && row.probable_cases !== null && row.confirmed_cases !== null), [currentRows]);
  const values = territoryData.map(item => item.value);
  const totalAggregate = useMemo(() => aggregateAnnualRows(currentRows, metric, () => 'all')[0] || null, [currentRows, metric]);
  const totalValue = totalAggregate?.value ?? null;
  const medianValue = values.length ? quantile([...values].sort((a, b) => a - b), .5) : null;
  const paretoData = useMemo(() => {
    let cumulative = 0;
    return territoryData.map(item => {
      cumulative += item.value;
      return { ...item, cumulativePercent: totalValue > 0 ? cumulative / totalValue * 100 : null };
    });
  }, [territoryData, totalValue]);
  const histogram = useMemo(() => makeHistogram(values), [territoryData]);
  const sortedTerritories = territoryData.slice(0, 30);
  const waterfall = yearSeries.map((item, index) => {
    const previous = yearSeries[index - 1];
    if (!previous) return { year: item.year, base: 0, delta: item.value, direction: 'initial' };
    const difference = item.value - previous.value;
    return { year: item.year, base: Math.min(item.value, previous.value), delta: Math.abs(difference), direction: difference >= 0 ? 'increase' : 'decrease', difference };
  });
  const years = availableYears;
  const isTemporalChart = ['line', 'area', 'waterfall'].includes(chartType);
  const isMatrixChart = chartType === 'heatmap';
  const yearRangeLabel = availableYears.length > 1 ? `${availableYears[0]}–${availableYears.at(-1)}` : String(availableYears[0] ?? '—');
  const chartContextLabel = isMatrixChart ? `${scopeLabel} · todas as doenças · ${yearRangeLabel}`
    : isTemporalChart ? `${scopeLabel} · ${DISEASE_LABELS[activeDisease] || activeDisease} · ${yearRangeLabel}`
      : `${scopeLabel} · ${DISEASE_LABELS[activeDisease] || activeDisease} · ${activeYear ?? '—'}`;
  const chartExportRows = () => {
    if (['columns', 'bars', 'dotplot', 'treemap', 'boxplot', 'violin'].includes(chartType)) {
      return territoryData.map(item => ({ territorio: item.name, codigo_ibge: item.code, uf: item.uf || '', regiao: item.region || '', indicador: metricLabel, valor: item.value }));
    }
    if (chartType === 'pareto') return paretoData.map(item => ({ territorio: item.name, valor: item.value, participacao_acumulada_percentual: Number(item.cumulativePercent?.toFixed(2)) }));
    if (['radar', 'pie', 'donut'].includes(chartType)) return regionData.map(item => ({ regiao: item.name, indicador: metricLabel, valor: item.value }));
    if (['line', 'area'].includes(chartType)) return yearSeries.map(item => ({ ano: item.year, indicador: metricLabel, valor: item.value }));
    if (chartType === 'waterfall') return waterfall.map(item => ({ ano: item.year, valor_base: item.base, variacao_absoluta: item.delta, diferenca: item.difference ?? '', direcao: item.direction }));
    if (chartType === 'histogram') return histogram.map(item => ({ faixa: item.name, limite_inferior: item.from, limite_superior: item.to, quantidade_territorios: item.count }));
    if (chartType === 'scatter') return scatterRows.map(item => ({ territorio: item.name, notificacoes: item.notification_count, casos_provaveis: item.probable_cases }));
    if (chartType === 'bubble') return bubbleRows.map(item => ({ territorio: item.name, notificacoes: item.notification_count, casos_provaveis: item.probable_cases, casos_confirmados_tamanho_bolha: item.confirmed_cases }));
    if (chartType === 'heatmap') {
      return [...heatmapValues.entries()].map(([key, value]) => {
        const [diseaseKey, yearKey] = key.split(':');
        return { doenca: DISEASE_LABELS[diseaseKey] || diseaseKey, ano: yearKey, indicador: metricLabel, valor: value ?? '' };
      }).filter(row => row.valor !== '');
    }
    return [];
  };
  const downloadChartCsv = () => {
    const exportRows = chartExportRows();
    if (!exportRows.length) return;
    const headers = [...new Set(exportRows.flatMap(row => Object.keys(row)))];
    const quote = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
    const csv = [headers.map(quote).join(';'), ...exportRows.map(row => headers.map(header => quote(row[header])).join(';'))].join('\r\n');
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `acolhesus-${chartType}-${activeDisease || 'arboviroses'}-${activeYear || 'periodo'}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const heatmapValues = useMemo(() => new Map(
    aggregateAnnualRows(rows, metric, row => `${row.disease}:${row.reference_year}`)
      .map(item => [item.key, item.value])
  ), [rows, metric]);
  const heatmapHasValues = [...heatmapValues.values()].some(value => value !== null && Number.isFinite(value));
  const rateSummary = metric === INCIDENCE_METRIC ? aggregateAnnualRate(currentRows) : null;
  const metricUnavailableReason = metric === INCIDENCE_METRIC && currentRows.length && (rateSummary?.value === null || !rateSummary?.complete)
    ? 'A incidência agregada exige casos prováveis e população oficial positiva para todos os territórios do grupo, no mesmo ano. Há denominadores ausentes ou inválidos na dimensão territory_population do Supabase; a taxa não será estimada.'
    : null;
  const rateIsNonAdditive = metric === INCIDENCE_METRIC;
  const metricCoverageNote = rateIsNonAdditive
    ? `${territoryData.length} de ${currentRows.length} territórios têm taxa individual publicada. ${rateSummary?.complete ? 'A taxa agregada ponderada cobre todos os registros do recorte.' : `${rateSummary?.missing || 0} registros não têm casos/população suficientes; por isso a taxa consolidada não é apresentada.`}`
    : `${territoryData.length} de ${currentRows.length} territórios têm valor publicado para este indicador.`;
  const dataAvailable = ['line', 'area', 'waterfall'].includes(chartType) ? yearSeries.length > 0
    : chartType === 'scatter' ? scatterRows.length > 0
      : chartType === 'bubble' ? bubbleRows.length > 0
        : chartType === 'heatmap' ? heatmapHasValues
          : ['radar', 'pie', 'donut'].includes(chartType) ? regionData.length > 0
            : territoryData.length > 0;
  const minimums = {
    columns: territoryData.length >= 1, bars: territoryData.length >= 1, pareto: !rateIsNonAdditive && territoryData.length >= 1 && totalValue > 0,
    radar: regionData.length >= 3, treemap: !rateIsNonAdditive && territoryData.length >= 1 && totalValue > 0,
    pie: !rateIsNonAdditive && regionData.length >= 1 && regionData.some(item => item.value > 0),
    donut: !rateIsNonAdditive && regionData.length >= 1 && regionData.some(item => item.value > 0),
    line: yearSeries.length >= 1, area: yearSeries.length >= 2,
    waterfall: yearSeries.length >= 2, heatmap: heatmapHasValues,
    histogram: values.length >= 2, boxplot: values.length >= 2, violin: values.length >= 3,
    dotplot: territoryData.length >= 1, scatter: scatterRows.length >= 2, bubble: bubbleRows.length >= 2
  };
  const unmetReason = {
    columns: 'A fonte não retornou territórios com valores numéricos para este indicador.',
    bars: 'A fonte não retornou territórios com valores numéricos para este indicador.',
    pareto: rateIsNonAdditive ? 'Taxas de incidência não são aditivas. O Pareto exige quantidades absolutas para calcular participação acumulada.' : 'O Pareto precisa de um total positivo para calcular a participação acumulada.',
    treemap: rateIsNonAdditive ? 'Taxas de incidência não representam parcelas de um total. Use uma comparação de barras ou radar para comparar taxas.' : 'O treemap precisa de pelo menos um valor territorial positivo para dimensionar os blocos.',
    radar: 'O radar regional precisa de pelo menos três regiões com dados publicados.',
    pie: rateIsNonAdditive ? 'A incidência é uma taxa, não uma parcela aditiva. A pizza não é metodologicamente adequada para taxas.' : 'A pizza regional precisa de valores positivos agrupáveis por região; um total zero não permite calcular participação.',
    donut: rateIsNonAdditive ? 'A incidência é uma taxa, não uma parcela aditiva. A rosca não é metodologicamente adequada para taxas.' : 'A rosca regional precisa de valores positivos agrupáveis por região; um total zero não permite calcular participação.',
    line: 'A fonte não retornou valores anuais numéricos para o indicador selecionado.',
    area: 'A área histórica precisa de pelo menos dois anos com valores publicados.',
    waterfall: 'A cascata precisa de pelo menos dois anos para calcular a variação.',
    heatmap: 'A fonte não retornou valores numéricos para preencher a matriz.',
    histogram: 'O histograma precisa de pelo menos dois territórios com valores publicados.',
    boxplot: 'O box plot precisa de pelo menos dois territórios com valores publicados.',
    violin: 'A estimativa de densidade precisa de pelo menos três territórios; com amostras menores a curva seria enganosa.',
    dotplot: 'A fonte não retornou territórios com valores numéricos para este indicador.',
    scatter: 'A dispersão precisa de pelo menos dois territórios com notificações e casos prováveis.',
    bubble: 'O gráfico de bolhas precisa de pelo menos dois territórios com notificações, casos prováveis e confirmados.'
  };
  const typeDescription = {
    columns: 'Quais territórios apresentam os maiores valores?',
    bars: 'Como fica o ranking territorial em uma leitura horizontal?',
    pareto: 'Quais territórios concentram os maiores valores e qual a participação acumulada?',
    radar: 'Como os valores se distribuem entre as cinco regiões?',
    treemap: 'Como os territórios se repartem visualmente pelo valor observado?',
    pie: 'Qual a participação de cada região no total territorial publicado?',
    donut: 'Qual a participação regional, com destaque para o total?',
    line: 'Como o indicador evoluiu nos anos disponíveis?',
    area: 'Como o volume do indicador se distribui ao longo do tempo?',
    waterfall: 'Qual foi a diferença absoluta entre um ano e o anterior?',
    heatmap: 'Como os valores variam entre doenças e anos?',
    histogram: 'Como os valores agregados se distribuem entre territórios?',
    boxplot: 'Qual é a mediana, os quartis e a amplitude entre territórios?',
    violin: 'Qual é o formato da densidade dos valores territoriais?',
    dotplot: 'Como cada território se posiciona na escala de valores?',
    scatter: 'Como notificações e casos prováveis se relacionam no recorte?',
    bubble: 'Como notificações e casos prováveis se relacionam, considerando o tamanho dos confirmados?'
  };

  const renderChart = () => {
    if (!minimums[chartType]) return <div className="annual-infographic-empty"><Info size={19} /><b>Visualização não aplicável a este recorte</b><span>{unmetReason[chartType] || 'A fonte não disponibilizou dimensões suficientes.'}</span></div>;
    if (chartType === 'columns' || chartType === 'bars') return <ResponsiveContainer width="100%" height={Math.max(300, Math.min(620, sortedTerritories.length * 34))}>
      <BarChart data={sortedTerritories} layout={chartType === 'bars' ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 22, left: chartType === 'bars' ? 14 : 8, bottom: 42 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={chartType === 'bars'} horizontal={chartType !== 'bars'} />
        {chartType === 'bars' ? <><XAxis type="number" tickFormatter={formatNumber} /><YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 11 }} /></> : <><XAxis dataKey="name" angle={-30} textAnchor="end" interval={0} height={74} tick={{ fontSize: 10 }} /><YAxis tickFormatter={formatNumber} /></>}
        <Tooltip formatter={value => [formatNumber(value), metricLabel]} />
        <Bar dataKey="value" name={metricLabel} fill="#147f9a" radius={chartType === 'bars' ? [0, 5, 5, 0] : [5, 5, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>;
    if (chartType === 'pareto') return <ResponsiveContainer width="100%" height={360}>
      <BarChart data={paretoData.slice(0, 30)} margin={{ top: 10, right: 20, left: 5, bottom: 62 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="name" angle={-32} textAnchor="end" interval={0} height={78} tick={{ fontSize: 10 }} />
        <YAxis yAxisId="volume" tickFormatter={formatNumber} />
        <YAxis yAxisId="share" orientation="right" domain={[0, 100]} tickFormatter={value => `${value}%`} />
        <Tooltip formatter={(value, name) => [name === 'Participação acumulada' ? `${Number(value).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : formatNumber(value), name]} />
        <Legend />
        <Bar yAxisId="volume" dataKey="value" name={metricLabel} fill="#147f9a" radius={[4, 4, 0, 0]} />
        <Line yAxisId="share" type="monotone" dataKey="cumulativePercent" name="Participação acumulada" stroke="#d18b35" strokeWidth={2.5} dot={false} />
      </BarChart>
    </ResponsiveContainer>;
    if (chartType === 'line' || chartType === 'area') return <ResponsiveContainer width="100%" height={320}>
      {chartType === 'line' ? <LineChart data={yearSeries} margin={{ top: 10, right: 20, left: 4, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="year" /><YAxis tickFormatter={formatNumber} /><Tooltip formatter={value => [formatNumber(value), metricLabel]} /><Line type="monotone" dataKey="value" name={metricLabel} stroke="#147f9a" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 7 }} /></LineChart>
        : <AreaChart data={yearSeries} margin={{ top: 10, right: 20, left: 4, bottom: 4 }}><defs><linearGradient id="annualAreaFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#147f9a" stopOpacity={.35} /><stop offset="100%" stopColor="#147f9a" stopOpacity={.03} /></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="year" /><YAxis tickFormatter={formatNumber} /><Tooltip formatter={value => [formatNumber(value), metricLabel]} /><Area type="monotone" dataKey="value" name={metricLabel} stroke="#147f9a" strokeWidth={2.8} fill="url(#annualAreaFill)" /></AreaChart>}
    </ResponsiveContainer>;
    if (chartType === 'waterfall') return <ResponsiveContainer width="100%" height={320}><BarChart data={waterfall} margin={{ top: 10, right: 20, left: 4, bottom: 4 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="year" /><YAxis tickFormatter={formatNumber} /><Tooltip formatter={(value, key, item) => [formatNumber(item?.payload?.difference ?? value), item?.payload?.direction === 'initial' ? 'Valor inicial' : 'Variação absoluta']} /><Legend /><Bar dataKey="base" stackId="waterfall" fill="transparent" legendType="none" /><Bar dataKey="delta" stackId="waterfall" name="Diferença absoluta">{waterfall.map(item => <Cell key={item.year} fill={item.direction === 'decrease' ? '#c17a36' : '#147f9a'} />)}</Bar><ReferenceLine y={0} stroke="var(--line)" /></BarChart></ResponsiveContainer>;
    if (chartType === 'pie' || chartType === 'donut') return <ResponsiveContainer width="100%" height={340}><PieChart><Pie data={regionData} dataKey="value" nameKey="name" cx="50%" cy="48%" outerRadius={116} innerRadius={chartType === 'donut' ? 66 : 0} paddingAngle={2} label={({ name, percent }) => `${name} ${(percent * 100).toFixed(1)}%`}>{regionData.map((item, index) => <Cell key={item.name} fill={REGION_COLORS[index % REGION_COLORS.length]} />)}</Pie><Tooltip formatter={value => [formatNumber(value), metricLabel]} /><Legend /></PieChart></ResponsiveContainer>;
    if (chartType === 'treemap') return <ResponsiveContainer width="100%" height={360}><Treemap data={territoryData.slice(0, 60)} dataKey="value" nameKey="name" stroke="#fff" fill="#147f9a" aspectRatio={4 / 3} content={<TreemapNode />} /></ResponsiveContainer>;
    if (chartType === 'radar') return <ResponsiveContainer width="100%" height={340}><RadarChart data={regionData} outerRadius="72%"><PolarGrid /><PolarAngleAxis dataKey="name" /><PolarRadiusAxis tickFormatter={formatNumber} /><Radar dataKey="value" name={metricLabel} stroke="#147f9a" fill="#147f9a" fillOpacity={.24} /><Tooltip formatter={value => [formatNumber(value), metricLabel]} /></RadarChart></ResponsiveContainer>;
    if (chartType === 'histogram') return <ResponsiveContainer width="100%" height={320}><BarChart data={histogram} margin={{ top: 10, right: 20, left: 4, bottom: 40 }}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" angle={-25} textAnchor="end" interval={0} height={64} tick={{ fontSize: 10 }} /><YAxis allowDecimals={false} /><Tooltip formatter={value => [formatNumber(value), 'Territórios']} /><Bar dataKey="count" name="Territórios" fill="#147f9a" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer>;
    if (chartType === 'boxplot') return <BoxPlot values={values} />;
    if (chartType === 'violin') return <ViolinPlot values={values} />;
    if (chartType === 'dotplot') return <div className="annual-dotplot">{sortedTerritories.map((item, index) => <div key={item.key}><span>{item.name}</span><div><i style={{ width: `${Math.max(1, item.value / Math.max(1, territoryData[0].value) * 100)}%` }} /></div><b>{formatNumber(item.value)}</b><small>#{index + 1}</small></div>)}</div>;
    if (chartType === 'scatter') return <ResponsiveContainer width="100%" height={340}><ScatterChart margin={{ top: 12, right: 18, left: 12, bottom: 10 }}><CartesianGrid strokeDasharray="3 3" /><XAxis type="number" dataKey="notification_count" name="Notificações" tickFormatter={formatNumber} /><YAxis type="number" dataKey="probable_cases" name="Casos prováveis" tickFormatter={formatNumber} /><Tooltip cursor={{ strokeDasharray: '3 3' }} formatter={value => formatNumber(value)} /><Scatter data={scatterRows} fill="#147f9a" /></ScatterChart></ResponsiveContainer>;
    if (chartType === 'bubble') return <ResponsiveContainer width="100%" height={340}><ScatterChart margin={{ top: 12, right: 18, left: 12, bottom: 10 }}><CartesianGrid strokeDasharray="3 3" /><XAxis type="number" dataKey="notification_count" name="Notificações" tickFormatter={formatNumber} /><YAxis type="number" dataKey="probable_cases" name="Casos prováveis" tickFormatter={formatNumber} /><ZAxis type="number" dataKey="confirmed_cases" name="Casos confirmados" range={[45, 520]} /><Tooltip cursor={{ strokeDasharray: '3 3' }} formatter={value => formatNumber(value)} /><Scatter data={bubbleRows} fill="#147f9a" fillOpacity={0.62} /></ScatterChart></ResponsiveContainer>;
    if (chartType === 'heatmap') return <Heatmap values={heatmapValues} years={years} diseases={availableDiseases} metricLabel={metricLabel} />;
    return null;
  };

  return <section className="annual-infographic-suite" aria-labelledby="annual-infographic-title">
    <header className="annual-infographic-header"><div><span className="eyebrow">CENTRAL DE VISUALIZAÇÃO</span><h2 id="annual-infographic-title"><ChartNoAxesCombined size={22} /> Infográficos epidemiológicos</h2><p>Escolha a representação analítica. Todas as visualizações usam os agregados carregados do SINAN e identificam quando os dados não permitem determinado gráfico.</p></div><span className="annual-infographic-count">{formatNumber(currentRows.length)} registros no recorte territorial</span></header>
    <div className="annual-infographic-controls">
      <label>Tipo de infográfico<select value={chartType} onChange={event => setChartType(event.target.value)}>{CHART_OPTIONS.map(group => <optgroup key={group.group} label={group.group}>{group.items.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</optgroup>)}</select></label>
      <label>Indicador<select value={metric} onChange={event => setMetric(event.target.value)}>{METRICS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      <label>Doença<select value={activeDisease} onChange={event => setDisease(event.target.value)} disabled={isMatrixChart}>{availableDiseases.map(value => <option value={value} key={value}>{DISEASE_LABELS[value] || value}</option>)}</select></label>
      <label>{isTemporalChart || isMatrixChart ? 'Período da consulta' : 'Ano de referência'}<select value={String(activeYear ?? '')} onChange={event => setYear(event.target.value)} disabled={isTemporalChart || isMatrixChart}>{availableYears.map(value => <option value={value} key={value}>{value}{value === 2026 ? ' · parcial' : ''}</option>)}</select></label>
    </div>
    {!dataAvailable ? <div className="annual-infographic-empty"><Info size={19} /><b>Não há dados suficientes para gerar infográficos</b><span>{metricUnavailableReason || 'Consulte uma série anual com valores numéricos publicados. Nenhum valor será estimado para preencher os gráficos.'}</span></div> : <>
      {isMatrixChart ? <div className="annual-infographic-empty annual-infographic-context-note"><Info size={19} /><b>Matriz multidoença e multianual</b><span>A visualização considera todas as doenças e todos os anos incluídos na consulta oficial. Os seletores de doença e ano focal não se aplicam a esta matriz.</span></div> : isTemporalChart ? <div className="annual-infographic-kpis" aria-label="Resumo da série histórica">
        <article><span>Anos com valor publicado</span><b>{formatNumber(yearSeries.length)}</b><small>Períodos da série oficial disponíveis</small></article>
        <article><span>Primeiro ano disponível</span><b>{firstTemporalPoint?.year ?? '—'}</b><small>{firstTemporalPoint ? formatNumber(firstTemporalPoint.value) : 'Sem valor'}</small></article>
        <article><span>Último ano disponível</span><b>{lastTemporalPoint?.year ?? '—'}{lastTemporalPoint?.year === 2026 ? '*' : ''}</b><small>{lastTemporalPoint ? formatNumber(lastTemporalPoint.value) : 'Sem valor'}</small></article>
        <article><span>Variação absoluta no período</span><b>{temporalDifference === null ? '—' : formatNumber(temporalDifference)}</b><small>{temporalPercentage === null ? 'Variação percentual indisponível' : `${temporalPercentage > 0 ? '+' : ''}${temporalPercentage.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% em relação ao primeiro ano`}</small></article>
      </div> : territoryData.length > 0 ? <div className="annual-infographic-kpis" aria-label="Resumo numérico do recorte">
        <article><span>{rateIsNonAdditive ? 'Incidência agregada ponderada' : 'Total do indicador'}</span><b>{totalValue === null ? '—' : formatNumber(totalValue)}</b><small>{rateIsNonAdditive ? 'Soma de casos prováveis ÷ soma da população × 100 mil' : metricLabel + ' somados no nível territorial selecionado'}</small></article>
        <article><span>Maior valor territorial</span><b>{territoryData[0].name}</b><small>{formatNumber(territoryData[0].value)}</small></article>
        <article><span>Mediana territorial</span><b>{medianValue === null ? '—' : formatNumber(medianValue)}</b><small>Distribuição entre {formatNumber(values.length)} territórios</small></article>
        <article><span>Territórios com valor</span><b>{formatNumber(territoryData.length)}</b><small>Registros com medida numérica publicada</small></article>
      </div> : <div className="annual-infographic-empty"><Info size={19} /><b>Indicador principal indisponível neste recorte</b><span>O gráfico selecionado usa outras medidas publicadas; os indicadores-resumo não serão substituídos por zero.</span></div>}
      <div className="annual-infographic-chart-heading"><div><span>{chartContextLabel} · {chartMeasureLabel}</span><h3>{CHART_OPTIONS.flatMap(group => group.items).find(item => item[0] === chartType)?.[1]}</h3><p>{typeDescription[chartType]}</p></div><div className="annual-infographic-chart-actions"><span>Fonte: {sourceLabel}</span><button type="button" className="btn-outline-custom" onClick={downloadChartCsv} disabled={!chartExportRows().length}><Download size={14} /> Exportar CSV</button></div></div>
      <div className="annual-infographic-chart">{renderChart()}</div>
      <div className="annual-infographic-notes"><b>Como interpretar</b><span>Território: {scopeLabel}. Unidade: {chartMeasureLabel.toLocaleLowerCase('pt-BR')}. Abrangência: {currentRows[0]?.territory_level === 'municipality' ? 'municípios' : 'Unidades da Federação'}. Os gráficos de distribuição consideram cada território como uma observação. Não representam pacientes. {metricCoverageNote} {rateIsNonAdditive ? 'As taxas regionais e temporais são ponderadas por casos e população; taxas individuais nunca são somadas.' : 'Indicadores absolutos são agregados apenas quando todos os valores do grupo estão disponíveis.'}</span></div>
    </>}
    <section className="annual-chart-limitations"><h3>Visualizações que dependem de outras variáveis</h3><div>{NOT_APPLICABLE.map(([title, reason]) => <article key={title}><b>{title}</b><span>{reason}</span></article>)}</div></section>
    {availableYears.includes(2026) && <p className="annual-infographic-partial-note">* 2026 é um ano parcial. Comparações temporais devem considerar essa diferença de cobertura.</p>}
  </section>;
}

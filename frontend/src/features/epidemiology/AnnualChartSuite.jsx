import { useMemo, useState } from 'react';
import { ChartNoAxesCombined, Info } from 'lucide-react';
import { formatNumber } from '../../lib/data.js';
import { INCIDENCE_METRIC } from './annualMetricUtils.js';
import { buildAnnualChartModel } from './annualChartData.js';
import AnnualTrendChart from './AnnualTrendChart.jsx';
import './annual-charts.css';

const DISEASES = {
  dengue: { label: 'Dengue', color: '#147f9a' },
  chikungunya: { label: 'Chikungunya', color: '#d18b35' },
  zika: { label: 'Zika', color: '#7c6eb3' }
};
const METRICS = [
  { key: 'probable_cases', label: 'Casos prováveis', unit: 'casos' },
  { key: INCIDENCE_METRIC, label: 'Incidência', unit: 'casos por 100 mil habitantes' }
];
const diseaseName = key => DISEASES[key]?.label || key;
const diseaseColor = key => DISEASES[key]?.color || '#147f9a';
const CHART_WIDTH = 900;
const CHART_HEIGHT = 330;
const CHART_MARGIN = { top: 18, right: 34, bottom: 48, left: 92 };
const CHART_PLOT_WIDTH = CHART_WIDTH - CHART_MARGIN.left - CHART_MARGIN.right;
const CHART_PLOT_HEIGHT = CHART_HEIGHT - CHART_MARGIN.top - CHART_MARGIN.bottom;

function chartScale(values) {
  const max = Math.max(0, ...values.filter(Number.isFinite));
  const raw = max > 0 ? max / 4 : 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = Math.ceil(raw / magnitude) * magnitude;
  return { max: Math.max(step * 4, step), ticks: Array.from({ length: 5 }, (_, index) => index * step) };
}

function ComparisonSeriesChart({ items, unit }) {
  const scale = chartScale(items.map(item => item.value).filter(value => value !== null));
  const top = 12;
  const rowGap = 54;
  const height = Math.max(220, top + items.length * rowGap + 50);
  const plotWidth = CHART_PLOT_WIDTH;
  const x = value => CHART_MARGIN.left + value / scale.max * plotWidth;
  return <div className="annual-chart-plot annual-svg-chart-wrap">
    <svg className="annual-svg-chart" viewBox={'0 0 ' + CHART_WIDTH + ' ' + height} role="img" aria-label={'Comparação de ' + items.length + ' séries por ' + unit}>
      {scale.ticks.map(tick => {
        const tickX = x(tick);
        return <g key={tick}>
          <line x1={tickX} x2={tickX} y1={CHART_MARGIN.top} y2={height - 38} stroke="var(--line)" strokeWidth="1" />
          <text x={tickX} y={height - 15} textAnchor="middle" fill="var(--muted)" fontSize="12">{formatNumber(tick)}</text>
        </g>;
      })}
      {items.map((item, index) => {
        const y = top + index * rowGap;
        const available = item.value !== null && Number.isFinite(item.value);
        const barWidth = available ? Math.max(2, item.value / scale.max * plotWidth) : 0;
        return <g key={item.key}>
          <text x={CHART_MARGIN.left} y={y + 12} fill="var(--text)" fontSize="13" fontWeight="700">{item.label}</text>
          {available
            ? <>
                <rect x={CHART_MARGIN.left} y={y + 19} width={barWidth} height="17" rx="7" fill={item.color} />
                <text x={Math.min(CHART_WIDTH - 8, CHART_MARGIN.left + barWidth + 9)} y={y + 32} fill="var(--text)" fontSize="12" fontWeight="700">{formatNumber(item.value)}</text>
              </>
            : <text x={CHART_MARGIN.left} y={y + 33} fill="var(--muted)" fontSize="11">Indisponível</text>}
        </g>;
      })}
    </svg>
    <p className="annual-chart-ranking-unit">Unidade: {unit}. Valores consolidados sobre todos os territórios retornados.</p>
  </div>;
}

function TemporalSeriesChart({ data, unit, label, color }) {
  const values = data.map(item => item.value).filter(value => value !== null && Number.isFinite(value));
  const scale = chartScale(values);
  const x = index => CHART_MARGIN.left + index * CHART_PLOT_WIDTH / Math.max(1, data.length - 1);
  const y = value => CHART_MARGIN.top + CHART_PLOT_HEIGHT - value / scale.max * CHART_PLOT_HEIGHT;
  const segments = [];
  let segment = [];
  data.forEach((item, index) => {
    if (item.value === null || !Number.isFinite(item.value)) {
      if (segment.length) segments.push(segment);
      segment = [];
    } else segment.push({ x: x(index), y: y(item.value), year: item.year, value: item.value });
  });
  if (segment.length) segments.push(segment);
  const path = segments.map(part => part.map((point, index) => (index === 0 ? 'M' : 'L') + point.x.toFixed(2) + ',' + point.y.toFixed(2)).join(' ')).join(' ');
  return <div className="annual-chart-plot annual-svg-chart-wrap">
    <svg className="annual-svg-chart" viewBox={'0 0 ' + CHART_WIDTH + ' ' + CHART_HEIGHT} role="img" aria-label={'Evolução anual de ' + label}>
      {scale.ticks.map(tick => {
        const tickY = y(tick);
        return <g key={tick}>
          <line x1={CHART_MARGIN.left} x2={CHART_WIDTH - CHART_MARGIN.right} y1={tickY} y2={tickY} stroke="var(--line)" strokeWidth="1" />
          <text x={CHART_MARGIN.left - 12} y={tickY + 4} textAnchor="end" fill="var(--muted)" fontSize="12">{formatNumber(tick)}</text>
        </g>;
      })}
      {data.map((item, index) => <text key={item.year} x={x(index)} y={CHART_HEIGHT - 13} textAnchor="middle" fill="var(--muted)" fontSize="12">{item.year}</text>)}
      {path && <path d={path} fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
      {segments.flat().map(point => <circle key={point.year} cx={point.x} cy={point.y} r="5" fill={color} stroke="var(--surface)" strokeWidth="2"><title>{label} · {point.year}: {formatNumber(point.value)} {unit}</title></circle>)}
    </svg>
    <p className="annual-chart-ranking-unit">Unidade: {unit}. Anos sem valor publicado permanecem sem ponto na linha.</p>
  </div>;
}

function ChartCard({ title, subtitle, children, className = '' }) {
  return <article className={`annual-chart-card ${className}`}>
    <header><div><h3>{title}</h3><p>{subtitle}</p></div></header>
    {children}
  </article>;
}

function EmptyChart({ children }) {
  return <div className="annual-chart-empty"><Info size={18} /><span>{children}</span></div>;
}

export default function AnnualChartSuite({ rows = [], filters = {}, sourceLabel = 'Ministério da Saúde — SINAN', scopeLabel = 'Território consultado', trendSeries = [], trendLoading = false, trendError = '' }) {
  const [metric, setMetric] = useState('probable_cases');
  const selectedMetric = METRICS.find(item => item.key === metric) || METRICS[0];
  const metricLabel = selectedMetric.label;
  const unit = selectedMetric.unit;
  const model = useMemo(() => buildAnnualChartModel(rows, metric), [rows, metric]);
  const { combinations, ranked, series, temporal } = model;
  const isPartial = combinations.some(item => item.year === 2026);
  const seriesWithLabels = series.map(item => ({ ...item, label: `${diseaseName(item.disease)} · ${item.year}${item.year === 2026 ? ' (parcial)' : ''}`, color: diseaseColor(item.disease) }));
  const hasRows = rows.length > 0;
  const hasAnyValue = ranked.length > 0;
  const context = `${(filters.doencas || []).map(diseaseName).join(', ') || 'Doenças consultadas'} · ${(filters.anos || []).join(', ') || 'período consultado'} · ${scopeLabel}`;

  return <section className="annual-chart-suite" aria-labelledby="annual-charts-title">
    <header className="annual-chart-suite-heading">
      <div><span className="eyebrow">LEITURA DOS RESULTADOS</span><h2 id="annual-charts-title"><ChartNoAxesCombined size={21} /> Gráficos da consulta</h2><p>Visualizações selecionadas automaticamente a partir dos dados publicados para este recorte.</p></div>
      <div className="annual-chart-heading-actions"><label htmlFor="annual-chart-metric">Indicador</label><select id="annual-chart-metric" value={metric} onChange={event => setMetric(event.target.value)}>{METRICS.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select><span className="annual-chart-source">Fonte: {sourceLabel}</span></div>
    </header>
    <div className="annual-chart-context"><b>{context}</b><span>Indicador: {metricLabel.toLowerCase()} · Unidade: {unit}. Dados ausentes permanecem sem valor e não são convertidos em zero.</span></div>
    <AnnualTrendChart series={trendSeries} loading={trendLoading} error={trendError} />
    {!hasRows ? <EmptyChart>Não há registros disponíveis para construir gráficos neste recorte.</EmptyChart> : !hasAnyValue ? <EmptyChart>Os registros foram carregados, mas não há valores publicados para o indicador principal.</EmptyChart> : <div className="annual-chart-grid">
      {combinations.length === 1 && <ChartCard title={metric === INCIDENCE_METRIC ? "Territórios com maior incidência" : "Territórios com mais casos prováveis"} subtitle={`${seriesWithLabels[0]?.label || ''} · ${scopeLabel}. Exibidos até 15 territórios com valor publicado.`}>
        <div className="annual-chart-plot annual-chart-ranking">
          {ranked.slice(0, 15).map((item, index) => {
            const maximum = Math.max(1, ...ranked.slice(0, 15).map(entry => entry.value));
            const width = Math.max(0, Math.min(100, item.value / maximum * 100));
            return <div className="annual-chart-ranking-row" key={`${item.disease}-${item.year}-${item.name}-${index}`}>
              <div className="annual-chart-ranking-heading">
                <span className="annual-chart-ranking-position">{index + 1}</span>
                <b>{item.name}</b>
                <strong>{formatNumber(item.value)}</strong>
              </div>
              <div className="annual-chart-ranking-track" role="img" aria-label={`${item.name}: ${formatNumber(item.value)} ${unit}`}>
                <span style={{ width: `${width}%`, background: seriesWithLabels[0]?.color || '#147f9a' }} />
              </div>
            </div>;
          })}
          <p className="annual-chart-ranking-unit">Unidade: {unit}</p>
        </div>
      </ChartCard>}

      {combinations.length > 1 && <ChartCard title="Comparação entre as séries consultadas" subtitle="Cada barra representa uma combinação de doença e ano, calculada sobre o conjunto completo de territórios retornados.">
        <ComparisonSeriesChart items={seriesWithLabels} unit={unit} />
      </ChartCard>}

      {temporal && <ChartCard title="Evolução anual" subtitle={`${diseaseName(combinations[0].disease)} · ${scopeLabel}. A linha considera apenas os anos e territórios incluídos na consulta.`}>
        {temporal.some(item => item.value !== null) ? <TemporalSeriesChart data={temporal} unit={unit} label={metricLabel} color={diseaseColor(combinations[0].disease)} /> : <EmptyChart>Não há valores suficientes para construir a evolução temporal.</EmptyChart>}
        {isPartial && <p className="annual-chart-note">2026 é parcial e não deve ser interpretado como ano fechado.</p>}
      </ChartCard>}

      {combinations.length > 1 && <ChartCard title="Resumo numérico das séries" subtitle="Valores consolidados, sem misturar casos absolutos e taxas.">
        <div className="annual-chart-series-summary">{seriesWithLabels.map(item => <div key={item.key}><span><i style={{ background: item.color }} />{item.label}</span><b>{item.value === null ? 'Indisponível' : formatNumber(item.value)}</b></div>)}</div>
        {metric === INCIDENCE_METRIC && <p className="annual-chart-note">Incidência calculada pela soma de casos dividida pela soma da população do mesmo recorte, multiplicada por 100 mil. Se faltar denominador, o resultado permanece indisponível.</p>}
      </ChartCard>}
    </div>}
    {isPartial && <p className="annual-chart-note">O ano de 2026 contém dados parciais. Comparações com anos completos exigem cautela.</p>}
  </section>;
}

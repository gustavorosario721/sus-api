import { useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis
} from 'recharts';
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
const formatTick = value => formatNumber(value);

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
  const { combinations, ranked, grouped, series, temporal } = model;
  const isPartial = combinations.some(item => item.year === 2026);
  const seriesWithLabels = series.map(item => ({ ...item, label: `${diseaseName(item.disease)} · ${item.year}${item.year === 2026 ? ' (parcial)' : ''}`, color: diseaseColor(item.disease) }));
  const groupedKeys = series.map(item => item.key);
  const hasRows = rows.length > 0;
  const hasAnyValue = ranked.length > 0;
  const context = `${(filters.doencas || []).map(diseaseName).join(', ') || 'Doenças consultadas'} · ${(filters.anos || []).join(', ') || 'período consultado'} · ${scopeLabel}`;

  return <section className="annual-chart-suite" aria-labelledby="annual-charts-title">
    <header className="annual-chart-suite-heading">
      <div><span className="eyebrow">LEITURA DOS RESULTADOS</span><h2 id="annual-charts-title"><ChartNoAxesCombined size={21} /> Gráficos da consulta</h2><p>Visualizações selecionadas automaticamente a partir dos dados publicados para este recorte.</p></div>
      <div className="annual-chart-heading-actions"><label htmlFor="annual-chart-metric">Indicador</label><select id="annual-chart-metric" value={metric} onChange={event => setMetric(event.target.value)}>{METRICS.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select><span className="annual-chart-source">Fonte: {sourceLabel}</span></div>
    </header>
    <div className="annual-chart-context"><b>{context}</b><span>Indicador: {metricLabel.toLowerCase()} · Unidade: {unit}. Dados ausentes permanecem sem valor e não são convertidos em zero.</span></div>
    {!hasRows ? <EmptyChart>Não há registros disponíveis para construir gráficos neste recorte.</EmptyChart> : !hasAnyValue ? <EmptyChart>Os registros foram carregados, mas não há valores publicados para o indicador principal.</EmptyChart> : <div className="annual-chart-grid">
      <AnnualTrendChart series={trendSeries} loading={trendLoading} error={trendError} />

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
        <div className="annual-chart-series-legend">{seriesWithLabels.map(item => <span key={item.key}><i style={{ background: item.color }} />{item.label}</span>)}</div>
        <div className="annual-chart-plot"><ResponsiveContainer width="100%" height={Math.max(280, Math.min(520, grouped.slice(0, 12).length * 38 + 70))}>
          <BarChart data={grouped.slice(0, 12)} layout="vertical" margin={{ top: 8, right: 20, bottom: 8, left: 12 }}>
            <CartesianGrid strokeDasharray="3 3" horizontal={false} />
            <XAxis type="number" tickFormatter={formatTick} label={{ value: unit, position: 'insideBottom', offset: -4 }} />
            <YAxis type="category" dataKey="name" width={115} tick={{ fontSize: 10 }} />
            <Tooltip formatter={(value, name) => [`${formatNumber(value)} ${unit}`, seriesWithLabels.find(item => item.key === name)?.label || name]} />
            <Legend formatter={key => seriesWithLabels.find(item => item.key === key)?.label || key} />
            {groupedKeys.map(itemKey => <Bar key={itemKey} dataKey={itemKey} name={itemKey} fill={seriesWithLabels.find(item => item.key === itemKey)?.color || '#147f9a'} radius={[0, 4, 4, 0]} />)}
          </BarChart>
        </ResponsiveContainer></div>
      </ChartCard>}

      {temporal && <ChartCard title="Evolução anual" subtitle={`${diseaseName(combinations[0].disease)} · ${scopeLabel}. A linha considera apenas os anos e territórios incluídos na consulta.`}>
        {temporal.some(item => item.value !== null) ? <div className="annual-chart-plot"><ResponsiveContainer width="100%" height={300}>
          <LineChart data={temporal} margin={{ top: 12, right: 20, bottom: 8, left: 8 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="year" />
            <YAxis tickFormatter={formatTick} label={{ value: unit, angle: -90, position: 'insideLeft' }} />
            <Tooltip formatter={value => [`${formatNumber(value)} ${unit}`, metricLabel]} labelFormatter={year => `Ano ${year}${Number(year) === 2026 ? ' · parcial' : ''}`} />
            <Line type="monotone" dataKey="value" name={metricLabel} stroke={diseaseColor(combinations[0].disease)} strokeWidth={2.5} connectNulls={false} activeDot={{ r: 5 }} />
          </LineChart>
        </ResponsiveContainer></div> : <EmptyChart>Não há valores suficientes para construir a evolução temporal.</EmptyChart>}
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

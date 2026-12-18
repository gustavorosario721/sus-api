import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis
} from 'recharts';
import { ChartNoAxesCombined, Info } from 'lucide-react';
import { formatNumber } from '../../lib/data.js';
import { buildAnnualComparisonChartData } from './annualComparison.js';
import './annual-charts.css';

const METRICS = [
  { key: 'probable_cases', label: 'Casos prováveis', unit: 'casos' },
  { key: 'incidence_rate_per_100k', label: 'Incidência', unit: 'casos por 100 mil habitantes' }
];

export default function AnnualComparisonCharts({ series = [], metric = 'probable_cases', onMetricChange, sourceLabel = 'Ministério da Saúde — SINAN / IBGE' }) {
  const model = buildAnnualComparisonChartData(series, metric);
  const selectedMetric = METRICS.find(item => item.key === metric) || METRICS[0];
  const hasValues = model.availableRows.length > 0;
  const partial = series.some(item => String(item.year) === '2026');

  return <section className="annual-chart-suite annual-comparison-chart-suite" aria-labelledby="annual-comparison-chart-suite-title">
    <header className="annual-chart-suite-heading">
      <div>
        <span className="eyebrow">LEITURA DOS RESULTADOS</span>
        <h2 id="annual-comparison-chart-suite-title"><ChartNoAxesCombined size={21} /> Gráficos da consulta</h2>
        <p>Visualizações geradas automaticamente a partir das séries comparadas.</p>
      </div>
      <div className="annual-chart-heading-actions">
        <label htmlFor="annual-comparison-chart-indicator">Indicador</label>
        <select id="annual-comparison-chart-indicator" value={metric} onChange={event => onMetricChange?.(event.target.value)}>
          {METRICS.map(item => <option value={item.key} key={item.key}>{item.label}</option>)}
        </select>
        <span className="annual-chart-source">Fonte: {sourceLabel}</span>
      </div>
    </header>
    <div className="annual-chart-context">
      <b>{series.map(item => item.label).join(' · ')}</b>
      <span>{selectedMetric.label} · Unidade: {selectedMetric.unit}. Valores indisponíveis não são convertidos em zero.</span>
    </div>
    {!hasValues ? <div className="annual-chart-empty"><Info size={18}/><span>Não há valores publicados suficientes para gerar este gráfico. Verifique a disponibilidade dos dados e do denominador populacional.</span></div> : <>
      <article className="annual-chart-card annual-chart-comparison-card">
        <header>
          <div>
            <h3>{model.sameTerritoryDisease ? 'Evolução temporal no mesmo território' : 'Comparação entre as séries selecionadas'}</h3>
            <p>{model.sameTerritoryDisease
              ? 'A doença e o território são os mesmos; cada ponto representa um ano diferente.'
              : 'Cada barra representa uma série com doença, ano e território próprios.'}</p>
          </div>
        </header>
        <div className="annual-chart-plot annual-comparison-chart-plot">
          <ResponsiveContainer width="100%" height={Math.max(320, Math.min(560, series.length * 52 + 100))}>
            {model.sameTerritoryDisease ? (
              <LineChart data={model.temporalRows} margin={{ top: 18, right: 28, bottom: 18, left: 12 }}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="year" tickFormatter={value => String(value)} />
                <YAxis tickFormatter={value => formatNumber(value)} />
                <Tooltip formatter={value => [value === null ? 'Indisponível' : formatNumber(value) + ' ' + selectedMetric.unit, selectedMetric.label]}
                  labelFormatter={year => 'Ano ' + year + (String(year) === '2026' ? ' · parcial' : '')} />
                <Line type="monotone" dataKey="value" name={selectedMetric.label} stroke="#176b87" strokeWidth={3} connectNulls={false} activeDot={{ r: 6 }} />
              </LineChart>
            ) : (
              <BarChart data={model.rows} layout="vertical" margin={{ top: 14, right: 78, bottom: 18, left: 10 }} barCategoryGap="24%">
                <CartesianGrid strokeDasharray="3 5" horizontal={false} />
                <XAxis type="number" tickFormatter={value => formatNumber(value)} />
                <YAxis type="category" dataKey="label" width={205} tick={{ fontSize: 11 }} />
                <Tooltip formatter={value => [value === null ? 'Indisponível' : formatNumber(value) + ' ' + selectedMetric.unit, selectedMetric.label]} />
                <Bar dataKey="value" name={selectedMetric.label} radius={[0, 7, 7, 0]} maxBarSize={36}>
                  {model.rows.map((item, index) => <Cell key={item.id || index} fill={item.color} />)}
                  <LabelList dataKey="value" position="right" formatter={value => value === null ? '' : formatNumber(value)} fill="#233b4b" fontSize={12} fontWeight={700} />
                </Bar>
              </BarChart>
            )}
          </ResponsiveContainer>
        </div>
      </article>
      <div className="annual-chart-series-summary annual-comparison-chart-summary">
        {model.rows.map((item, index) => <div key={item.id || index}>
          <span><i style={{ background: item.color }} />{item.label}</span>
          <b>{item.value === null ? 'Indisponível' : formatNumber(item.value)}</b>
        </div>)}
      </div>
      {metric === 'incidence_rate_per_100k' && <p className="annual-chart-note">A incidência é calculada pela soma de casos dividida pela soma da população do mesmo ano e território, multiplicada por 100 mil. Denominadores ausentes permanecem indisponíveis.</p>}
    </>}
    {partial && <p className="annual-chart-note">O ano de 2026 contém dados parciais e não deve ser interpretado como ano epidemiológico completo.</p>}
  </section>;
}

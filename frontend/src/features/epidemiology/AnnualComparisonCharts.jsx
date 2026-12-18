import { ChartNoAxesCombined, Info } from 'lucide-react';
import { formatNumber } from '../../lib/data.js';
import { buildAnnualComparisonChartData } from './annualComparison.js';
import './annual-charts.css';

const METRICS = [
  { key: 'probable_cases', label: 'Casos prováveis', unit: 'casos' },
  { key: 'incidence_rate_per_100k', label: 'Incidência', unit: 'casos por 100 mil habitantes' }
];

export default function AnnualComparisonCharts({
  series = [],
  metric = 'probable_cases',
  onMetricChange,
  sourceLabel = 'Ministério da Saúde — SINAN / IBGE'
}) {
  const model = buildAnnualComparisonChartData(series, metric);
  const selectedMetric = METRICS.find(item => item.key === metric) || METRICS[0];
  const availableValues = model.availableRows.map(item => item.value);
  const maxValue = Math.max(0, ...availableValues);
  const hasValues = availableValues.length > 0;
  const partial = series.some(item => String(item.year) === '2026');

  return <section className="annual-chart-suite annual-comparison-chart-suite" aria-labelledby="annual-comparison-chart-suite-title">
    <header className="annual-chart-suite-heading">
      <div>
        <span className="eyebrow">LEITURA DOS RESULTADOS</span>
        <h2 id="annual-comparison-chart-suite-title"><ChartNoAxesCombined size={21} /> Gráficos da consulta</h2>
        <p>Visualização comparativa gerada a partir dos valores publicados para cada série.</p>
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
      <b>{series.map(item => item.label).join(' · ') || 'Aguardando séries de comparação'}</b>
      <span>{selectedMetric.label} · Unidade: {selectedMetric.unit}. Valores ausentes permanecem indisponíveis e não são convertidos em zero.</span>
    </div>

    {series.length === 0 ? (
      <div className="annual-chart-empty"><Info size={18}/><span>Execute uma comparação para gerar as visualizações das séries selecionadas.</span></div>
    ) : (
      <article className="annual-chart-card annual-chart-comparison-card">
        <header>
          <div>
            <h3>{model.sameTerritoryDisease ? 'Comparação temporal no mesmo território' : 'Comparação entre as séries selecionadas'}</h3>
            <p>{model.sameTerritoryDisease
              ? 'A doença e o território são os mesmos; cada barra representa um ano diferente.'
              : 'Cada barra representa uma combinação independente de doença, ano e território.'}</p>
          </div>
        </header>

        <div className="annual-comparison-bars" role="list" aria-label={`Gráfico de barras: ${selectedMetric.label}`}>
          {model.rows.map((item, index) => {
            const width = item.value === null || maxValue <= 0
              ? 0
              : Math.max(1, (item.value / maxValue) * 100);
            return <div className="annual-comparison-bar-row" role="listitem" key={item.id || index}>
              <div className="annual-comparison-bar-heading">
                <span className="annual-comparison-bar-marker" style={{ background: item.color }} />
                <b>{item.label}</b>
                <strong>{item.value === null ? 'Indisponível' : formatNumber(item.value)}</strong>
              </div>
              <div className={`annual-comparison-bar-track${item.value === null ? ' is-unavailable' : ''}`} aria-label={item.value === null ? 'Valor indisponível' : `${formatNumber(item.value)} ${selectedMetric.unit}`}>
                {item.value !== null && <span className="annual-comparison-bar-fill" style={{ width: `${width}%`, background: item.color }} />}
                {item.value === null && <span className="annual-comparison-bar-unavailable">Sem valor publicado</span>}
              </div>
            </div>;
          })}
        </div>

        {!hasValues && <div className="annual-chart-empty annual-comparison-no-values"><Info size={18}/><span>Nenhuma das séries possui valor numérico publicado para este indicador. Confira os registros e a cobertura territorial na tabela de detalhamento abaixo.</span></div>}
        {hasValues && model.rows.some(item => item.value === null) && <p className="annual-chart-note">Uma ou mais séries não possuem valor publicado para este indicador; elas são exibidas como indisponíveis, sem barra numérica.</p>}
        {metric === 'incidence_rate_per_100k' && <p className="annual-chart-note">A incidência é calculada com casos e população do mesmo ano e território. Denominadores ausentes permanecem indisponíveis.</p>}
      </article>
    )}

    {partial && <p className="annual-chart-note">O ano de 2026 contém dados parciais e não deve ser interpretado como ano epidemiológico completo.</p>}
  </section>;
}

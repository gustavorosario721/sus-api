import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, Plus, RefreshCw, Trash2, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { getAnnualEpidemiology } from '../../api.js';
import { fetchCompleteAnnualPages } from './annualPagination.js';
import { buildAnnualComparisonParams, summarizeAnnualComparisonSeries } from './annualComparison.js';
import { formatNumber } from '../../lib/data.js';
import './annual-comparison.css';

const DISEASES = [
  ['dengue', 'Dengue', '#147f9a'],
  ['chikungunya', 'Chikungunya', '#d18b35'],
  ['zika', 'Zika', '#7c6eb3']
];
const YEARS = Array.from({ length: 8 }, (_, index) => String(2026 - index));
const UFS = [
  ['AC','Acre'],['AL','Alagoas'],['AP','Amapá'],['AM','Amazonas'],['BA','Bahia'],['CE','Ceará'],['DF','Distrito Federal'],['ES','Espírito Santo'],['GO','Goiás'],['MA','Maranhão'],['MT','Mato Grosso'],['MS','Mato Grosso do Sul'],['MG','Minas Gerais'],['PA','Pará'],['PB','Paraíba'],['PR','Paraná'],['PE','Pernambuco'],['PI','Piauí'],['RJ','Rio de Janeiro'],['RN','Rio Grande do Norte'],['RS','Rio Grande do Sul'],['RO','Rondônia'],['RR','Roraima'],['SC','Santa Catarina'],['SP','São Paulo'],['SE','Sergipe'],['TO','Tocantins']
];
const cache = new Map();
let nextId = 1;
const newSeries = (source = {}) => ({ id: nextId++, uf: source.uf || '' });
const SERIES_COLORS = ['#176b87', '#b56b24', '#6554a4', '#24836c', '#bd4e65', '#5576b8', '#8a6b32', '#397d91'];
const seriesColor = index => SERIES_COLORS[index % SERIES_COLORS.length];
const formatMetricValue = (value, metric) => value === null ? 'Indisponível' : metric === 'incidence_rate_per_100k' ? `${formatNumber(value)} / 100 mil` : formatNumber(value);

function ComparisonTooltip({ active, payload, metricLabel }) {
  if (!active || !payload?.length) return null;
  const item = payload[0].payload;
  return <div className="annual-comparison-tooltip"><strong>{item.label}</strong><span>{metricLabel}</span><b>{formatMetricValue(item.value, item.metric)}</b></div>;
}
const seriesLabel = config => `${UFS.find(item => item[0] === config.uf)?.[1] || config.uf || 'UF não selecionada'}`;
const safeNumber = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const configError = config => `Selecione uma UF para ${seriesLabel(config)}.`;

async function fetchSeries(config, signal) {
  const cacheKey = JSON.stringify([config.disease, config.year, config.territory, config.uf, config.municipalityCode]);
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 5 * 60 * 1000) return cached.data;
  const params = buildAnnualComparisonParams(config);
  const complete = await fetchCompleteAnnualPages(getAnnualEpidemiology, params, { signal });
  cache.set(cacheKey, { data: complete.data, fetchedAt: Date.now() });
  return complete.data;
}

async function mapWithConcurrency(items, limit, task) {
  const output = new Array(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex++;
      output[index] = await task(items[index], index);
    }
  });
  await Promise.all(workers);
  return output;
}

export default function AnnualComparisonPanel({ initialFilters = {}, initialTerritory = null, onMapData }) {
  const [comparisonDisease, setComparisonDisease] = useState(initialFilters.doencas?.[0] || 'dengue');
  const [comparisonYear, setComparisonYear] = useState(String(initialFilters.anos?.[0] || '2025'));
  const [series, setSeries] = useState(() => [newSeries({ uf: initialTerritory?.uf || initialFilters.uf || '' })]);
  const [metric, setMetric] = useState('probable_cases');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef(null);

  useEffect(() => () => controller.current?.abort(), []);

  const updateSeries = useCallback((id, patch) => {
    controller.current?.abort();
    setLoading(false);
    setResults([]);
    setError('');
    onMapData?.({ rows: [], disease: comparisonDisease, year: comparisonYear });
    setSeries(current => current.map(item => item.id === id ? { ...item, ...patch } : item));
  }, [onMapData]);

  const addSeries = () => {
    if (series.length >= 8) return;
    controller.current?.abort();
    setLoading(false);
    setResults([]);
    setError('');
    onMapData?.({ rows: [], disease: comparisonDisease, year: comparisonYear });
    setSeries(current => [...current, newSeries()]);
  };

  const runComparison = async () => {
    const invalidSeries = series.find(config => !config.uf);
    if (invalidSeries) {
      setError(configError(invalidSeries));
      return;
    }
    if (new Set(series.map(item => item.uf)).size !== series.length) {
      setError('Selecione uma UF diferente em cada série para comparar estados distintos.');
      return;
    }
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLoading(true);
    setError('');
    setResults([]);
    onMapData?.({ rows: [], disease: comparisonDisease, year: comparisonYear });
    try {
      const requestCache = new Map();
      const configs = series.map(item => ({ ...item, disease: comparisonDisease, year: comparisonYear, territory: 'state' }));
      const output = await mapWithConcurrency(configs, 3, async config => {
        const key = JSON.stringify([config.disease, config.year, config.territory, config.uf]);
        if (!requestCache.has(key)) requestCache.set(key, fetchSeries(config, current.signal));
        const rows = await requestCache.get(key);
        return summarizeAnnualComparisonSeries(config, rows);
      });
      if (controller.current !== current) return;
      setResults(output);
      // O mapa apresenta a distribuição estadual completa para o mesmo recorte
      // epidemiológico compartilhado por todas as séries.
      const mapConfig = { disease: comparisonDisease, year: comparisonYear, territory: 'country', uf: '' };
      try {
        const mapRows = await fetchSeries(mapConfig, current.signal);
        if (controller.current === current) onMapData?.({ rows: mapRows, disease: mapConfig.disease, year: String(mapConfig.year) });
      } catch (mapError) {
        if (mapError.name === 'AbortError') throw mapError;
        if (controller.current === current) onMapData?.({ rows: [], disease: mapConfig.disease, year: String(mapConfig.year), error: mapError.message || 'Não foi possível carregar os valores estaduais para o mapa.' });
      }
    } catch (reason) {
      if (reason.name !== 'AbortError' && controller.current === current) {
        current.abort();
        setError(reason.message || 'Não foi possível montar a comparação.');
      }
    } finally {
      if (controller.current === current) setLoading(false);
    }
  };

  const chartRows = useMemo(() => results.map((item, index) => ({
    ...item,
    metric,
    color: seriesColor(index),
    value: safeNumber(item[metric])
  })), [results, metric]);
  const metricLabel = metric === 'probable_cases' ? 'Casos prováveis (casos)' : 'Incidência (casos por 100 mil habitantes)';
  const hasComparableValues = chartRows.some(item => item.value !== null);

  return <section className="annual-comparison-panel" aria-labelledby="annual-comparison-title">
    <header className="annual-comparison-heading">
      <div><span className="eyebrow">ANÁLISE MULTIDIMENSIONAL</span><h2 id="annual-comparison-title">Comparar séries epidemiológicas</h2><p>Escolha uma doença e um ano para todas as séries. Depois, selecione as UFs que deseja comparar; o mapa usa exatamente o mesmo recorte epidemiológico.</p></div>
      <button type="button" className="btn-outline-custom" onClick={addSeries} disabled={series.length >= 8}><Plus size={15} /> Adicionar série</button>
    </header>
    <div className="annual-comparison-global-filters">
      <label>Doença<select value={comparisonDisease} onChange={event => { controller.current?.abort(); setLoading(false); setComparisonDisease(event.target.value); setResults([]); setError(''); onMapData?.({ rows: [], disease: event.target.value, year: comparisonYear }); }}>
        {DISEASES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
      </select></label>
      <label>Ano<select value={comparisonYear} onChange={event => { controller.current?.abort(); setLoading(false); setComparisonYear(event.target.value); setResults([]); setError(''); onMapData?.({ rows: [], disease: comparisonDisease, year: event.target.value }); }}>
        {YEARS.map(year => <option value={year} key={year}>{year}{year === '2026' ? ' · parcial' : ''}</option>)}
      </select></label>
    </div>
    <div className="annual-comparison-series-list">
      {series.map((item, index) => <article className="annual-comparison-series" key={item.id}>
        <div className="annual-comparison-series-title"><span style={{ background: seriesColor(index) }}>{index + 1}</span><b>Série {index + 1}</b>{series.length > 1 && <button type="button" aria-label={`Remover série ${index + 1}`} onClick={() => { controller.current?.abort(); setLoading(false); setSeries(current => current.filter(entry => entry.id !== item.id)); setResults([]); onMapData?.({ rows: [], disease: comparisonDisease, year: comparisonYear }); }}><Trash2 size={15} /></button>}</div>
        <div className="annual-comparison-fields annual-comparison-state-field">
          <label>Unidade da Federação<select value={item.uf} onChange={event => updateSeries(item.id, { uf: event.target.value })}><option value="">Selecione a UF</option>{UFS.map(([uf, name]) => <option value={uf} key={uf}>{name}</option>)}</select></label>
        </div>
        <div className="annual-comparison-series-summary">{DISEASES.find(item => item[0] === comparisonDisease)?.[1]} · {seriesLabel(item)} · {comparisonYear}{comparisonYear === '2026' && <span> · ano parcial</span>}</div>
      </article>)}
    </div>
    <div className="annual-comparison-actions"><button type="button" className="btn-primary-custom" onClick={runComparison} disabled={loading || series.length < 2}>{loading ? <><RefreshCw size={14} className="spin" /> Comparando…</> : <><Activity size={15} /> Executar comparação</>}</button><span>Adicione pelo menos duas UFs. Até oito estados por comparação.</span></div>
    {error && <div className="error-panel" role="alert">{error}</div>}
    {results.length > 0 && <div className="annual-comparison-results">
      <div className="annual-comparison-results-heading">
        <div><span className="annual-comparison-kicker">RESULTADO ANALÍTICO</span><h3>Comparação entre séries</h3><p>Os valores abaixo representam exatamente as combinações consultadas.</p></div>
        <label className="annual-comparison-metric-control">Indicador<select value={metric} onChange={event => setMetric(event.target.value)}><option value="probable_cases">Casos prováveis</option><option value="incidence_rate_per_100k">Incidência por 100 mil habitantes</option></select></label>
      </div>
      {results.some(item => item.year === '2026' || item.year === 2026) && <div className="annual-comparison-alert"><AlertTriangle size={19}/><p><strong>Atenção ao ano de 2026.</strong> Os dados são parciais e não devem ser interpretados como um ano epidemiológico completo.</p></div>}
                  <div className="annual-comparison-unit"><span>INDICADOR EXIBIDO</span><strong>{metricLabel}</strong><small>{metric === 'probable_cases' ? 'Unidade: número de casos' : 'Unidade: casos por 100 mil habitantes'}</small></div>
      <div className="annual-comparison-value-grid">
        {chartRows.map((item, index) => <article className="annual-comparison-value-card" key={item.id} style={{ '--series-color': item.color }}>
          <div className="annual-comparison-value-card-top"><span className="annual-comparison-series-index">{String(index + 1).padStart(2, '0')}</span><span className="annual-comparison-series-status">{item.status === 'empty' ? 'Sem registros' : item.status === 'partial' ? 'Dados incompletos' : 'Dados disponíveis'}</span></div>
          <h4>{item.label}</h4>
          <strong className="annual-comparison-big-value">{formatMetricValue(item.value, metric)}</strong>
          <span className="annual-comparison-value-caption">{metric === 'probable_cases' ? 'casos prováveis' : 'casos por 100 mil habitantes'}</span>
          <div className="annual-comparison-value-meta"><span>{formatNumber(item.records)} registros territoriais</span>{item.missingPopulation > 0 && <span>{formatNumber(item.missingPopulation)} sem população válida</span>}{item.missingCases > 0 && <span>{formatNumber(item.missingCases)} sem casos publicados</span>}</div>
        </article>)}
      </div>
      <section className="annual-comparison-chart-panel" aria-labelledby="annual-comparison-chart-title">
        <div className="annual-comparison-chart-heading"><div><span className="annual-comparison-kicker">VISUALIZAÇÃO COMPARATIVA</span><h4 id="annual-comparison-chart-title">Valores por série</h4><p>Uma barra por combinação. O comprimento representa o indicador selecionado.</p></div></div>
        <div className="annual-comparison-legend" aria-label="Legenda das séries">
          {chartRows.map((item, index) => <span key={item.id}><i style={{ background: item.color }} /> <b>Série {index + 1}</b><em>{item.label}</em></span>)}
        </div>
        {hasComparableValues ? <div className="annual-comparison-chart"><ResponsiveContainer width="100%" height={Math.max(310, chartRows.length * 76 + 74)}>
          <BarChart data={chartRows} layout="vertical" margin={{ top: 12, right: 76, bottom: 20, left: 12 }} barCategoryGap="24%">
            <CartesianGrid strokeDasharray="3 5" horizontal={false} stroke="#dce5eb" />
            <XAxis type="number" tickFormatter={formatNumber} tick={{ fontSize: 13, fill: '#526574' }} tickLine={false} axisLine={{ stroke: '#cbd6de' }} />
            <YAxis type="category" dataKey="label" width={230} tick={{ fontSize: 13, fill: '#263b4a', fontWeight: 600 }} tickLine={false} axisLine={false} />
            <Tooltip content={<ComparisonTooltip metricLabel={metricLabel} />} cursor={{ fill: 'rgba(31, 91, 120, .06)' }} />
            <Bar dataKey="value" name={metricLabel} radius={[0, 8, 8, 0]} maxBarSize={34}>
              {chartRows.map(item => <Cell key={item.id} fill={item.color} />)}
              <LabelList dataKey="value" position="right" formatter={value => value === null ? '' : formatNumber(value)} fill="#233b4b" fontSize={13} fontWeight={700} />
            </Bar>
          </BarChart>
        </ResponsiveContainer></div> : <div className="annual-comparison-empty"><Info size={20}/><p>Não há valores disponíveis para o indicador selecionado. Os registros ausentes não foram convertidos em zero.</p></div>}
      </section>
      <section className="annual-comparison-table-panel"><div className="annual-comparison-chart-heading"><div><span className="annual-comparison-kicker">DETALHAMENTO</span><h4>Dados utilizados na comparação</h4></div></div>
        <div className="table-responsive"><table className="annual-comparison-data-table"><thead><tr><th>Série / território</th><th>Casos prováveis</th><th>População</th><th>Incidência / 100 mil</th><th>Qualidade dos dados</th></tr></thead><tbody>{chartRows.map((item, index) => <tr key={item.id}><td><span className="annual-comparison-table-series"><i style={{ background: item.color }}/><span><b>Série {index + 1}</b><small>{item.label}</small></span></span></td><td>{item.probable_cases === null ? 'Indisponível' : formatNumber(item.probable_cases)}</td><td>{item.population === null ? 'Indisponível' : formatNumber(item.population)}</td><td>{item.incidence_rate_per_100k === null ? 'Indisponível' : formatNumber(item.incidence_rate_per_100k)}</td><td>{item.status === 'empty' ? 'Nenhum registro retornado' : item.missingCases ? `${formatNumber(item.missingCases)} registro(s) sem casos` : item.missingPopulation ? `${formatNumber(item.missingPopulation)} denominador(es) ausente(s)` : <span className="annual-comparison-quality-ok"><CheckCircle2 size={15}/> Completo para os indicadores disponíveis</span>}</td></tr>)}</tbody></table></div>
      </section>
      <p className="annual-comparison-method-note">Metodologia: cada série representa uma UF para a mesma doença e ano. Casos prováveis permanecem indisponíveis se faltar valor publicado no território consultado. A incidência usa a população oficial do mesmo ano e território; se o denominador não estiver disponível, a taxa permanece indisponível. Nenhuma população é interpolada.</p>
    </div>}
  </section>;
}

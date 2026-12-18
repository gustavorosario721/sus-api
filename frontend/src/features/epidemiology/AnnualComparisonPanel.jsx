import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Plus, RefreshCw, Trash2, AlertTriangle, Search, MapPin } from 'lucide-react';
import { getAnnualEpidemiology, searchGeoPlaces } from '../../api.js';
import { fetchCompleteAnnualPages } from './annualPagination.js';
import { buildAnnualComparisonParams, summarizeAnnualComparisonSeries } from './annualComparison.js';
import AnnualComparisonCharts from './AnnualComparisonCharts.jsx';
import AnnualTrendChart from './AnnualTrendChart.jsx';
import { formatNumber } from '../../lib/data.js';
import './annual-comparison.css';

const DISEASES = [
  ['dengue', 'Dengue'], ['chikungunya', 'Chikungunya'], ['zika', 'Zika']
];
const YEARS = Array.from({ length: 8 }, (_, index) => String(2026 - index));
const HISTORICAL_YEARS = Array.from({ length: 8 }, (_, index) => String(2019 + index));
const UFS = [
  ['AC','Acre'],['AL','Alagoas'],['AP','Amapá'],['AM','Amazonas'],['BA','Bahia'],['CE','Ceará'],['DF','Distrito Federal'],['ES','Espírito Santo'],['GO','Goiás'],['MA','Maranhão'],['MT','Mato Grosso'],['MS','Mato Grosso do Sul'],['MG','Minas Gerais'],['PA','Pará'],['PB','Paraíba'],['PR','Paraná'],['PE','Pernambuco'],['PI','Piauí'],['RJ','Rio de Janeiro'],['RN','Rio Grande do Norte'],['RS','Rio Grande do Sul'],['RO','Rondônia'],['RR','Roraima'],['SC','Santa Catarina'],['SP','São Paulo'],['SE','Sergipe'],['TO','Tocantins']
];
const cache = new Map();
let nextId = 1;
const SERIES_COLORS = ['#176b87', '#b56b24', '#6554a4', '#24836c', '#bd4e65', '#5576b8', '#8a6b32', '#397d91'];
const seriesColor = index => SERIES_COLORS[index % SERIES_COLORS.length];
const safeNumber = value => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const newSeries = (source = {}) => ({
  id: nextId++,
  disease: source.disease || 'dengue',
  year: String(source.year || '2025'),
  territory: source.territory || 'country',
  uf: source.uf || '',
  ufQuery: source.uf ? (UFS.find(([code]) => code === source.uf)?.[1] || source.uf) : '',
  municipalityCode: '',
  municipalityName: '',
  municipalityQuery: '',
  municipalityOptions: [],
  municipalitySearchLoading: false,
  municipalitySearchError: ''
});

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

const initialSeriesConfig = (filters, territory) => ({
  disease: filters.doencas?.[0] || 'dengue',
  year: String(filters.anos?.[0] || '2025'),
  territory: territory?.level === 'municipality' ? 'municipality' : territory?.uf || filters.uf ? 'state' : 'country',
  uf: territory?.uf || filters.uf || '',
  municipalityCode: territory?.code || '',
  municipalityName: territory?.name || ''
});

export default function AnnualComparisonPanel({ initialFilters = {}, initialTerritory = null, onMapData }) {
  const [series, setSeries] = useState(() => [newSeries(initialSeriesConfig(initialFilters, initialTerritory))]);
  const [metric, setMetric] = useState('probable_cases');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [trendSeries, setTrendSeries] = useState([]);
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendError, setTrendError] = useState('');
  const controller = useRef(null);

  useEffect(() => () => controller.current?.abort(), []);

  // A busca depende somente do texto, tipo de território e seleção atual.
  // Estados de loading/sugestão não reiniciam o efeito.
  const municipalitySearchKey = JSON.stringify(series.map(item => ({
    id: item.id,
    territory: item.territory,
    term: item.municipalityQuery.trim(),
    municipalityCode: item.municipalityCode
  })));
  const municipalitySearchSpecs = useMemo(
    () => JSON.parse(municipalitySearchKey),
    [municipalitySearchKey]
  );

  useEffect(() => {
    const timers = [];
    const requests = [];

    for (const spec of municipalitySearchSpecs) {
      const term = spec.term;
      if (spec.territory !== 'municipality' || term.length < 2 || spec.municipalityCode) continue;

      const requestController = new AbortController();
      requests.push(requestController);
      const timer = window.setTimeout(async () => {
        setSeries(current => current.map(entry => entry.id === spec.id
          && entry.municipalityQuery.trim() === term && !entry.municipalityCode
          ? { ...entry, municipalitySearchLoading: true, municipalitySearchError: '' }
          : entry));

        try {
          const response = await searchGeoPlaces(term, { signal: requestController.signal });
          if (requestController.signal.aborted) return;

          const normalizedOptions = (Array.isArray(response?.results) ? response.results : [])
            .map(option => ({
              ...option,
              code: String(option?.code ?? '').trim(),
              name: String(option?.name ?? '').trim(),
              uf: String(option?.uf ?? '').trim().toUpperCase(),
              ufName: String(option?.ufName || option?.uf || '').trim()
            }))
            .filter(option => /^\d{7}$/.test(option.code) && option.name && /^[A-Z]{2}$/.test(option.uf));
          const options = [...new Map(normalizedOptions.map(option => [option.code, option])).values()]
            .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
            .slice(0, 15);

          setSeries(current => current.map(entry => entry.id === spec.id
            && entry.municipalityQuery.trim() === term && !entry.municipalityCode
            ? {
                ...entry,
                municipalitySearchLoading: false,
                municipalityOptions: options,
                municipalitySearchError: options.length ? '' : 'Nenhum município encontrado para "' + term + '".'
              }
            : entry));
        } catch (reason) {
          if (requestController.signal.aborted || reason?.name === 'AbortError') return;
          setSeries(current => current.map(entry => entry.id === spec.id
            && entry.municipalityQuery.trim() === term && !entry.municipalityCode
            ? {
                ...entry,
                municipalitySearchLoading: false,
                municipalityOptions: [],
                municipalitySearchError: reason?.message || 'Não foi possível consultar os municípios no IBGE.'
              }
            : entry));
        }
      }, 320);
      timers.push(timer);
    }

    return () => {
      timers.forEach(timer => window.clearTimeout(timer));
      requests.forEach(request => request.abort());
    };
  }, [municipalitySearchSpecs]);

  const invalidateResults = useCallback(() => {
    controller.current?.abort();
    setLoading(false);
    setResults([]);
    setTrendSeries([]);
    setTrendLoading(false);
    setTrendError('');
    setError('');
    onMapData?.({ rows: [], disease: series[0]?.disease || 'dengue', year: String(series[0]?.year || '2025') });
  }, [onMapData, series]);

  const updateSeries = useCallback((id, patch) => {
    invalidateResults();
    setSeries(current => current.map(item => item.id === id ? { ...item, ...patch } : item));
  }, [invalidateResults]);

  const addSeries = () => {
    if (series.length >= 8) return;
    invalidateResults();
    const first = series[0] || {};
    setSeries(current => [...current, newSeries({ disease: first.disease, year: first.year, territory: 'country' })]);
  };

  const removeSeries = id => {
    invalidateResults();
    setSeries(current => current.filter(item => item.id !== id));
  };

  const runComparison = async () => {
    const invalid = series.find(item => (item.territory === 'state' && !item.uf)
      || (item.territory === 'municipality' && !item.municipalityCode));
    if (invalid) {
      setError(invalid.territory === 'state'
        ? 'Selecione uma UF em cada série configurada como estado.'
        : 'Pesquise e selecione um município em cada série configurada como município.');
      return;
    }
    if (series.length < 2) {
      setError('Adicione pelo menos duas séries para realizar uma comparação.');
      return;
    }

    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLoading(true);
    setError('');
    setResults([]);
    try {
      const output = await mapWithConcurrency(series, 3, async config => {
        const rows = await fetchSeries(config, current.signal);
        return { ...summarizeAnnualComparisonSeries(config, rows), detailRows: rows };
      });
      if (controller.current !== current) return;
      setResults(output);
      setTrendLoading(true);
      setTrendError('');
      try {
        const historical = await mapWithConcurrency(series, 3, async config => {
          const params = buildAnnualComparisonParams(config);
          delete params.ano;
          params.anos = HISTORICAL_YEARS.join(',');
          const complete = await fetchCompleteAnnualPages(getAnnualEpidemiology, params, { signal: current.signal });
          return complete.data || [];
        });
        if (controller.current !== current) return;
        setTrendSeries(series.map((config, index) => ({
          ...config,
          id: String(config.id),
          label: output[index]?.label || ('Série ' + (index + 1)),
          color: seriesColor(index),
          rows: historical[index]
        })));
      } catch (historyError) {
        if (historyError.name === 'AbortError') throw historyError;
        setTrendSeries([]);
        setTrendError(historyError.message || 'Não foi possível carregar a evolução histórica das séries comparadas.');
      } finally {
        if (controller.current === current) setTrendLoading(false);
      }
      const comparisonRows = output.flatMap((item, index) =>
        (item.detailRows || []).map(row => ({
          ...row,
          comparison_series_index: index + 1,
          comparison_series_label: item.label,
          comparison_disease: series[index].disease,
          comparison_year: String(series[index].year),
          comparison_territory: series[index].territory
        }))
      );

      // Em comparações compostas exclusivamente por UFs, o mapa deve focar
      // somente nos estados efetivamente comparados (incluindo repetição temporal).
      const stateOnly = series.every(item => item.territory === 'state' && item.uf);
      if (stateOnly) {
        const selectedUfs = [...new Set(series.map(item => item.uf.toUpperCase()))];
        const firstSeriesByUf = new Map();
        series.forEach((item, index) => {
          const uf = item.uf.toUpperCase();
          if (!firstSeriesByUf.has(uf)) firstSeriesByUf.set(uf, { item, index });
        });
        const mapRows = [...firstSeriesByUf.values()].flatMap(({ item, index }) =>
          (output[index].detailRows || []).filter(row =>
            row?.territory_level === 'state'
            && String(row?.state_uf || '').toUpperCase() === item.uf.toUpperCase()
            && String(row?.disease || '').toLowerCase() === item.disease
            && Number(row?.reference_year) === Number(item.year)
          )
        );
        const seriesConfigs = [...firstSeriesByUf.values()].map(({ item }) => ({
          disease: item.disease,
          year: String(item.year),
          uf: item.uf.toUpperCase()
        }));
        if (controller.current === current) onMapData?.({
          rows: mapRows,
          disease: series[0].disease,
          year: String(series[0].year),
          selectedUfs,
          comparisonRows,
          seriesConfigs
        });
      } else if (series.every(item => item.territory !== 'country')) {
        // Comparações entre UFs e/ou municípios devem exibir somente as UFs
        // envolvidas e os registros territoriais efetivamente selecionados.
        const selectedUfs = [...new Set(series
          .map(item => String(item.uf || '').toUpperCase())
          .filter(uf => /^[A-Z]{2}$/.test(uf)))];
        const mapRows = output.flatMap((item, index) => {
          const config = series[index];
          return (item.detailRows || []).filter(row => {
            const matchesDiseaseYear = String(row?.disease || '').toLowerCase() === config.disease
              && Number(row?.reference_year) === Number(config.year);
            if (!matchesDiseaseYear) return false;
            if (config.territory === 'state') {
              return row?.territory_level === 'state'
                && String(row?.state_uf || '').toUpperCase() === String(config.uf || '').toUpperCase();
            }
            return row?.territory_level === 'municipality'
              && (String(row?.territory_code || '') === String(config.municipalityCode || '')
                || String(row?.ibge_municipality_code || '') === String(config.municipalityCode || ''));
          });
        });
        const first = series[0];
        const firstSeriesByUf = new Map();
        series.forEach(item => {
          const uf = String(item.uf || '').toUpperCase();
          if (uf && !firstSeriesByUf.has(uf)) firstSeriesByUf.set(uf, {
            disease: item.disease, year: String(item.year), uf
          });
        });
        const selectedMunicipalities = series.every(item => item.territory === 'municipality')
          ? series
            .filter(item => /^\d{6,7}$/.test(String(item.municipalityCode || '')))
            .map(item => ({ code: String(item.municipalityCode), name: item.municipalityName || '', uf: String(item.uf || '').toUpperCase() }))
          : [];
        if (controller.current === current) onMapData?.({
          rows: mapRows,
          disease: first.disease,
          year: String(first.year),
          selectedUfs,
          selectedMunicipalities,
          comparisonRows,
          seriesConfigs: [...firstSeriesByUf.values()]
        });
      } else {
        // Quando uma série representa o Brasil, a distribuição nacional é o contexto adequado.
        const first = series.find(item => item.territory === 'country') || series[0];
        const mapConfig = { disease: first.disease, year: first.year, territory: 'country', uf: '' };
        try {
          const mapRows = await fetchSeries(mapConfig, current.signal);
          if (controller.current === current) onMapData?.({ rows: mapRows, disease: mapConfig.disease, year: String(mapConfig.year), selectedUfs: null, comparisonRows });
        } catch (mapError) {
          if (mapError.name === 'AbortError') throw mapError;
          if (controller.current === current) onMapData?.({
            rows: [], disease: mapConfig.disease, year: String(mapConfig.year), selectedUfs: null, comparisonRows,
            error: mapError.message || 'Não foi possível carregar os valores estaduais para o mapa.'
          });
        }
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

  const chartSeries = results.map((item, index) => ({
    ...item,
    label: item.status === 'partial' && item.missingTerritories
      ? `${item.label} · cobertura parcial` : item.label,
    color: seriesColor(index),
    value: safeNumber(item[metric])
  }));
  const metricLabel = metric === 'probable_cases'
    ? 'Casos prováveis (casos)'
    : 'Incidência (casos por 100 mil habitantes)';

  return <section className="annual-comparison-panel" aria-labelledby="annual-comparison-title">
    <header className="annual-comparison-heading">
      <div>
        <span className="eyebrow">ANÁLISE MULTIDIMENSIONAL</span>
        <h2 id="annual-comparison-title">Comparar séries epidemiológicas</h2>
        <p>Configure cada série de forma independente. É possível comparar a mesma UF em anos diferentes, UFs distintas, municípios e o Brasil.</p>
      </div>
      <button type="button" className="btn-outline-custom" onClick={addSeries} disabled={series.length >= 8}>
        <Plus size={15} /> Adicionar série
      </button>
    </header>

    <div className="annual-comparison-series-list">
      {series.map((item, index) => <article className="annual-comparison-series" key={item.id}>
        <div className="annual-comparison-series-title">
          <span style={{ background: seriesColor(index) }}>{index + 1}</span>
          <b>Série {index + 1}</b>
          {series.length > 1 && <button type="button" aria-label={`Remover série ${index + 1}`} onClick={() => removeSeries(item.id)}><Trash2 size={15} /></button>}
        </div>

        <div className="annual-comparison-fields">
          <label>Doença
            <select value={item.disease} onChange={event => updateSeries(item.id, { disease: event.target.value })}>
              {DISEASES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
            </select>
          </label>
          <label>Ano
            <select value={item.year} onChange={event => updateSeries(item.id, { year: event.target.value })}>
              {YEARS.map(year => <option value={year} key={year}>{year}{year === '2026' ? ' · parcial' : ''}</option>)}
            </select>
          </label>
          <label>Tipo de território
            <select value={item.territory} onChange={event => updateSeries(item.id, {
              territory: event.target.value, uf: '', ufQuery: '', municipalityCode: '', municipalityName: '',
              municipalityQuery: '', municipalityOptions: []
            })}>
              <option value="country">Brasil</option>
              <option value="state">Unidade da Federação</option>
              <option value="municipality">Município</option>
            </select>
          </label>
          {item.territory === 'state' && <div className="annual-comparison-uf-field">
            <label htmlFor={`uf-search-${item.id}`}>Unidade da Federação</label>
            <input id={`uf-search-${item.id}`} value={item.ufQuery}
              onChange={event => updateSeries(item.id, { uf: '', ufQuery: event.target.value })}
              placeholder="Digite o nome ou a sigla da UF" autoComplete="off" />
            {item.ufQuery.trim() && !item.uf && <div className="annual-comparison-suggestions" role="listbox" aria-label="Sugestões de unidades da Federação">
              {UFS.filter(([uf, name]) => `${name} ${uf}`.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase()
                .includes(item.ufQuery.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase()))
                .map(([uf, name]) => <button type="button" role="option" key={uf}
                  onClick={() => updateSeries(item.id, { uf, ufQuery: name })}>
                  <b>{name}</b><small>{uf}</small>
                </button>)}
            </div>}
            {item.uf && <small className="annual-comparison-selected-place"><MapPin size={13}/>{UFS.find(([code]) => code === item.uf)?.[1]} · {item.uf}</small>}
          </div>}
          {item.territory === 'municipality' && <div className="annual-comparison-municipality-field">
            <label htmlFor={`municipality-search-${item.id}`}>Pesquisar município no IBGE</label>
            <input id={'municipality-search-' + item.id} value={item.municipalityQuery}
              onChange={event => updateSeries(item.id, {
                municipalityQuery: event.target.value, municipalityCode: '', municipalityName: '',
                municipalityOptions: [], municipalitySearchLoading: false, municipalitySearchError: ''
              })}
              placeholder="Ex.: Salvador ou 2927408" autoComplete="off" />
            <small className="annual-comparison-search-hint">
              {item.municipalitySearchLoading ? 'Buscando no IBGE…' : 'Digite ao menos duas letras ou um código IBGE.'}
            </small>
            {item.municipalitySearchError && <small className="annual-comparison-search-error" role="status">{item.municipalitySearchError}</small>}
            {item.municipalityCode && <small className="annual-comparison-selected-place"><MapPin size={13} /> {item.municipalityName} · {item.uf} · IBGE {item.municipalityCode}</small>}
            {item.municipalityOptions.length > 0 && <div className="annual-comparison-suggestions" role="listbox" aria-label="Resultados da busca de municípios">
              {item.municipalityOptions.map(option => <button type="button" role="option" aria-selected={item.municipalityCode === option.code}
                key={option.code} onClick={() => updateSeries(item.id, {
                  municipalityCode: option.code, municipalityName: option.name, uf: option.uf,
                  municipalityQuery: option.name, municipalityOptions: []
                })}>
                <b>{option.name}</b><small>{option.ufName || option.uf} · código IBGE {option.code}</small>
              </button>)}
            </div>}
          </div>}
        </div>
        <div className="annual-comparison-series-summary">
          {DISEASES.find(option => option[0] === item.disease)?.[1]} ·
          {' '}{item.territory === 'country' ? 'Brasil' : item.territory === 'state'
            ? (UFS.find(option => option[0] === item.uf)?.[1] || 'UF não selecionada')
            : (item.municipalityName || 'Município não selecionado')}
          {' '}· {item.year}{item.year === '2026' && <span> · ano parcial</span>}
        </div>
      </article>)}
    </div>

    <div className="annual-comparison-actions">
      <button type="button" className="btn-primary-custom" onClick={runComparison} disabled={loading || series.length < 2}>
        {loading ? <><RefreshCw size={14} className="spin" /> Comparando…</> : <><Activity size={15} /> Executar comparação</>}
      </button>
      <span>Até oito séries independentes. É permitido repetir território ou doença quando o ano ou outro parâmetro for diferente.</span>
    </div>
    {error && <div className="error-panel" role="alert">{error}</div>}

    {results.length > 0 && <div className="annual-comparison-results">
      <div className="annual-comparison-results-heading">
        <div><span className="annual-comparison-kicker">RESULTADO ANALÍTICO</span><h3>Comparação entre séries</h3><p>Cada resultado respeita a doença, o ano e o território definidos individualmente.</p></div>
        <label className="annual-comparison-metric-control">Indicador
          <select value={metric} onChange={event => setMetric(event.target.value)}>
            <option value="probable_cases">Casos prováveis</option>
            <option value="incidence_rate_per_100k">Incidência por 100 mil habitantes</option>
          </select>
        </label>
      </div>
      {results.some(item => String(item.year) === '2026') && <div className="annual-comparison-alert"><AlertTriangle size={19}/><p><strong>Atenção ao ano de 2026.</strong> Os dados são parciais e não devem ser interpretados como um ano epidemiológico completo.</p></div>}
      <div className="annual-comparison-unit"><span>INDICADOR EXIBIDO</span><strong>{metricLabel}</strong><small>{metric === 'probable_cases' ? 'Unidade: número de casos' : 'Unidade: casos por 100 mil habitantes'}</small></div>
      <div className="annual-comparison-value-grid">
        {chartSeries.map((item, index) => <article className="annual-comparison-value-card" key={item.id} style={{ '--series-color': item.color }}>
          <div className="annual-comparison-value-card-top"><span className="annual-comparison-series-index">{String(index + 1).padStart(2, '0')}</span><span className="annual-comparison-series-status">{item.status === 'empty' ? 'Sem registros' : item.status === 'partial' ? 'Dados incompletos' : 'Dados disponíveis'}</span></div>
          <h4>{item.label}</h4>
          <strong className="annual-comparison-big-value">{item.value === null ? 'Indisponível' : metric === 'incidence_rate_per_100k' ? `${formatNumber(item.value)} / 100 mil` : formatNumber(item.value)}</strong>
          <span className="annual-comparison-value-caption">{metric === 'probable_cases' ? 'casos prováveis' : 'casos por 100 mil habitantes'}</span>
          <div className="annual-comparison-value-meta"><span>{formatNumber(item.records)} registros territoriais</span>{item.missingPopulation > 0 && <span>{formatNumber(item.missingPopulation)} sem população válida</span>}{item.missingCases > 0 && <span>{formatNumber(item.missingCases)} sem casos publicados</span>}</div>
        </article>)}
      </div>

      <AnnualComparisonCharts
        series={chartSeries}
        metric={metric}
        onMetricChange={setMetric}
        sourceLabel="Ministério da Saúde — SINAN / IBGE"
      />

      <AnnualTrendChart series={trendSeries} loading={trendLoading} error={trendError} />

      <section className="annual-comparison-table-panel">
        <div className="annual-comparison-chart-heading"><div><span className="annual-comparison-kicker">DETALHAMENTO</span><h4>Dados utilizados na comparação</h4></div></div>
        <div className="table-responsive"><table className="annual-comparison-data-table">
          <thead><tr><th>Série / território</th><th>Casos prováveis</th><th>População</th><th>Incidência / 100 mil</th><th>Qualidade dos dados</th></tr></thead>
          <tbody>{chartSeries.map((item, index) => <tr key={item.id}>
            <td><span className="annual-comparison-table-series"><i style={{ background: item.color }}/><span><b>Série {index + 1}</b><small>{item.label}</small></span></span></td>
            <td>{item.probable_cases === null ? 'Indisponível' : formatNumber(item.probable_cases)}</td>
            <td>{item.population === null ? 'Indisponível' : formatNumber(item.population)}</td>
            <td>{item.incidence_rate_per_100k === null ? 'Indisponível' : formatNumber(item.incidence_rate_per_100k)}</td>
            <td>{item.status === 'empty' ? 'Nenhum registro retornado' : item.missingTerritories ? `${formatNumber(item.missingTerritories)} UF(s) sem registros; total nacional parcial` : item.missingCases ? `${formatNumber(item.missingCases)} registro(s) sem casos` : item.missingPopulation ? `${formatNumber(item.missingPopulation)} denominador(es) ausente(s)` : 'Completo para os indicadores disponíveis'}</td>
          </tr>)}</tbody>
        </table></div>
      </section>
      <section className="annual-comparison-table-panel annual-comparison-territory-table">
        <div className="annual-comparison-chart-heading">
          <div><span className="annual-comparison-kicker">REGISTROS TERRITORIAIS</span><h4>Detalhamento dos dados por série</h4>
            <p>Valores retornados para cada UF ou município, mantendo separados os recortes configurados.</p>
          </div>
        </div>
        <div className="table-responsive">
          <table className="annual-comparison-data-table">
            <thead><tr><th>Série</th><th>Doença</th><th>Ano</th><th>Território</th><th>Casos prováveis</th><th>População</th><th>Incidência / 100 mil</th></tr></thead>
            <tbody>{chartSeries.flatMap((item, index) => (item.detailRows || []).map(row => {
              const territory = row.territory_level === 'state'
                ? (row.state_name || row.territory_name || row.state_uf || row.territory_code)
                : (row.municipality_name || row.territory_name || row.territory_code);
              return <tr key={`${item.id}-${row.territory_level}-${row.territory_code}`}>
                <td><b>Série {index + 1}</b><small>{item.label}</small></td>
                <td>{DISEASES.find(option => option[0] === row.disease)?.[1] || row.disease}</td>
                <td>{row.reference_year}</td>
                <td>{territory}{row.territory_level === 'municipality' && row.state_uf ? ` · ${row.state_uf}` : ''}</td>
                <td>{safeNumber(row.probable_cases) === null ? 'Indisponível' : formatNumber(row.probable_cases)}</td>
                <td>{safeNumber(row.population) === null ? 'Indisponível' : formatNumber(row.population)}</td>
                <td>{safeNumber(row.incidence_rate_per_100k) === null ? 'Indisponível' : formatNumber(row.incidence_rate_per_100k)}</td>
              </tr>;
            }))}</tbody>
          </table>
          {!chartSeries.some(item => item.detailRows?.length) && <p className="annual-comparison-method-note">Nenhum registro territorial foi retornado para as séries selecionadas.</p>}
        </div>
      </section>
      <p className="annual-comparison-method-note">Metodologia: Brasil é agregado a partir das UFs; estados e municípios usam os códigos territoriais do IBGE. A incidência é calculada pela soma de casos dividida pela soma da população do mesmo ano e território, multiplicada por 100 mil. Quando falta denominador ou valor publicado, o indicador permanece indisponível. Nenhuma população é interpolada.</p>
    </div>}
  </section>;
}

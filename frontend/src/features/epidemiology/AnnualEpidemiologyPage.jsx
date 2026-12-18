import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertCircle, Download, Filter } from 'lucide-react';
import { getAnnualEpidemiology, getGeoStates, getGeoStateMunicipalities } from '../../api.js';
import EpidemiologicalMap2D from '../maps/EpidemiologicalMap2D.jsx';
import { quantileBreaks } from '../maps/mapScale.js';
import AnnualChartSuite from './AnnualChartSuite.jsx';
import AnnualTrendChart from './AnnualTrendChart.jsx';
import AnnualComparisonPanel from './AnnualComparisonPanel.jsx';
import { fetchCompleteAnnualPages } from './annualPagination.js';
import { filterAnnualRowsByTerritory } from '../maps/territoryScope.js';
import { buildAnnualMapData } from './annualMapData.js';
import { stateCodeFromFeature, UF_TABLE } from '../../geo3d/territories.js';
import { PageHeading, Loading } from '../../components/ui.jsx';
import { formatNumber } from '../../lib/data.js';

const YEARS = Array.from({ length: 8 }, (_, index) => String(2026 - index));
const DISEASES = [['dengue', 'Dengue'], ['chikungunya', 'Chikungunya'], ['zika', 'Zika']];
const STATES = [
  ['AC','Acre'],['AL','Alagoas'],['AP','Amapá'],['AM','Amazonas'],['BA','Bahia'],
  ['CE','Ceará'],['DF','Distrito Federal'],['ES','Espírito Santo'],['GO','Goiás'],
  ['MA','Maranhão'],['MT','Mato Grosso'],['MS','Mato Grosso do Sul'],['MG','Minas Gerais'],
  ['PA','Pará'],['PB','Paraíba'],['PR','Paraná'],['PE','Pernambuco'],['PI','Piauí'],
  ['RJ','Rio de Janeiro'],['RN','Rio Grande do Norte'],['RS','Rio Grande do Sul'],
  ['RO','Rondônia'],['RR','Roraima'],['SC','Santa Catarina'],['SP','São Paulo'],
  ['SE','Sergipe'],['TO','Tocantins']
];
const COLUMNS = [['notification_count','Notificações'],['probable_cases','Casos prováveis'],['confirmed_cases','Confirmados'],['discarded_cases','Descartados'],['population','População'],['incidence_rate_per_100k','Incidência / 100 mil']];
const QUERY_PAGE_SIZE = 500;
const HISTORICAL_YEARS = Array.from({ length: 8 }, (_, index) => String(2019 + index));
const showCount = value => value === null || value === undefined ? 'Indisponível' : formatNumber(value);
function territoryName(row) {
  if (row.territory_level === 'state') return (STATES.find(item => item[0] === row.state_uf) || [null, row.state_uf])[1] || row.territory_code;
  return row.municipality_name || row.territory_code;
}
function exportCsv(rows, filters) {
  const headers = ['Doença','Ano','Nível territorial','Código IBGE','Território','UF','Notificações','Casos prováveis','Confirmados','Descartados','População','Incidência por 100 mil'];
  const quote = value => '"' + String(value ?? '').replaceAll('"','""') + '"';
  const lines = [headers.map(quote).join(';')].concat(rows.map(row => [
    row.disease, row.reference_year, row.territory_level, row.territory_code, territoryName(row),
    row.state_uf, row.notification_count, row.probable_cases, row.confirmed_cases,
    row.discarded_cases, row.population, row.incidence_rate_per_100k
  ].map(quote).join(';')));
  const blob = new Blob(['\ufeff', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'acolhesus-' + filters.doencas.join('-') + '-' + filters.anos.join('-') + '-' + filters.nivel + '.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export default function AnnualEpidemiologyPage() {
  const [filters, setFilters] = useState({ doencas: ['dengue'], anos: ['2025'], nivel: 'state', uf: '' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [trendRows, setTrendRows] = useState([]);
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendError, setTrendError] = useState('');
  const controller = useRef(null);
  const comparisonMapRequest = useRef(null);
  const [geojson, setGeojson] = useState(null);
  const [geoError, setGeoError] = useState('');
  const [mapDataError, setMapDataError] = useState('');
  const [mapTerritory, setMapTerritory] = useState(null);
  const [selectionResetKey, setSelectionResetKey] = useState(0);
  const [analysisMode, setAnalysisMode] = useState('query');
  const [comparisonMapContext, setComparisonMapContext] = useState(null);
  const [comparisonMunicipalityFeatures, setComparisonMunicipalityFeatures] = useState([]);
  const [comparisonMunicipalityLoading, setComparisonMunicipalityLoading] = useState(false);
  useEffect(() => { let active = true; getGeoStates().then(value => { if (active) setGeojson(value); }).catch(error => { if (active) setGeoError(error.message || 'Não foi possível carregar o mapa do IBGE.'); }); return () => { active = false; }; }, []);

  useEffect(() => {
    let active = true;
    const selected = comparisonMapContext?.selectedMunicipalities || [];
    if (analysisMode !== 'comparison' || !selected.length) {
      setComparisonMunicipalityFeatures([]);
      setComparisonMunicipalityLoading(false);
      return () => { active = false; };
    }
    const byUf = new Map();
    selected.forEach(item => {
      if (/^[A-Z]{2}$/.test(item.uf) && /^\d{6,7}$/.test(item.code)) {
        const list = byUf.get(item.uf) || [];
        list.push(item);
        byUf.set(item.uf, list);
      }
    });
    setComparisonMunicipalityLoading(true);
    Promise.all([...byUf.entries()].map(async ([uf, items]) => {
      const state = UF_TABLE.find(item => item.sigla === uf);
      if (!state) return [];
      const collection = await getGeoStateMunicipalities(state.code);
      const codes = new Set(items.map(item => item.code));
      return (collection?.features || []).filter(feature => {
        const props = feature?.properties || {};
        const code = String(props.codarea ?? props.CD_MUN ?? props.cd_mun ?? props.code ?? feature?.id ?? '');
        return codes.has(code);
      });
    })).then(groups => {
      if (active) setComparisonMunicipalityFeatures(groups.flat());
    }).catch(error => {
      if (active) {
        setComparisonMunicipalityFeatures([]);
        setMapDataError(error.message || 'Não foi possível carregar os limites municipais selecionados do IBGE.');
      }
    }).finally(() => {
      if (active) setComparisonMunicipalityLoading(false);
    });
    return () => { active = false; };
  }, [analysisMode, comparisonMapContext?.selectedMunicipalities]);

  const run = useCallback(async (nextFilters = filters, targetTerritory = mapTerritory) => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLoading(true);
    setError('');
    try {
      const params = {
        doencas: nextFilters.doencas.join(','), anos: nextFilters.anos.join(','), nivel: nextFilters.nivel,
        pagina: '1', limite: String(QUERY_PAGE_SIZE)
      };
      if (nextFilters.nivel === 'municipality' && nextFilters.uf) params.uf = nextFilters.uf;
      if (targetTerritory?.level === 'municipality' && /^\d{6,7}$/.test(String(targetTerritory.code || ''))) {
        params.codigo_municipio = String(targetTerritory.code);
      }
      const completeResult = await fetchCompleteAnnualPages(
        getAnnualEpidemiology,
        params,
        { signal: current.signal }
      );
      if (controller.current === current) {
        let stateData = [];
        let municipalityMapData = [];
        let municipalityMapUf = '';
        let mapDataError = '';
        if (nextFilters.nivel === 'municipality') {
          municipalityMapData = completeResult.data;
          municipalityMapUf = nextFilters.uf || '';
          try {
            const stateResult = await fetchCompleteAnnualPages(getAnnualEpidemiology, {
              doenca: nextFilters.doencas[0], ano: nextFilters.anos[0], nivel: 'state', pagina: '1', limite: String(QUERY_PAGE_SIZE)
            }, { signal: current.signal });
            stateData = stateResult.data;
          } catch (mapError) {
            if (mapError.name === 'AbortError') throw mapError;
            mapDataError = mapError.message || 'Não foi possível carregar os valores estaduais do mapa.';
          }
        } else {
          const firstDisease = nextFilters.doencas[0];
          const firstYear = Number(nextFilters.anos[0]);
          const publishedStateCount = completeResult.data.filter(row => row.disease === firstDisease
            && Number(row.reference_year) === firstYear && row.territory_level === 'state'
            && row.probable_cases !== null && row.probable_cases !== undefined
            && Number.isFinite(Number(row.probable_cases))).length;
          const selectedUf = targetTerritory?.level === 'state'
            ? String(targetTerritory.uf || UF_TABLE.find(item => item.code === String(targetTerritory.code || ''))?.sigla || '').toUpperCase()
            : '';

          // Ao abrir uma UF, carrega os valores municipais mesmo quando as 27 UFs
          // já têm totais publicados: o mapa detalhado e sua escala precisam desses dados.
          // Na visão nacional, mantém o fallback municipal apenas se faltarem UFs.
          if (selectedUf || publishedStateCount < 27) {
            try {
              const municipalityParams = {
                doenca: firstDisease,
                ano: String(firstYear),
                nivel: 'municipality',
                pagina: '1',
                limite: String(QUERY_PAGE_SIZE)
              };
              if (selectedUf) municipalityParams.uf = selectedUf;
              const municipalityResult = await fetchCompleteAnnualPages(
                getAnnualEpidemiology,
                municipalityParams,
                { signal: current.signal }
              );
              municipalityMapData = municipalityResult.data;
              municipalityMapUf = selectedUf;
            } catch (mapError) {
              if (mapError.name === 'AbortError') throw mapError;
              mapDataError = mapError.message || (selectedUf
                ? 'Não foi possível carregar os agregados municipais de ' + selectedUf + ' para o mapa.'
                : 'Não foi possível carregar os agregados municipais para completar o mapa estadual.');
            }
          }
        }
        if (controller.current !== current) return;
        setMapDataError(mapDataError);
        setResult({
          ...completeResult,
          data: completeResult.data,
          appliedFilters: { ...nextFilters },
          stateData,
          municipalityMapData,
          municipalityMapUf,
          pagination: completeResult.pagination,
          meta: {
            ...completeResult.meta,
            scope: {
              ...completeResult.meta?.scope,
              recordsReturned: completeResult.data.length,
              recordsMatchingFilters: completeResult.pagination.total,
              currentPageIsComplete: completeResult.pagination.isComplete,
              pagesFetched: completeResult.pagination.pagesFetched
            }
          }
        });
      }
    } catch (requestError) {
      if (requestError.name !== 'AbortError' && controller.current === current) {
        setError(requestError.message || 'Não foi possível consultar a série anual.');
      }
    } finally {
      if (controller.current === current) setLoading(false);
    }
  }, [filters, mapTerritory]);

  const handleMapTerritorySelect = useCallback(territory => {
    const activeFilters = result?.appliedFilters || filters;
    if (!territory || territory.level === 'country') {
      setMapTerritory(null);
      if (activeFilters.nivel === 'municipality') {
        const nextFilters = { ...activeFilters, nivel: 'state', uf: '' };
        setFilters(nextFilters);
        run(nextFilters, null);
      }
      return;
    }

    setMapTerritory(territory);
    const nextLevel = territory.level === 'municipality' ? 'municipality' : 'state';
    const nextUf = nextLevel === 'municipality' ? String(territory.uf || '').toUpperCase() : '';
    if (nextLevel === 'municipality' && !nextUf) return;
    const needsQuery = activeFilters.nivel !== nextLevel
      || (nextLevel === 'municipality' && activeFilters.uf !== nextUf);
    const needsMunicipalMapData = territory.level === 'state'
      && activeFilters.nivel === 'state'
      && result?.municipalityMapUf !== String(territory.uf || '').toUpperCase();
    if (needsQuery || needsMunicipalMapData) {
      const nextFilters = { ...activeFilters, nivel: nextLevel, uf: nextUf };
      setFilters(nextFilters);
      run(nextFilters, territory);
    }
  }, [filters, result, result?.municipalityMapUf, run]);

  const handleComparisonMapTerritorySelect = useCallback(async territory => {
    if (!territory || !['state', 'municipality'].includes(territory.level)) {
      comparisonMapRequest.current?.abort();
      comparisonMapRequest.current = null;
      setComparisonMapContext(current => current ? {
        ...current,
        municipalityRows: [],
        selectedMapUf: '',
        municipalityDisease: '',
        municipalityYear: '',
        municipalityLoading: false,
        municipalityError: ''
      } : current);
      return;
    }

    const uf = String(territory.uf || UF_TABLE.find(item => item.code === String(territory.code || ''))?.sigla || '').toUpperCase();
    if (!/^[A-Z]{2}$/.test(uf)) return;

    const context = comparisonMapContext;
    if (!context) return;
    const matchingSeries = context.seriesConfigs?.find(item => item.uf === uf);
    const disease = matchingSeries?.disease || context?.disease || 'dengue';
    const year = String(matchingSeries?.year || context?.year || '2025');
    if (context?.selectedMapUf === uf
      && context?.municipalityDisease === disease
      && String(context?.municipalityYear || '') === year
      && Array.isArray(context?.municipalityRows)
      && context.municipalityRows.length > 0
      && !context.municipalityLoading) return;

    comparisonMapRequest.current?.abort();
    const request = new AbortController();
    comparisonMapRequest.current = request;
    setComparisonMapContext(current => current ? {
      ...current,
      municipalityRows: [],
      selectedMapUf: uf,
      municipalityDisease: disease,
      municipalityYear: year,
      municipalityLoading: true,
      municipalityError: ''
    } : current);

    try {
      const result = await fetchCompleteAnnualPages(getAnnualEpidemiology, {
        doenca: disease,
        ano: year,
        nivel: 'municipality',
        uf,
        pagina: '1',
        limite: String(QUERY_PAGE_SIZE)
      }, { signal: request.signal });

      if (comparisonMapRequest.current !== request) return;
      setComparisonMapContext(current => current ? {
        ...current,
        municipalityRows: result.data.filter(row =>
          row?.territory_level === 'municipality'
          && String(row?.disease || '').toLowerCase() === disease
          && Number(row?.reference_year) === Number(year)
          && String(row?.state_uf || '').toUpperCase() === uf
        ),
        selectedMapUf: uf,
        municipalityDisease: disease,
        municipalityYear: year,
        municipalityLoading: false,
        municipalityError: ''
      } : current);
    } catch (requestError) {
      if (requestError.name !== 'AbortError' && comparisonMapRequest.current === request) {
        setComparisonMapContext(current => current ? {
          ...current,
          municipalityRows: [],
          selectedMapUf: uf,
          municipalityDisease: disease,
          municipalityYear: year,
          municipalityLoading: false,
          municipalityError: requestError.message || 'Não foi possível carregar os casos municipais desta UF para o mapa.'
        } : current);
      }
    }
  }, [comparisonMapContext]);

  useEffect(() => () => {
    controller.current?.abort();
    comparisonMapRequest.current?.abort();
  }, []);
  useEffect(() => {
    if (analysisMode !== 'query' || !result?.appliedFilters) {
      setTrendRows([]);
      setTrendLoading(false);
      setTrendError('');
      return undefined;
    }
    const applied = result.appliedFilters;
    const current = new AbortController();
    setTrendLoading(true);
    setTrendError('');
    const params = {
      doencas: applied.doencas.join(','),
      anos: HISTORICAL_YEARS.join(','),
      nivel: mapTerritory?.level === 'municipality' || applied.nivel === 'municipality' ? 'municipality' : 'state',
      pagina: '1',
      limite: String(QUERY_PAGE_SIZE)
    };
    if (mapTerritory?.level === 'municipality') params.codigo_municipio = String(mapTerritory.code);
    else if (mapTerritory?.level === 'state') {
      params.nivel = 'state';
      params.uf = String(mapTerritory.uf || '').toUpperCase();
    } else if (applied.nivel === 'municipality' && applied.uf) params.uf = applied.uf;
    fetchCompleteAnnualPages(getAnnualEpidemiology, params, { signal: current.signal })
      .then(response => setTrendRows(response.data || []))
      .catch(reason => {
        if (reason.name !== 'AbortError') {
          setTrendRows([]);
          setTrendError(reason.message || 'Não foi possível carregar a evolução histórica.');
        }
      })
      .finally(() => { if (!current.signal.aborted) setTrendLoading(false); });
    return () => current.abort();
  }, [analysisMode, result, mapTerritory]);

  const sourceRows = result?.data || [];
  const rows = useMemo(() => filterAnnualRowsByTerritory(sourceRows, mapTerritory), [sourceRows, mapTerritory]);
  const appliedFilters = result?.appliedFilters || filters;
  const hasUnappliedChanges = Boolean(result) && (
    filters.nivel !== appliedFilters.nivel || filters.uf !== appliedFilters.uf
    || filters.doencas.join(',') !== appliedFilters.doencas.join(',')
    || filters.anos.join(',') !== appliedFilters.anos.join(',')
  );
  const comparisonGroups = useMemo(() => {
    const groups = new Map();
    for (const row of rows) {
      const key = `${row.disease}:${row.reference_year}`;
      const group = groups.get(key) || { disease: row.disease, year: row.reference_year, rows: 0, notification_count: 0, probable_cases: 0, confirmed_cases: 0, discarded_cases: 0 };
      group.rows += 1;
      for (const measure of ['notification_count','probable_cases','confirmed_cases','discarded_cases']) {
        const value = row[measure];
        if (value === null || value === undefined || !Number.isFinite(Number(value))) group[measure] = null;
        else if (group[measure] !== null) group[measure] += Number(value);
      }
      groups.set(key, group);
    }
    return [...groups.values()].sort((a, b) => a.year - b.year || a.disease.localeCompare(b.disease));
  }, [rows]);
  const totals = comparisonGroups[0] || {};
  const hasPopulation = rows.length > 0 && rows.every(row => row.population !== null && row.population !== undefined && Number.isFinite(Number(row.population)));
  const unavailablePopulationYears = appliedFilters.anos.filter(year => ['2022', '2023'].includes(year));
  const mapDisease = analysisMode === 'comparison' && comparisonMapContext
    ? comparisonMapContext.disease : appliedFilters.doencas[0];
  const mapYear = Number(analysisMode === 'comparison' && comparisonMapContext
    ? comparisonMapContext.year : appliedFilters.anos[0]);
  const mapDisplayDisease = analysisMode === 'comparison' && comparisonMapContext?.selectedMapUf
    ? comparisonMapContext.municipalityDisease || mapDisease
    : mapDisease;
  const mapDisplayYear = analysisMode === 'comparison' && comparisonMapContext?.selectedMapUf
    ? Number(comparisonMapContext.municipalityYear || mapYear)
    : mapYear;
  const mapRows = useMemo(() => {
    if (analysisMode === 'comparison') return comparisonMapContext?.rows || [];
    return sourceRows.filter(row => row.disease === mapDisease && Number(row.reference_year) === mapYear);
  }, [analysisMode, comparisonMapContext, sourceRows, mapDisease, mapYear]);
  const mapData = useMemo(() => {
    const stateRows = analysisMode === 'comparison'
      ? mapRows
      : appliedFilters.nivel === 'municipality' ? (result?.stateData || []) : mapRows;
    const municipalityRows = analysisMode === 'comparison'
      ? (comparisonMapContext?.municipalityRows?.length
        ? comparisonMapContext.municipalityRows
        : mapRows.filter(row => row?.territory_level === 'municipality'))
      : appliedFilters.nivel === 'municipality'
        ? mapRows
        : (result?.municipalityMapData || []).filter(row => row.disease === mapDisease && Number(row.reference_year) === mapYear);
    return buildAnnualMapData({ stateRows, municipalityRows });
  }, [analysisMode, appliedFilters.nivel, result?.stateData, result?.municipalityMapData, comparisonMapContext?.municipalityRows, mapRows, mapDisease, mapYear]);
  const mapMax = useMemo(() => Math.max(1, ...mapData.states.values()), [mapData]);
  const municipalityMapMax = useMemo(() => Math.max(1, ...mapData.municipalities.values()), [mapData]);
  const stateScaleBreaks = useMemo(() => quantileBreaks([...mapData.states.values()]), [mapData]);
  const municipalityScaleBreaks = useMemo(() => quantileBreaks([...mapData.municipalities.values()]), [mapData]);
  const querySelectedState = useMemo(() => {
    if (analysisMode !== 'query' || appliedFilters.nivel !== 'municipality' || !appliedFilters.uf) return null;
    const state = UF_TABLE.find(item => item.sigla === String(appliedFilters.uf).toUpperCase());
    return state ? { level: 'state', code: state.code, uf: state.sigla, name: state.nome } : null;
  }, [analysisMode, appliedFilters.nivel, appliedFilters.uf]);
  const mapGeojson = useMemo(() => {
    const selectedUfs = analysisMode === 'comparison'
      ? comparisonMapContext?.selectedUfs
      : querySelectedState ? [querySelectedState.uf] : null;
    if (!geojson || !Array.isArray(selectedUfs) || !selectedUfs.length) return geojson;
    const selectedCodes = new Set(selectedUfs.map(uf => UF_TABLE.find(item => item.sigla === uf)?.code).filter(Boolean));
    return { ...geojson, features: geojson.features.filter(feature => selectedCodes.has(stateCodeFromFeature(feature))) };
  }, [analysisMode, comparisonMapContext?.selectedUfs, querySelectedState, geojson]);

  return <div className="annual-epidemiology-page">
    <PageHeading
      eyebrow="VIGILÂNCIA EM SAÚDE · SINAN"
      title="Epidemiologia anual"
      description="Totais anuais de Dengue, Chikungunya e Zika por UF e município de residência. A série desta página é limitada a 2019–2026."
      right={<span className="status-pill status-muted"><span /> SINAN · 2019–2026</span>}
    />
    <div className="annual-analysis-mode" role="group" aria-label="Modo de análise">
      <button type="button" className={analysisMode === 'query' ? 'is-active' : ''} aria-pressed={analysisMode === 'query'} onClick={() => { setAnalysisMode('query'); setComparisonMapContext(null); setMapTerritory(null); setSelectionResetKey(value => value + 1); }}>Consultar doença e ano</button>
      <button type="button" className={analysisMode === 'comparison' ? 'is-active' : ''} aria-pressed={analysisMode === 'comparison'} onClick={() => { setAnalysisMode('comparison'); setMapTerritory(null); setSelectionResetKey(value => value + 1); }}>Comparação</button>
    </div>
    {analysisMode === 'query' && <section className="data-query-card annual-query-card">
      <div className="query-card-header">
        <div><span className="eyebrow">RECORTE TERRITORIAL E TEMPORAL</span><h2>Selecione os indicadores</h2>
      <p>A consulta usa somente campos que a fonte oficial disponibiliza para o período e território escolhidos.</p></div>
        <Filter size={20} />
      </div>
      <div className="query-controls annual-query-controls">
        <div className="field-wrap annual-choice-field">
          <span className="annual-choice-label">Doenças (selecione uma ou mais)</span>
          <div className="annual-choice-list">{DISEASES.map(([value,label]) => <label key={value}>
            <input type="checkbox" checked={filters.doencas.includes(value)} onChange={() => {
              setMapTerritory(null);
              setSelectionResetKey(current => current + 1);
              setFilters(previous => {
                const doencas = previous.doencas.includes(value) ? previous.doencas.filter(item => item !== value) : [...previous.doencas, value];
                return doencas.length ? { ...previous, doencas, nivel: 'state', uf: '' } : previous;
              });
            }} /> {label}
          </label>)}</div>
        </div>
        <div className="field-wrap annual-choice-field">
          <span className="annual-choice-label">Anos (selecione um ou mais)</span>
          <div className="annual-choice-list annual-year-choices">{YEARS.map(year => <label key={year}>
            <input type="checkbox" checked={filters.anos.includes(year)} onChange={() => {
              setMapTerritory(null);
              setSelectionResetKey(current => current + 1);
              setFilters(previous => {
                const anos = previous.anos.includes(year) ? previous.anos.filter(item => item !== year) : [...previous.anos, year];
                return anos.length ? { ...previous, anos, nivel: 'state', uf: '' } : previous;
              });
            }} /> {year}{year === '2026' ? ' · parcial' : ''}
          </label>)}</div>
        </div>
        <div className="field-wrap">
          <label htmlFor="annual-level">Abrangência</label>
          <select id="annual-level" className="form-select" value={filters.nivel}
            onChange={event => { setMapTerritory(null); setSelectionResetKey(value => value + 1); setFilters(previous => ({ ...previous, nivel: event.target.value, uf: '' })); }}>
            <option value="state">Unidades da Federação</option>
            <option value="municipality">Municípios</option>
          </select>
        </div>
        {filters.nivel === 'municipality' && <div className="field-wrap">
          <label htmlFor="annual-uf">UF opcional</label>
          <select id="annual-uf" className="form-select" value={filters.uf}
            onChange={event => { setMapTerritory(null); setSelectionResetKey(value => value + 1); setFilters(previous => ({ ...previous, uf: event.target.value })); }}>
            <option value="">Brasil inteiro</option>
            {STATES.map(([uf,name]) => <option value={uf} key={uf}>{name}</option>)}
          </select>
        </div>}
        <button type="button" className="btn-primary-custom" onClick={() => run(filters)} disabled={loading}>
          {loading ? <><span className="spinner-border spinner-border-sm" /> Consultando…</> : <><Activity size={15} /> Consultar série anual</>}
        </button>
      </div>
      {filters.anos.includes('2026') && <div className="methodology-warning"><AlertCircle size={16} /><span>2026 é um período parcial. Os totais podem mudar conforme novas notificações e atualizações do SINAN.</span></div>}
      {error && <div className="error-panel" role="alert"><AlertCircle size={18} /><div><b>Não foi possível consultar os dados anuais</b><p>{error}</p><small>A série é consultada no Supabase, pela view epidemiological_annual. Verifique a conexão do backend e a publicação dos agregados. Se havia uma consulta anterior bem-sucedida, seus dados permanecem visíveis e identificados pelos filtros aplicados.</small></div></div>}
    </section>}
    {analysisMode === 'comparison' && <AnnualComparisonPanel key="annual-state-comparison" initialFilters={appliedFilters} initialTerritory={null} onMapData={context => setComparisonMapContext(context)} />}
    {loading && <Loading label="Consultando os agregados anuais publicados…" />}
    {hasUnappliedChanges && <div className="methodology-warning" role="status">Os filtros foram alterados, mas os resultados exibidos ainda correspondem à última consulta aplicada. Clique em “Consultar série anual” para atualizar mapa, indicadores, gráficos e tabela.</div>}
    <section className="epidemiology-map-card annual-epidemiology-map-card"><div className="map-result-heading"><span>Distribuição territorial · mapa 2D</span><span className="status-pill status-muted">IBGE</span></div><div className="epidemiology-map-scope"><b>Mapa do recorte: {DISEASES.find(item => item[0] === mapDisplayDisease)?.[1]} · {mapDisplayYear}</b><span>{analysisMode === 'comparison' ? comparisonMapContext?.selectedMapUf
      ? `Municípios de ${STATES.find(item => item[0] === comparisonMapContext.selectedMapUf)?.[1] || comparisonMapContext.selectedMapUf} · valores da série configurada para essa UF.`
      : 'Na comparação, o mapa representa os territórios selecionados nas séries. Ao abrir uma UF, os casos municipais são carregados conforme a doença e o ano configurados.'
      : 'As cores representam casos prováveis por UF. A escala usa faixas relativas à distribuição dos valores publicados; população não determina a cor. Ausência de dado não significa zero.'}</span></div>{geoError && <div className="methodology-warning" role="alert">{geoError}</div>}{analysisMode === 'comparison' && comparisonMapContext?.error && <div className="methodology-warning" role="status">{comparisonMapContext.error}</div>}{analysisMode === 'comparison' && comparisonMapContext?.municipalityError && <div className="methodology-warning" role="status">{comparisonMapContext.municipalityError}</div>}{analysisMode === 'query' && mapDataError && <div className="methodology-warning" role="status">{mapDataError} As UFs sem valor publicado ou agregado completo permanecem sem dado.</div>}{geojson && <EpidemiologicalMap2D selectionResetKey={selectionResetKey} selectedTerritory={analysisMode === 'query' ? (mapTerritory || querySelectedState) : null} dataLoading={analysisMode === 'query' ? loading : Boolean(comparisonMapContext?.municipalityLoading || comparisonMunicipalityLoading)} geojson={mapGeojson} comparisonFeatures={comparisonMunicipalityFeatures} totals={mapData.states} municipalityTotals={mapData.municipalities} maxValue={mapMax} municipalityMaxValue={municipalityMapMax} stateScaleBreaks={stateScaleBreaks} municipalityScaleBreaks={municipalityScaleBreaks} unitLabel="casos prováveis" onTerritorySelect={analysisMode === 'query' ? handleMapTerritorySelect : handleComparisonMapTerritorySelect} />}{!geojson && !geoError && <Loading label="Carregando malha territorial do IBGE…" />}{!mapData.states.size && !mapData.municipalities.size && <div className="empty-state"><b>Sem dados territoriais para este recorte</b><span>Verifique se há agregados publicados para a doença e o ano selecionados.</span></div>}</section>
    {analysisMode === 'comparison' && comparisonMapContext && <section className="infographic-table-panel annual-table-panel annual-comparison-detail-results">
      <div className="table-heading">
        <b>Resultados das séries comparadas</b>
        <span>Registros territoriais de cada série, sem agregar ou misturar territórios distintos.</span>
      </div>
      <div className="table-responsive data-table-wrap">
        <table className="table data-table">
          <thead><tr><th>Série</th><th>Doença</th><th>Ano</th><th>Território</th><th>Notificações</th><th>Casos prováveis</th><th>Confirmados</th><th>Descartados</th><th>População</th><th>Incidência / 100 mil</th></tr></thead>
          <tbody>{(comparisonMapContext.comparisonRows || []).map((row, index) => (
            <tr key={`comparison-${row.comparison_series_index}-${row.territory_level}-${row.territory_code}-${index}`}>
              <td>Série {row.comparison_series_index}</td>
              <td>{DISEASES.find(item => item[0] === row.comparison_disease)?.[1] || row.comparison_disease}</td>
              <td>{row.comparison_year}</td>
              <td>{row.territory_level === 'country' ? 'Brasil' : territoryName(row) + (row.territory_level === 'municipality' && row.state_uf ? ' · ' + row.state_uf : '')}</td>
              <td>{row.notification_count === null || row.notification_count === undefined ? 'Indisponível' : formatNumber(row.notification_count)}</td>
              <td>{row.probable_cases === null || row.probable_cases === undefined ? 'Indisponível' : formatNumber(row.probable_cases)}</td>
              <td>{row.confirmed_cases === null || row.confirmed_cases === undefined ? 'Indisponível' : formatNumber(row.confirmed_cases)}</td>
              <td>{row.discarded_cases === null || row.discarded_cases === undefined ? 'Indisponível' : formatNumber(row.discarded_cases)}</td>
              <td>{row.population === null || row.population === undefined ? 'Indisponível' : formatNumber(row.population)}</td>
              <td>{row.incidence_rate_per_100k === null || row.incidence_rate_per_100k === undefined ? 'Indisponível' : formatNumber(row.incidence_rate_per_100k)}</td>
            </tr>
          ))}</tbody>
        </table>
        {!(comparisonMapContext.comparisonRows || []).length && <div className="empty-state"><b>Não há registros territoriais para exibir.</b><span>As séries foram consultadas, mas a fonte não retornou linhas detalhadas.</span></div>}
      </div>
      <p className="annual-table-completeness">{formatNumber((comparisonMapContext.comparisonRows || []).length)} registros territoriais nas séries comparadas.</p>
    </section>}
    {analysisMode === 'query' && result && <>
      <div className="infographic-provenance">
        <span>Fonte</span><b>{result.source?.publisher || 'Ministério da Saúde — SINAN'}</b>
        <span>Doenças: {appliedFilters.doencas.map(value => DISEASES.find(item => item[0] === value)?.[1]).join(', ')}</span>
        <span>Anos: {appliedFilters.anos.join(', ')}</span>
        <span>Território: {mapTerritory?.name || (appliedFilters.nivel === 'state' ? 'Unidades da Federação' : appliedFilters.uf ? 'Municípios de ' + appliedFilters.uf : 'Municípios do Brasil')}</span>
        <span>Denominador: IBGE/SIDRA · estimativa de 1º de julho</span>
        <span>{formatNumber(rows.length)} territórios no recorte exibido</span>
      </div>
      {comparisonGroups.length > 1 ? <section className="infographic-table-panel annual-comparison-summary"><div className="table-heading"><b>Comparação dos indicadores selecionados</b><span>Totais dos territórios carregados por combinação de doença e ano</span></div><div className="table-responsive data-table-wrap"><table className="table data-table"><thead><tr><th>Doença</th><th>Ano</th><th>Notificações</th><th>Casos prováveis</th><th>Confirmados</th><th>Descartados</th></tr></thead><tbody>{comparisonGroups.map(group => <tr key={`${group.disease}-${group.year}`}><td>{DISEASES.find(item => item[0] === group.disease)?.[1] || group.disease}</td><td>{group.year}</td><td>{showCount(group.notification_count)}</td><td>{showCount(group.probable_cases)}</td><td>{showCount(group.confirmed_cases)}</td><td>{showCount(group.discarded_cases)}</td></tr>)}</tbody></table></div></section> : <section className="dashboard-indicator-grid annual-kpis">
        <article className="metric-card"><div className="metric-head"><span>Notificações</span></div><strong>{showCount(totals.notification_count)}</strong><small>Classificação publicada separadamente quando disponível</small></article>
        <article className="metric-card"><div className="metric-head"><span>Casos prováveis</span></div><strong>{showCount(totals.probable_cases)}</strong><small>Medida principal; não substituída por notificações</small></article>
        <article className="metric-card"><div className="metric-head"><span>Confirmados</span></div><strong>{showCount(totals.confirmed_cases)}</strong><small>Classificação final específica por doença</small></article>
        <article className="metric-card"><div className="metric-head"><span>Descartados</span></div><strong>{showCount(totals.discarded_cases)}</strong><small>Classificação final específica por doença</small></article>
      </section>}
      <AnnualTrendChart
        loading={trendLoading}
        error={trendError}
        series={appliedFilters.doencas.map((disease, index) => ({
          id: disease,
          disease,
          label: (DISEASES.find(item => item[0] === disease)?.[1] || disease) + ' · ' + (mapTerritory?.name || (appliedFilters.uf ? STATES.find(item => item[0] === appliedFilters.uf)?.[1] : 'Brasil')),
          color: ['#147f9a', '#d18b35', '#7c6eb3'][index % 3],
          rows: trendRows,
          territory: mapTerritory?.level === 'municipality' ? 'municipality'
            : mapTerritory?.level === 'state' ? 'state'
              : appliedFilters.nivel === 'municipality' && appliedFilters.uf ? 'municipalities-uf' : 'country',
          uf: mapTerritory?.uf || appliedFilters.uf || '',
          municipalityCode: mapTerritory?.code || ''
        }))}
      />
      <AnnualChartSuite
        rows={rows}
        filters={appliedFilters}
        sourceLabel={result.source?.publisher || 'Ministério da Saúde — SINAN'}
        scopeLabel={mapTerritory?.level === 'municipality'
          ? `${mapTerritory.name} · ${mapTerritory.uf || ''}`.trim()
          : mapTerritory?.name || (appliedFilters.nivel === 'state'
            ? 'Brasil · Unidades da Federação'
            : appliedFilters.uf ? `Municípios · ${appliedFilters.uf}` : 'Brasil · Municípios')}
      />
      {!hasPopulation && <div className="methodology-warning"><AlertCircle size={16} /><span>{unavailablePopulationYears.length ? `O IBGE/SIDRA não disponibiliza estimativas populacionais para ${unavailablePopulationYears.join(' e ')} na tabela 6579. A incidência desses anos permanece indisponível, sem interpolação ou substituição por dados do Censo.` : 'A incidência por 100 mil habitantes ficará indisponível quando não houver estimativa populacional oficial compatível com o mesmo ano e território.'}</span></div>}
      <section className="infographic-table-panel annual-table-panel">
        <div className="table-heading"><b>{mapTerritory ? 'Resultados · ' + mapTerritory.name : appliedFilters.nivel === 'state' ? 'Resultados por Unidade da Federação' : 'Resultados por município · ' + (appliedFilters.uf || 'Brasil inteiro')}</b>
          <button type="button" className="btn-outline-custom" onClick={() => exportCsv(rows, appliedFilters)} disabled={!rows.length}><Download size={14} /> Exportar CSV</button>
        </div>
        <div className="table-responsive data-table-wrap">
          <table className="table data-table">
            <thead><tr><th>Doença</th><th>Ano</th><th>Território</th>{COLUMNS.map(([key,label]) => <th key={key}>{label}</th>)}</tr></thead>
            <tbody>{rows.map(row => <tr key={`${row.disease}-${row.reference_year}-${row.territory_level}-${row.territory_code}`}>
              <td>{DISEASES.find(item => item[0] === row.disease)?.[1] || row.disease}</td>
              <td>{row.reference_year}</td>
              <td>{territoryName(row)}</td>
              <td>{formatNumber(row.notification_count)}</td>
              <td>{formatNumber(row.probable_cases)}</td>
              <td>{formatNumber(row.confirmed_cases)}</td>
              <td>{formatNumber(row.discarded_cases)}</td>
              <td>{row.population === null || row.population === undefined ? '—' : formatNumber(row.population)}</td>
              <td>{row.incidence_rate_per_100k === null || row.incidence_rate_per_100k === undefined ? '—' : formatNumber(row.incidence_rate_per_100k)}</td>
            </tr>)}</tbody>
          </table>
          {!rows.length && <div className="empty-state"><b>Não há registros publicados para este recorte.</b><span>Isso pode significar ausência de casos publicáveis ou versão anual ainda não carregada.</span></div>}
        </div>
        <p className="annual-table-completeness">{formatNumber(rows.length)} registros carregados · conjunto completo da consulta, sem paginação visual.</p>
      </section>
      {appliedFilters.anos.includes('2026') && <p className="infographic-chart-meta">2026 é apresentado como ano em andamento, não como série anual fechada.</p>}
    </>}
    {analysisMode === 'query' && !result && !loading && !error && <section className="infographic-welcome"><div className="infographic-welcome-mark"><Activity size={28} /></div><div><span className="eyebrow">DADOS PRÉ-AGREGADOS</span><h2>Consulte o histórico epidemiológico</h2><p>Selecione a doença, o ano e a abrangência territorial. A tela exibirá apenas totais anuais publicados, sem registros individuais.</p></div></section>}
  </div>;
}

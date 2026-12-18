import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertCircle, Download, Filter } from 'lucide-react';
import { getAnnualEpidemiology, getGeoStates } from '../../api.js';
import EpidemiologicalMap2D from '../maps/EpidemiologicalMap2D.jsx';
import AnnualInfographicSuite from './AnnualInfographicSuite.jsx';
import { fetchCompleteAnnualPages } from './annualPagination.js';
import { UF_CODE_BY_SIGLA } from '../../geo3d/territories.js';
import { filterAnnualRowsByTerritory, municipalityCodeFromRow } from '../maps/territoryScope.js';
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
const PAGE_SIZE = 50;
const QUERY_PAGE_SIZE = 500;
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
  const controller = useRef(null);
  const [geojson, setGeojson] = useState(null);
  const [geoError, setGeoError] = useState('');
  const [mapDataError, setMapDataError] = useState('');
  const [mapTerritory, setMapTerritory] = useState(null);
  const [selectionResetKey, setSelectionResetKey] = useState(0);
  const [displayPage, setDisplayPage] = useState(1);
  useEffect(() => { let active = true; getGeoStates().then(value => { if (active) setGeojson(value); }).catch(error => { if (active) setGeoError(error.message || 'Não foi possível carregar o mapa do IBGE.'); }); return () => { active = false; }; }, []);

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
        } else if (targetTerritory?.level === 'state' && targetTerritory.uf) {
          municipalityMapUf = String(targetTerritory.uf).toUpperCase();
          try {
            const municipalityResult = await fetchCompleteAnnualPages(getAnnualEpidemiology, {
              doenca: nextFilters.doencas[0], ano: nextFilters.anos[0], nivel: 'municipality',
              uf: municipalityMapUf, pagina: '1', limite: String(QUERY_PAGE_SIZE)
            }, { signal: current.signal });
            municipalityMapData = municipalityResult.data;
          } catch (mapError) {
            if (mapError.name === 'AbortError') throw mapError;
            mapDataError = mapError.message || 'Não foi possível carregar os valores municipais desta UF para o mapa.';
          }
        }
        if (controller.current !== current) return;
        setMapDataError(mapDataError);
        setDisplayPage(1);
        setResult({
          ...completeResult,
          data: completeResult.data,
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
        setResult(null);
      }
    } finally {
      if (controller.current === current) setLoading(false);
    }
  }, [filters, mapTerritory]);

  const handleMapTerritorySelect = useCallback(territory => {
    if (!territory || territory.level === 'country') {
      setMapTerritory(null);
      if (filters.nivel === 'municipality') {
        const nextFilters = { ...filters, nivel: 'state', uf: '' };
        setFilters(nextFilters);
        run(nextFilters, null);
      }
      return;
    }

    setMapTerritory(territory);
    const nextLevel = territory.level === 'municipality' ? 'municipality' : 'state';
    const nextUf = nextLevel === 'municipality' ? String(territory.uf || '').toUpperCase() : '';
    if (nextLevel === 'municipality' && !nextUf) return;
    const needsQuery = filters.nivel !== nextLevel
      || (nextLevel === 'municipality' && filters.uf !== nextUf);
    const needsMunicipalMapData = territory.level === 'state'
      && filters.nivel === 'state'
      && result?.municipalityMapUf !== String(territory.uf || '').toUpperCase();
    if (needsQuery || needsMunicipalMapData) {
      const nextFilters = { ...filters, nivel: nextLevel, uf: nextUf };
      setFilters(nextFilters);
      run(nextFilters, territory);
    }
  }, [filters, result?.municipalityMapUf, run]);

  useEffect(() => () => controller.current?.abort(), []);
  const sourceRows = result?.data || [];
  const rows = useMemo(() => filterAnnualRowsByTerritory(sourceRows, mapTerritory), [sourceRows, mapTerritory]);
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const visibleRows = rows.slice((displayPage - 1) * PAGE_SIZE, displayPage * PAGE_SIZE);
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
  const unavailablePopulationYears = filters.anos.filter(year => ['2022', '2023'].includes(year));
  const mapDisease = filters.doencas[0];
  const mapYear = Number(filters.anos[0]);
  const mapRows = useMemo(() => sourceRows.filter(row => row.disease === mapDisease && Number(row.reference_year) === mapYear), [sourceRows, mapDisease, mapYear]);
  const mapData = useMemo(() => {
    const states = new Map();
    const municipalities = new Map();
    const stateRows = filters.nivel === 'municipality' ? (result?.stateData || []) : mapRows;
    for (const row of stateRows) {
      const value = row.probable_cases;
      const rawTerritoryCode = String(row.territory_code || '');
      const ufCode = /^\d{2}$/.test(rawTerritoryCode) ? rawTerritoryCode : UF_CODE_BY_SIGLA[String(row.state_uf || '').toUpperCase()];
      if (row.territory_level === 'state' && ufCode && value !== null && value !== undefined && Number.isFinite(Number(value))) {
        states.set(ufCode, Number(value));
      }
    }
    const municipalRows = filters.nivel === 'municipality'
      ? mapRows
      : (result?.municipalityMapData || []).filter(row => row.disease === mapDisease && Number(row.reference_year) === mapYear);
    for (const row of municipalRows) {
      const value = row.probable_cases;
      if (value === null || value === undefined || !Number.isFinite(Number(value))) continue;
      if (row.territory_level === 'municipality') {
        const code = municipalityCodeFromRow(row);
        if (code) municipalities.set(code, Number(value));
      }
    }
    return { states, municipalities };
  }, [filters.nivel, result?.stateData, result?.municipalityMapData, mapRows, mapDisease, mapYear]);
  const mapMax = useMemo(() => Math.max(1, ...mapData.states.values()), [mapData]);
  const municipalityMapMax = useMemo(() => Math.max(1, ...mapData.municipalities.values()), [mapData]);

  return <div className="annual-epidemiology-page">
    <PageHeading
      eyebrow="VIGILÂNCIA EM SAÚDE · SINAN"
      title="Epidemiologia anual"
      description="Totais anuais de Dengue, Chikungunya e Zika por UF e município de residência. A série desta página é limitada a 2019–2026."
      right={<span className="status-pill status-muted"><span /> SINAN · 2019–2026</span>}
    />
    <section className="data-query-card annual-query-card">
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
              setSelectionResetKey(value => value + 1);
              setFilters(previous => {
                const doencas = previous.doencas.includes(value) ? previous.doencas.filter(item => item !== value) : [...previous.doencas, value];
                return doencas.length ? { ...previous, doencas } : previous;
              });
            }} /> {label}
          </label>)}</div>
        </div>
        <div className="field-wrap annual-choice-field">
          <span className="annual-choice-label">Anos (selecione um ou mais)</span>
          <div className="annual-choice-list annual-year-choices">{YEARS.map(year => <label key={year}>
            <input type="checkbox" checked={filters.anos.includes(year)} onChange={() => {
              setMapTerritory(null);
              setSelectionResetKey(value => value + 1);
              setFilters(previous => {
                const anos = previous.anos.includes(year) ? previous.anos.filter(item => item !== year) : [...previous.anos, year];
                return anos.length ? { ...previous, anos } : previous;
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
      {error && <div className="error-panel" role="alert"><AlertCircle size={18} /><div><b>Não foi possível consultar os dados anuais</b><p>{error}</p><small>A série é consultada no Supabase, pela view epidemiological_annual. Verifique a conexão do backend, as permissões de leitura e a publicação dos agregados anuais.</small></div></div>}
    </section>
    {loading && <Loading label="Consultando os agregados anuais publicados…" />}
    <section className="epidemiology-map-card annual-epidemiology-map-card"><div className="map-result-heading"><span>Distribuição territorial · mapa 2D</span><span className="status-pill status-muted">IBGE</span></div><div className="epidemiology-map-scope"><b>Mapa do recorte: {DISEASES.find(item => item[0] === mapDisease)?.[1]} · {mapYear}</b><span>O mapa preenche somente territórios com valores de casos prováveis. Notificações não são usadas como substituto; ausência de valor não significa zero. O mapa usa o primeiro agravo e ano selecionados; a tabela e o resumo comparam todos.</span></div>{geoError && <div className="methodology-warning" role="alert">{geoError}</div>}{mapDataError && <div className="methodology-warning" role="status">{mapDataError} As malhas sem valor ficam sem preenchimento.</div>}{geojson && <EpidemiologicalMap2D selectionResetKey={selectionResetKey} geojson={geojson} totals={mapData.states} municipalityTotals={mapData.municipalities} maxValue={mapMax} municipalityMaxValue={municipalityMapMax} unitLabel="casos prováveis" onTerritorySelect={handleMapTerritorySelect} />}{!geojson && !geoError && <Loading label="Carregando malha territorial do IBGE…" />}{!rows.length && <div className="empty-state"><b>O mapa será preenchido após a consulta</b><span>Selecione doença, ano e abrangência territorial.</span></div>}</section>
    {result && <>
      <div className="infographic-provenance">
        <span>Fonte</span><b>{result.source?.publisher || 'Ministério da Saúde — SINAN'}</b>
        <span>Doenças: {filters.doencas.map(value => DISEASES.find(item => item[0] === value)?.[1]).join(', ')}</span>
        <span>Anos: {filters.anos.join(', ')}</span>
        <span>Território: {mapTerritory?.name || (filters.nivel === 'state' ? 'Unidades da Federação' : filters.uf ? 'Municípios de ' + filters.uf : 'Municípios do Brasil')}</span>
        <span>Denominador: IBGE/SIDRA · estimativa de 1º de julho</span>
        <span>{formatNumber(result.pagination?.total || rows.length)} territórios publicados</span>
      </div>
      {comparisonGroups.length > 1 ? <section className="infographic-table-panel annual-comparison-summary"><div className="table-heading"><b>Comparação dos indicadores selecionados</b><span>Totais dos territórios carregados por combinação de doença e ano</span></div><div className="table-responsive data-table-wrap"><table className="table data-table"><thead><tr><th>Doença</th><th>Ano</th><th>Notificações</th><th>Casos prováveis</th><th>Confirmados</th><th>Descartados</th></tr></thead><tbody>{comparisonGroups.map(group => <tr key={`${group.disease}-${group.year}`}><td>{DISEASES.find(item => item[0] === group.disease)?.[1] || group.disease}</td><td>{group.year}</td><td>{showCount(group.notification_count)}</td><td>{showCount(group.probable_cases)}</td><td>{showCount(group.confirmed_cases)}</td><td>{showCount(group.discarded_cases)}</td></tr>)}</tbody></table></div></section> : <section className="dashboard-indicator-grid annual-kpis">
        <article className="metric-card"><div className="metric-head"><span>Notificações</span></div><strong>{showCount(totals.notification_count)}</strong><small>Classificação publicada separadamente quando disponível</small></article>
        <article className="metric-card"><div className="metric-head"><span>Casos prováveis</span></div><strong>{showCount(totals.probable_cases)}</strong><small>Medida principal; não substituída por notificações</small></article>
        <article className="metric-card"><div className="metric-head"><span>Confirmados</span></div><strong>{showCount(totals.confirmed_cases)}</strong><small>Classificação final específica por doença</small></article>
        <article className="metric-card"><div className="metric-head"><span>Descartados</span></div><strong>{showCount(totals.discarded_cases)}</strong><small>Classificação final específica por doença</small></article>
      </section>}
      <AnnualInfographicSuite
        rows={rows}
        filters={filters}
        sourceLabel={result.source?.publisher || 'Ministério da Saúde — SINAN'}
        scopeLabel={mapTerritory?.level === 'municipality'
          ? `${mapTerritory.name} · ${mapTerritory.uf || ''}`.trim()
          : mapTerritory?.name || (filters.nivel === 'state'
            ? 'Brasil · Unidades da Federação'
            : filters.uf ? `Municípios · ${filters.uf}` : 'Brasil · Municípios')}
      />
      {!hasPopulation && <div className="methodology-warning"><AlertCircle size={16} /><span>{unavailablePopulationYears.length ? `O IBGE/SIDRA não disponibiliza estimativas populacionais para ${unavailablePopulationYears.join(' e ')} na tabela 6579. A incidência desses anos permanece indisponível, sem interpolação ou substituição por dados do Censo.` : 'A incidência por 100 mil habitantes ficará indisponível quando não houver estimativa populacional oficial compatível com o mesmo ano e território.'}</span></div>}
      <section className="infographic-table-panel annual-table-panel">
        <div className="table-heading"><b>{mapTerritory ? 'Resultados · ' + mapTerritory.name : filters.nivel === 'state' ? 'Resultados por Unidade da Federação' : 'Resultados por município · ' + (filters.uf || 'Brasil inteiro')}</b>
          <button type="button" className="btn-outline-custom" onClick={() => exportCsv(rows, filters)} disabled={!rows.length}><Download size={14} /> Exportar CSV</button>
        </div>
        <div className="table-responsive data-table-wrap">
          <table className="table data-table">
            <thead><tr><th>Doença</th><th>Ano</th><th>Território</th>{COLUMNS.map(([key,label]) => <th key={key}>{label}</th>)}</tr></thead>
            <tbody>{visibleRows.map(row => <tr key={`${row.disease}-${row.reference_year}-${row.territory_level}-${row.territory_code}`}>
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
        <div className="pagination-controls">
          <span>Página {displayPage} de {pageCount} · {formatNumber(rows.length)} registros carregados</span>
          <button type="button" className="btn-outline-custom"
            disabled={displayPage <= 1 || loading}
            onClick={() => setDisplayPage(page => Math.max(1, page - 1))}>Anterior</button>
          <button type="button" className="btn-outline-custom"
            disabled={displayPage >= pageCount || loading}
            onClick={() => setDisplayPage(page => Math.min(pageCount, page + 1))}>Próxima</button>
        </div>
      </section>
      {filters.anos.includes('2026') && <p className="infographic-chart-meta">2026 é apresentado como ano em andamento, não como série anual fechada.</p>}
    </>}
    {!result && !loading && !error && <section className="infographic-welcome"><div className="infographic-welcome-mark"><Activity size={28} /></div><div><span className="eyebrow">DADOS PRÉ-AGREGADOS</span><h2>Consulte o histórico epidemiológico</h2><p>Selecione a doença, o ano e a abrangência territorial. A tela exibirá apenas totais anuais publicados, sem registros individuais.</p></div></section>}
  </div>;
}

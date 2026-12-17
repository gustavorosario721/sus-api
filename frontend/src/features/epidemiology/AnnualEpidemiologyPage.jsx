import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertCircle, Download, Filter } from 'lucide-react';
import { getAnnualEpidemiology, getGeoStates } from '../../api.js';
import { LegacyEpidemiologicalMap } from '../maps/EpidemiologicalMap.jsx';
import { UF_CODE_BY_SIGLA } from '../../geo3d/territories.js';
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
const COLUMNS = [['notification_count','Notificações'],['probable_cases','Casos prováveis'],['confirmed_cases','Confirmados'],['discarded_cases','Descartados'],['incidence_rate_per_100k','Incidência / 100 mil']];
function territoryName(row) {
  if (row.territory_level === 'state') return (STATES.find(item => item[0] === row.state_uf) || [null, row.state_uf])[1] || row.territory_code;
  return row.municipality_name || row.territory_code;
}
function exportCsv(rows, filters) {
  const headers = ['Doença','Ano','Nível territorial','Código IBGE','Território','UF','Notificações','Casos prováveis','Confirmados','Descartados','População','Incidência por 100 mil'];
  const quote = value => '"' + String(value ?? '').replaceAll('"','""') + '"';
  const lines = [headers.map(quote).join(';')].concat(rows.map(row => [
    filters.doenca, filters.ano, row.territory_level, row.territory_code, territoryName(row),
    row.state_uf, row.notification_count, row.probable_cases, row.confirmed_cases,
    row.discarded_cases, row.population, row.incidence_rate_per_100k
  ].map(quote).join(';')));
  const blob = new Blob(['\ufeff', lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'acolhesus-' + filters.doenca + '-' + filters.ano + '-' + filters.nivel + '.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export default function AnnualEpidemiologyPage() {
  const [filters, setFilters] = useState({ doenca: 'dengue', ano: '2025', nivel: 'state', uf: 'BA' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const controller = useRef(null);
  const [geojson, setGeojson] = useState(null);
  const [geoError, setGeoError] = useState('');
  useEffect(() => { let active = true; getGeoStates().then(value => { if (active) setGeojson(value); }).catch(error => { if (active) setGeoError(error.message || 'Não foi possível carregar o mapa do IBGE.'); }); return () => { active = false; }; }, []);

  const run = useCallback(async (nextFilters = filters, page = 1) => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setLoading(true);
    setError('');
    try {
      const params = {
        doenca: nextFilters.doenca, ano: nextFilters.ano, nivel: nextFilters.nivel,
        pagina: String(page), limite: '500'
      };
      if (nextFilters.nivel === 'municipality') params.uf = nextFilters.uf;
      const data = await getAnnualEpidemiology(params, { signal: current.signal });
      if (controller.current === current) setResult(data);
    } catch (requestError) {
      if (requestError.name !== 'AbortError' && controller.current === current) {
        setError(requestError.message || 'Não foi possível consultar a série anual.');
        setResult(null);
      }
    } finally {
      if (controller.current === current) setLoading(false);
    }
  }, [filters]);

  useEffect(() => () => controller.current?.abort(), []);
  const rows = result?.data || [];
  const totals = useMemo(() => rows.reduce((acc, row) => {
    for (const key of ['notification_count','probable_cases','confirmed_cases','discarded_cases']) {
      acc[key] += Number(row[key] || 0);
    }
    return acc;
  }, { notification_count: 0, probable_cases: 0, confirmed_cases: 0, discarded_cases: 0 }), [rows]);
  const hasPopulation = rows.some(row => row.population !== null && row.population !== undefined);
  const mapTotals = useMemo(() => { const totals = new Map(); for (const row of rows) { if (row.territory_level !== 'state' || !row.state_uf) continue; const code = UF_CODE_BY_SIGLA[String(row.state_uf).toUpperCase()]; if (code) totals.set(code, (totals.get(code) || 0) + Number(row.probable_cases ?? row.notification_count ?? 0)); } return totals; }, [rows]);
  const mapMax = useMemo(() => Math.max(1, ...mapTotals.values()), [mapTotals]);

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
          <p>Os dados são pré-agregados; a consulta não chama a API DEMAS a cada filtro.</p></div>
        <Filter size={20} />
      </div>
      <div className="query-controls annual-query-controls">
        <div className="field-wrap">
          <label htmlFor="annual-disease">Doença</label>
          <select id="annual-disease" className="form-select" value={filters.doenca}
            onChange={event => setFilters(previous => ({ ...previous, doenca: event.target.value }))}>
            {DISEASES.map(([value,label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </div>
        <div className="field-wrap">
          <label htmlFor="annual-year">Ano</label>
          <select id="annual-year" className="form-select" value={filters.ano}
            onChange={event => setFilters(previous => ({ ...previous, ano: event.target.value }))}>
            {YEARS.map(year => <option value={year} key={year}>{year}{year === '2026' ? ' · parcial' : ''}</option>)}
          </select>
        </div>
        <div className="field-wrap">
          <label htmlFor="annual-level">Abrangência</label>
          <select id="annual-level" className="form-select" value={filters.nivel}
            onChange={event => setFilters(previous => ({ ...previous, nivel: event.target.value }))}>
            <option value="state">Unidades da Federação</option>
            <option value="municipality">Municípios</option>
          </select>
        </div>
        {filters.nivel === 'municipality' && <div className="field-wrap">
          <label htmlFor="annual-uf">UF</label>
          <select id="annual-uf" className="form-select" value={filters.uf}
            onChange={event => setFilters(previous => ({ ...previous, uf: event.target.value }))}>
            {STATES.map(([uf,name]) => <option value={uf} key={uf}>{name}</option>)}
          </select>
        </div>}
        <button type="button" className="btn-primary-custom" onClick={() => run(filters, 1)} disabled={loading}>
          {loading ? <><span className="spinner-border spinner-border-sm" /> Consultando…</> : <><Activity size={15} /> Consultar série anual</>}
        </button>
      </div>
      {filters.ano === '2026' && <div className="methodology-warning"><AlertCircle size={16} /><span>2026 é um período parcial. Os totais podem mudar conforme novas notificações e atualizações do SINAN.</span></div>}
      {error && <div className="error-panel" role="alert"><AlertCircle size={18} /><div><b>Não foi possível consultar os dados anuais</b><p>{error}</p><small>Verifique se a migração e a publicação anual foram concluídas.</small></div></div>}
    </section>
    {loading && <Loading label="Consultando os agregados anuais publicados…" />}
    <section className="epidemiology-map-card annual-epidemiology-map-card"><div className="map-result-heading"><span>Distribuição territorial · mapa 2D</span><span className="status-pill status-muted">IBGE</span></div><div className="epidemiology-map-scope"><b>Casos prováveis por UF</b><span>O mapa usa os totais agregados da consulta atual. Nenhum endereço individual ou ponto turístico é exibido.</span></div>{geoError && <div className="methodology-warning" role="alert">{geoError}</div>}{geojson && <LegacyEpidemiologicalMap geojson={geojson} totals={mapTotals} maxValue={mapMax} indicatorLabel="casos prováveis" unitLabel="casos prováveis" />}{!geojson && !geoError && <Loading label="Carregando malha territorial do IBGE…" />}{!rows.length && <div className="empty-state"><b>O mapa será preenchido após a consulta</b><span>Selecione doença, ano e abrangência territorial.</span></div>}</section>
    {result && <>
      <div className="infographic-provenance">
        <span>Fonte</span><b>{result.source?.publisher || 'Ministério da Saúde — SINAN'}</b>
        <span>Doença: {DISEASES.find(item => item[0] === filters.doenca)?.[1]}</span>
        <span>Ano: {filters.ano}</span>
        <span>Território: {filters.nivel === 'state' ? 'UF' : 'Municípios de ' + filters.uf}</span>
        <span>{formatNumber(result.pagination?.total || rows.length)} territórios publicados</span>
      </div>
      <section className="dashboard-indicator-grid annual-kpis">
        <article className="metric-card"><div className="metric-head"><span>Notificações</span></div><strong>{formatNumber(totals.notification_count)}</strong><small>Registros individuais válidos neste resultado</small></article>
        <article className="metric-card"><div className="metric-head"><span>Casos prováveis</span></div><strong>{formatNumber(totals.probable_cases)}</strong><small>Conforme critério publicado para cada agravo</small></article>
        <article className="metric-card"><div className="metric-head"><span>Confirmados</span></div><strong>{formatNumber(totals.confirmed_cases)}</strong><small>Classificação final específica por doença</small></article>
        <article className="metric-card"><div className="metric-head"><span>Descartados</span></div><strong>{formatNumber(totals.discarded_cases)}</strong><small>Classificação final específica por doença</small></article>
      </section>
      {!hasPopulation && <div className="methodology-warning"><AlertCircle size={16} /><span>A incidência por 100 mil habitantes ficará indisponível até a carga das estimativas populacionais do IBGE para o mesmo ano e território.</span></div>}
      <section className="infographic-table-panel annual-table-panel">
        <div className="table-heading"><b>{filters.nivel === 'state' ? 'Resultados por Unidade da Federação' : 'Resultados por município · ' + filters.uf}</b>
          <button type="button" className="btn-outline-custom" onClick={() => exportCsv(rows, filters)} disabled={!rows.length}><Download size={14} /> Exportar CSV</button>
        </div>
        <div className="table-responsive data-table-wrap">
          <table className="table data-table">
            <thead><tr><th>Território</th>{COLUMNS.map(([key,label]) => <th key={key}>{label}</th>)}</tr></thead>
            <tbody>{rows.map(row => <tr key={row.territory_level + '-' + row.territory_code}>
              <td>{territoryName(row)}</td>
              <td>{formatNumber(row.notification_count)}</td>
              <td>{formatNumber(row.probable_cases)}</td>
              <td>{formatNumber(row.confirmed_cases)}</td>
              <td>{formatNumber(row.discarded_cases)}</td>
              <td>{row.incidence_rate_per_100k === null || row.incidence_rate_per_100k === undefined ? '—' : formatNumber(row.incidence_rate_per_100k)}</td>
            </tr>)}</tbody>
          </table>
          {!rows.length && <div className="empty-state"><b>Não há registros publicados para este recorte.</b><span>Isso pode significar ausência de casos publicáveis ou versão anual ainda não carregada.</span></div>}
        </div>
        <div className="pagination-controls">
          <span>Página {result.pagination?.page || 1} · {formatNumber(result.pagination?.total || rows.length)} registros</span>
          <button type="button" className="btn-outline-custom"
            disabled={!result.pagination?.hasPrevious || loading}
            onClick={() => run(filters, result.pagination.page - 1)}>Anterior</button>
          <button type="button" className="btn-outline-custom"
            disabled={!result.pagination?.hasNext || loading}
            onClick={() => run(filters, result.pagination.page + 1)}>Próxima</button>
        </div>
      </section>
      {filters.ano === '2026' && <p className="infographic-chart-meta">2026 é apresentado como ano em andamento, não como série anual fechada.</p>}
    </>}
    {!result && !loading && !error && <section className="infographic-welcome"><div className="infographic-welcome-mark"><Activity size={28} /></div><div><span className="eyebrow">DADOS PRÉ-AGREGADOS</span><h2>Consulte o histórico epidemiológico</h2><p>Selecione a doença, o ano e a abrangência territorial. A tela exibirá apenas totais anuais publicados, sem registros individuais.</p></div></section>}
  </div>;
}

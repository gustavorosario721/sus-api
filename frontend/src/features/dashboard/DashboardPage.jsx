import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, AlertCircle, ArrowRight, BarChart3, BookOpen, Building2, CalendarDays,
  ClipboardList, Database, Download, Globe2, MapPinned, RefreshCw, Search,
  ShieldCheck, Syringe
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getGeoStates, getHealth, getResourceData, getResourceSchema, getSourceStatus } from '../../api.js';
import { aggregateTerritorialTotals } from '../../geo3d/territorialData.js';
import { formatDate, formatNumber, recordsFrom, downloadCsv } from '../../lib/data.js';
import { PARAMETER_LABELS, QueryField, splitQueryFields, displaySavedFilters, stripUnsupportedYearFilter, validateVisibleFilters } from '../resources/queryFields.jsx';
import BrazilGeospatialMap from '../maps/BrazilGeospatialMap.jsx';
import { LegacyEpidemiologicalMap } from '../maps/EpidemiologicalMap.jsx';
import { DataTable, ErrorPanel, Loading, PageHeading, StatusPill } from '../../components/ui.jsx';
import { useAssistantPageContext } from '../assistant/AssistantContext.jsx';
function HomeTerritoryMap({ hasQuery, data }) {
  const [geojson, setGeojson] = useState(null);
  const [geoError, setGeoError] = useState('');
  const [failed, setFailed] = useState('');
  const [mode, setMode] = useState('3d');
  const load = useCallback(() => {
    setGeoError('');
    getGeoStates().then(value => {
      if (value?.type !== 'FeatureCollection' || !Array.isArray(value.features) || value.features.length < 20) throw new Error('O IBGE retornou uma coleção territorial incompleta. Tente novamente.');
      setGeojson(value);
    }).catch(error => setGeoError(error.message || 'Não foi possível carregar as malhas territoriais do IBGE.'));
  }, []);
  useEffect(() => { load(); }, [load]);
  const aggregated = useMemo(() => aggregateTerritorialTotals(recordsFrom(data)), [data]);
  const maxValue = useMemo(() => Math.max(1, ...aggregated.byUf.values()), [aggregated.byUf]);
  const onFailure = useCallback(error => { setMode('2d'); setFailed(error?.message || 'Renderização indisponível'); }, []);
  const context = useMemo(() => ({
    sourceLabel: data?.source?.label, endpoint: data?.source?.endpoint, competence: data?.source?.competence,
    fetchedAt: data?.fetchedAt, privacyNote: data?.privacy?.note, filters: []
  }), [data]);
  return <div className="hero-map glass-panel dashboard-geospatial-map" role="region" aria-label="Mapa territorial do Brasil">
    <div className="dashboard-map-controls map-view-switch" role="group" aria-label="Modo de visualização do mapa">
      <button type="button" className={mode === '3d' ? 'active' : ''} aria-pressed={mode === '3d'} disabled={Boolean(failed)} onClick={() => setMode('3d')}>3D</button>
      <button type="button" className={mode === '2d' ? 'active' : ''} aria-pressed={mode === '2d'} onClick={() => setMode('2d')}>2D</button>
    </div>
    {geoError && <div className="methodology-warning" role="alert"><AlertCircle size={16} /> {geoError} <button type="button" className="btn-outline-custom" onClick={load}>Tentar novamente</button></div>}
    {failed && <div className="methodology-warning" role="status"><AlertCircle size={16} /> O mapa WebGL não pôde ser exibido ({failed}). A alternativa 2D está ativa.</div>}
    {!geojson && !geoError && <div className="hero-map-skeleton" aria-busy="true"><Loading label="Carregando limites das Unidades da Federação (IBGE)…" /></div>}
    {geojson && !failed && <BrazilGeospatialMap compact statesGeojson={geojson} epidemiologyData={aggregated} mode={mode} unitLabel="registros na página" context={context} onRenderFailure={onFailure} />}
    {geojson && failed && <LegacyEpidemiologicalMap geojson={geojson} totals={aggregated.byUf} maxValue={maxValue} indicatorLabel="Registros agregados" unitLabel="registros na página" />}
    <div className="dashboard-map-caption">IBGE · MapLibre / OpenFreeMap · {hasQuery ? 'Contagens limitadas ao resultado desta página, sem taxa ou classificação de risco.' : 'Selecione uma UF para explorar seus municípios.'}</div>
  </div>;
}

export function DashboardPage({ onOpenAuth }) {
  const [sourceStatus, setSourceStatus] = useState(null);
  const [health, setHealth] = useState(null);
  const [sourceError, setSourceError] = useState('');
  const [data, setData] = useState(null);
  const [resultFilters, setResultFilters] = useState({});
  const [loading, setLoading] = useState(false);
  const [selectedResource, setSelectedResource] = useState('cnesEstablishments');
  const [schema, setSchema] = useState(null);
  const [params, setParams] = useState({});
  const [queryError, setQueryError] = useState(null);
  const queryController = useRef(null);
  useEffect(() => {
    Promise.all([getSourceStatus(), getHealth()]).then(([source, apiHealth]) => {
      setSourceStatus(source); setHealth(apiHealth);
    }).catch(error => setSourceError(error.message));
  }, []);
  useEffect(() => {
    let active = true;
    setSchema(null);
    setQueryError(null);
    getResourceSchema(selectedResource)
      .then(value => { if (active) setSchema(value); })
      .catch(error => { if (active) setQueryError(error); });
    return () => { active = false; };
  }, [selectedResource]);
  const run = async (override = params) => {
    queryController.current?.abort();
    queryController.current = null;
    const normalized = stripUnsupportedYearFilter(selectedResource, displaySavedFilters(override));
    const validationMessage = validateVisibleFilters(normalized, schema, selectedResource);
    if (validationMessage) {
      setData(null);
      setResultFilters({});
      setLoading(false);
      setQueryError({ message: validationMessage, code: 'INVALID_DATE' });
      return;
    }
    const controller = new AbortController();
    queryController.current = controller;
    const cleanFilters = Object.fromEntries(Object.entries(normalized).filter(([, value]) => String(value ?? '').trim() !== ''));
    setParams(normalized);
    setData(null);
    setLoading(true);
    setQueryError(null);
    try {
      const response = await getResourceData(selectedResource, cleanFilters, { signal: controller.signal });
      if (queryController.current === controller) { setData(response); setResultFilters(cleanFilters); }
    }
    catch (error) { if (error.name !== 'AbortError') setQueryError(error); }
    finally { if (queryController.current === controller) setLoading(false); }
  };
  useEffect(() => () => queryController.current?.abort(), [selectedResource]);
  const rows = recordsFrom(data);
  const total = rows.length;
  const assistantFilters = Object.entries(data ? resultFilters : params).filter(([, value]) => String(value ?? '').trim() !== '').map(([name, value]) => ({ label: PARAMETER_LABELS[name] || name, value }));
  useAssistantPageContext({
    page: 'Visão geral', resourceLabel: data?.source?.label || selectedResource,
    sourceLabel: data?.source?.label, referencePeriod: data?.source?.competence,
    filters: assistantFilters, hasResult: Boolean(data), loadedRows: rows.length,
    currentPage: data?.pagination?.page, totalRecordsReported: data?.totalRecordsReported,
    geographicScope: assistantFilters.filter(item => /uf|estado|municip/i.test(item.label)).map(item => `${item.label}: ${item.value}`).join(' · ') || undefined,
    measureLabel: data?.analytics?.measureLabel,
    visibleIndicators: [data?.analytics?.measureLabel, data?.analytics?.totalMeasureInPage !== null && data?.analytics?.totalMeasureInPage !== undefined ? `${data.analytics.measureLabel}: ${data.analytics.totalMeasureInPage}` : null].filter(Boolean),
    leadingGroup: data?.analytics?.byState?.[0], isVaccination: selectedResource.startsWith('vaccination')
  });
  return <>
    <PageHeading eyebrow="VISÃO GERAL · BRASIL" title="Inteligência pública em saúde" description="Acompanhe a disponibilidade das fontes e explore consultas oficiais com escopo e procedência visíveis." right={<div className="heading-date"><CalendarDays size={15} /> {new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date())}</div>} />
    <section className="hero-panel dashboard-hero" aria-labelledby="dashboard-hero-title">
      <div className="hero-copy dashboard-hero-copy">
        <span className="hero-kicker"><span className="hero-kicker-dot" /> CENTRO DE INTELIGÊNCIA DO SUS</span>
        <h2 id="dashboard-hero-title">Saúde pública,<br /><em>vista no território.</em></h2>
        <p>Explore dados oficiais de serviços, vigilância e vacinação. Cada consulta mantém visíveis a fonte, a referência e o recorte retornado.</p>
        <div className="hero-actions"><Link to="/mapa" className="btn-primary-custom">Explorar mapa <ArrowRight size={16} /></Link><Link to="/fontes" className="btn-link-custom">Conhecer as fontes <ArrowRight size={15} /></Link></div>
        <div className="dashboard-hero-note"><ShieldCheck size={15} /><span>Dados de saúde sem estatísticas demonstrativas.</span></div>
      </div>
      <div className="dashboard-map-column">
        <div className="dashboard-map-heading"><div><span className="dashboard-map-overline">CONTEXTO TERRITORIAL</span><h3>Brasil</h3></div><span className={`dashboard-map-scope ${data ? 'has-data' : ''}`}>{data ? 'Recorte consultado' : 'Aguardando consulta'}</span></div>
        <HomeTerritoryMap hasQuery={Boolean(data)} data={data} />
        <div className="dashboard-map-caption">{data ? 'Os valores do mapa correspondem somente aos registros desta resposta.' : 'Execute uma consulta para relacionar os dados às Unidades da Federação.'}</div>
      </div>
    </section>
    <section className="quick-access-section" aria-labelledby="quick-access-title">
      <div className="quick-access-heading">
        <div><span className="eyebrow">COMECE POR AQUI</span><h2 id="quick-access-title">O que deseja explorar?</h2><p>Acesse diretamente os principais módulos da plataforma.</p></div>
      </div>
      <div className="quick-access-grid">
        <Link to="/rede" className="quick-access-card"><span className="quick-access-icon"><Building2 size={19} /></span><span className="quick-access-copy"><b>Rede de saúde</b><small>UBS, hospitais e estabelecimentos</small></span><ArrowRight size={16} /></Link>
        <Link to="/epidemiologia" className="quick-access-card"><span className="quick-access-icon"><Activity size={19} /></span><span className="quick-access-copy"><b>Epidemiologia</b><small>Dengue, Zika e chikungunya</small></span><ArrowRight size={16} /></Link>
        <Link to="/vacinacao" className="quick-access-card"><span className="quick-access-icon"><Syringe size={19} /></span><span className="quick-access-copy"><b>Vacinação</b><small>Doses aplicadas pelo PNI</small></span><ArrowRight size={16} /></Link>
        <Link to="/mapa" className="quick-access-card"><span className="quick-access-icon"><MapPinned size={19} /></span><span className="quick-access-copy"><b>Mapa interativo</b><small>Distribuição territorial dos serviços</small></span><ArrowRight size={16} /></Link>
        <Link to="/analises" className="quick-access-card"><span className="quick-access-icon"><BarChart3 size={19} /></span><span className="quick-access-copy"><b>Infográfico</b><small>Transforme consultas em leituras visuais</small></span><ArrowRight size={16} /></Link>
      </div>
    </section>
    <section className="dashboard-status-section" aria-labelledby="dashboard-status-title">
      <div className="dashboard-section-heading"><div><span className="eyebrow">MONITORAMENTO DE FONTES</span><h2 id="dashboard-status-title">Disponibilidade das integrações</h2><p>Estado retornado pelos serviços conectados nesta sessão.</p></div><button className="btn-outline-custom dashboard-refresh" onClick={() => { setSourceStatus(null); setSourceError(''); getSourceStatus().then(setSourceStatus).catch(error => setSourceError(error.message)); }}><RefreshCw size={14} /> Atualizar status</button></div>
      <div className="dashboard-status-grid">
        <div className="metric-card dashboard-status-card"><div className="metric-head"><span>API do Ministério da Saúde</span><Globe2 size={17} /></div><div className="metric-status-row"><strong>{sourceStatus?.api === 'online' ? 'Disponível' : sourceStatus?.api === 'degraded' ? 'Parcialmente indisponível' : sourceStatus?.api === 'restricted' ? 'Acesso restrito' : sourceStatus?.api === 'limited' ? 'Limitação de requisições' : sourceStatus ? 'Indisponível / não verificada' : 'Verificando…'}</strong><StatusPill status={sourceStatus?.api} /></div><small>Base DEMAS · serviço de dados abertos</small></div>
        <div className="metric-card dashboard-status-card"><div className="metric-head"><span>Documentação Swagger</span><BookOpen size={17} /></div><div className="metric-status-row"><strong>{sourceStatus?.swagger === 'online' ? `v${sourceStatus.version}` : sourceStatus ? 'Não acessível' : 'Verificando…'}</strong><StatusPill status={sourceStatus?.swagger} /></div><small>{sourceStatus?.resourcesDocumented ?? '—'} operações documentadas na especificação obtida</small></div>
        <div className="metric-card dashboard-status-card"><div className="metric-head"><span>API da plataforma</span><Database size={17} /></div><div className="metric-status-row"><strong>{health?.status === 'ok' ? 'Operacional' : health ? 'Verificar serviço' : 'Verificando…'}</strong><StatusPill status={health?.status} /></div><small>{health?.cache?.activeEntries ?? 0} itens em cache nesta instância</small></div>
      </div>
      {sourceError && <div className="dashboard-status-error" role="status">Não foi possível atualizar o estado das integrações: {sourceError}</div>}
    </section>
    <section className="data-query-card dashboard-query-card" aria-labelledby="dashboard-query-title">
      <div className="query-card-header"><div><span className="eyebrow">CONSULTA DIRETA</span><h2 id="dashboard-query-title">Comece por uma fonte oficial</h2><p>Os indicadores só aparecem depois de uma consulta real. Nenhum número demonstrativo é apresentado como dado do SUS.</p></div><span className="query-index">DEMAS · API</span></div>
      <div className="query-controls"><div className="field-wrap flex-grow-1"><label htmlFor="dashboard-source">Conjunto de dados</label><select id="dashboard-source" className="form-select" value={selectedResource} onChange={event => { setSelectedResource(event.target.value); setParams({}); setData(null); setResultFilters({}); setQueryError(null); }}><option value="cnesEstablishments">Estabelecimentos CNES</option><option value="ubs">Unidades Básicas de Saúde</option><option value="hospitalsBeds">Hospitais e leitos</option><option value="dengue">Dengue</option><option value="vaccination2026">Doses aplicadas PNI — 2026</option></select></div>
        {splitQueryFields(selectedResource, schema).basic.map(parameter => <QueryField key={parameter.name} parameter={parameter} value={params[parameter.name] || ''} onChange={(name, value) => setParams(previous => ({ ...previous, [name]: value }))} />)}
        <button className="btn-primary-custom query-submit" disabled={loading || !schema} onClick={() => run(params)}>{loading ? <span className="spinner-border spinner-border-sm" /> : <Search size={16} />} {loading ? 'Consultando…' : !schema ? 'Preparando consulta…' : 'Consultar dados'}</button></div>
      {queryError && <ErrorPanel error={queryError} onRetry={run} />}
      {data && <div className="query-result-summary"><div className="query-result-count"><strong>{formatNumber(total)}</strong><span>registros identificados nesta resposta</span></div><div className="query-result-meta"><StatusPill status={data.sourceStatus === 'online' ? 'online' : 'cached'} /><span>{data.source?.label || selectedResource}</span><span>Referência: {data.source?.competence || 'não informada'}</span><span>Consultado em {formatDate(data.fetchedAt)}</span><span>{data.elapsedMs} ms · {data.cache?.hit ? 'cache' : 'fonte ao vivo'}</span></div><button className="btn-outline-custom" onClick={() => downloadCsv(rows)}><Download size={15} /> Exportar CSV</button></div>}
      {data?.analytics && <div className="dashboard-indicator-grid">
        <div className="metric-card"><div className="metric-head"><span>Linhas visíveis na página</span><ClipboardList size={16} /></div><strong>{formatNumber(data.analytics.pageRecords)}</strong><small>Após allowlist/agregação e supressão de pequenos grupos</small></div>
        <div className="metric-card"><div className="metric-head"><span>Total informado pela fonte</span><Database size={16} /></div><strong>{data.totalRecordsReported === null || data.totalRecordsReported === undefined ? '—' : formatNumber(data.totalRecordsReported)}</strong><small>{data.totalRecordsReported === null || data.totalRecordsReported === undefined ? 'Não divulgado ou suprimido por privacidade' : 'Total para os filtros declarados pela fonte'}</small></div>
        <div className="metric-card"><div className="metric-head"><span>Grupos suprimidos</span><ShieldCheck size={16} /></div><strong>{formatNumber(data.privacy?.suppressedGroups || 0)}</strong><small>Supressão técnica de grupos pequenos, quando aplicável</small></div>
        {data.analytics.totalMeasureInPage !== null && <div className="metric-card"><div className="metric-head"><span>{data.analytics.measureLabel}</span><Activity size={16} /></div><strong>{formatNumber(data.analytics.totalMeasureInPage)}</strong><small>Valor somado somente dos registros devolvidos nesta página</small></div>}
      </div>}
      {data?.analytics && <div className="analytics-grid dashboard-analytics-grid">
        <div className="chart-card"><div className="chart-title"><div><span className="eyebrow">SÉRIE DA PÁGINA CONSULTADA</span><h3>Distribuição por ano</h3></div><Activity size={18} /></div>{data.analytics.byYear?.length ? <ResponsiveContainer width="100%" height={220}><LineChart data={data.analytics.byYear}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" /><YAxis /><Tooltip formatter={value => formatNumber(value)} /><Line type="monotone" dataKey="value" name={data.analytics.measureLabel} stroke="#177b94" strokeWidth={2.5} /></LineChart></ResponsiveContainer> : <div className="empty-state chart-empty"><b>Sem série por ano</b><span>{data.analytics.dimensions?.time?.reason || 'A fonte não trouxe campo temporal reconhecido nesta página.'}</span></div>}</div>
        <div className="chart-card"><div className="chart-title"><div><span className="eyebrow">COMPARAÇÃO TERRITORIAL</span><h3>Distribuição por UF</h3></div><Globe2 size={18} /></div>{data.analytics.byState?.length ? <ResponsiveContainer width="100%" height={220}><BarChart data={data.analytics.byState}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" /><YAxis /><Tooltip formatter={value => formatNumber(value)} /><Bar dataKey="value" name={data.analytics.measureLabel} fill="#1a7894" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer> : <div className="empty-state chart-empty"><b>Sem dados por UF</b><span>{data.analytics.dimensions?.territory?.reason || 'A fonte não trouxe campo territorial reconhecido nesta página.'}</span></div>}</div>
      </div>}
      {data && <DataTable rows={rows.slice(0, 8)} />}
      {data?.pagination?.canNavigate && <div className="pagination-controls"><button className="btn-outline-custom" disabled={!data.pagination.hasPrevious || loading} onClick={() => run({ ...params, limit: String(data.pagination.limit), ...(data.pagination.pageParameter ? { [data.pagination.pageParameter]: String(Math.max(1, data.pagination.page - 1)) } : { [data.pagination.offsetParameter]: String(data.pagination.previousOffset) }) })}>Página anterior</button><span>Página {data.pagination.page}</span><button className="btn-outline-custom" disabled={!data.pagination.hasNext || loading} onClick={() => run({ ...params, limit: String(data.pagination.limit), ...(data.pagination.pageParameter ? { [data.pagination.pageParameter]: String(data.pagination.page + 1) } : { [data.pagination.offsetParameter]: String(data.pagination.nextOffset) }) })}>Próxima página</button></div>}
    </section>
    <div className="dashboard-bottom-grid">
      <div className="info-card"><div className="info-icon"><MapPinned size={19} /></div><div><h3>Visão territorial</h3><p>Localize unidades que possuam coordenadas geográficas válidas na base consultada. Registros sem latitude e longitude permanecem disponíveis na tabela.</p><Link to="/mapa">Abrir mapa interativo <ArrowRight size={14} /></Link></div></div>
      <div className="info-card"><div className="info-icon"><ShieldCheck size={19} /></div><div><h3>Privacidade em primeiro lugar</h3><p>A plataforma trabalha com bases públicas e agregadas. Dados pessoais ou clínicos identificáveis de pacientes não são exibidos nem armazenados.</p><Link to="/fontes">Ver metodologia e limitações <ArrowRight size={14} /></Link></div></div>
    </div>
  </>;
}

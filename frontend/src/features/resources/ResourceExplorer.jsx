import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Activity, AlertCircle, ArrowDownToLine, ArrowRight, BarChart3, Bell, BookOpen,
  Building2, CalendarDays, CheckCircle2, ChevronDown, CircleHelp, ClipboardList,
  Database, Download, ExternalLink, Filter, Globe2, HeartPulse, Home, Layers3,
  LocateFixed, LogIn, LogOut, Map as MapIcon, MapPinned, Menu, Moon, RefreshCw,
  Search, Settings2, ShieldCheck, SlidersHorizontal, Stethoscope, Sun, Syringe,
  Users, X
} from 'lucide-react';
import { getDengueAnnualEpidemiology, getResourceData, getResourceSchema, getSources } from '../../api.js';
import { supabase } from '../../supabase.js';
import { useAuth } from '../../hooks/useAuth.js';
import FacilityMap from '../maps/FacilityMap.jsx';
import EpidemiologicalMap from '../maps/EpidemiologicalMap.jsx';
import { downloadCsv, facilityPoint, formatDate, formatNumber, recordsFrom } from '../../lib/data.js';
import { PARAMETER_LABELS, QueryField, displaySavedFilters, splitQueryFields, stripUnsupportedYearFilter, validateVisibleFilters } from './queryFields.jsx';
import { DataTable, ErrorPanel, Loading, StatusPill } from '../../components/ui.jsx';
import { useAssistantPageContext } from '../assistant/AssistantContext.jsx';
export function ResourceExplorer({ initialResource, allowedResources, onResultChange, withMap = false, immersiveMap = false, title = 'Explorar dados' }) {
  const location = useLocation();
  const { user } = useAuth();
  const mapViewId = new URLSearchParams(location.search).get('mapview');
  const [resource, setResource] = useState(initialResource);
  const [available, setAvailable] = useState([]);
  const [schema, setSchema] = useState(null);
  const [params, setParams] = useState({});
  const [result, setResult] = useState(null);
  const [loadingSchema, setLoadingSchema] = useState(true);
  const [loadingData, setLoadingData] = useState(false);
  const [error, setError] = useState(null);
  const [saveMessage, setSaveMessage] = useState('');
  const [selectedFacilityId, setSelectedFacilityId] = useState(null);
  const [resultFilters, setResultFilters] = useState({});
  const [dengueFilters, setDengueFilters] = useState({ ano: '2025', nivel: 'state', uf: '' });
  const requestController = useRef(null);
  const restoredQueryKey = useRef(null);
  const allowedSet = useMemo(() => new Set(allowedResources || [initialResource]), [allowedResources, initialResource]);

  useEffect(() => {
    let active = true;
    getSources().then(data => { if (active) setAvailable(data.resources || []); }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!location.search) return;
    const query = new URLSearchParams(location.search);
    const sourceFromUrl = query.get('source');
    const sourceIsAllowed = !sourceFromUrl || allowedSet.has(sourceFromUrl);
    if (sourceFromUrl && sourceIsAllowed) {
      setResource(sourceFromUrl);
    } else if (sourceFromUrl) {
      setParams({});
      setSaveMessage('Esta consulta pertence a outra seção. Escolha uma fonte disponível nesta página.');
    }
    const encoded = query.get('filters');
    if (encoded && sourceIsAllowed) {
      try { setParams(displaySavedFilters(JSON.parse(encoded))); }
      catch { setSaveMessage('Os filtros salvos não puderam ser interpretados.'); }
    }
  }, [location.search, allowedSet]);

  useEffect(() => {
    let active = true;
    setLoadingSchema(true);
    setSchema(null);
    setResult(null);
    setError(null);
    if (resource === 'dengue') {
      setSchema({ parameters: [], path: '/api/epidemiologia/dengue', summary: 'Consulta os dados públicos de Dengue disponíveis pelo backend.' });
      setLoadingSchema(false);
      return () => { active = false; };
    }
    getResourceSchema(resource)
      .then(data => { if (active) setSchema(data); })
      .catch(err => { if (active) setError(err); })
      .finally(() => { if (active) setLoadingSchema(false); });
    return () => { active = false; };
  }, [resource]);

  useEffect(() => () => requestController.current?.abort(), [resource]);

  const run = useCallback(async (override = params) => {
    requestController.current?.abort();
    requestController.current = null;
    const denguePage = Number(override?.pagina || 1);
    const normalized = resource === 'dengue'
      ? { ...dengueFilters, pagina: String(denguePage) }
      : stripUnsupportedYearFilter(resource, displaySavedFilters(override));
    const validationMessage = resource === 'dengue' ? '' : validateVisibleFilters(normalized, schema, resource);
    if (validationMessage) {
      setResult(null);
      onResultChange?.(null, {}, resource);
      setLoadingData(false);
      setError({ message: validationMessage, code: 'INVALID_DATE' });
      return;
    }
    const controller = new AbortController();
    requestController.current = controller;
    setParams(normalized);
    setLoadingData(true);
    setError(null);
    setResult(null);
    onResultChange?.(null, {}, resource);
    setSaveMessage('');
    const cleanFilters = Object.fromEntries(Object.entries(normalized).filter(([, value]) => String(value ?? '').trim() !== ''));
    try {
      const data = resource === 'dengue'
        ? await getDengueAnnualEpidemiology({
            ano: normalized.ano,
            nivel: normalized.nivel,
            ...(normalized.uf ? { uf: normalized.uf } : {}),
            pagina: normalized.pagina,
            limite: '500'
          }, { signal: controller.signal })
        : await getResourceData(resource, cleanFilters, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setResult(data);
      setResultFilters(cleanFilters);
      onResultChange?.(data, cleanFilters, resource);
      if (user && supabase) {
        const { error: historyError } = await supabase.from('search_history').insert({
          user_id: user.id, source_key: resource, filters: cleanFilters, result_count: data.records?.length || 0
        });
        if (historyError) setSaveMessage('Consulta concluída, mas o histórico não foi sincronizado com o Supabase.');
      } else {
        setSaveMessage('Consulta concluída. Entre na sua conta para sincronizar o histórico com o Supabase.');
      }
    } catch (err) {
      if (err.name !== 'AbortError') setError(err);
    } finally {
      if (requestController.current === controller) setLoadingData(false);
    }
  }, [resource, params, schema, onResultChange, dengueFilters, user?.id]);

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.get('execute') !== '1') return;
    const sourceFromUrl = query.get('source');
    const filtersFromUrl = query.get('filters');
    if (!sourceFromUrl || !filtersFromUrl || !allowedSet.has(sourceFromUrl) || restoredQueryKey.current === location.search) return;
    let restoredFilters;
    try { restoredFilters = displaySavedFilters(JSON.parse(filtersFromUrl)); }
    catch { setSaveMessage('Os filtros salvos não puderam ser interpretados.'); return; }
    if (resource !== sourceFromUrl || loadingSchema || !schema) return;
    restoredQueryKey.current = location.search;
    setParams(restoredFilters);
    run(restoredFilters);
  }, [location.search, resource, run, allowedSet, loadingSchema, schema]);

  const rows = recordsFrom(result);
  const visibleResources = useMemo(() => {
    const filtered = available.filter(item => allowedSet.has(item.id));
    if (filtered.length) return filtered;
    return [{ id: initialResource, label: initialResource, group: 'Fonte selecionada' }];
  }, [available, allowedSet, initialResource]);
  const selectedLabel = visibleResources.find(item => item.id === resource)?.label || title;
  const save = async () => {
    if (!user) { window.dispatchEvent(new Event('acolhesus:open-auth')); return; }
    if (!supabase) { setSaveMessage('Configure as variáveis públicas do Supabase para sincronizar seus registros.'); return; }
    const label = visibleResources.find(item => item.id === resource)?.label || resource;
    const cleanFilters = Object.fromEntries(Object.entries(params).filter(([, value]) => String(value ?? '').trim() !== ''));
    const [filterResult, favoriteResult] = await Promise.all([
      supabase.from('saved_filters').insert({ user_id: user.id, name: label, source_key: resource, filters: cleanFilters }),
      supabase.from('favorite_searches').insert({ user_id: user.id, name: label, source_key: resource, filters: cleanFilters })
    ]);
    const issue = filterResult.error || favoriteResult.error;
    setSaveMessage(issue ? `Não foi possível sincronizar no Supabase: ${issue.message}` : 'Filtro e favorito salvos na sua conta Supabase.');
  };

  const { basic: basicFields, advanced: advancedFields } = splitQueryFields(resource, schema);
  const pagination = result?.pagination;
  const source = result?.source;
  const isEpidemiological = ['dengue', 'zika', 'chikungunya'].includes(resource);
  const appliedFilterEntries = Object.entries(resultFilters).filter(([name, value]) =>
    String(value ?? '').trim() !== '' && name !== 'limit' && name !== pagination?.pageParameter && name !== pagination?.offsetParameter
  );
  const csvMetadata = {
    'Fonte oficial': source?.label || resource,
    Endpoint: source?.endpoint,
    'Competência / referência': source?.competence,
    'Filtros aplicados': appliedFilterEntries.map(([name, value]) => `${PARAMETER_LABELS[name] || name}: ${value}`).join(' · ') || 'Nenhum',
    Página: pagination?.page,
    'Linhas nesta página': rows.length,
    'Total informado pela fonte': result?.totalRecordsReported,
    'Consultado em': result?.fetchedAt,
    Observação: result?.privacy?.note || 'Campos públicos permitidos'
  };
  const mapQuery = result ? resultFilters : params;
  const assistantFilters = Object.entries(result ? resultFilters : params)
    .filter(([, value]) => String(value ?? '').trim() !== '')
    .map(([name, value]) => ({ label: PARAMETER_LABELS[name] || name, value }));
  const selectedPoint = withMap && selectedFacilityId !== null
    ? rows.map((row, index) => facilityPoint(row, index)).find(point => point?.id === String(selectedFacilityId))
    : null;
  const locationFilters = assistantFilters.filter(item => /uf|estado|municip/i.test(item.label));
  useAssistantPageContext({
    page: title,
    resourceLabel: selectedLabel,
    sourceLabel: source?.label,
    referencePeriod: source?.competence,
    filters: assistantFilters,
    hasResult: Boolean(result),
    loadedRows: rows.length,
    currentPage: pagination?.page,
    totalRecordsReported: result?.totalRecordsReported ?? pagination?.totalRecordsReported,
    geographicScope: selectedPoint ? `${selectedPoint.city} · ${selectedPoint.uf || 'UF não informada'}` : locationFilters.length ? locationFilters.map(item => `${item.label}: ${item.value}`).join(' · ') : undefined,
    measureLabel: result?.analytics?.measureLabel,
    visibleIndicators: result ? [
      rows.length ? `${formatNumber(rows.length)} registros carregados nesta página` : null,
      result.analytics?.totalMeasureInPage !== null && result.analytics?.totalMeasureInPage !== undefined ? `${result.analytics.measureLabel || 'Medida da fonte'}: ${formatNumber(result.analytics.totalMeasureInPage)}` : null
    ].filter(Boolean) : [],
    leadingGroup: result?.analytics?.byState?.[0],
    isVaccination: resource.startsWith('vaccination')
  });
  const clearQuery = () => {
    requestController.current?.abort();
    requestController.current = null;
    setLoadingData(false);
    setParams({});
    setResult(null);
    setResultFilters({});
    onResultChange?.(null, {}, resource);
    setError(null);
    setSaveMessage('');
  };
  const onParameterChange = (name, value) => {
    setParams(previous => ({ ...previous, [name]: value }));
    setError(null);
  };

  return <div className={`explorer-layout ${immersiveMap ? 'map-explorer-layout' : ''}`}>
    <section className="filter-panel">
      <div className="filter-panel-heading">
        <div className="filter-icon"><SlidersHorizontal size={17} /></div>
        <div><b>Consulta simplificada</b><small>Escolha a base. Os filtros são opcionais.</small></div>
        <span className="query-step-chip">1 etapa</span>
      </div>
      <div className="field-wrap source-select-wrap">
        <label htmlFor="resource-select">O que deseja consultar?</label>
        <select id="resource-select" className="form-select" value={resource} onChange={event => {
          const nextResource = event.target.value;
          setResource(nextResource); setParams({}); setResult(null); setResultFilters({}); setError(null); setSaveMessage(''); onResultChange?.(null, {}, nextResource);
        }}>
          {visibleResources.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </div>
      <div className="query-help-line"><CheckCircle2 size={14} /><span>Não é necessário preencher todos os filtros. Em branco, usamos os parâmetros padrão da fonte oficial.</span></div>
      {resource === 'dengue' && <div className="dynamic-fields query-basic-fields dengue-annual-filters">
        <div className="field-wrap"><label htmlFor="dengue-annual-year">Ano de referência</label><select id="dengue-annual-year" className="form-select" value={dengueFilters.ano} onChange={event => setDengueFilters(previous => ({ ...previous, ano: event.target.value }))}>{Array.from({ length: 8 }, (_, index) => String(2026 - index)).map(year => <option value={year} key={year}>{year}{year === '2026' ? ' · parcial' : ''}</option>)}</select></div>
        <div className="field-wrap"><label htmlFor="dengue-annual-level">Abrangência</label><select id="dengue-annual-level" className="form-select" value={dengueFilters.nivel} onChange={event => setDengueFilters(previous => ({ ...previous, nivel: event.target.value, uf: previous.uf || 'BA' }))}><option value="state">Unidades da Federação</option><option value="municipality">Municípios</option></select></div>
        <div className="field-wrap"><label htmlFor="dengue-annual-uf">UF {dengueFilters.nivel === 'municipality' ? '*' : '(opcional)'}</label><select id="dengue-annual-uf" className="form-select" value={dengueFilters.uf} onChange={event => setDengueFilters(previous => ({ ...previous, uf: event.target.value }))}><option value="">Todas as UFs</option>{[['AC','Acre'],['AL','Alagoas'],['AP','Amapá'],['AM','Amazonas'],['BA','Bahia'],['CE','Ceará'],['DF','Distrito Federal'],['ES','Espírito Santo'],['GO','Goiás'],['MA','Maranhão'],['MT','Mato Grosso'],['MS','Mato Grosso do Sul'],['MG','Minas Gerais'],['PA','Pará'],['PB','Paraíba'],['PR','Paraná'],['PE','Pernambuco'],['PI','Piauí'],['RJ','Rio de Janeiro'],['RN','Rio Grande do Norte'],['RS','Rio Grande do Sul'],['RO','Rondônia'],['RR','Roraima'],['SC','Santa Catarina'],['SP','São Paulo'],['SE','Sergipe'],['TO','Tocantins']].map(([uf, name]) => <option value={uf} key={uf}>{name}</option>)}</select></div>
        <small className="field-hint">O período e a classificação exibidos dependem dos campos publicados pela API do Ministério da Saúde.</small>
      </div>}
      {loadingSchema ? <Loading label="Preparando os filtros…" /> : <>
        {basicFields.length > 0 ? <div className="dynamic-fields query-basic-fields">
          {basicFields.map(parameter => <QueryField key={parameter.name} parameter={parameter} value={params[parameter.name] || ''} onChange={onParameterChange} />)}
        </div> : <div className="no-filters query-no-filters">
          <Search size={17} /><span>{resource.startsWith('vaccination')
            ? 'Esta base de vacinação não exige filtros. Clique em consultar para buscar os registros publicados pelo PNI.'
            : resource === 'dengue'
              ? 'Selecione o ano e o recorte territorial acima para consultar os dados disponíveis pelo backend.'
              : 'Esta fonte não exige filtros para iniciar. A primeira página será carregada automaticamente.'}</span>
        </div>}
        {advancedFields.length > 0 && <details className="advanced-filters">
          <summary><Filter size={14} /> Mais filtros <span>{advancedFields.length} opcionais</span></summary>
          <div className="dynamic-fields advanced-filter-grid">
            {advancedFields.map(parameter => <QueryField key={parameter.name} parameter={parameter} value={params[parameter.name] || ''} onChange={onParameterChange} />)}
          </div>
        </details>}
      </>}
      <button className="btn-primary-custom w-100 justify-content-center query-main-button" onClick={() => run(params)} disabled={loadingData || loadingSchema}>
        {loadingData ? <><span className="spinner-border spinner-border-sm" /> Consultando dados oficiais…</> : <><Search size={16} /> Consultar {resource.startsWith('vaccination') ? 'doses aplicadas' : selectedLabel.toLowerCase()}</>}
      </button>
      <div className="filter-secondary-actions">
        <button className="btn-outline-custom" onClick={save}><HeartPulse size={14} /> Salvar consulta</button>
        {rows.length > 0 && <button className="btn-outline-custom" onClick={() => downloadCsv(rows, 'acolhesus-consulta.csv', csvMetadata)}><Download size={14} /> Exportar CSV</button>}
         <button className="btn-outline-custom" onClick={clearQuery}><RefreshCw size={14} /> Limpar</button>
      </div>
      {saveMessage && <div className="save-feedback" role="status"><CheckCircle2 size={14} />{saveMessage}</div>}
      {schema && <details className="source-technical-details">
        <summary>Detalhes da fonte (equipe técnica)</summary>
        <div><b>Operação:</b> GET {schema.path}<br /><b>Documentação:</b> Swagger {schema.swaggerVersion || 'não informada'}<br /><b>Paginação automática:</b> {schema.pagination ? `até ${schema.pagination.maxLimit || schema.pagination.defaultLimit} registros por página` : 'não documentada'}<br /><b>Descrição:</b> {schema.summary || schema.description}</div>
      </details>}
    </section>

    <section className={`explorer-results ${immersiveMap ? 'map-explorer-results' : ''}`}>
      {immersiveMap && <section className="map-stage-section" aria-label="Explorador geográfico de estabelecimentos">
        <div className="map-stage-heading">
          <div><span className="eyebrow">INTELIGÊNCIA TERRITORIAL</span><h2>Explore a rede de saúde no território</h2><p>Movimente o mapa, aproxime regiões e selecione um estabelecimento para ver seus dados cadastrais.</p></div>
          <span className="map-stage-status"><i /> Leaflet 2D · OpenStreetMap · CNES</span>
        </div>
        <FacilityMap rows={rows} full filters={{ resource, query: mapQuery }} mapViewId={mapViewId} selectedId={selectedFacilityId} onSelectPoint={setSelectedFacilityId} />
      </section>}
      <div className="results-header">
        <div><span className="eyebrow">RESULTADO DA CONSULTA</span><h2>{title}</h2>
          <p>{result ? (rows.length
            ? resource === 'dengue' ? `${formatNumber(rows.length)} territórios com dados agregados nesta página.` : `${formatNumber(rows.length)} grupos agregados exibidos nesta página. A fonte retornou ${formatNumber(result.sourceRecordCount ?? rows.length)} registros brutos.`
            : (Number(result.sourceRecordCount || 0) > 0 && Number(result.privacy?.suppressedGroups || 0) > 0
              ? `${formatNumber(result.sourceRecordCount)} registros recebidos. Todos os grupos ficaram abaixo do mínimo de ${result.privacy.minimumGroupSize || 5} registros e foram ocultados por privacidade.`
              : 'A fonte não encontrou registros para os filtros informados. Remova o filtro municipal ou teste outro ano.'))
            : `Os dados de ${selectedLabel.toLowerCase()} aparecerão aqui após a consulta.`}</p>
        </div>
        {result && <div className="results-stamp"><StatusPill status={result.sourceStatus} /><small>{formatDate(result.fetchedAt)}</small></div>}
      </div>
      {loadingData && <Loading label={resource === 'dengue' ? 'Consultando dados públicos de Dengue…' : 'Conectando à fonte oficial do Ministério da Saúde…'} />}
      {error && <ErrorPanel error={error} onRetry={() => run(params)} resource={resource} filters={params} />}
      {!loadingData && !error && !result && <div className="empty-state explorer-empty">
        <Search size={24} /><b>Sua consulta está pronta</b>
        <span>{resource.startsWith('vaccination') && basicFields.length === 0
          ? 'Esta base não exige filtros. Clique em consultar para carregar os dados publicados pelo Programa Nacional de Imunizações.'
          : 'Escolha apenas os filtros necessários e clique em consultar. Os resultados são carregados diretamente das fontes oficiais.'}</span>
      </div>}
      {result && <>
        <section className="applied-query-context" aria-label="Escopo dos resultados">
          <div><b>Filtros aplicados</b><div className="applied-query-chips">
            {appliedFilterEntries.length
              ? appliedFilterEntries.map(([name, value]) => <span key={name}>{PARAMETER_LABELS[name] || name}: {value}</span>)
              : <span>Sem filtros adicionais</span>}
          </div></div>
          <small>{pagination ? `Página ${pagination.page} · ${formatNumber(rows.length)} registros carregados` : `${formatNumber(rows.length)} registros carregados nesta resposta`}</small>
        </section>
        {result.warning && <div className="cache-warning"><AlertCircle size={15} /> {result.warning}</div>}
        {result.privacy?.note && <div className="methodology-warning"><ShieldCheck size={16} /> <span>{result.privacy.note}</span></div>}
        {isEpidemiological && rows.length === 0 && <div className="zero-results-guidance" role="status">
          <div><b>{Number(result.sourceRecordCount || 0) > 0 ? 'Resultado protegido por privacidade' : 'Nenhum registro encontrado com esses filtros'}</b>
            <span>{Number(result.sourceRecordCount || 0) > 0
              ? 'A fonte respondeu, mas a regra mínima de agrupamento impediu a publicação desses grupos. Experimente consultar sem limitar a um município.'
              : 'A fonte respondeu normalmente. Tente remover o filtro municipal ou selecionar outro ano de referência.'}</span>
          </div>
          {params.id_municip && <button className="btn-outline-custom" onClick={() => { const broader = { ...params }; delete broader.id_municip; run(broader); }} disabled={loadingData}>Consultar sem município</button>}
        </div>}
        {withMap && isEpidemiological && <EpidemiologicalMap
          rows={rows}
          indicatorLabel={resource}
          unitLabel="registros de notificação na página"
          context={{
            sourceLabel: source?.label || resource,
            endpoint: source?.endpoint,
            competence: source?.competence,
            fetchedAt: result?.fetchedAt,
            privacyNote: result?.privacy?.note,
            filters: Object.entries(resultFilters).map(([name, value]) => `${PARAMETER_LABELS[name] || name}: ${value}`)
          }}
        />}
        {withMap && !isEpidemiological && !immersiveMap && <><div className="map-result-heading"><span><MapPinned size={16} /> Estabelecimentos georreferenciados</span><small>{rows.map(facilityPoint).filter(Boolean).length} de {rows.length} registros com coordenadas válidas</small></div><FacilityMap rows={rows} filters={{ resource, query: resultFilters }} mapViewId={mapViewId} selectedId={selectedFacilityId} onSelectPoint={setSelectedFacilityId} /></>}
        <div className="table-heading"><b>Registros retornados</b><span>{pagination ? `Página ${pagination.page}${pagination.totalRecordsReported !== null ? ` · ${formatNumber(pagination.totalRecordsReported)} registros informados pela fonte` : ''}` : 'Resultado sem paginação documentada'}</span></div>
        <DataTable rows={rows.slice(0, 60)} onRowClick={withMap && !isEpidemiological ? setSelectedFacilityId : undefined} selectedId={selectedFacilityId} />
        {pagination?.canNavigate && <div className="pagination-controls">
          <button className="btn-outline-custom" disabled={!pagination.hasPrevious || loadingData} onClick={() => run({ ...resultFilters, limit: String(pagination.limit), ...(pagination.pageParameter ? { [pagination.pageParameter]: String(Math.max(1, pagination.page - 1)) } : { [pagination.offsetParameter]: String(pagination.previousOffset) }) })}>Página anterior</button>
          <span>Página {pagination.page}{pagination.totalRecordsReported !== null ? ` de ${Math.max(1, Math.ceil(pagination.totalRecordsReported / pagination.limit))}` : ''}</span>
          <button className="btn-outline-custom" disabled={!pagination.hasNext || loadingData} onClick={() => run({ ...resultFilters, limit: String(pagination.limit), ...(pagination.pageParameter ? { [pagination.pageParameter]: String(pagination.page + 1) } : { [pagination.offsetParameter]: String(pagination.nextOffset) }) })}>Próxima página</button>
        </div>}
        {pagination && !pagination.canNavigate && <div className="source-footnote">A fonte limita a quantidade por consulta, mas não documenta um parâmetro para avançar entre páginas.</div>}
        <div className="result-provenance">Fonte: {source?.label || resource} · referência {source?.competence || 'não informada'} · {result.elapsedMs} ms · {result.cache?.hit ? 'cache' : 'consulta direta'}.</div>
        {result.analytics && <div className="analysis-note">{result.analytics.note}</div>}
      </>}
      {!result && withMap && mapViewId && <><div className="map-result-heading"><span><MapPinned size={16} /> Visualização geográfica salva</span><small>Consulte os dados para carregar os marcadores desta visualização.</small></div><FacilityMap rows={[]} mapViewId={mapViewId} /></>}
    </section>
  </div>;
}

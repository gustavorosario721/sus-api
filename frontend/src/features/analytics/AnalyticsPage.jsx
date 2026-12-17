import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, AlertCircle, ArrowDownToLine, ArrowRight, BarChart3, Bell, BookOpen,
  Building2, CalendarDays, CheckCircle2, ChevronDown, CircleHelp, ClipboardList,
  Database, Download, ExternalLink, Filter, Globe2, HeartPulse, Home, Layers3,
  LocateFixed, LogIn, LogOut, Map as MapIcon, MapPinned, Menu, Moon, RefreshCw,
  Search, Settings2, ShieldCheck, SlidersHorizontal, Stethoscope, Sun, Syringe,
  Users, X
} from 'lucide-react';
import { getInfographicData, getResourceSchema } from '../../api.js';
import { downloadCsv, formatDate, formatNumber, recordsFrom } from '../../lib/data.js';
import { PARAMETER_LABELS, QueryField, splitQueryFields, stateDisplayName, stripUnsupportedYearFilter, validateVisibleFilters } from '../resources/queryFields.jsx';
import { DataTable, ErrorPanel, Loading, PageHeading } from '../../components/ui.jsx';
import { useAssistantPageContext } from '../assistant/AssistantContext.jsx';
export function AnalyticsPage() {
  const [resource, setResource] = useState('dengue');
  const [schema, setSchema] = useState(null);
  const [params, setParams] = useState({});
  const [result, setResult] = useState(null);
  const [resultFilters, setResultFilters] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showTable, setShowTable] = useState(false);
  const [comparisonYears, setComparisonYears] = useState([]);
  const [comparisonResult, setComparisonResult] = useState(null);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [comparisonError, setComparisonError] = useState(null);
  const comparisonRequestRef = useRef(null);
  const requestRef = useRef(null);
  useEffect(() => {
    let active = true;
    requestRef.current?.abort();
    comparisonRequestRef.current?.abort();
    setResult(null); setResultFilters({}); setParams({}); setSchema(null); setError(null); setLoading(false); setShowTable(false);
    setComparisonResult(null); setComparisonError(null); setComparisonLoading(false); setComparisonYears([]);
    getResourceSchema(resource).then(value => {
      if (!active) return;
      setSchema(value);
      const year = value.parameters?.find(parameter => parameter.in === 'query' && parameter.name === 'nu_ano');
      if (year && ['zika', 'chikungunya'].includes(resource)) {
        const maximum = Number(year.maximum) || new Date().getFullYear();
        const minimum = Number(year.minimum) || (resource === 'zika' ? 2015 : 2014);
        const first = String(Math.max(minimum, maximum - 1));
        const second = String(maximum);
        setComparisonYears(first === second ? [first] : [first, second]);
      }
    }).catch(err => { if (active) setError(err); });
    return () => { active = false; requestRef.current?.abort(); comparisonRequestRef.current?.abort(); };
  }, [resource]);
  const run = async (filters = params) => {
    requestRef.current?.abort();
    requestRef.current = null;
    setLoading(false);
    const normalized = stripUnsupportedYearFilter(resource, filters);
    const validationMessage = validateVisibleFilters(normalized, schema, resource);
    if (validationMessage) { setResult(null); setError({ message: validationMessage, code: 'INVALID_QUERY_PARAMETER' }); return; }
    const controller = new AbortController();
    requestRef.current = controller;
    setParams(normalized);
    const cleanFilters = Object.fromEntries(Object.entries(normalized).filter(([, value]) => String(value ?? '').trim() !== ''));
    setLoading(true); setError(null); setResult(null); setShowTable(false);
    try {
      const data = await getInfographicData(resource, cleanFilters, { signal: controller.signal });
      if (!controller.signal.aborted) { setResult(data); setResultFilters(cleanFilters); }
    } catch (err) { if (err.name !== 'AbortError') setError(err); }
    finally { if (requestRef.current === controller) setLoading(false); }
  };
  const analytics = result?.analytics;
  const supportsYearComparison = ['zika', 'chikungunya'].includes(resource)
    && Boolean(schema?.parameters?.some(parameter => parameter.in === 'query' && parameter.name === 'nu_ano'));
  const yearParameter = schema?.parameters?.find(parameter => parameter.in === 'query' && parameter.name === 'nu_ano');
  const comparisonYearOptions = yearParameter ? Array.from(
    { length: Math.max(0, Math.min(100, Number(yearParameter.maximum) - Number(yearParameter.minimum) + 1)) },
    (_value, index) => String(Number(yearParameter.maximum) - index)
  ).filter(year => Number(year) >= Number(yearParameter.minimum)) : [];
  const runYearComparison = async () => {
    if (!supportsYearComparison || comparisonYears.length !== 2 || comparisonYears[0] === comparisonYears[1]) return;
    comparisonRequestRef.current?.abort();
    const controller = new AbortController();
    comparisonRequestRef.current = controller;
    setComparisonLoading(true); setComparisonError(null); setComparisonResult(null);
    const baseFilters = Object.fromEntries(Object.entries(params).filter(([name, value]) => name !== 'nu_ano' && String(value ?? '').trim() !== ''));
    try {
      const requests = comparisonYears.map(year => {
        const filters = { ...baseFilters, nu_ano: year };
        const validationMessage = validateVisibleFilters(filters, schema, resource);
        if (validationMessage) throw new Error(validationMessage);
        return getInfographicData(resource, filters, { signal: controller.signal });
      });
      const [first, second] = await Promise.all(requests);
      if (!controller.signal.aborted) setComparisonResult({ years: [...comparisonYears], results: [first, second], filters: baseFilters });
    } catch (err) {
      if (err.name !== 'AbortError' && !controller.signal.aborted) setComparisonError(err);
    } finally {
      if (comparisonRequestRef.current === controller) setComparisonLoading(false);
    }
  };
  const comparisonValue = data => {
    const value = data?.analytics?.totalMeasureInPage;
    if (value !== null && value !== undefined && Number.isFinite(Number(value))) return Number(value);
    const fallback = data?.scope?.rowsRead ?? data?.sourceRecordCount;
    return fallback === null || fallback === undefined ? null : Number(fallback);
  };
  // Keep the infographic resilient when older or partial API responses omit dimensions.
  const dimensions = analytics?.dimensions && typeof analytics.dimensions === 'object' ? analytics.dimensions : {};
  const compositionNotApplicable = dimensions.composition?.status === 'not_applicable';
  const basisLabels = {
    uf_informada: 'UF informada pela fonte',
    uf_notificacao: 'UF do município de notificação',
    estabelecimento: 'UF do estabelecimento de aplicação',
    paciente: 'UF de residência do paciente',
    municipio_informado: 'UF derivada do município de notificação (ID_MUNICIP)',
    endereco_estabelecimento: 'UF do endereço do estabelecimento',
    mista: 'Bases territoriais mistas (ver tabela)'
  };
  const byState = (Array.isArray(analytics?.byState) ? analytics.byState : []).map(item => ({
    ...item,
    _key: `${item.basis || ''}\u0000${item.name}`,
    name: item.basis
      ? `${stateDisplayName(item.name)} · ${basisLabels[item.basis] || item.basis}`
      : stateDisplayName(item.name)
  }));
  const byCategory = Array.isArray(analytics?.byCategory) && analytics.byCategory.length
    ? analytics.byCategory
    : Array.isArray(analytics?.byImmunobiological) ? analytics.byImmunobiological : [];
  const rows = recordsFrom(result);
  const sourceRowsInScope = result?.scope?.rowsRead ?? result?.sourceRecordCount ?? rows.length;
  const seriesLabel = analytics?.measureLabel || 'Registros na página';
  const sumByState = byState.reduce((sum, item) => sum + (Number(item.value) || 0), 0);
  const leadingState = byState[0];
  const leadingCategory = byCategory[0];
  const stateShare = leadingState && sumByState ? Math.round((Number(leadingState.value) / sumByState) * 100) : null;
  const activeFilterEntries = Object.entries(resultFilters).filter(([name, value]) =>
    String(value ?? '').trim() !== '' && name !== 'limit' && name !== result?.pagination?.pageParameter && name !== result?.pagination?.offsetParameter
  );
  const normalizeFilters = filters => JSON.stringify(Object.entries(filters || {})
    .filter(([, value]) => String(value ?? '').trim() !== '')
    .sort(([left], [right]) => left.localeCompare(right)));
  const draftFiltersChanged = Boolean(result) && normalizeFilters(params) !== normalizeFilters(resultFilters);
  const clearQuery = () => {
    requestRef.current?.abort();
    comparisonRequestRef.current?.abort();
    requestRef.current = null;
    comparisonRequestRef.current = null;
    setComparisonResult(null); setComparisonError(null); setComparisonLoading(false);
    setLoading(false);
    setParams({});
    setResult(null);
    setResultFilters({});
    setError(null);
    setShowTable(false);
  };
  useAssistantPageContext({
    page: 'Infográfico', resourceLabel: resource, sourceLabel: result?.source?.label,
    referencePeriod: result?.source?.competence, filters: activeFilterEntries.map(([name, value]) => ({ label: PARAMETER_LABELS[name] || name, value })),
    hasResult: Boolean(result), loadedRows: rows.length, currentPage: result?.pagination?.page,
    totalRecordsReported: result?.totalRecordsReported, scope: result?.scope,
    geographicScope: activeFilterEntries.filter(([name]) => /uf|estado|municip/i.test(name)).map(([name, value]) => `${PARAMETER_LABELS[name] || name}: ${value}`).join(' · ') || undefined,
    measureLabel: analytics?.measureLabel,
    visibleIndicators: [analytics?.measureLabel, analytics?.totalMeasureInPage !== null && analytics?.totalMeasureInPage !== undefined ? `${analytics.measureLabel}: ${analytics.totalMeasureInPage}` : null],
    leadingGroup: leadingState
  });
  const resourceOptions = [
    ['dengue', 'Dengue'], ['chikungunya', 'Chikungunya'], ['zika', 'Zika'],
    ['vaccination2025', 'Vacinação · 2025'], ['vaccination2026', 'Vacinação · 2026'],
    ['hospitalsBeds', 'Hospitais e leitos']
  ];
  const printReport = () => window.print();
  return <div className="infographic-page">
    <PageHeading eyebrow="INTELIGÊNCIA ANALÍTICA · DADOS OFICIAIS" title="Infográfico de saúde pública" description="Transforme uma consulta real em uma leitura clara. Escolha a base, aplique filtros e consulte os indicadores e registros retornados pela fonte." right={<button className="btn-outline-custom" type="button" onClick={printReport} disabled={!result}><Download size={14} /> Imprimir relatório</button>} />
    <section className="infographic-query-panel">
      <div className="infographic-query-title"><span className="infographic-query-icon"><SlidersHorizontal size={18} /></span><div><b>Monte seu recorte</b><small>Todos os filtros são opcionais. O painel só apresenta dados depois de consultar a fonte.</small></div></div>
      <div className="infographic-query-controls">
        <div className="field-wrap"><label htmlFor="infographic-resource">Conjunto de dados</label><select id="infographic-resource" className="form-select" value={resource} onChange={event => setResource(event.target.value)}>{resourceOptions.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></div>
        {splitQueryFields(resource, schema).basic.filter(parameter => !(supportsYearComparison && parameter.name === 'nu_ano')).map(parameter => <QueryField key={parameter.name} parameter={parameter} value={params[parameter.name] || ''} onChange={(name, value) => { comparisonRequestRef.current?.abort(); setComparisonResult(null); setParams(previous => ({ ...previous, [name]: value })); }} />)}
        <button type="button" className="btn-primary-custom" onClick={() => run(params)} disabled={loading || !schema}>{loading ? <><span className="spinner-border spinner-border-sm" /> Consultando…</> : <><Search size={15} /> Gerar infográfico</>}</button>
        <button type="button" className="btn-outline-custom" onClick={clearQuery}><RefreshCw size={14} /> Limpar</button>
      </div>
      {supportsYearComparison && <div className="infographic-year-comparison-controls"><div><b>Comparar dois anos</b><small>Selecione dois anos da série histórica. Cada ano será consultado separadamente.</small></div><div className="infographic-year-selects">{[0, 1].map(index => <label key={index}>Ano {index === 0 ? 'A' : 'B'}<select className="form-select" value={comparisonYears[index] || ''} onChange={event => { setComparisonResult(null); setComparisonYears(previous => { const next = [...previous]; next[index] = event.target.value; return next; }); }}><option value="" disabled>Selecione</option>{comparisonYearOptions.map(year => <option key={year} value={year} disabled={index === 1 && year === comparisonYears[0]}>{year}</option>)}</select></label>)}<button type="button" className="btn-primary-custom" onClick={runYearComparison} disabled={comparisonLoading || comparisonYears.length !== 2 || !comparisonYears[0] || !comparisonYears[1] || comparisonYears[0] === comparisonYears[1]}>{comparisonLoading ? <><span className="spinner-border spinner-border-sm" /> Comparando…</> : 'Comparar anos'}</button></div></div>}
      {splitQueryFields(resource, schema).advanced.filter(parameter => !(supportsYearComparison && parameter.name === 'nu_ano')).length > 0 && <details className="infographic-advanced"><summary><Filter size={14} /> Filtros adicionais <span>{splitQueryFields(resource, schema).advanced.filter(parameter => !(supportsYearComparison && parameter.name === 'nu_ano')).length} opcionais</span></summary><div className="infographic-advanced-grid">{splitQueryFields(resource, schema).advanced.filter(parameter => !(supportsYearComparison && parameter.name === 'nu_ano')).map(parameter => <QueryField key={parameter.name} parameter={parameter} value={params[parameter.name] || ''} onChange={(name, value) => { comparisonRequestRef.current?.abort(); setComparisonResult(null); setParams(previous => ({ ...previous, [name]: value })); }} />)}</div></details>}
      {comparisonError && <ErrorPanel error={comparisonError} onRetry={runYearComparison} />}
      {comparisonResult && <section className="infographic-year-comparison-result" aria-live="polite"><div className="infographic-year-comparison-heading"><div><span className="eyebrow">COMPARAÇÃO HISTÓRICA</span><h3>{comparisonResult.years[0]} × {comparisonResult.years[1]}</h3></div><small>{resource === 'zika' ? 'Zika' : 'Chikungunya'} · registros de notificação</small></div><div className="infographic-year-comparison-values">{comparisonResult.results.map((data, index) => <article key={comparisonResult.years[index]}><span>{comparisonResult.years[index]}</span><strong>{comparisonValue(data) === null ? '—' : formatNumber(comparisonValue(data))}</strong><small>{data.scope?.complete === false ? 'Consulta parcial' : 'Registros retornados no escopo'}</small></article>)}<article className="infographic-year-comparison-delta"><span>Variação entre os anos</span><strong>{comparisonValue(comparisonResult.results[0]) === null || comparisonValue(comparisonResult.results[1]) === null ? '—' : formatNumber(comparisonValue(comparisonResult.results[1]) - comparisonValue(comparisonResult.results[0]))}</strong><small>{comparisonValue(comparisonResult.results[0]) > 0 && comparisonValue(comparisonResult.results[1]) !== null ? `${((comparisonValue(comparisonResult.results[1]) - comparisonValue(comparisonResult.results[0])) / comparisonValue(comparisonResult.results[0]) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% em relação ao ano A` : 'Variação percentual indisponível'}</small></article></div><p>As consultas foram feitas separadamente com os mesmos filtros territoriais e demais parâmetros. A diferença é B − A; não representa incidência ou risco populacional.</p></section>}
    </section>
    {error && <ErrorPanel error={error} onRetry={() => run(params)} />}
    {!result && !loading && !error && <section className="infographic-welcome"><div className="infographic-welcome-mark"><img src="/healthdata-logo-mark.webp" alt="" /></div><div><span className="eyebrow">LEITURA VISUAL, SEM DADOS FICTÍCIOS</span><h2>Seu painel começa com uma consulta.</h2><p>Selecione uma base e clique em <b>Gerar infográfico</b>. Os números, gráficos e destaques serão montados a partir da resposta oficial recebida.</p></div></section>}
    {loading && <section className="infographic-loading"><Loading label="Organizando os dados oficiais em gráficos e indicadores…" /></section>}
    {result && <>
      <div className="infographic-provenance"><span><CheckCircle2 size={14} /> Fonte consultada</span><b>{result.source?.label || resource}</b><span>Referência: {result.source?.competence || 'não informada'}</span><span>Atualizado em: {formatDate(result.fetchedAt)}</span><span>{result.cache?.hit ? 'Resposta em cache' : 'Consulta à fonte'}</span></div>
      <section className="infographic-result-context" aria-label="Escopo da análise">
        <div><b>Filtros consultados</b><div className="applied-query-chips">{activeFilterEntries.length
          ? activeFilterEntries.map(([name, value]) => <span key={name}>{PARAMETER_LABELS[name] || name}: {value}</span>)
          : <span>Sem filtros adicionais</span>}</div></div>
        <div className="infographic-context-stats">
          {result.scope && <span>Análise: {formatNumber(result.scope.pagesRead)} de {formatNumber(result.scope.requestedPages)} páginas · {formatNumber(result.scope.rowsRead)} linhas lidas{result.scope.complete === true ? ' · completa' : result.scope.complete === false ? ' · parcial' : ' · cobertura não informada'}</span>}
          {result.pagination && <span>Tabela: página {result.pagination.page} · {formatNumber(rows.length)} linhas carregadas</span>}
          {result.totalRecordsReported !== null && result.totalRecordsReported !== undefined && <span>Total informado pela fonte: {formatNumber(result.totalRecordsReported)}</span>}
        </div>
        {draftFiltersChanged && <p role="status">O formulário foi alterado; os gráficos ainda representam os filtros consultados acima. Gere um novo infográfico para atualizar o resultado.</p>}
      </section>
      {result.warning && <div className="cache-warning"><AlertCircle size={15} /> {result.warning}</div>}
      {result.privacy?.note && <div className="methodology-warning"><ShieldCheck size={16} /><span>{result.privacy.note}</span></div>}
      {result.scope?.note && <div className="infographic-chart-footnote">{result.scope.note}</div>}
      <section className="infographic-kpi-grid" aria-label="Indicadores do recorte consultado">
        <article className="infographic-kpi infographic-kpi-primary"><span>Registros recebidos</span><strong>{formatNumber(sourceRowsInScope)}</strong><small>{result.scope ? 'Linhas recebidas da fonte no escopo analisado' : 'Linhas recebidas da fonte nesta consulta'}</small></article>
        <article className="infographic-kpi"><span>{seriesLabel}</span><strong>{analytics?.totalMeasureInPage === null || analytics?.totalMeasureInPage === undefined ? '—' : formatNumber(analytics.totalMeasureInPage)}</strong><small>{analytics?.totalMeasureInPage === null || analytics?.totalMeasureInPage === undefined ? 'A fonte não informou uma medida somável' : 'Soma calculada somente nos registros desta página'}</small></article>
        <article className="infographic-kpi"><span>UFs identificadas</span><strong>{formatNumber(byState.length)}</strong><small>{basisLabels[dimensions.territory?.basis] || 'Na distribuição territorial retornada'}</small></article>
        <article className="infographic-kpi"><span>Categorias identificadas</span><strong>{compositionNotApplicable ? '—' : formatNumber(byCategory.length)}</strong><small>{compositionNotApplicable ? 'Não se aplica a esta base' : analytics?.byImmunobiological?.length && !analytics?.byCategory?.length ? 'Imunobiológicos reconhecidos' : 'Na composição do recorte atual'}</small></article>
      </section>
      <section className="infographic-story-grid">
        <article className="infographic-story-card"><span className="eyebrow">DESTAQUE DO RECORTE</span><div className="infographic-story-value">{leadingState?.name || '—'}</div><p>{leadingState ? `Maior participação na distribuição territorial apresentada: ${formatNumber(leadingState.value)} registros/pesos na página${stateShare !== null ? ` (${stateShare}% da distribuição por UF)` : ''}.` : (dimensions.territory?.reason || 'A resposta atual não possui informação territorial suficiente para destacar uma UF.')}</p></article>
        <article className="infographic-story-card infographic-story-secondary"><span className="eyebrow">COMPOSIÇÃO EM DESTAQUE</span><div className="infographic-story-value">{leadingCategory?.name || '—'}</div><p>{leadingCategory ? `Categoria com maior valor no conjunto exibido: ${formatNumber(leadingCategory.value)}. A leitura se limita à página consultada.` : (dimensions.composition?.reason || 'Nenhuma categoria foi reconhecida na resposta atual.')}</p></article>
        <article className="infographic-method-card"><ShieldCheck size={19} /><div><b>Como ler estes números</b><p>Este infográfico descreve somente o recorte devolvido pela fonte. Não representa automaticamente totais nacionais, incidência, cobertura vacinal ou risco populacional.</p></div></article>
      </section>
      <div className="infographic-actions"><button type="button" className="btn-outline-custom" onClick={() => setShowTable(value => !value)}><ClipboardList size={14} /> {showTable ? 'Ocultar tabela de dados' : 'Ver tabela de dados'}</button><button type="button" className="btn-outline-custom" onClick={() => downloadCsv(rows, 'acolhesus-registros-da-pagina.csv', { 'Fonte': result.source?.label, 'Referência': result.source?.competence, 'Filtros aplicados': activeFilterEntries.map(([name, value]) => `${PARAMETER_LABELS[name] || name}: ${value}`).join(' · ') || 'Nenhum', 'Página exportada': result.pagination?.page, 'Linhas exportadas': rows.length, 'Total informado pela fonte': result.totalRecordsReported, 'Consultado em': result.fetchedAt, 'Nota': analytics?.note })} disabled={!rows.length}><Download size={14} /> Exportar registros desta página</button><button type="button" className="btn-primary-custom" onClick={printReport}><Download size={14} /> Imprimir / salvar PDF</button></div>
      {showTable && <section className="infographic-table-panel"><div className="table-heading"><b>Registros que originaram as visualizações</b><span>{formatNumber(rows.length)} linhas nesta página</span></div>{rows.length ? <DataTable rows={rows.slice(0, 100)} /> : <div className="infographic-chart-empty">A fonte não retornou linhas para exibição.</div>}</section>}
      {result.privacy?.suppressedGroups > 0 && <div className="methodology-warning"><ShieldCheck size={16} /><span>{formatNumber(result.privacy.suppressedGroups)} grupos foram omitidos por regra de privacidade. Nenhum valor foi reconstruído ou estimado.</span></div>}
    </>}
  </div>;
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, AlertCircle, ArrowDownToLine, ArrowRight, BarChart3, Bell, BookOpen,
  Building2, CalendarDays, CheckCircle2, ChevronDown, CircleHelp, ClipboardList,
  Database, Download, ExternalLink, Filter, Globe2, HeartPulse, Home, Layers3,
  LocateFixed, LogIn, LogOut, Map as MapIcon, MapPinned, Menu, Moon, RefreshCw,
  Search, Settings2, ShieldCheck, SlidersHorizontal, Stethoscope, Sun, Syringe,
  Users, X
} from 'lucide-react';
import { getSources, getSourceStatus } from '../../api.js';
import { ErrorPanel, Loading, PageHeading, StatusPill } from '../../components/ui.jsx';

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(date);
}
export function SourcesPage() {
  const [status, setStatus] = useState(null);
  const [sources, setSources] = useState([]);
  const [restrictedSources, setRestrictedSources] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const refresh = () => {
    setLoading(true); setError('');
    Promise.all([getSourceStatus(), getSources()]).then(([sourceStatus, list]) => { setStatus(sourceStatus); setSources(list.resources || []); setRestrictedSources(list.restricted || []); }).catch(err => setError(err.message)).finally(() => setLoading(false));
  };
  useEffect(refresh, []);
  const byGroup = useMemo(() => sources.reduce((groups, item) => { (groups[item.group] ||= []).push(item); return groups; }, {}), [sources]);
  return <><PageHeading eyebrow="RASTREABILIDADE E CONFIANÇA" title="Fontes e metodologia" description="Documentação, cobertura, atualização e limitações das fontes que alimentam a plataforma." right={<button className="btn-outline-custom" onClick={refresh}><RefreshCw size={14} /> Atualizar verificação</button>} />
    <div className="source-status-banner"><div className="source-status-icon"><Database size={22} /></div><div><b>API de Dados Abertos — DEMAS</b><span>{status?.title || 'Ministério da Saúde'} · versão {status?.version || '—'}</span><small>{status?.apiMessage || 'As operações serão verificadas individualmente.'}</small></div><div className="ms-auto"><StatusPill status={status?.swagger} /><small>Verificado em {formatDate(status?.checkedAt)}</small></div></div>
    {status?.endpoints?.length > 0 && <section className="source-endpoint-status" aria-label="Disponibilidade individual dos conjuntos de dados"><div className="source-endpoint-heading"><div><span className="eyebrow">VERIFICAÇÃO POR OPERAÇÃO</span><h2>Estado dos conjuntos de dados</h2><p>Uma API ou Swagger respondendo não garante que todos os conjuntos estejam disponíveis.</p></div><StatusPill status={status.api} /></div><div className="source-endpoint-grid">{status.endpoints.map(item => <article className="source-endpoint-item" key={item.id}><div className="source-endpoint-copy"><b>{item.label}</b><code>GET {item.endpoint || 'endpoint não verificado'}</code></div><StatusPill status={item.status} /><small>{item.httpStatus ? `HTTP ${item.httpStatus}` : item.errorCode || 'Sem resposta HTTP'} · {item.elapsedMs} ms</small></article>)}</div></section>}
    {error && <ErrorPanel error={{ message: error }} onRetry={refresh} />}{loading && <Loading label="Verificando documentação oficial…" />}
    <section className="methodology-grid"><div className="methodology-card"><span className="method-icon"><Database size={18} /></span><h3>Origem dos dados</h3><p>O catálogo DEMAS é consultado pelo backend. Para a série anual de arboviroses, o pipeline processa os arquivos públicos do SINAN e cruza os códigos territoriais com a referência municipal do IBGE.</p><a href="https://apidadosabertos.saude.gov.br/" target="_blank" rel="noreferrer">Abrir documentação da API DEMAS <ExternalLink size={13} /></a></div><div className="methodology-card"><span className="method-icon"><Activity size={18} /></span><h3>Série anual do SINAN</h3><p>Notificações, casos prováveis, confirmados e descartados são agregados por ano de notificação e território de residência. Grupos municipais com menos de cinco notificações são suprimidos. A incidência não é calculada sem população oficial compatível.</p><a href="https://dadosabertos.saude.gov.br/dataset/arboviroses-dengue" target="_blank" rel="noreferrer">SINAN · Dengue <ExternalLink size={13} /></a> <a href="https://dadosabertos.saude.gov.br/dataset/arboviroses-febre-de-chikungunya" target="_blank" rel="noreferrer">Chikungunya <ExternalLink size={13} /></a> <a href="https://dadosabertos.saude.gov.br/dataset/arboviroses-zika-virus" target="_blank" rel="noreferrer">Zika <ExternalLink size={13} /></a></div><div className="methodology-card"><span className="method-icon"><MapPinned size={18} /></span><h3>Cartografia</h3><p>O mapa epidemiológico usa exclusivamente malhas e localidades oficiais do IBGE, em desenho vetorial 2D restrito ao Brasil. Os municípios são carregados por UF ou por busca, sem baixar toda a malha municipal no acesso inicial. São exibidos agregados territoriais, nunca pontos de pacientes.</p><a href="https://servicodados.ibge.gov.br/api/docs/malhas?versao=3" target="_blank" rel="noreferrer">Documentação das malhas territoriais do IBGE <ExternalLink size={13} /></a></div><div className="methodology-card"><span className="method-icon"><ShieldCheck size={18} /></span><h3>LGPD e dados sensíveis</h3><p>Não integramos registros individuais do e-SUS Notifica ao mapa público. CPF, CNS, nomes, contatos, endereços e sintomas de pacientes não são exibidos nem persistidos nesta plataforma.</p><a href="https://www.gov.br/esocial/pt-br/acesso-a-informacao/lgpd" target="_blank" rel="noreferrer">Referência LGPD <ExternalLink size={13} /></a></div></section>
    <section className="catalog-section"><div className="section-title-row"><div><span className="eyebrow">CATÁLOGO VALIDADO</span><h2>Operações configuradas</h2><p>Lista derivada do catálogo DEMAS; cada operação precisa existir no Swagger atual para ser chamada.</p></div><span className="catalog-count">{sources.length} fontes</span></div>
      {Object.entries(byGroup).map(([group, items]) => <div className="catalog-group" key={group}><h3>{group}</h3><div className="catalog-list">{items.map(item => <div className="catalog-item" key={item.id}><div><b>{item.label}</b><small>{item.description}</small><code>GET {item.path}</code></div><span className="catalog-ready"><CheckCircle2 size={14} /> Configurada · validar ao consultar</span></div>)}</div></div>)}
    </section>
    <section className="catalog-section restricted-catalog"><div className="section-title-row"><div><span className="eyebrow">REVISÃO DE ACESSO E PRIVACIDADE</span><h2>Fontes não liberadas para consulta pública</h2><p>Existem no catálogo oficial, mas permanecem bloqueadas até revisão de dados, finalidade e autorização.</p></div><span className="catalog-count">{restrictedSources.length} pendências</span></div>{restrictedSources.map(item => <div className="catalog-item" key={item.id}><div><b>{item.label}</b><small>{item.reason}</small><code>GET {item.path}</code></div><span className="status-pill status-warning">Em revisão</span></div>)}</section>
    <div className="methodology-warning"><AlertCircle size={18} /><div><b>Como interpretar os resultados</b><p>A atualização não é necessariamente em tempo real. Use a competência ou data de referência informada pelo conjunto de dados; consulte os metadados originais antes de comparar períodos. A ausência de um campo no payload não pode ser tratada como zero.</p></div></div>
  </>;
}

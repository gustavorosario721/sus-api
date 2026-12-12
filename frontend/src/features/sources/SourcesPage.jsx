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
    <section className="methodology-grid"><div className="methodology-card"><span className="method-icon"><Database size={18} /></span><h3>Origem dos dados</h3><p>API pública de Dados Abertos do Ministério da Saúde (DEMAS), com documentação Swagger/OAS. Os endpoints são revalidados na documentação antes de cada tipo de consulta.</p><a href="https://apidadosabertos.saude.gov.br/" target="_blank" rel="noreferrer">Abrir documentação da API <ExternalLink size={13} /></a></div><div className="methodology-card"><span className="method-icon"><MapPinned size={18} /></span><h3>Cartografia</h3><p>Mapas vetoriais interativos em MapLibre GL e OpenFreeMap, com malhas territoriais do IBGE. O mapa 2D Leaflet continua disponível como alternativa caso WebGL ou o mapa base falhe. Marcadores de saúde aparecem somente quando a fonte publica coordenadas brasileiras; atrativos são uma seleção OSM com um ponto por UF.</p><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Créditos e licença do OpenStreetMap <ExternalLink size={13} /></a></div><div className="methodology-card"><span className="method-icon"><ShieldCheck size={18} /></span><h3>LGPD e dados sensíveis</h3><p>Não integramos registros individuais do e-SUS Notifica ao mapa público. CPF, CNS, nomes, contatos, endereços e sintomas de pacientes não são exibidos nem persistidos nesta plataforma.</p><a href="https://www.gov.br/esocial/pt-br/acesso-a-informacao/lgpd" target="_blank" rel="noreferrer">Referência LGPD <ExternalLink size={13} /></a></div></section>
    <section className="catalog-section"><div className="section-title-row"><div><span className="eyebrow">CATÁLOGO VALIDADO</span><h2>Operações configuradas</h2><p>Lista derivada do catálogo DEMAS; cada operação precisa existir no Swagger atual para ser chamada.</p></div><span className="catalog-count">{sources.length} fontes</span></div>
      {Object.entries(byGroup).map(([group, items]) => <div className="catalog-group" key={group}><h3>{group}</h3><div className="catalog-list">{items.map(item => <div className="catalog-item" key={item.id}><div><b>{item.label}</b><small>{item.description}</small><code>GET {item.path}</code></div><span className="catalog-ready"><CheckCircle2 size={14} /> Configurada · validar ao consultar</span></div>)}</div></div>)}
    </section>
    <section className="catalog-section restricted-catalog"><div className="section-title-row"><div><span className="eyebrow">REVISÃO DE ACESSO E PRIVACIDADE</span><h2>Fontes não liberadas para consulta pública</h2><p>Existem no catálogo oficial, mas permanecem bloqueadas até revisão de dados, finalidade e autorização.</p></div><span className="catalog-count">{restrictedSources.length} pendências</span></div>{restrictedSources.map(item => <div className="catalog-item" key={item.id}><div><b>{item.label}</b><small>{item.reason}</small><code>GET {item.path}</code></div><span className="status-pill status-warning">Em revisão</span></div>)}</section>
    <div className="methodology-warning"><AlertCircle size={18} /><div><b>Como interpretar os resultados</b><p>A atualização não é necessariamente em tempo real. Use a competência ou data de referência informada pelo conjunto de dados; consulte os metadados originais antes de comparar períodos. A ausência de um campo no payload não pode ser tratada como zero.</p></div></div>
  </>;
}

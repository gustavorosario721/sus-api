import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Database, Globe2, RefreshCw, ShieldCheck, CalendarDays, ArrowRight } from 'lucide-react';
import { getHealth, getSourceStatus } from '../../api.js';
import { StatusPill, PageHeading } from '../../components/ui.jsx';
import { useAssistantPageContext } from '../assistant/AssistantContext.jsx';
import AnnualEpidemiologyPage from '../epidemiology/AnnualEpidemiologyPage.jsx';

export function DashboardPage() {
  const [sourceStatus, setSourceStatus] = useState(null);
  const [health, setHealth] = useState(null);
  const [sourceError, setSourceError] = useState('');
  const refresh = () => {
    setSourceStatus(null);
    setHealth(null);
    setSourceError('');
    Promise.all([getSourceStatus(), getHealth()])
      .then(([source, apiHealth]) => { setSourceStatus(source); setHealth(apiHealth); })
      .catch(error => setSourceError(error.message || 'Falha ao consultar as integrações.'));
  };
  useEffect(() => {
    let active = true;
    Promise.all([getSourceStatus(), getHealth()])
      .then(([source, apiHealth]) => { if (active) { setSourceStatus(source); setHealth(apiHealth); } })
      .catch(error => { if (active) setSourceError(error.message || 'Falha ao consultar as integrações.'); });
    return () => { active = false; };
  }, []);
  useAssistantPageContext({ page: 'Visão geral', resourceLabel: 'Epidemiologia anual', sourceLabel: 'Ministério da Saúde — SINAN', referencePeriod: '2019–2026', hasResult: false, filters: [] });
  return <>
    <PageHeading eyebrow="VISÃO GERAL · BRASIL" title="Inteligência pública em saúde" description="Explore a evolução epidemiológica de Dengue, Chikungunya e Zika e sua distribuição territorial no Brasil." right={<div className="heading-date"><CalendarDays size={15} /> {new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date())}</div>} />
    <section className="hero-panel dashboard-hero" aria-labelledby="dashboard-hero-title">
      <div className="hero-copy dashboard-hero-copy">
        <span className="hero-kicker"><span className="hero-kicker-dot" /> CENTRO DE INTELIGÊNCIA DO SUS</span>
        <h2 id="dashboard-hero-title">Saúde pública,<br /><em>vista no território.</em></h2>
        <p>Consulte séries epidemiológicas anuais e visualize indicadores por Unidade da Federação em um mapa 2D, sem marcadores turísticos ou efeitos de câmera.</p>
        <div className="hero-actions"><a href="#consulta-epidemiologica" className="btn-primary-custom">Consultar epidemiologia <ArrowRight size={16} /></a><Link to="/fontes" className="btn-link-custom">Conhecer as fontes <ArrowRight size={15} /></Link></div>
        <div className="dashboard-hero-note"><ShieldCheck size={15} /><span>Dados epidemiológicos agregados, sem exposição de registros individuais.</span></div>
      </div>
    </section>
    <section className="dashboard-fact-strip" aria-label="Escopo do AcolheSUS">
      <article><strong>03</strong><span><b>Arboviroses</b><small>Dengue, Chikungunya e Zika</small></span></article>
      <article><strong>27</strong><span><b>Unidades da Federação</b><small>26 estados e Distrito Federal</small></span></article>
      <article><strong>IBGE</strong><span><b>Busca municipal</b><small>Consulta por nome, UF ou código oficial</small></span></article>
    </section>
    <section className="dashboard-status-section" aria-labelledby="dashboard-status-title">
      <div className="dashboard-section-heading"><div><span className="eyebrow">MONITORAMENTO DE FONTES</span><h2 id="dashboard-status-title">Disponibilidade das integrações</h2><p>Estado retornado pelos serviços conectados nesta sessão.</p></div><button className="btn-outline-custom dashboard-refresh" onClick={refresh}><RefreshCw size={14} /> Atualizar status</button></div>
      <div className="dashboard-status-grid">
        <div className="metric-card dashboard-status-card"><div className="metric-head"><span>API do Ministério da Saúde</span><Globe2 size={17} /></div><div className="metric-status-row"><strong>{sourceStatus?.api === 'online' ? 'Disponível' : sourceStatus?.api === 'degraded' ? 'Parcialmente indisponível' : sourceStatus ? 'Indisponível / não verificada' : 'Verificando…'}</strong><StatusPill status={sourceStatus?.api} /></div><small>Base DEMAS · serviço de dados abertos</small></div>
        <div className="metric-card dashboard-status-card"><div className="metric-head"><span>Documentação Swagger</span><BookOpen size={17} /></div><div className="metric-status-row"><strong>{sourceStatus?.swagger === 'online' ? 'v' + sourceStatus.version : sourceStatus ? 'Não acessível' : 'Verificando…'}</strong><StatusPill status={sourceStatus?.swagger} /></div><small>{sourceStatus?.resourcesDocumented ?? '—'} operações documentadas</small></div>
        <div className="metric-card dashboard-status-card"><div className="metric-head"><span>API da plataforma</span><Database size={17} /></div><div className="metric-status-row"><strong>{health?.status === 'ok' ? 'Operacional' : health ? 'Verificar serviço' : 'Verificando…'}</strong><StatusPill status={health?.status} /></div><small>{health?.cache?.activeEntries ?? 0} itens em cache</small></div>
      </div>
      {sourceError && <div className="dashboard-status-error" role="status">Não foi possível atualizar o estado das integrações: {sourceError}</div>}
    </section>
    <section id="consulta-epidemiologica" className="dashboard-annual-section"><AnnualEpidemiologyPage /></section>
    <div className="dashboard-bottom-grid"><div className="info-card"><div className="info-icon"><ShieldCheck size={19} /></div><div><h3>Privacidade em primeiro lugar</h3><p>A plataforma apresenta somente totais epidemiológicos agregados. Dados pessoais ou clínicos identificáveis de pacientes não são exibidos.</p><Link to="/fontes">Ver metodologia e limitações <ArrowRight size={14} /></Link></div></div></div>
  </>;
}

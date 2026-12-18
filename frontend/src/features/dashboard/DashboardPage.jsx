import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Database, RefreshCw, ShieldCheck, CalendarDays, ArrowRight } from 'lucide-react';
import { getHealth } from '../../api.js';
import { StatusPill, PageHeading } from '../../components/ui.jsx';
import { useAssistantPageContext } from '../assistant/AssistantContext.jsx';
import AnnualEpidemiologyPage from '../epidemiology/AnnualEpidemiologyPage.jsx';

export function DashboardPage() {
  const [health, setHealth] = useState(null);
  const refresh = () => {
    setHealth(null);
    getHealth().then(setHealth).catch(() => setHealth({ status: 'error' }));
  };
  useEffect(() => {
    let active = true;
    getHealth().then(value => { if (active) setHealth(value); }).catch(() => { if (active) setHealth({ status: 'error' }); });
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
      <div className="dashboard-section-heading"><div><span className="eyebrow">MONITORAMENTO DA PLATAFORMA</span><h2 id="dashboard-status-title">Disponibilidade da API</h2><p>Estado do serviço Render que consulta o Supabase e os serviços geográficos do IBGE.</p></div><button className="btn-outline-custom dashboard-refresh" onClick={refresh}><RefreshCw size={14} /> Atualizar status</button></div>
      <div className="dashboard-status-grid"><div className="metric-card dashboard-status-card"><div className="metric-head"><span>API AcolheSUS · Render</span><Database size={17} /></div><div className="metric-status-row"><strong>{health?.status === 'ok' ? 'Operacional' : health ? 'Indisponível' : 'Verificando…'}</strong><StatusPill status={health?.status} /></div><small>{health?.cache?.activeEntries ?? 0} itens em cache</small></div></div>
    </section>
    <section id="consulta-epidemiologica" className="dashboard-annual-section"><AnnualEpidemiologyPage /></section>
    <div className="dashboard-bottom-grid"><div className="info-card"><div className="info-icon"><ShieldCheck size={19} /></div><div><h3>Privacidade em primeiro lugar</h3><p>A plataforma apresenta somente totais epidemiológicos agregados. Dados pessoais ou clínicos identificáveis de pacientes não são exibidos.</p><Link to="/fontes">Ver metodologia e limitações <ArrowRight size={14} /></Link></div></div></div>
  </>;
}

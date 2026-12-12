import { CalendarDays, CheckCircle2, Database, ShieldCheck, Syringe } from 'lucide-react';
import { formatNumber } from '../../lib/data.js';
import VaccinationMascot from './VaccinationMascot.jsx';

const AVAILABLE_DATASETS = [
  { id: 'vaccination2025', title: 'PNI · 2025', text: 'Doses aplicadas e recortes de UF disponibilizados pela fonte.' },
  { id: 'vaccination2026', title: 'PNI · 2026', text: 'Registros publicados para o período disponível na fonte.' }
];

export default function VaccinationOverview({ result }) {
  const payload = result?.payload ?? null;
  const rows = Array.isArray(payload?.records) ? payload.records : Array.isArray(payload?.data?.records) ? payload.data.records : [];
  const analytics = payload?.analytics ?? payload?.data?.analytics ?? result?.analytics ?? {};
  const hasMeasure = analytics?.totalMeasureInPage !== null && analytics?.totalMeasureInPage !== undefined;

  return <div className="vaccination-experience">
    <section className="vaccination-hero" aria-labelledby="vaccination-experience-title">
      <div className="vaccination-hero-copy">
        <span className="vaccination-kicker"><Syringe size={14} /> IMUNIZAÇÃO · DADOS PÚBLICOS</span>
        <h2 id="vaccination-experience-title">Vacinação com dados e contexto.</h2>
        <p>Consulte as bases do Programa Nacional de Imunizações e leia os indicadores junto da fonte, do período e da cobertura realmente retornada.</p>
        <div className="vaccination-hero-note"><ShieldCheck size={15} /><span>Aplicações registradas não equivalem, por si só, à cobertura vacinal.</span></div>
        <div className="vaccination-dataset-list" aria-label="Bases de vacinação disponíveis para consulta">
          {AVAILABLE_DATASETS.map(item => <article className="vaccination-dataset-card" key={item.id}><span><Database size={14} /></span><div><b>{item.title}</b><small>{item.text}</small></div></article>)}
        </div>
      </div>
      <VaccinationMascot />
    </section>

    {payload ? <section className="vaccination-live-panel" aria-labelledby="vaccination-live-title">
      <div className="vaccination-section-heading"><div><span className="eyebrow">RESPOSTA DA FONTE OFICIAL</span><h2 id="vaccination-live-title">Resumo da consulta</h2><p>{payload.source?.label || result.resource}</p></div><span className="vaccination-source-status"><CheckCircle2 size={14} /> Resultado carregado</span></div>
      <div className="vaccination-provenance"><span><Database size={13} /> Fonte: <b>{payload.source?.label || result.resource}</b></span><span><CalendarDays size={13} /> Referência: <b>{payload.source?.competence || 'não informada'}</b></span><span>Página consultada: <b>{payload.pagination?.page ?? 'não informada'}</b></span>{payload.totalRecordsReported !== null && payload.totalRecordsReported !== undefined && <span>Total informado pela fonte: <b>{formatNumber(payload.totalRecordsReported)}</b></span>}</div>
      <div className="vaccination-indicator-grid">
        <article><small>Registros retornados nesta página</small><b>{formatNumber(rows.length)}</b><span>Não representa total nacional por padrão.</span></article>
        {hasMeasure && <article><small>{analytics.measureLabel || 'Medida da fonte'}</small><b>{formatNumber(analytics.totalMeasureInPage)}</b><span>Valor calculado somente para esta página.</span></article>}
      </div>
      {payload.privacy?.note && <div className="vaccination-method-note"><ShieldCheck size={15} /><span>{payload.privacy.note}</span></div>}
      <p className="vaccination-scope-note">Escopo: {rows.length} registros carregados na página {payload.pagination?.page ?? 'atual'}; origem e referência acima. Ausência de registro não significa zero. Consulte os filtros e a tabela na área de busca.</p>
    </section> : <section className="vaccination-empty-panel"><div className="vaccination-empty-icon"><Syringe size={22} /></div><div><b>Os indicadores aparecem após uma consulta</b><p>Escolha uma base oficial e consulte os registros. Nenhuma estatística de demonstração é apresentada como resultado do SUS.</p></div></section>}
  </div>;
}

import { Activity, CalendarDays, CheckCircle2, Database, ShieldCheck, Syringe } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatNumber } from '../../lib/data.js';
import { stateDisplayName } from '../resources/queryFields.jsx';
import VaccinationMascot from './VaccinationMascot.jsx';
import { normalizeVaccinationChartData } from './vaccinationChartData.js';

const AVAILABLE_DATASETS = [
  { id: 'vaccination2025', title: 'PNI · 2025', text: 'Doses aplicadas e recortes de UF disponibilizados pela fonte.' },
  { id: 'vaccination2026', title: 'PNI · 2026', text: 'Registros publicados para o período disponível na fonte.' }
];

function ChartEmpty({ text }) {
  return <div className="vaccination-chart-empty"><Activity size={19} /><span>{text}</span></div>;
}

export default function VaccinationOverview({ result }) {
  const chartData = normalizeVaccinationChartData(result);
  const payload = chartData.payload;
  const analytics = payload?.analytics ?? payload?.data?.analytics ?? result?.analytics ?? {};
  const rows = chartData.records;
  const states = chartData.states.map(item => ({
    ...item,
    name: stateDisplayName(item.name)
  }));
  const years = chartData.years;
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
        <article><small>UFs identificadas</small><b>{formatNumber(states.length)}</b><span>{states.length ? 'Conforme o recorte e a base territorial da fonte.' : analytics?.dimensions?.territory?.reason || 'A resposta não trouxe uma dimensão territorial.'}</span></article>
        <article><small>Referências temporais</small><b>{formatNumber(years.length)}</b><span>{years.length ? 'Períodos encontrados nos dados retornados.' : analytics?.dimensions?.time?.reason || 'A resposta não trouxe uma dimensão temporal.'}</span></article>
      </div>
      {payload.privacy?.note && <div className="vaccination-method-note"><ShieldCheck size={15} /><span>{payload.privacy.note}</span></div>}
      {(years.length > 0 || states.length > 0) ? <div className="vaccination-chart-grid">
        {years.length > 0 && <article className="vaccination-chart-card"><div><span className="eyebrow">SÉRIE TEMPORAL</span><h3>Doses ou registros por período</h3></div><ResponsiveContainer width="100%" height={235}><LineChart data={years} accessibilityLayer><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" /><YAxis tickFormatter={formatNumber} /><Tooltip formatter={value => [formatNumber(value), analytics.measureLabel || 'Valor retornado']} /><Line type="monotone" dataKey="value" name={analytics.measureLabel || 'Valor retornado'} stroke="#167e9c" strokeWidth={2.5} activeDot={{ r: 5 }} /></LineChart></ResponsiveContainer><small>Períodos e valores são exibidos conforme a resposta; lacunas não são preenchidas como zero.</small></article>}
        {states.length > 0 && <article className="vaccination-chart-card"><div><span className="eyebrow">COMPARAÇÃO TERRITORIAL</span><h3>Distribuição por UF</h3></div><ResponsiveContainer width="100%" height={235}><BarChart data={states} margin={{ left: 0, right: 10, bottom: 8 }} accessibilityLayer><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="name" angle={-28} textAnchor="end" interval={0} height={55} tick={{ fontSize: 9 }} /><YAxis tickFormatter={formatNumber} /><Tooltip formatter={value => [formatNumber(value), analytics.measureLabel || 'Valor retornado']} /><Bar dataKey="value" name={analytics.measureLabel || 'Valor retornado'} fill="#239b88" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer><small>Sem denominador populacional, esta comparação não é uma taxa de cobertura.</small></article>}
      </div> : <div className="vaccination-method-note"><Activity size={15} /><span>A consulta foi carregada, mas a resposta não trouxe séries temporais ou grupos territoriais válidos. Os gráficos são ocultados para evitar painéis vazios; nenhum valor foi estimado a partir de microdados sanitizados.</span></div>}
      <p className="vaccination-scope-note">Escopo: {rows.length} registros carregados na página {payload.pagination?.page ?? 'atual'}; origem e referência acima. Ausência de registro não significa zero. Consulte os filtros e a tabela na área de busca.</p>
    </section> : <section className="vaccination-empty-panel"><div className="vaccination-empty-icon"><Syringe size={22} /></div><div><b>Os indicadores aparecem após uma consulta</b><p>Escolha uma base oficial e consulte os registros. Nenhuma estatística de demonstração é apresentada como resultado do SUS.</p></div></section>}
  </div>;
}

import { ExternalLink, Database, MapPinned, ShieldCheck, Activity } from 'lucide-react';
import { PageHeading } from '../../components/ui.jsx';

export function SourcesPage() {
  return <>
    <PageHeading eyebrow="RASTREABILIDADE E CONFIANÇA" title="Fontes e metodologia" description="Origem, processamento, cobertura e limitações dos dados epidemiológicos e territoriais do AcolheSUS." />
    <section className="methodology-grid">
      <article className="methodology-card"><span className="method-icon"><Database size={18} /></span><h3>SINAN · dados epidemiológicos</h3><p>Os arquivos públicos do SINAN são processados em agregados anuais por doença e território. O backend no Render consulta os resultados publicados no Supabase; a interface não consulta arquivos brutos nem APIs DEMAS.</p><a href="https://dados.gov.br/" target="_blank" rel="noreferrer">Portal de dados abertos <ExternalLink size={13} /></a></article>
      <article className="methodology-card"><span className="method-icon"><MapPinned size={18} /></span><h3>IBGE · território e população</h3><p>O Render consulta as APIs oficiais do IBGE para códigos de municípios e UFs, localidades e malhas geográficas. As estimativas populacionais oficiais são armazenadas como denominadores territoriais para os indicadores compatíveis.</p><a href="https://servicodados.ibge.gov.br/api/docs/localidades" target="_blank" rel="noreferrer">API de Localidades do IBGE <ExternalLink size={13} /></a> <a href="https://servicodados.ibge.gov.br/api/docs/malhas?versao=3" target="_blank" rel="noreferrer">API de Malhas <ExternalLink size={13} /></a></article>
      <article className="methodology-card"><span className="method-icon"><Activity size={18} /></span><h3>Agregação e incidência</h3><p>A série anual é consultada na view public.epidemiological_annual. A incidência por 100 mil habitantes só é apresentada quando existe denominador oficial compatível; ausência de população não é convertida em zero nem interpolada.</p></article>
      <article className="methodology-card"><span className="method-icon"><ShieldCheck size={18} /></span><h3>Privacidade</h3><p>A plataforma apresenta dados epidemiológicos agregados e não expõe registros individuais de pacientes. Grupos abaixo do limiar mínimo definido pelo processamento são suprimidos.</p></article>
    </section>
    <div className="methodology-warning"><ShieldCheck size={18} /><div><b>Como interpretar os resultados</b><p>Considere sempre o ano, a doença, o nível territorial e a disponibilidade do denominador populacional. A ausência de valor publicado não significa zero.</p></div></div>
  </>;
}

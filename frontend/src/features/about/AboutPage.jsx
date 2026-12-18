import { ArrowRight, BookOpen, Database, Eye, Globe2, HeartHandshake, MapPinned, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeading } from '../../components/ui.jsx';

const PILLARS = [
  [MapPinned, 'Território', 'Cruze informações agregadas com limites geográficos oficiais e explore diferenças entre lugares.'],
  [Eye, 'Leitura crítica', 'Consulte período, unidade de medida, cobertura e notas metodológicas junto das visualizações.'],
  [Database, 'Fontes públicas', 'A aplicação usa o backend como intermediário para consultar dados oficiais e informa as limitações encontradas.'],
  [HeartHandshake, 'Acesso inclusivo', 'Preferências visuais locais, navegação por teclado e integração com o VLibras apoiam diferentes formas de acesso.']
];

export default function AboutPage() {
  return <div className="about-page">
    <PageHeading eyebrow="PROPÓSITO ACADÊMICO E SOCIAL" title="Sobre o AcolheSUS" description="Uma plataforma acadêmica para explorar dados públicos de saúde com contexto, transparência e respeito às limitações das fontes." />
    <section className="about-hero glass-panel">
      <span className="hero-kicker">INFORMAÇÃO PÚBLICA · LEITURA TERRITORIAL</span>
      <h2>Dados ganham sentido quando <em>podem ser compreendidos.</em></h2>
      <p>O AcolheSUS organiza informações epidemiológicas públicas em mapas e visualizações para apoiar educação, conscientização e estudo. A plataforma não é um sistema oficial de vigilância, não substitui boletins das autoridades e não oferece diagnóstico ou atendimento médico.</p>
      <div className="hero-actions"><Link className="btn-primary-custom" to="/mapa">Explorar o mapa <ArrowRight size={15} /></Link><Link className="btn-link-custom" to="/fontes">Ver fontes e método <ArrowRight size={15} /></Link></div>
    </section>
    <section className="about-narrative-grid">
      <article><span className="eyebrow">O DESAFIO</span><h3>Compreender sem perder o contexto</h3><p>Dados de saúde variam por período, definição de caso, cobertura e nível geográfico. Comparações descuidadas podem esconder essas diferenças; por isso, o sistema busca manter fonte, filtros e ressalvas próximos de cada resultado.</p></article>
      <article><span className="eyebrow">POR QUE O TERRITÓRIO</span><h3>Enxergar padrões e diferenças regionais</h3><p>Mapas e comparações ajudam a localizar registros agregados, observar contrastes e formular perguntas para estudo. Uma contagem por território, por si só, não mede risco, incidência ou desempenho dos serviços.</p></article>
    </section>
    <section className="about-pillars-section"><div className="section-title-row"><div><span className="eyebrow">DIFERENCIAIS</span><h2>Uma leitura responsável dos dados</h2></div></div><div className="about-pillars-grid">{PILLARS.map(([Icon, title, description], index) => <article className="about-pillar glass-panel" key={title}><span className="about-pillar-number">0{index + 1}</span><Icon size={21} /><h3>{title}</h3><p>{description}</p></article>)}</div></section>
    <section className="about-method-flow" aria-labelledby="about-flow-title"><div><span className="eyebrow">COMO A INFORMAÇÃO CHEGA À TELA</span><h2 id="about-flow-title">Uma trilha transparente</h2><p>O backend no Render consulta os agregados epidemiológicos do Supabase e os serviços territoriais do IBGE, valida as respostas e entrega os dados à interface. O frontend apresenta os registros, filtros e notas de cobertura retornados.</p></div><ol>{[['01','Fonte oficial','SINAN agregado no Supabase e IBGE para referências territoriais.'],['02','API no Render','Consulta o Supabase, valida respostas e integra códigos e malhas do IBGE.'],['03','Visualização','Mapas e gráficos mostram somente indicadores disponíveis no recorte.'],['04','Leitura metodológica','A página informa período, unidade, cobertura e campos indisponíveis.']].map(([n,title,body]) => <li key={n}><b>{n}</b><span><strong>{title}</strong><small>{body}</small></span></li>)}</ol></section>
    <div className="about-disclaimer"><ShieldCheck size={20} /><p><strong>Projeto acadêmico.</strong> O AcolheSUS não é produto oficial do Ministério da Saúde ou do SUS, não diagnostica doenças e não deve orientar decisões clínicas. Em caso de sintomas, procure uma unidade de saúde.</p><Globe2 size={18} /><BookOpen size={18} /></div>
  </div>;
}

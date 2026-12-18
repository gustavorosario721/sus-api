import { useState } from 'react';
import { Activity, AlertTriangle, BookOpen, Bug, HeartPulse, ShieldCheck, Sprout } from 'lucide-react';
import { PageHeading } from '../../components/ui.jsx';

const SHARED_PREVENTION = [
  'Retire água acumulada e descarte ou guarde corretamente recipientes que possam acumulá-la.',
  'Mantenha caixas-d’água, tonéis e cisternas vedados; limpe calhas e confira ralos e bandejas.',
  'Faça uma vistoria semanal em casa, escola e trabalho; comunique focos e siga as orientações da vigilância local.',
  'Use telas, roupas que cubram a pele e repelente conforme o rótulo e as recomendações oficiais.'
];

const DISEASES = [
  {
    id: 'dengue', name: 'Dengue', agent: 'Vírus da dengue (DENV), com quatro sorotipos conhecidos.',
    transmission: 'Principalmente pela picada de fêmeas infectadas do mosquito Aedes aegypti. Há formas raras de transmissão vertical e transfusional descritas pelo Ministério da Saúde.',
    characteristics: 'Pode variar de infecção sem sintomas a quadros graves. Febre alta de início abrupto, dores no corpo e dor atrás dos olhos são manifestações frequentes.',
    symptoms: ['Febre alta de início repentino', 'Dor de cabeça e atrás dos olhos', 'Dores musculares e articulares', 'Mal-estar, náuseas ou manchas avermelhadas'],
    alerts: ['Dor abdominal intensa e contínua', 'Vômitos persistentes', 'Sangramento de mucosas', 'Tontura, desmaio, sonolência intensa ou dificuldade respiratória'],
    prevention: SHARED_PREVENTION,
    care: 'Se surgirem sinais de alarme, procure atendimento de urgência. Não use medicamentos por conta própria; a avaliação e o cuidado devem seguir a orientação de profissionais de saúde.',
    source: 'https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/d/dengue/dengue', sourceLabel: 'Ministério da Saúde · Dengue',
    alertSource: 'https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/d/dengue/faq'
  },
  {
    id: 'chikungunya', name: 'Chikungunya', agent: 'Vírus chikungunya (CHIKV), da família Togaviridae e do gênero Alphavirus.',
    transmission: 'Transmitida pela picada de fêmeas infectadas do gênero Aedes. Segundo o Ministério da Saúde, o vetor envolvido na transmissão no Brasil é o Aedes aegypti. A transmissão vertical pode ocorrer, quase exclusivamente durante o parto de gestantes virêmicas.',
    characteristics: 'A dor articular intensa pode persistir por meses ou anos em parte das pessoas. A doença pode ter fases aguda, pós-aguda e crônica e, em alguns casos, manifestações fora das articulações.',
    symptoms: ['Febre de início súbito', 'Dor intensa e inchaço nas articulações', 'Dores musculares e de cabeça', 'Manchas vermelhas e coceira na pele'],
    alerts: ['Confusão, convulsões, fraqueza ou alteração da consciência', 'Dor no peito, palpitações ou falta de ar', 'Piora importante ou sinais de comprometimento de outros órgãos'],
    prevention: SHARED_PREVENTION,
    care: 'Procure uma unidade de saúde para avaliação. Manifestações neurológicas, respiratórias ou cardiovasculares precisam de atendimento profissional; esta página não orienta tratamento individual.',
    source: 'https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/c/chikungunya/chikungunya/', sourceLabel: 'Ministério da Saúde · Chikungunya',
    alertSource: 'https://www.gov.br/saude/pt-br/centrais-de-conteudo/publicacoes/guias-e-manuais/2024/guia-chikungunya-manejo-clinico-2o-edicao.pdf'
  },
  {
    id: 'zika', name: 'Zika', agent: 'Vírus Zika (ZIKV), um flavivírus.',
    transmission: 'Principalmente pela picada de mosquitos infectados. Durante a gestação, o vírus pode ser transmitido ao feto; gestantes com suspeita devem receber acompanhamento conforme os protocolos vigentes.',
    characteristics: 'A infecção pode não causar sintomas. Quando presentes, as manifestações costumam ser leves, mas podem ocorrer complicações neurológicas e congênitas.',
    symptoms: ['Febre baixa ou ausente', 'Manchas na pele e coceira', 'Conjuntivite sem secreção', 'Dor de cabeça, nas articulações ou nos músculos'],
    alerts: ['Formigamento, fraqueza ou alteração da consciência', 'Alteração visual ou outros sintomas neurológicos', 'Gestação com suspeita de infecção: buscar acompanhamento pré-natal oficial'],
    prevention: SHARED_PREVENTION,
    care: 'Diante de sintomas, procure uma unidade de saúde para avaliação. A plataforma não faz diagnóstico. Gestantes devem seguir o pré-natal e as orientações oficiais.',
    source: 'https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/z/zika-virus', sourceLabel: 'Ministério da Saúde · Zika',
    alertSource: 'https://www.gov.br/saude/pt-br/campanhas-da-saude/2026/arboviroses'
  }
];

export default function DiseaseProfilesPage() {
  const [selectedId, setSelectedId] = useState('dengue');
  const disease = DISEASES.find(item => item.id === selectedId) || DISEASES[0];
  return <div className="disease-profiles-page">
    <PageHeading eyebrow="INFORMAÇÃO EDUCATIVA · FONTES OFICIAIS" title="Conheça as arboviroses" description="Perfis informativos de Dengue, Chikungunya e Zika. O conteúdo resume materiais públicos do Ministério da Saúde e não substitui avaliação profissional." />
    <nav className="disease-profile-tabs" aria-label="Selecionar doença" role="tablist">
      {DISEASES.map(item => <button key={item.id} role="tab" aria-selected={selectedId === item.id} className={selectedId === item.id ? 'active' : ''} onClick={() => setSelectedId(item.id)}><Bug size={16} />{item.name}</button>)}
    </nav>
    <article className="disease-profile-card glass-panel" key={disease.id}>
      <header><span className={`disease-profile-symbol disease-${disease.id}`} aria-hidden="true"><Bug size={24} /></span><div><span className="eyebrow">PERFIL INFORMATIVO · MINISTÉRIO DA SAÚDE</span><h2>{disease.name}</h2></div></header>
      <div className="disease-profile-grid">
        <section><h3><Activity size={16} /> O que é e qual é o agente</h3><p>{disease.name} é uma arbovirose causada pelo {disease.agent}</p></section>
        <section><h3><Bug size={16} /> Transmissão</h3><p>{disease.transmission}</p></section>
        <section><h3><HeartPulse size={16} /> Características</h3><p>{disease.characteristics}</p></section>
        <section><h3><AlertTriangle size={16} /> Sintomas comuns</h3><ul>{disease.symptoms.map(value => <li key={value}>{value}</li>)}</ul></section>
        <section className="disease-alert-section"><h3><AlertTriangle size={16} /> Sinais para buscar atendimento</h3><ul>{disease.alerts.map(value => <li key={value}>{value}</li>)}</ul><a href={disease.alertSource} target="_blank" rel="noreferrer">Ver orientação oficial <BookOpen size={13} /></a></section>
        <section><h3><Sprout size={16} /> Prevenção e cuidado coletivo</h3><ul>{disease.prevention.map(value => <li key={value}>{value}</li>)}</ul></section>
      </div>
      <div className="disease-care-note"><ShieldCheck size={18} /><p>{disease.care} <strong>Não faça autodiagnóstico nem automedicação.</strong></p></div>
      <footer><a href={disease.source} target="_blank" rel="noreferrer">Fonte principal: {disease.sourceLabel} <BookOpen size={13} /></a><small>Conteúdo informativo; consulte a fonte oficial para atualizações e protocolos.</small></footer>
    </article>
    <aside className="disease-shared-prevention"><ShieldCheck size={18} /><span><b>Prevenção é um cuidado coletivo</b><small>Controle de criadouros, proteção contra picadas e ações coordenadas entre moradores, serviços e poder público ajudam a prevenir a transmissão.</small></span></aside>
  </div>;
}

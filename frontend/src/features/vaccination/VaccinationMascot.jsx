import { useState } from 'react';
import { Heart, MessageCircle, Sparkles } from 'lucide-react';
import { useAssistantContext } from '../assistant/AssistantContext.jsx';

const MESSAGES = [
  'Os dados publicados ajudam a acompanhar aplicações registradas; não informam, isoladamente, cobertura vacinal.',
  'A referência e o recorte da fonte acompanham cada consulta para facilitar uma leitura responsável.',
  'Calendários e indicações individuais devem ser confirmados com profissionais e canais oficiais de saúde.'
];

export default function VaccinationMascot() {
  const [messageIndex, setMessageIndex] = useState(0);
  const { openAssistant } = useAssistantContext();
  const nextMessage = () => setMessageIndex(index => (index + 1) % MESSAGES.length);
  return <div className="vaccination-mascot-wrap">
    <button type="button" className="vaccination-mascot-button" onClick={nextMessage} aria-label="Interagir com a gotinha ilustrativa">
      <svg className="vaccination-mascot" viewBox="0 0 280 320" role="img" aria-labelledby="acolhe-drop-title acolhe-drop-description">
        <title id="acolhe-drop-title">Mascote original acolheSUS em forma de gota</title>
        <desc id="acolhe-drop-description">Ilustração tridimensional estilizada de uma gota azul sorridente com jaleco branco.</desc>
        <defs>
          <linearGradient id="dropBody" x1="48" y1="48" x2="224" y2="256" gradientUnits="userSpaceOnUse"><stop stopColor="#B7F4FA" /><stop offset=".28" stopColor="#60D0E2" /><stop offset=".66" stopColor="#2298BB" /><stop offset="1" stopColor="#12658F" /></linearGradient>
          <linearGradient id="dropCoat" x1="80" y1="130" x2="205" y2="284" gradientUnits="userSpaceOnUse"><stop stopColor="#FFF" /><stop offset=".72" stopColor="#E7F4F7" /><stop offset="1" stopColor="#BEDCE5" /></linearGradient>
          <linearGradient id="dropGlove" x1="190" y1="108" x2="237" y2="157" gradientUnits="userSpaceOnUse"><stop stopColor="#FFF" /><stop offset="1" stopColor="#C7E7EE" /></linearGradient>
          <radialGradient id="dropShine" cx="0" cy="0" r="1" gradientTransform="matrix(38 0 0 74 92 82)" gradientUnits="userSpaceOnUse"><stop stopColor="#FFF" stopOpacity=".84" /><stop offset="1" stopColor="#FFF" stopOpacity="0" /></radialGradient>
          <filter id="dropShadow" x="14" y="14" width="252" height="300" colorInterpolationFilters="sRGB" filterUnits="userSpaceOnUse"><feDropShadow dx="0" dy="12" stdDeviation="9" floodColor="#145577" floodOpacity=".22" /></filter>
        </defs>
        <ellipse cx="143" cy="294" rx="66" ry="12" fill="#155F7D" opacity=".12" />
        <g filter="url(#dropShadow)">
          <path d="M137 25C119 57 57 119 55 180c-2 55 35 94 84 94s86-39 84-94c-2-61-64-123-82-155a3 3 0 0 0-4 0Z" fill="url(#dropBody)" stroke="#FFF" strokeOpacity=".72" strokeWidth="3" />
          <path d="M91 102c-12 20-22 44-22 68" stroke="url(#dropShine)" strokeLinecap="round" strokeWidth="18" />
          <path d="M76 178c-9 2-19 3-26 9-6 5-8 14-4 20 5 7 15 6 22 2l22-14m113-16c9 2 19 3 26 9 6 5 8 14 4 20-5 7-15 6-22 2l-21-14" fill="none" stroke="#17799D" strokeLinecap="round" strokeWidth="14" />
          <path d="M205 116c12-14 26-12 31-2 4 8-1 17-8 22 7 4 11 13 6 20-6 8-18 4-26-3l-15-13 12-24Z" fill="url(#dropGlove)" stroke="#FFF" strokeWidth="2" />
          <path d="M81 181c18-18 39-25 59-25s42 7 59 25l-9 75c-1 10-10 18-21 18h-57c-11 0-20-8-21-18l-10-75Z" fill="url(#dropCoat)" stroke="#FFF" strokeWidth="3" />
          <path d="m112 164 28 27 27-27m-27 27v76" fill="none" stroke="#B9D7E0" strokeLinecap="round" strokeLinejoin="round" strokeWidth="4" />
          <path d="M99 203c8-6 17-8 28-8m27 0c11 0 20 2 28 8" stroke="#D0E6EB" strokeLinecap="round" strokeWidth="3" />
          <rect x="157" y="222" width="22" height="19" rx="5" fill="#D9F5E9" />
          <path d="M168 226v11m-5.5-5.5h11" stroke="#299675" strokeLinecap="round" strokeWidth="2.5" />
          <ellipse cx="117" cy="119" rx="5" ry="7" fill="#103F5D" />
          <ellipse cx="164" cy="119" rx="5" ry="7" fill="#103F5D" />
          <path d="M124 137c9 11 23 11 32 0" fill="none" stroke="#103F5D" strokeLinecap="round" strokeWidth="4" />
          <circle cx="104" cy="132" r="7" fill="#F18C92" opacity=".55" />
          <circle cx="177" cy="132" r="7" fill="#F18C92" opacity=".55" />
          <path d="M133 58c-5 8-10 15-15 22" stroke="#FFF" strokeLinecap="round" strokeOpacity=".62" strokeWidth="5" />
        </g>
        <g className="vaccination-mascot-sparkle" fill="#E5B452"><path d="m222 60 3 9 9 3-9 3-3 9-3-9-9-3 9-3 3-9Z" /><path d="m54 109 2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Z" /></g>
        <Heart className="vaccination-mascot-heart" x="207" y="222" width="22" height="22" fill="#E98F8D" stroke="#FFF" strokeWidth="1.2" />
      </svg>
    </button>
    <div className="vaccination-mascot-message" role="status"><Sparkles size={13} /><span>{MESSAGES[messageIndex]}</span></div>
    <button type="button" className="vaccination-mascot-ask" onClick={openAssistant}><MessageCircle size={14} /> Conversar com a gotinha guia</button>
    <small className="vaccination-mascot-attribution">Personagem de gota original do acolheSUS; não é personagem oficial do Ministério da Saúde.</small>
  </div>;
}

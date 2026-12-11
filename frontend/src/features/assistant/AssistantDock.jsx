import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Copy, Map, Minus, Navigation, Send, ShieldCheck, Sparkles, Syringe, X } from 'lucide-react';
import { useAssistantContext } from './AssistantContext.jsx';
import { requestAssistantResponse, resolveAssistantNavigation } from './assistantService.js';
import DropAssistantAvatar from './DropAssistantAvatar.jsx';

const GENERAL_SUGGESTIONS = [
  'Como começo a usar o acolheSUS?',
  'Como navegar no mapa 3D?',
  'Como interpretar os indicadores?',
  'De onde vêm os dados?'
];

const PAGE_SUGGESTIONS = {
  '/mapa': ['Como girar e aproximar o mapa?', 'Como ativar os pontos turísticos 3D?', 'Como localizar uma unidade de saúde?'],
  '/rede': ['Como encontrar uma UBS?', 'O que é o código CNES?', 'Como interpretar os pontos no mapa?'],
  '/epidemiologia': ['Qual a diferença entre contagem e incidência?', 'Como conferir a competência?', 'O resultado é nacional?'],
  '/vacinacao': ['Como consultar as bases do PNI?', 'Doses aplicadas são cobertura vacinal?', 'Como conferir o período da fonte?'],
  '/fontes': ['Como conferir a origem dos dados?', 'O que significa dado parcial?', 'Como a plataforma trata dados ausentes?']
};

const NAV_SHORTCUTS = [
  { label: 'Mapa 3D', path: '/mapa', icon: Map },
  { label: 'Vacinação', path: '/vacinacao', icon: Syringe },
  { label: 'Fontes', path: '/fontes', icon: ShieldCheck }
];

export default function AssistantDock() {
  const { pageContext, assistantOpen: open, setAssistantOpen } = useAssistantContext();
  const navigate = useNavigate();
  const [minimized, setMinimized] = useState(false);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState(() => [{
    id: 0,
    role: 'assistant',
    text: 'Olá! Eu sou a gotinha guia do acolheSUS. 💧\n\nPosso mostrar como usar os módulos, explorar o mapa 3D e entender filtros, fontes e indicadores. Por onde começamos?'
  }]);
  const [copiedId, setCopiedId] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const inputRef = useRef(null);
  const triggerRef = useRef(null);
  const conversationRef = useRef(null);
  const nextId = useRef(1);
  const restoreTriggerFocus = useRef(false);
  const suggestions = useMemo(() => PAGE_SUGGESTIONS[pageContext?.path] || GENERAL_SUGGESTIONS, [pageContext?.path]);

  useEffect(() => {
    if (!open && restoreTriggerFocus.current) {
      restoreTriggerFocus.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (open && !minimized) inputRef.current?.focus();
  }, [open, minimized]);

  useEffect(() => {
    if (open && !minimized && conversationRef.current) {
      conversationRef.current.scrollTo({ top: conversationRef.current.scrollHeight, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }, [messages, loading, open, minimized]);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = event => {
      if (event.key !== 'Escape') return;
      restoreTriggerFocus.current = true;
      setAssistantOpen(false);
      setMinimized(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, setAssistantOpen]);

  const sendMessage = async text => {
    const value = String(text ?? question).trim();
    if (!value || loading) return;
    const userMessage = { id: nextId.current++, role: 'user', text: value };
    setMessages(previous => [...previous.slice(-39), userMessage]);
    setQuestion('');
    setStatusMessage('');
    setLoading(true);
    try {
      const answer = await requestAssistantResponse({ question: value, context: pageContext });
      const action = resolveAssistantNavigation(value);
      setMessages(previous => [...previous, { id: nextId.current++, role: 'assistant', text: answer, action }]);
    } catch {
      setMessages(previous => [...previous, { id: nextId.current++, role: 'assistant', text: 'Não consegui organizar essa orientação agora. Tente reformular a pergunta ou escolha um dos atalhos de navegação.' }]);
    } finally {
      setLoading(false);
    }
  };

  const copyMessage = async message => {
    try {
      await navigator.clipboard.writeText(message.text);
      setCopiedId(message.id);
      setStatusMessage('Resposta copiada.');
      window.setTimeout(() => setCopiedId(current => current === message.id ? null : current), 1600);
    } catch {
      setStatusMessage('A cópia não está disponível neste navegador.');
    }
  };

  const closeAssistant = () => {
    restoreTriggerFocus.current = true;
    setAssistantOpen(false);
    setMinimized(false);
  };

  const openDestination = path => {
    navigate(path);
    setMinimized(false);
  };

  if (!open) return (
    <button
      ref={triggerRef}
      type="button"
      className="assistant-launcher"
      aria-label="Abrir ajuda guiada do acolheSUS"
      aria-expanded="false"
      aria-controls="acolhesus-assistant-panel"
      onClick={() => { setAssistantOpen(true); setMinimized(false); }}
    >
      <span className="assistant-launcher-icon"><DropAssistantAvatar size={34} /></span>
      <span className="assistant-launcher-label"><b>Ajuda</b><small>Fale com a gotinha</small></span>
      <span className="assistant-launcher-pulse" aria-hidden="true" />
    </button>
  );

  return (
    <aside id="acolhesus-assistant-panel" className={`assistant-dock ${minimized ? 'assistant-dock-minimized' : ''}`} aria-label="Assistente de ajuda do acolheSUS" role="dialog" aria-modal="false">
      <header className="assistant-dock-header">
        <span className="assistant-avatar"><DropAssistantAvatar size={48} /></span>
        <div className="assistant-heading-copy">
          <b>Gotinha · Ajuda acolheSUS</b>
          <small><span /> Guia de navegação e leitura de dados</small>
        </div>
        <button type="button" className="assistant-window-control" aria-label={minimized ? 'Restaurar assistente' : 'Minimizar assistente'} onClick={() => setMinimized(value => !value)}>{minimized ? <Sparkles size={17} /> : <Minus size={17} />}</button>
        <button type="button" className="assistant-window-control" aria-label="Fechar assistente" onClick={closeAssistant}><X size={17} /></button>
      </header>
      {!minimized && <>
        <div className="assistant-context-tag"><span>Você está em</span><b>{pageContext?.page || 'Plataforma acolheSUS'}</b></div>
        <div className="assistant-conversation" ref={conversationRef} role="log" aria-label="Conversa com a gotinha guia" aria-live="polite" aria-relevant="additions text">
          {messages.map(message => (
            <article className={`assistant-message assistant-message-${message.role}`} key={message.id}>
              {message.role === 'assistant' && <span className="assistant-message-avatar"><DropAssistantAvatar size={28} /></span>}
              <div className="assistant-message-content">
                <div className="assistant-message-bubble"><p>{message.text}</p></div>
                {message.role === 'assistant' && message.action && message.action.path !== pageContext?.path && (
                  <button type="button" className="assistant-action-link" onClick={() => openDestination(message.action.path)}>
                    {message.action.label} <ArrowRight size={13} />
                  </button>
                )}
                {message.role === 'assistant' && <button type="button" className="assistant-copy-button" onClick={() => copyMessage(message)} aria-label="Copiar resposta">{copiedId === message.id ? <Check size={13} /> : <Copy size={13} />}{copiedId === message.id ? 'Copiada' : 'Copiar'}</button>}
              </div>
            </article>
          ))}
          {loading && <div className="assistant-typing" role="status"><span /><span /><span /><small>Preparando uma orientação…</small></div>}
        </div>
        {messages.length <= 1 && <div className="assistant-suggestions" aria-label="Sugestões de perguntas">
          {suggestions.map(item => <button key={item} type="button" onClick={() => sendMessage(item)} disabled={loading}>{item}</button>)}
        </div>}
        <div className="assistant-quick-nav" aria-label="Atalhos dos módulos">
          {NAV_SHORTCUTS.map(item => {
            const Icon = item.icon;
            return <button key={item.path} type="button" onClick={() => openDestination(item.path)}><Icon size={13} />{item.label}</button>;
          })}
        </div>
        <form className="assistant-composer" onSubmit={event => { event.preventDefault(); sendMessage(); }}>
          <label className="visually-hidden" htmlFor="assistant-question">Sua pergunta para a gotinha</label>
          <input ref={inputRef} id="assistant-question" value={question} onChange={event => setQuestion(event.target.value)} placeholder="Pergunte como usar a plataforma…" maxLength={500} autoComplete="off" />
          <button type="submit" aria-label="Enviar pergunta" disabled={!question.trim() || loading}><Send size={16} /></button>
        </form>
        <div className="assistant-disclaimer"><ShieldCheck size={12} /> Ajuda guiada local. Não envia a conversa para IA externa nem substitui orientação profissional de saúde.</div>
        <div className="visually-hidden" role="status" aria-live="polite">{statusMessage}</div>
      </>}
    </aside>
  );
}

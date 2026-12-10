import { useEffect, useRef, useState } from 'react';
import { Bot, Check, Copy, Minus, Send, Sparkles, X } from 'lucide-react';
import { useAssistantContext } from './AssistantContext.jsx';
import { requestAssistantResponse } from './assistantService.js';

const SUGGESTED_QUESTIONS = [
  'Quais filtros estão ativos?',
  'Qual é a fonte e o período?',
  'Esta consulta cobre todo o Brasil?',
  'Qual é a diferença entre contagem e taxa?'
];

export default function AssistantDock() {
  const { pageContext } = useAssistantContext();
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState([{ id: 0, role: 'assistant', text: 'Olá! Sou o Assistente acolheSUS em modo experimental. Posso explicar o contexto e os limites dos dados visíveis nesta página.' }]);
  const [copiedId, setCopiedId] = useState(null);
  const [statusMessage, setStatusMessage] = useState('');
  const inputRef = useRef(null);
  const triggerRef = useRef(null);
  const conversationRef = useRef(null);
  const timerRef = useRef(null);
  const nextId = useRef(1);
  const restoreTriggerFocus = useRef(false);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);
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
    if (open && !minimized && conversationRef.current) conversationRef.current.scrollTop = conversationRef.current.scrollHeight;
  }, [messages, loading, open, minimized]);
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = event => {
      if (event.key !== 'Escape') return;
      restoreTriggerFocus.current = true;
      setOpen(false);
      setMinimized(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  const sendMessage = text => {
    const value = String(text ?? question).trim();
    if (!value || loading) return;
    const userMessage = { id: nextId.current++, role: 'user', text: value };
    setMessages(previous => [...previous, userMessage]);
    setQuestion('');
    setStatusMessage('');
    setLoading(true);
    const contextSnapshot = pageContext;
    timerRef.current = window.setTimeout(async () => {
      try {
        const answer = await requestAssistantResponse({ question: value, context: contextSnapshot });
        setMessages(previous => [...previous, { id: nextId.current++, role: 'assistant', text: answer }]);
      } catch {
        setMessages(previous => [...previous, { id: nextId.current++, role: 'assistant', text: 'Não foi possível montar a explicação local. Tente novamente.' }]);
      } finally {
        setLoading(false);
        timerRef.current = null;
      }
    }, 320);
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
    setOpen(false);
    setMinimized(false);
  };

  if (!open) return <button ref={triggerRef} type="button" className="assistant-launcher" aria-label="Abrir Assistente acolheSUS experimental" aria-expanded="false" aria-controls="acolhesus-assistant-panel" onClick={() => { setOpen(true); setMinimized(false); }}>
    <span className="assistant-launcher-icon"><Bot size={20} /></span><span>Assistente</span><i>experimental</i>
  </button>;

  return <aside id="acolhesus-assistant-panel" className={`assistant-dock ${minimized ? 'assistant-dock-minimized' : ''}`} aria-label="Assistente acolheSUS experimental">
    <header className="assistant-dock-header">
      <span className="assistant-avatar"><Sparkles size={17} /></span>
      <div className="assistant-heading-copy"><b>Assistente acolheSUS</b><small><span /> Demonstração · sem IA externa</small></div>
      <button type="button" className="assistant-window-control" aria-label={minimized ? 'Restaurar assistente' : 'Minimizar assistente'} onClick={() => setMinimized(value => !value)}>{minimized ? <Sparkles size={15} /> : <Minus size={16} />}</button>
      <button type="button" className="assistant-window-control" aria-label="Fechar assistente" onClick={closeAssistant}><X size={16} /></button>
    </header>
    {!minimized && <>
      <div className="assistant-context-tag" title="Contexto público da tela atual"><span>Página</span><b>{pageContext?.page || 'Plataforma'}</b></div>
      <div ref={conversationRef} className="assistant-conversation" role="log" aria-label="Conversa com o assistente" aria-live="polite" aria-relevant="additions text">
        {messages.map(message => <article className={`assistant-message assistant-message-${message.role}`} key={message.id}>
          <div className="assistant-message-bubble"><p>{message.text}</p></div>
          {message.role === 'assistant' && <button type="button" className="assistant-copy-button" onClick={() => copyMessage(message)} aria-label="Copiar resposta">{copiedId === message.id ? <Check size={13} /> : <Copy size={13} />}{copiedId === message.id ? 'Copiada' : 'Copiar'}</button>}
        </article>)}
        {loading && <div className="assistant-typing" role="status"><span /><span /><span /><small>Organizando o contexto da tela…</small></div>}
      </div>
      {messages.length <= 1 && <div className="assistant-suggestions" aria-label="Perguntas sugeridas">{SUGGESTED_QUESTIONS.map(item => <button key={item} type="button" onClick={() => sendMessage(item)} disabled={loading}>{item}</button>)}</div>}
      <form className="assistant-composer" onSubmit={event => { event.preventDefault(); sendMessage(); }}>
        <label className="visually-hidden" htmlFor="assistant-question">Sua pergunta</label>
        <input ref={inputRef} id="assistant-question" value={question} onChange={event => setQuestion(event.target.value)} placeholder="Pergunte sobre esta tela…" maxLength={500} autoComplete="off" />
        <button type="submit" aria-label="Enviar pergunta" disabled={!question.trim() || loading}><Send size={16} /></button>
      </form>
      <div className="assistant-disclaimer">Respostas predefinidas com dados contextuais da aplicação. Não substitui orientação profissional.</div>
      <div className="visually-hidden" role="status" aria-live="polite">{statusMessage}</div>
    </>}
  </aside>;
}

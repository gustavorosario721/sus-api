import { useState } from 'react';
import { Globe2, LogIn, LogOut, ShieldCheck, Users, X } from 'lucide-react';
import { supabase, authReady } from '../supabase.js';

const CANONICAL_APP_URL = 'https://acolhe-sus.vercel.app';

export function AuthLoadingScreen() {
  return <div className="auth-gate-status" role="status"><span className="spinner-border" /><b>Verificando sua sessão…</b><small>Aguarde enquanto confirmamos seu acesso.</small></div>;
}
export function AuthGateMessage() {
  return <div className="auth-gate-status" role="alert"><ShieldCheck size={30} /><b>Autenticação indisponível</b><small>O serviço de autenticação não está configurado. Entre em contato com o responsável pela plataforma.</small></div>;
}
export function AuthDialog({ user, onClose, required = false }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const submit = async event => {
    event.preventDefault(); setLoading(true); setMessage('');
    if (!supabase) { setMessage('Supabase não configurado. Defina as variáveis públicas do projeto.'); setLoading(false); return; }
    try {
      let result;
      if (mode === 'login') result = await supabase.auth.signInWithPassword({ email, password });
      else if (mode === 'signup') result = await supabase.auth.signUp({ email, password });
      else result = await supabase.auth.resetPasswordForEmail(email, { redirectTo: CANONICAL_APP_URL });
      setMessage(result?.error?.message || (mode === 'login' ? 'Login realizado.' : mode === 'signup' ? 'Cadastro iniciado. Confira seu e-mail se a confirmação estiver habilitada.' : 'Instruções de recuperação enviadas, caso o endereço esteja cadastrado.'));
      if (!result?.error && mode === 'login') window.setTimeout(onClose, 500);
    } catch (error) { setMessage(error.message || 'Não foi possível concluir a operação de autenticação.'); }
    finally { setLoading(false); }
  };
  const signInWithGoogle = async () => {
    if (!supabase) { setMessage('Supabase não configurado. Defina as variáveis públicas do projeto.'); return; }
    setLoading(true);
    setMessage('');
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: CANONICAL_APP_URL }
      });
      if (error) setMessage(error.message || 'Não foi possível iniciar o acesso com Google.');
    } catch (error) {
      setMessage(error.message || 'Não foi possível iniciar o acesso com Google.');
    } finally {
      setLoading(false);
    }
  };
  const logout = async () => { if (supabase) await supabase.auth.signOut(); onClose(); };
  const title = mode === 'login' ? 'Acesse sua conta' : mode === 'signup' ? 'Criar conta' : 'Recuperar acesso';
  return <div className="dialog-backdrop" role="presentation" onMouseDown={event => !required && event.target === event.currentTarget && onClose()}><div className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title"><div className="auth-brand-lockup"><img src="/healthdata-logo-mark.webp" alt="" /><span><strong>acolheSUS</strong></span></div>{!required && <button className="dialog-close" onClick={onClose} aria-label="Fechar"><X size={18} /></button>}{user ? <><span className="auth-icon"><Users size={22} /></span><h2 id="auth-title">Sua conta</h2><p className="auth-subtitle">Sessão conectada como {user.email}.</p><button className="btn-outline-custom w-100 justify-content-center" onClick={logout}><LogOut size={15} /> Sair da conta</button></> : <><span className="auth-icon"><ShieldCheck size={22} /></span><h2 id="auth-title">{title}</h2><p className="auth-subtitle">Salve filtros e consultas para continuar sua análise depois.</p>{mode !== 'reset' && <><button type="button" className="btn-outline-custom w-100 justify-content-center" onClick={signInWithGoogle} disabled={loading}><Globe2 size={15} /> Continuar com Google</button><div className="auth-divider"><span>ou continue com e-mail</span></div></>}<form onSubmit={submit}><div className="field-wrap"><label htmlFor="auth-email">E-mail</label><input id="auth-email" type="email" className="form-control" required value={email} onChange={event => setEmail(event.target.value)} /></div>{mode !== 'reset' && <div className="field-wrap"><label htmlFor="auth-password">Senha</label><input id="auth-password" type="password" minLength="8" className="form-control" required value={password} onChange={event => setPassword(event.target.value)} /></div>}<button className="btn-primary-custom w-100 justify-content-center" disabled={loading}>{loading ? <span className="spinner-border spinner-border-sm" /> : <LogIn size={15} />}{mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Cadastrar' : 'Enviar instruções'}</button></form><div className="auth-mode-links"><button className="auth-mode-toggle" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setMessage(''); }}>{mode === 'login' ? 'Ainda não tem conta? Criar acesso' : 'Voltar para entrar'}</button>{mode === 'login' && <button className="auth-mode-toggle" onClick={() => { setMode('reset'); setMessage(''); }}>Esqueci minha senha</button>}</div></>}{message && <div className="auth-message" role="status">{message}</div>}{!authReady && <small className="auth-config-note">Autenticação aguardando as variáveis públicas do Supabase.</small>}</div></div>;
}

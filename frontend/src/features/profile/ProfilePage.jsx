import { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, BriefcaseBusiness, CheckCircle2, CircleAlert, Plus, Save, ShieldCheck, Trash2, UserRound, X } from 'lucide-react';
import { PageHeading } from '../../components/ui.jsx';
import { useAssistantPageContext } from '../assistant/AssistantContext.jsx';

const LOCAL_PROFILE_PREFIX = 'acolhesus-professional-profile:';
const STATES = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
const PROFESSIONAL_CATEGORIES = [
  ['Médico', 'CRM'], ['Enfermeiro', 'COREN'], ['Técnico de Enfermagem', 'COREN'], ['Auxiliar de Enfermagem', 'COREN'],
  ['Cirurgião-Dentista', 'CRO'], ['Técnico em Saúde Bucal', 'CRO'], ['Auxiliar em Saúde Bucal', 'CRO'],
  ['Farmacêutico', 'CRF'], ['Fisioterapeuta', 'CREFITO'], ['Terapeuta Ocupacional', 'CREFITO'],
  ['Psicólogo', 'CRP'], ['Nutricionista', 'CRN'], ['Fonoaudiólogo', 'CREFONO'],
  ['Assistente Social', 'CRESS'], ['Biomédico', 'CRBM'], ['Profissional de Educação Física', 'CREF']
];
const DEMO_PERSONAS = [
  ['Administrador', 'Visão de plataforma e fontes'], ['Gestor de Saúde', 'Leitura territorial e indicadores'],
  ['Profissional de Saúde', 'Contexto assistencial'], ['Pesquisador', 'Exploração de dados públicos']
];

function emptyRegistration() {
  return { id: '', categoria_profissional: '', conselho_classe: '', numero_registro: '', uf_registro: '' };
}

function readLocalProfile(userId) {
  try {
    const parsed = JSON.parse(localStorage.getItem(`${LOCAL_PROFILE_PREFIX}${userId}`) || '{}');
    return {
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '',
      registrations: Array.isArray(parsed.registrations) ? parsed.registrations.filter(item => item && item.id) : []
    };
  } catch {
    return { displayName: '', registrations: [] };
  }
}

function newId() {
  return globalThis.crypto?.randomUUID?.() || `registration-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function ProfilePage({ user }) {
  const [displayName, setDisplayName] = useState(user?.user_metadata?.full_name || '');
  const [registrations, setRegistrations] = useState([]);
  const [draft, setDraft] = useState(emptyRegistration);
  const [editingId, setEditingId] = useState(null);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);
  const [storageReady, setStorageReady] = useState(false);
  const [demoPersona, setDemoPersona] = useState('');
  const categoryCouncil = useMemo(() => new Map(PROFESSIONAL_CATEGORIES), []);

  useEffect(() => {
    if (!user?.id) return;
    const profile = readLocalProfile(user.id);
    setDisplayName(profile.displayName || user.user_metadata?.full_name || '');
    setRegistrations(profile.registrations);
    setStorageReady(true);
  }, [user?.id, user?.user_metadata?.full_name]);

  useAssistantPageContext({ page: 'Perfil profissional', hasResult: false, visibleIndicators: [] });

  const beginAdd = () => {
    setDraft(emptyRegistration());
    setEditingId('new');
    setErrors({});
    setMessage('');
  };
  const beginEdit = item => {
    setDraft({ ...item });
    setEditingId(item.id);
    setErrors({});
    setMessage('');
  };
  const updateDraft = (name, value) => {
    setDraft(previous => ({ ...previous, [name]: value, ...(name === 'categoria_profissional' ? { conselho_classe: categoryCouncil.get(value) || '' } : {}) }));
    setErrors(previous => ({ ...previous, [name]: undefined, conselho_classe: undefined }));
  };
  const validateRegistration = () => {
    const next = {};
    if (!draft.categoria_profissional) next.categoria_profissional = 'Selecione uma categoria profissional.';
    if (!draft.conselho_classe) next.conselho_classe = 'O conselho será definido pela categoria escolhida.';
    if (!/^[A-Za-z0-9./ -]{2,30}$/.test(String(draft.numero_registro || '').trim())) next.numero_registro = 'Informe um registro de 2 a 30 caracteres.';
    if (!STATES.includes(draft.uf_registro)) next.uf_registro = 'Selecione a UF do registro.';
    const duplicate = registrations.some(item => item.id !== editingId && item.conselho_classe === draft.conselho_classe && item.numero_registro === draft.numero_registro.trim() && item.uf_registro === draft.uf_registro);
    if (duplicate) next.numero_registro = 'Este registro já está cadastrado no perfil.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };
  const saveRegistration = event => {
    event.preventDefault();
    if (!validateRegistration()) return;
    const item = { ...draft, id: editingId === 'new' ? newId() : editingId, numero_registro: draft.numero_registro.trim() };
    setRegistrations(previous => editingId === 'new' ? [...previous, item] : previous.map(registration => registration.id === editingId ? item : registration));
    setEditingId(null);
    setDraft(emptyRegistration());
    setErrors({});
    setSaved(false);
    setMessage('Registro atualizado nesta etapa. Salve o perfil neste navegador para persistir a alteração.');
  };
  const removeRegistration = id => {
    setRegistrations(previous => previous.filter(item => item.id !== id));
    setSaved(false);
    setMessage('Registro removido da etapa atual. Salve o perfil neste navegador para persistir a alteração.');
    if (editingId === id) setEditingId(null);
  };
  const saveProfile = () => {
    if (!storageReady) { setMessage('O armazenamento local ainda não está pronto. Tente novamente.'); return; }
    try {
      localStorage.setItem(`${LOCAL_PROFILE_PREFIX}${user.id}`, JSON.stringify({ displayName: displayName.trim(), registrations }));
      setSaved(true);
      setMessage('Perfil salvo somente neste navegador. Essas informações não foram enviadas ao servidor.');
    } catch {
      setSaved(false);
      setMessage('Não foi possível salvar no armazenamento local deste navegador.');
    }
  };

  return <div className="profile-page">
    <PageHeading eyebrow="CONTA · ETAPA SEPARADA" title="Perfil profissional" description="Complemente sua identificação após entrar com sua conta Google. Os dados profissionais não alteram seu login nem suas permissões." right={<span className="profile-account-chip"><UserRound size={14} /> {user?.email || 'Conta conectada'}</span>} />

    {import.meta.env.DEV && <section className="demo-profile-panel" aria-labelledby="demo-profile-title">
      <div className="demo-profile-heading"><span><BriefcaseBusiness size={17} /></span><div><b id="demo-profile-title">Perfis de demonstração</b><small>Disponível somente no modo de desenvolvimento</small></div><span className="demo-only-badge">DEMO</span></div>
      <p>Os perfis abaixo alteram apenas a prévia visual desta tela. Não criam contas, não simulam autorização e não liberam acesso a dados.</p>
      <div className="demo-persona-grid">{DEMO_PERSONAS.map(([name, description]) => <button type="button" key={name} className={demoPersona === name ? 'active' : ''} aria-pressed={demoPersona === name} onClick={() => setDemoPersona(name)}><b>{name}</b><small>{description}</small></button>)}</div>
      {demoPersona && <div className="demo-profile-note" role="status"><ShieldCheck size={14} /> Prévia ativa: {demoPersona}. Suas permissões continuam sendo definidas pela conta autenticada.</div>}
    </section>}

    <section className="profile-completion-panel" aria-labelledby="profile-completion-title">
      <div className="profile-section-heading"><div><span className="eyebrow">IDENTIFICAÇÃO PROFISSIONAL</span><h2 id="profile-completion-title">Complete seu perfil</h2><p>O cadastro profissional é opcional e separado da autenticação.</p></div><span className="profile-step-tag">ETAPA 2 · PERFIL</span></div>
      <div className="profile-persistence-note"><CircleAlert size={16} /><span>Esta versão guarda os dados apenas no armazenamento local deste navegador. Eles não são enviados ao Supabase, ao Google nem ao backend, e não sincronizam entre dispositivos.</span></div>
      <div className="profile-display-name"><label htmlFor="professional-display-name">Nome de exibição</label><input id="professional-display-name" className="form-control" value={displayName} onChange={event => { setDisplayName(event.target.value); setSaved(false); }} maxLength={100} placeholder="Como deseja ser identificado na plataforma?" /></div>

      <div className="profile-registration-header"><div><h3>Registros em conselhos profissionais</h3><p>Cadastre mais de um conselho ou UF quando necessário.</p></div><button type="button" className="btn-outline-custom" onClick={beginAdd} disabled={editingId !== null}><Plus size={14} /> Adicionar registro</button></div>
      <div className="professional-registration-list">
        {registrations.map(item => <article className="professional-registration-card" key={item.id}>
          <span className="professional-registration-icon"><BadgeCheck size={18} /></span><div className="professional-registration-details"><b>{item.categoria_profissional || 'Categoria não informada'}</b><span>{item.conselho_classe || 'Conselho não informado'} · {item.numero_registro} · {item.uf_registro}</span></div>
          <div className="professional-registration-actions"><button type="button" className="btn-outline-custom" onClick={() => beginEdit(item)} disabled={editingId !== null}>Editar</button><button type="button" className="profile-remove-button" aria-label={`Remover registro ${item.conselho_classe} ${item.numero_registro} ${item.uf_registro}`} onClick={() => removeRegistration(item.id)} disabled={editingId !== null}><Trash2 size={15} /></button></div>
        </article>)}
        {!registrations.length && editingId === null && <div className="profile-empty-registrations"><BriefcaseBusiness size={19} /><span>Nenhum registro profissional cadastrado neste navegador.</span></div>}
      </div>

      {editingId !== null && <form className="professional-registration-form" onSubmit={saveRegistration} noValidate>
        <div className="professional-form-heading"><b>{editingId === 'new' ? 'Novo registro profissional' : 'Editar registro profissional'}</b><button type="button" aria-label="Cancelar edição" onClick={() => { setEditingId(null); setErrors({}); }}><X size={15} /></button></div>
        <div className="professional-form-grid">
          <div className="field-wrap"><label htmlFor="professional-category">Categoria profissional</label><select id="professional-category" className="form-select" value={draft.categoria_profissional} aria-invalid={Boolean(errors.categoria_profissional)} aria-describedby={errors.categoria_profissional ? 'professional-category-error' : undefined} onChange={event => updateDraft('categoria_profissional', event.target.value)}><option value="">Selecione uma categoria</option>{PROFESSIONAL_CATEGORIES.map(([category]) => <option key={category} value={category}>{category}</option>)}</select>{errors.categoria_profissional && <small id="professional-category-error" className="profile-field-error">{errors.categoria_profissional}</small>}</div>
          <div className="field-wrap"><label htmlFor="professional-council">Conselho de classe</label><input id="professional-council" className="form-control" value={draft.conselho_classe} readOnly placeholder="Definido pela categoria profissional" aria-invalid={Boolean(errors.conselho_classe)} aria-describedby={errors.conselho_classe ? 'professional-council-error' : undefined} />{errors.conselho_classe && <small id="professional-council-error" className="profile-field-error">{errors.conselho_classe}</small>}</div>
          <div className="field-wrap"><label htmlFor="professional-number">Número de registro</label><input id="professional-number" className="form-control" value={draft.numero_registro} onChange={event => updateDraft('numero_registro', event.target.value)} minLength={2} maxLength={30} autoComplete="off" aria-invalid={Boolean(errors.numero_registro)} aria-describedby={errors.numero_registro ? 'professional-number-error' : undefined} />{errors.numero_registro && <small id="professional-number-error" className="profile-field-error">{errors.numero_registro}</small>}</div>
          <div className="field-wrap"><label htmlFor="professional-state">UF do registro</label><select id="professional-state" className="form-select" value={draft.uf_registro} onChange={event => updateDraft('uf_registro', event.target.value)} aria-invalid={Boolean(errors.uf_registro)} aria-describedby={errors.uf_registro ? 'professional-state-error' : undefined}><option value="">Selecione a UF</option>{STATES.map(uf => <option value={uf} key={uf}>{uf}</option>)}</select>{errors.uf_registro && <small id="professional-state-error" className="profile-field-error">{errors.uf_registro}</small>}</div>
        </div>
        <div className="professional-form-actions"><button type="button" className="btn-outline-custom" onClick={() => { setEditingId(null); setErrors({}); }}>Cancelar</button><button type="submit" className="btn-primary-custom"><CheckCircle2 size={14} /> Validar e adicionar</button></div>
      </form>}

      <div className="profile-save-row"><button type="button" className="btn-primary-custom" onClick={saveProfile} disabled={editingId !== null || !storageReady}><Save size={15} /> Salvar neste navegador</button>{saved && <span className="profile-saved-state"><CheckCircle2 size={14} /> Salvo localmente</span>}</div>
      {message && <div className={`profile-status-message ${saved ? 'success' : ''}`} role="status">{message}</div>}
    </section>
  </div>;
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, AlertCircle, ArrowDownToLine, ArrowRight, BarChart3, Bell, BookOpen,
  Building2, CalendarDays, CheckCircle2, ChevronDown, CircleHelp, ClipboardList,
  Database, Download, ExternalLink, Filter, Globe2, HeartPulse, Home, Layers3,
  LocateFixed, LogIn, LogOut, Map as MapIcon, MapPinned, Menu, Moon, RefreshCw,
  Search, Settings2, ShieldCheck, SlidersHorizontal, Stethoscope, Sun, Syringe,
  Users, X
} from 'lucide-react';
import { supabase } from '../../supabase.js';
import { ErrorPanel, Loading, PageHeading } from '../../components/ui.jsx';
import { formatDate } from '../../lib/data.js';
export function SavedQueriesPage({ user, onOpenAuth }) {
  const navigate = useNavigate();
  const [items, setItems] = useState({ favorites: [], filters: [], history: [], mapViews: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const reload = useCallback(async () => {
    if (!user || !supabase) return;
    setLoading(true); setError('');
    const [favorites, filters, history, mapViews] = await Promise.all([
      supabase.from('favorite_searches').select('id,name,source_key,filters,created_at').order('created_at', { ascending: false }).limit(100),
      supabase.from('saved_filters').select('id,name,source_key,filters,created_at,updated_at').order('updated_at', { ascending: false }).limit(100),
      supabase.from('search_history').select('id,source_key,filters,result_count,created_at').order('created_at', { ascending: false }).limit(100),
      supabase.from('saved_map_views').select('id,name,center_lat,center_lng,zoom,layers,filters,created_at').order('created_at', { ascending: false }).limit(100)
    ]);
    const issue = favorites.error || filters.error || history.error || mapViews.error;
    if (issue) setError(issue.message);
    else setItems({ favorites: favorites.data || [], filters: filters.data || [], history: history.data || [], mapViews: mapViews.data || [] });
    setLoading(false);
  }, [user?.id]);
  useEffect(() => { reload(); }, [reload]);
  const destination = source => ['vaccination2025', 'vaccination2026'].includes(source) ? '/vacinacao' : ['dengue', 'zika', 'chikungunya'].includes(source) ? '/epidemiologia' : '/rede';
  const reopen = item => navigate(`${destination(item.source_key)}?source=${encodeURIComponent(item.source_key)}&filters=${encodeURIComponent(JSON.stringify(item.filters || {}))}&execute=1`);
  const rename = async (table, item) => {
    const nextName = window.prompt('Novo nome:', item.name || item.source_key);
    if (!nextName?.trim()) return;
    const { error: updateError } = await supabase.from(table).update({ name: nextName.trim().slice(0, 120) }).eq('id', item.id).eq('user_id', user.id);
    if (updateError) setMessage(updateError.message);
    else { setMessage('Nome atualizado.'); reload(); }
  };
  const remove = async (table, id) => {
    const { error: deleteError } = await supabase.from(table).delete().eq('id', id).eq('user_id', user.id);
    if (deleteError) setMessage(deleteError.message);
    else { setMessage('Registro removido da sua conta.'); reload(); }
  };
  if (!user) return <><PageHeading eyebrow="PREFERÊNCIAS PESSOAIS" title="Consultas salvas" description="Seus favoritos, filtros reutilizáveis e histórico de consultas." /><div className="empty-state"><HeartPulse size={25} /><b>Entre na sua conta para acessar seus registros</b><span>Os dados são isolados por usuário no banco, conforme as políticas RLS.</span><button className="btn-primary-custom" onClick={onOpenAuth}>Acessar conta</button></div></>;
  if (!supabase) return <div className="empty-state"><Database size={25} /><b>Supabase ainda não configurado</b><span>A persistência de favoritos e histórico depende de um projeto Supabase conectado.</span></div>;
  const section = (title, rows, table, history = false) => <section className="saved-list-section"><div className="section-title-row"><h2>{title}</h2><span>{rows.length} itens</span></div>{rows.length ? rows.map(item => <div className="saved-query-item" key={item.id}><div><b>{item.name || item.source_key}</b><small>{item.source_key} · {formatDate(item.created_at)}{history ? ` · ${item.result_count} linhas na resposta` : ''}</small><code>{JSON.stringify(item.filters || {})}</code></div><div>{!history && <button className="btn-outline-custom" onClick={() => rename(table, item)}>Renomear</button>}<button className="btn-outline-custom" onClick={() => reopen(item)}>Reabrir</button><button className="btn-outline-custom" onClick={() => remove(table, item.id)}>Excluir</button></div></div>) : <p className="text-secondary">Nenhum registro salvo.</p>}</section>;
  const openMapView = item => {
    const stored = item.filters && typeof item.filters === 'object' ? item.filters : {};
    const source = stored.resource || 'cnesEstablishments';
    const query = stored.query && typeof stored.query === 'object' ? stored.query : stored;
    const search = new URLSearchParams({ mapview: item.id, source, filters: JSON.stringify(query), execute: '1' });
    navigate(`/mapa?${search.toString()}`);
  };
  const mapViewsSection = <section className="saved-list-section"><div className="section-title-row"><h2>Visualizações do mapa</h2><span>{items.mapViews.length} itens</span></div>{items.mapViews.length ? items.mapViews.map(item => <div className="saved-query-item" key={item.id}><div><b>{item.name}</b><small>{formatDate(item.created_at)} · Zoom {item.zoom ?? '—'} · Centro {Number(item.center_lat).toFixed(3)}, {Number(item.center_lng).toFixed(3)}</small><code>Camadas: {JSON.stringify(item.layers || [])}</code></div><div><button className="btn-outline-custom" onClick={() => openMapView(item)}>Abrir mapa</button><button className="btn-outline-custom" onClick={() => remove('saved_map_views', item.id)}>Excluir</button></div></div>) : <p className="text-secondary">Nenhuma visualização salva.</p>}</section>;
  return <><PageHeading eyebrow="PREFERÊNCIAS PESSOAIS" title="Consultas salvas" description="Gerencie favoritos, filtros reutilizáveis e histórico. Cada registro pertence à sua conta." right={<button className="btn-outline-custom" onClick={reload}><RefreshCw size={14} /> Atualizar</button>} />
    {loading && <Loading label="Carregando seus registros…" />}{error && <ErrorPanel error={{ message: error }} onRetry={reload} />}{message && <div className="save-feedback">{message}</div>}
    {section('Favoritos', items.favorites, 'favorite_searches')}{section('Filtros salvos', items.filters, 'saved_filters')}{mapViewsSection}{section('Histórico de consultas', items.history, 'search_history', true)}
  </>;
}

import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ArrowRight, ChevronDown, CircleHelp, ExternalLink, Menu, Moon, Sun, Users, X } from 'lucide-react';
import AccessibilityPanel from './components/AccessibilityPanel.jsx';
import RenderErrorBoundary from './components/RenderErrorBoundary.jsx';
import { AuthDialog } from './components/AuthDialog.jsx';
import { PrimaryNavigation } from './components/navigation/PrimaryNavigation.jsx';
import { navItems } from './components/navigation/navItems.js';
import { Loading } from './components/ui.jsx';
import { useAuth } from './hooks/useAuth.js';
import { supabase, authReady } from './supabase.js';
import { AssistantProvider, AssistantRouteContext } from './features/assistant/AssistantContext.jsx';

const lazyNamed = (loader, name) => lazy(() => loader().then(module => ({ default: module[name] })));
const DashboardPage = lazyNamed(() => import('./features/dashboard/DashboardPage.jsx'), 'DashboardPage');
const AnalyticsPage = lazyNamed(() => import('./features/analytics/AnalyticsPage.jsx'), 'AnalyticsPage');
const MapPage = lazyNamed(() => import('./features/resources/ResourcePages.jsx'), 'EpidemiologyPage');
const NetworkPage = lazy(() => import('./features/resources/NetworkPage.jsx'));
const VaccinationPage = lazy(() => import('./features/vaccination/VaccinationPage.jsx'));
const SourcesPage = lazyNamed(() => import('./features/sources/SourcesPage.jsx'), 'SourcesPage');
const SavedQueriesPage = lazyNamed(() => import('./features/saved/SavedQueriesPage.jsx'), 'SavedQueriesPage');
const AboutPage = lazyNamed(() => import('./features/about/AboutPage.jsx'), 'AboutPage');
const DiseaseProfilesPage = lazyNamed(() => import('./features/about/DiseaseProfilesPage.jsx'), 'DiseaseProfilesPage');
const AssistantDock = lazy(() => import('./features/assistant/AssistantDock.jsx'));

function readInitialTheme() {
  try {
    const saved = localStorage.getItem('acolhesus-theme') || localStorage.getItem('healthdata-theme');
    return saved === 'dark' || saved === 'light' ? saved : 'light';
  } catch { return 'light'; }
}

function App() {
  const { user, loading: authLoading } = useAuth();
  const [theme, setTheme] = useState(readInitialTheme);
  const [preferencesLoaded, setPreferencesLoaded] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const topbarRef = useRef(null);
  const mobileMenuRef = useRef(null);
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#081d2e' : '#cceaf3');
    try { localStorage.setItem('acolhesus-theme', theme); } catch { /* A preferência continua ativa nesta sessão. */ }
  }, [theme]);
  useEffect(() => {
    let active = true;
    if (!user || !supabase) { setPreferencesLoaded(false); return () => { active = false; }; }
    setPreferencesLoaded(false);
    supabase.from('user_preferences').select('theme').eq('user_id', user.id).maybeSingle()
      .then(({ data }) => { if (active && (data?.theme === 'light' || data?.theme === 'dark')) setTheme(data.theme); })
      .finally(() => { if (active) setPreferencesLoaded(true); });
    return () => { active = false; };
  }, [user?.id]);
  useEffect(() => {
    if (!user || !supabase || !preferencesLoaded) return;
    supabase.from('user_preferences').upsert({ user_id: user.id, theme, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  }, [theme, user?.id, preferencesLoaded]);
  useEffect(() => setMobileNav(false), [location.pathname]);
  useEffect(() => {
    const openAuth = () => setAuthOpen(true);
    window.addEventListener('acolhesus:open-auth', openAuth);
    return () => window.removeEventListener('acolhesus:open-auth', openAuth);
  }, []);
  useEffect(() => {
    if (!mobileNav) return undefined;
    const onPointerDown = event => { if (!topbarRef.current?.contains(event.target)) setMobileNav(false); };
    const onKeyDown = event => {
      if (event.key !== 'Escape') return;
      setMobileNav(false);
      mobileMenuRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileNav]);

  const toggleTheme = () => setTheme(value => value === 'light' ? 'dark' : 'light');
  return <div className="app-shell">
    <div className="ambient-backdrop" aria-hidden="true"><i /><i /><i /></div>
    <a className="skip-link" href="#conteudo-principal">Ir para o conteúdo</a>
    <main className="main-area" id="conteudo-principal" tabIndex={-1}>
      <header ref={topbarRef} className={`topbar ${mobileNav ? 'topbar-menu-open' : ''} ${scrolled ? 'topbar-scrolled' : ''}`}>
        <div className="topbar-inner">
          <div className="topbar-brand-group">
            <Link to="/" className="brand-lockup" aria-label="AcolheSUS — início">
              <span className="brand-emblem"><img src="/healthdata-logo-mark.webp" alt="" /></span>
              <span><strong>AcolheSUS</strong><small>DADOS PÚBLICOS · SAÚDE</small></span>
            </Link>
            <span className="breadcrumb" aria-live="polite"><span className="breadcrumb-separator">/</span><b>{navItems.find(item => item.to === location.pathname)?.label || 'Plataforma'}</b></span>
          </div>
          <button ref={mobileMenuRef} className="icon-button mobile-menu" type="button" onClick={() => setMobileNav(value => !value)} aria-label={mobileNav ? 'Recolher navegação' : 'Abrir navegação'} aria-expanded={mobileNav} aria-controls="primary-navigation">
            {mobileNav ? <X size={19} /> : <Menu size={19} />}
          </button>
          <PrimaryNavigation items={navItems} mobileOpen={mobileNav} onMobileClose={() => setMobileNav(false)} />
          <div className="topbar-actions">
            <span className="topbar-env"><span className="env-dot" /> FONTES PÚBLICAS</span>
            <button className="icon-button" type="button" onClick={toggleTheme} title={theme === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'} aria-label="Alternar tema">{theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}</button>
            <AccessibilityPanel />
            <button className="profile-button" type="button" onClick={() => setAuthOpen(true)} aria-label={user ? `Conta de ${user.email}` : 'Acessar conta'}>
              <span className="profile-avatar">{user?.email?.slice(0, 1).toUpperCase() || <Users size={16} />}</span>
              <span className="profile-label">{authLoading ? 'Verificando…' : user ? user.email.split('@')[0] : 'Acessar conta'}</span>
              <ChevronDown size={14} />
            </button>
          </div>
        </div>
      </header>
      {!authReady && <div className="supabase-config-notice" role="status">A autenticação do Supabase não está configurada neste ambiente. Os dados públicos continuam disponíveis; entre em contato com o responsável para ativar contas e sincronização pessoal.</div>}
      <AssistantProvider>
        <AssistantRouteContext />
        <div className="page-content" key={location.pathname}>
          <Suspense fallback={<Loading label="Carregando módulo…" />}>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/mapa" element={<RenderErrorBoundary><MapPage /></RenderErrorBoundary>} />
              <Route path="/epidemiologia" element={<LegacyEpidemiologyRedirect />} />
              <Route path="/inteligencia" element={<RenderErrorBoundary><AnalyticsPage initialTab="atlas" /></RenderErrorBoundary>} />
              <Route path="/comparacoes" element={<RenderErrorBoundary><AnalyticsPage initialTab="benchmark" /></RenderErrorBoundary>} />
              <Route path="/analises" element={<Navigate to="/inteligencia" replace />} />
              <Route path="/rede" element={<RenderErrorBoundary><NetworkPage /></RenderErrorBoundary>} />
              <Route path="/vacinacao" element={<RenderErrorBoundary><VaccinationPage /></RenderErrorBoundary>} />
              <Route path="/fontes" element={<SourcesPage />} />
              <Route path="/sobre" element={<AboutPage />} />
              <Route path="/doencas" element={<DiseaseProfilesPage />} />
              <Route path="/salvos" element={<SavedQueriesPage user={user} onOpenAuth={() => setAuthOpen(true)} />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </div>
        <Suspense fallback={null}><AssistantDock /></Suspense>
      </AssistantProvider>
      <footer className="global-footer"><span>© {new Date().getFullYear()} AcolheSUS</span><span>Dados públicos · Transparência · LGPD</span><Link to="/sobre">Sobre a plataforma</Link><a href="https://dadosabertos.saude.gov.br/" target="_blank" rel="noreferrer">Portal de Dados Abertos do SUS <ExternalLink size={12} /></a></footer>
    </main>
    {authOpen && <AuthDialog user={user} onClose={() => setAuthOpen(false)} />}
  </div>;
}

function LegacyEpidemiologyRedirect() { const location = useLocation(); return <Navigate to={`/mapa${location.search}`} replace />; }

function NotFound() { return <div className="empty-state not-found"><CircleHelp size={30} /><b>Página não encontrada</b><Link to="/">Voltar ao início <ArrowRight size={14} /></Link></div>; }

export default App;

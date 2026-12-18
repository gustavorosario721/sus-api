import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

const AssistantContext = createContext(null);

export function AssistantProvider({ children }) {
  const [pageContext, setPageContext] = useState({ page: 'Plataforma acolheSUS', path: '/', hasResult: false });
  const [assistantOpen, setAssistantOpen] = useState(false);
  const openAssistant = useCallback(() => setAssistantOpen(true), []);
  const closeAssistant = useCallback(() => setAssistantOpen(false), []);
  const value = useMemo(() => ({
    pageContext, setPageContext, assistantOpen, setAssistantOpen, openAssistant, closeAssistant
  }), [pageContext, assistantOpen, openAssistant, closeAssistant]);
  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

export function useAssistantPageContext(context) {
  const value = useContext(AssistantContext);
  const serialized = JSON.stringify(context || {});
  useEffect(() => {
    if (!value) return;
    const next = context || { page: 'Plataforma acolheSUS', hasResult: false };
    value.setPageContext(current => ({ ...current, ...next }));
  }, [value?.setPageContext, serialized]);
}

export function useAssistantContext() {
  return useContext(AssistantContext) || {
    pageContext: { page: 'Plataforma acolheSUS', path: '/', hasResult: false },
    assistantOpen: false,
    setAssistantOpen: () => {},
    openAssistant: () => {},
    closeAssistant: () => {}
  };
}

const PAGE_NAMES = {
  '/': 'Início', '/mapa': 'Mapa epidemiológico', '/inteligencia': 'Inteligência e infográficos',
  '/comparacoes': 'Comparações territoriais', '/fontes': 'Fontes e metodologia',
  '/sobre': 'Sobre o AcolheSUS', '/doencas': 'Perfis educativos das doenças', '/salvos': 'Consultas salvas',
  '/rede': 'Rede de saúde', '/vacinacao': 'Vacinação'
};

export function AssistantRouteContext() {
  const { pathname } = useLocation();
  const value = useContext(AssistantContext);
  useLayoutEffect(() => {
    value?.setPageContext({ page: PAGE_NAMES[pathname] || 'Plataforma acolheSUS', path: pathname, hasResult: false });
  }, [pathname, value?.setPageContext]);
  return null;
}

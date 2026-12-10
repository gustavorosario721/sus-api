import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';

const AssistantContext = createContext(null);

export function AssistantProvider({ children }) {
  const [pageContext, setPageContext] = useState({ page: 'Plataforma acolheSUS', hasResult: false });
  const value = useMemo(() => ({ pageContext, setPageContext }), [pageContext]);
  return <AssistantContext.Provider value={value}>{children}</AssistantContext.Provider>;
}

export function useAssistantPageContext(context) {
  const value = useContext(AssistantContext);
  const serialized = JSON.stringify(context || {});
  useEffect(() => {
    if (!value) return;
    value.setPageContext(context || { page: 'Plataforma acolheSUS', hasResult: false });
  }, [value?.setPageContext, serialized]);
}

export function useAssistantContext() {
  return useContext(AssistantContext) || { pageContext: { page: 'Plataforma acolheSUS' } };
}

const PAGE_NAMES = {
  '/': 'Visão geral', '/mapa': 'Mapa interativo', '/rede': 'Rede de saúde',
  '/epidemiologia': 'Epidemiologia', '/vacinacao': 'Vacinação', '/analises': 'Infográfico',
  '/fontes': 'Fontes e metodologia', '/salvos': 'Consultas salvas', '/perfil': 'Perfil profissional'
};

export function AssistantRouteContext() {
  const { pathname } = useLocation();
  const value = useContext(AssistantContext);
  useLayoutEffect(() => {
    value?.setPageContext({ page: PAGE_NAMES[pathname] || 'Plataforma acolheSUS', hasResult: false });
  }, [pathname, value?.setPageContext]);
  return null;
}

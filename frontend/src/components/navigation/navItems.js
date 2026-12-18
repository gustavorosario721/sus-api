import { BarChart3, Database, Home, Info, MapPinned, GitCompareArrows } from 'lucide-react';

export const navItems = [
  { to: '/', label: 'Início', icon: Home, end: true },
  { to: '/mapa', label: 'Mapa epidemiológico', icon: MapPinned },
  { to: '/inteligencia', label: 'Inteligência e infográficos', icon: BarChart3 },
  { to: '/comparacoes', label: 'Comparações territoriais', icon: GitCompareArrows },
  { to: '/fontes', label: 'Fontes e metodologia', icon: Database },
  { to: '/sobre', label: 'Sobre o AcolheSUS', icon: Info },
];
